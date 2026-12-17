// @vitest-environment node
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '../..');

function readManifest(relativePath: string): string {
  return readFileSync(resolve(ROOT, relativePath), 'utf8');
}

interface ContainerEnvEntry {
  name: string;
  value?: string;
}

/** Extracts ordered env entries (name and literal value when present) from the primary container in a Deployment manifest. */
function extractContainerEnvEntries(yaml: string, containerName: string): ContainerEnvEntry[] {
  const lines = yaml.split(/\r?\n/);
  let inContainers = false;
  let inTargetContainer = false;
  let inEnv = false;
  let envIndent = -1;
  let entryIndent = -1;
  const entries: ContainerEnvEntry[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (/^---\s*$/.test(trimmed)) {
      inContainers = false;
      inTargetContainer = false;
      inEnv = false;
      entryIndent = -1;
      continue;
    }

    const indent = line.length - line.trimStart().length;

    if (trimmed === 'containers:') {
      inContainers = true;
      inTargetContainer = false;
      inEnv = false;
      entryIndent = -1;
      continue;
    }
    if (trimmed === 'initContainers:') {
      inContainers = false;
      inTargetContainer = false;
      inEnv = false;
      entryIndent = -1;
      continue;
    }

    if (!inContainers) continue;

    if (trimmed.startsWith('- name:')) {
      const value = trimmed.slice('- name:'.length).trim();
      if (!inEnv) {
        inTargetContainer = value === containerName;
        continue;
      }
      if (indent <= envIndent + 2) {
        entries.push({ name: value });
        entryIndent = indent;
        continue;
      }
    }

    if (!inTargetContainer) continue;

    if (trimmed === 'env:') {
      inEnv = true;
      envIndent = indent;
      entryIndent = -1;
      continue;
    }

    if (inEnv && indent <= envIndent) {
      inEnv = false;
      entryIndent = -1;
      continue;
    }

    if (inEnv && entries.length > 0 && indent === entryIndent + 2 && trimmed.startsWith('value:')) {
      const rawValue = trimmed.slice('value:'.length).trim();
      const unquoted =
        (rawValue.startsWith('"') && rawValue.endsWith('"')) ||
        (rawValue.startsWith("'") && rawValue.endsWith("'"))
          ? rawValue.slice(1, -1)
          : rawValue;
      entries[entries.length - 1].value = unquoted;
    }
  }

  return entries;
}

/** Extracts ordered env var names from the primary container in a Deployment manifest. */
function extractContainerEnvNames(yaml: string, containerName: string): string[] {
  return extractContainerEnvEntries(yaml, containerName).map((entry) => entry.name);
}

interface KustomizePatch {
  kind: string;
  name: string;
  patch: string;
}

/** Extracts target/patch pairs from a kustomization manifest. */
function extractKustomizePatches(yaml: string): KustomizePatch[] {
  const lines = yaml.split(/\r?\n/);
  const patches: KustomizePatch[] = [];
  let inPatches = false;
  let current: KustomizePatch | null = null;
  let inPatchBody = false;
  let patchBodyIndent = -1;
  let bodyLines: string[] = [];

  const flush = () => {
    if (current) {
      current.patch = bodyLines.join('\n');
      patches.push(current);
      current = null;
      bodyLines = [];
      inPatchBody = false;
      patchBodyIndent = -1;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    const indent = line.length - line.trimStart().length;

    if (inPatchBody) {
      if (patchBodyIndent === -1) {
        if (trimmed === '') {
          bodyLines.push('');
          continue;
        }
        if (indent > 0) {
          patchBodyIndent = indent;
          bodyLines.push(line.slice(patchBodyIndent));
          continue;
        }
        inPatchBody = false;
      } else if (trimmed === '' || indent >= patchBodyIndent) {
        bodyLines.push(line.slice(patchBodyIndent));
        continue;
      } else {
        inPatchBody = false;
      }
    }

    if (!trimmed || trimmed.startsWith('#')) continue;

    if (indent === 0 && trimmed === 'patches:') {
      inPatches = true;
      continue;
    }
    if (indent === 0 && trimmed !== 'patches:') {
      flush();
      inPatches = false;
      continue;
    }
    if (!inPatches) continue;

    if (trimmed.startsWith('- target:')) {
      flush();
      current = { kind: '', name: '', patch: '' };
      continue;
    }
    if (!current) continue;

    if (trimmed.startsWith('kind:')) {
      current.kind = trimmed.slice('kind:'.length).trim();
    } else if (trimmed.startsWith('name:')) {
      current.name = trimmed.slice('name:'.length).trim();
    } else if (trimmed === 'patch: |-' || trimmed === 'patch: |') {
      inPatchBody = true;
      patchBodyIndent = -1;
      bodyLines = [];
    }
  }

  flush();
  return patches;
}

/** Extracts image newTag mappings from a kustomization manifest. */
function extractImageTags(yaml: string): Map<string, string> {
  const lines = yaml.split(/\r?\n/);
  const tags = new Map<string, string>();
  let inImages = false;
  let currentImage = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = line.length - line.trimStart().length;

    if (indent === 0 && trimmed === 'images:') {
      inImages = true;
      continue;
    }
    if (indent === 0 && trimmed !== 'images:') {
      inImages = false;
      continue;
    }
    if (!inImages) continue;

    if (trimmed.startsWith('- name:')) {
      currentImage = trimmed.slice('- name:'.length).trim();
    } else if (trimmed.startsWith('newTag:') && currentImage) {
      tags.set(currentImage, trimmed.slice('newTag:'.length).trim());
    }
  }

  return tags;
}

/** Extracts a literal (`|` or `|-`) ConfigMap data block with arbitrary indentation removed. */
function extractConfigMapLiteralBlock(yaml: string, configMapName: string, key: string): string {
  const docs = yaml.split(/^---\s*$/m);
  const targetDoc = docs.find(
    doc => /\bkind:\s*ConfigMap\b/.test(doc) && new RegExp(`\\bname:\\s*${configMapName}\\b`).test(doc),
  );
  if (!targetDoc) throw new Error(`ConfigMap not found: ${configMapName}`);

  const lines = targetDoc.split(/\r?\n/);
  const keyPattern = new RegExp(`^(\\s*)${key.replace('.', '\\.')}:\\s*\\|-?\\s*$`);
  let keyLineIdx = -1;
  let keyIndent = -1;

  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(keyPattern);
    if (match) {
      keyLineIdx = i;
      keyIndent = match[1].length;
      break;
    }
  }
  if (keyLineIdx === -1) throw new Error(`ConfigMap key not found: ${key}`);

  let blockIndent = -1;
  const blockLines: string[] = [];
  for (let i = keyLineIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    const indent = line.length - line.trimStart().length;

    if (trimmed === '') {
      blockLines.push('');
      continue;
    }
    if (blockIndent === -1) {
      if (indent <= keyIndent) break;
      blockIndent = indent;
    } else if (indent < blockIndent) {
      break;
    }
    blockLines.push(line.slice(blockIndent));
  }

  while (blockLines.length > 0 && blockLines[blockLines.length - 1] === '') {
    blockLines.pop();
  }
  return blockLines.join('\n');
}

describe('k8s manifests invariants', () => {
  it('places BETTER_AUTH_URL, DEPLOY_ENV, CONSENT_EFFECTIVE_DATE at indices 1, 2, 3 in prod deployment and realtime manifests', () => {
    const deployEnv = extractContainerEnvNames(readManifest('k8s/prod/deployment.yaml'), 'pixel-fishing');
    const realtimeEnv = extractContainerEnvNames(readManifest('k8s/prod/realtime.yaml'), 'pixel-fishing-realtime');
    const adminEnv = extractContainerEnvNames(readManifest('k8s/prod/admin.yaml'), 'pixel-fishing-admin');

    for (const env of [deployEnv, realtimeEnv]) {
      expect(env[1]).toBe('BETTER_AUTH_URL');
      expect(env[2]).toBe('DEPLOY_ENV');
      expect(env[3]).toBe('CONSENT_EFFECTIVE_DATE');
    }
    expect(adminEnv[1]).toBe('BETTER_AUTH_URL');
    expect(adminEnv[2]).toBe('DEPLOY_ENV');

    const stagePatches = extractKustomizePatches(readManifest('k8s/stage/kustomization.yaml'));
    for (const targetName of ['pixel-fishing', 'pixel-fishing-realtime', 'pixel-fishing-admin']) {
      const envPatch = stagePatches.find(
        (p) => p.kind === 'Deployment' && p.name === targetName && p.patch.includes('/env/1/value'),
      );
      expect(envPatch).toBeDefined();
      expect(envPatch?.patch).toContain('/spec/template/spec/containers/0/env/1/value');
      expect(envPatch?.patch).toContain('/spec/template/spec/containers/0/env/2/value');
      if (targetName !== 'pixel-fishing-admin') {
        expect(envPatch?.patch).toContain('/spec/template/spec/containers/0/env/3/value');
      }
    }
  });

  it('keeps IDLE_SETTLE_DISABLED="1" at index 6 in prod and overrides it to "0" in stage kustomization', () => {
    const deployEnv = extractContainerEnvEntries(readManifest('k8s/prod/deployment.yaml'), 'pixel-fishing');
    expect(deployEnv[6]).toEqual({ name: 'IDLE_SETTLE_DISABLED', value: '1' });

    const stagePatches = extractKustomizePatches(readManifest('k8s/stage/kustomization.yaml'));
    const envPatch = stagePatches.find(
      (p) =>
        p.kind === 'Deployment' &&
        p.name === 'pixel-fishing' &&
        p.patch.includes('/spec/template/spec/containers/0/env/6/value'),
    );
    expect(envPatch).toBeDefined();
    expect(envPatch?.patch).toMatch(
      /(?:^|\n)-\s*op:\s*replace\s*\n\s*path:\s*\/spec\/template\/spec\/containers\/0\/env\/6\/value\s*\n\s*value:\s*(?:"0"|'0')(?:\s|$)/,
    );
  });

  it('overrides Deployment/pixel-fishing strategy to Recreate and clears rollingUpdate in stage kustomization', () => {
    const stagePatches = extractKustomizePatches(readManifest('k8s/stage/kustomization.yaml'));
    const strategyPatch = stagePatches.find(
      (p) => p.kind === 'Deployment' && p.name === 'pixel-fishing' && p.patch.includes('Recreate'),
    );

    expect(strategyPatch).toBeDefined();
    const patchBody = strategyPatch?.patch ?? '';
    const hasStrategicMergeClear =
      /type:\s*Recreate/.test(patchBody) && /rollingUpdate:\s*null/.test(patchBody);
    const hasJsonReplaceStrategy =
      /op:\s*replace/.test(patchBody) &&
      /path:\s*\/spec\/strategy/.test(patchBody) &&
      /type:\s*Recreate/.test(patchBody) &&
      !/rollingUpdate:\s*\{/.test(patchBody);

    expect(hasStrategicMergeClear || hasJsonReplaceStrategy).toBe(true);
  });

  it('specifies valid dev-<sha> newTag values for pixel-fishing and pixel-fishing-admin in stage kustomization', () => {
    const tags = extractImageTags(readManifest('k8s/stage/kustomization.yaml'));
    const appTag = tags.get('ghcr.io/abyss-works/pixel-fishing');
    const adminTag = tags.get('ghcr.io/abyss-works/pixel-fishing-admin');

    expect(appTag).toMatch(/^dev-[0-9a-f]{7,}$/);
    expect(adminTag).toMatch(/^dev-[0-9a-f]{7,}$/);
  });

  it('matches 503.html inline script SHA-256 digest with default.conf CSP script-src hash', () => {
    const errorsYaml = readManifest('k8s/prod/errors.yaml');
    const html503 = extractConfigMapLiteralBlock(errorsYaml, 'pixel-fishing-errors-html', '503.html');
    const defaultConf = extractConfigMapLiteralBlock(errorsYaml, 'pixel-fishing-errors-html', 'default.conf');

    const scriptMatch = html503.match(/<script>([\s\S]*?)<\/script>/);
    expect(scriptMatch).not.toBeNull();
    const digest = createHash('sha256').update(scriptMatch![1], 'utf8').digest('base64');
    const expectedToken = `'sha256-${digest}'`;

    const cspMatch = defaultConf.match(/Content-Security-Policy\s+"([^"]+)"/);
    expect(cspMatch).not.toBeNull();
    const scriptSrcMatch = cspMatch![1].match(/script-src\s+([^;]+)/);
    expect(scriptSrcMatch).not.toBeNull();
    expect(scriptSrcMatch![1]).toContain(expectedToken);
  });

  it('Valkey는 Secret 비밀번호로 requirepass를 켜고 앱·실시간·관리자는 Secret의 REDIS_URL로 접속한다', () => {
    const valkey = readManifest('k8s/prod/valkey.yaml');
    expect(valkey).toContain('--requirepass');
    expect(valkey).toContain('REDISCLI_AUTH');
    expect(valkey).toContain('name: pixel-fishing-valkey-auth');

    for (const path of ['k8s/prod/deployment.yaml', 'k8s/prod/realtime.yaml', 'k8s/prod/admin.yaml']) {
      const yaml = readManifest(path);
      expect(yaml).not.toMatch(/name: REDIS_URL\s*\n\s+value:/);
      expect(yaml).toContain('name: pixel-fishing-valkey-auth');
      expect(yaml).toContain('key: redis-url');
    }
  });

  it('Valkey는 단일 인스턴스라 롤링 중 겹치지 않게 Recreate로 배포한다', () => {
    const valkey = readManifest('k8s/prod/valkey.yaml');
    expect(valkey).toMatch(/strategy:\s*\n\s+type:\s*Recreate/);
  });

  it('아카이브 CronJob은 파드 롤링으로 요청이 끊겨도 다시 시도한다', () => {
    const archive = readManifest('k8s/prod/cronjob-archive.yaml');
    expect(archive).toMatch(/backoffLimit:\s*2/);
  });

  it('Valkey는 TTL 없는 접속 명부를 보호하도록 TTL 키만 축출한다', () => {
    const valkey = readManifest('k8s/prod/valkey.yaml');
    expect(valkey).toContain('--maxmemory-policy volatile-lru');
    expect(valkey).not.toContain('allkeys-lru');
  });

  it('스테이징 DB는 WAL 아카이빙 플러그인과 일일 ScheduledBackup을 제거하고 운영은 유지한다', () => {
    const prodDb = readManifest('k8s/prod/db.yaml');
    expect(prodDb).toContain('barman-cloud.cloudnative-pg.io');
    expect(prodDb).toContain('isWALArchiver: true');

    const prodBackup = readManifest('k8s/prod/db-backup.yaml');
    expect(prodBackup).toContain('kind: ScheduledBackup');
    expect(prodBackup).toContain('name: pixel-fishing-db-daily');

    const stagePatches = extractKustomizePatches(readManifest('k8s/stage/kustomization.yaml'));
    const clusterPatch = stagePatches.find(
      (p) => p.kind === 'Cluster' && p.name === 'pixel-fishing-db',
    );
    expect(clusterPatch).toBeDefined();
    expect(clusterPatch?.patch).toMatch(
      /(?:^|\n)-\s*op:\s*remove\s*\n\s*path:\s*\/spec\/plugins(?:\s|$)/,
    );

    const backupDeletePatch = stagePatches.find(
      (p) => p.kind === 'ScheduledBackup' && p.name === 'pixel-fishing-db-daily',
    );
    expect(backupDeletePatch).toBeDefined();
    expect(backupDeletePatch?.patch).toContain('$patch: delete');
  });

  it('운영 DB는 WAL 압축과 20분 체크포인트·아카이브 간격 및 2GB WAL 상한을 설정한다', () => {
    const prodDb = readManifest('k8s/prod/db.yaml');
    expect(prodDb).toMatch(/wal_compression:\s*["']?zstd["']?/);
    expect(prodDb).toMatch(/checkpoint_timeout:\s*["']?20min["']?/);
    expect(prodDb).toMatch(/max_wal_size:\s*["']?2GB["']?/);
    expect(prodDb).toMatch(/archive_timeout:\s*["']?20min["']?/);
  });
});
