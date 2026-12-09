#!/usr/bin/env node
// 단독 저장소 기준 릴리즈 사전 점검기.
// 기본(--static-only)으로 버전 일치, 체인지로그 검사, k8s/prod 매니페스트·SENTRY_DSN, 마이그레이션 번호 정렬을 점검한다.
// 원격 클러스터 읽기 전용 점검은 --static-only 없이 DEPLOY_SSH_HOST 또는 KUBECONFIG 환경변수가 명시된 경우에만 선택 실행한다.
//
// 사용법:
//   node tools/release-precheck.mjs [--static-only] [--release vX.Y.Z]
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkDiskChangelog,
  checkPatchNotes,
  checkRelease,
  compareVersions,
  createGit,
  findLeaks,
  loadVersions,
  patchNotesView,
  releaseRange,
  renderChangelog,
  renderPatchNotesRegion,
  renderReleaseBody,
  validate,
} from './changelog.mjs';

const ROOT = resolve(join(fileURLToPath(new URL('.', import.meta.url)), '..'));
const K8S_NAME_RE = /^[a-z0-9](?:[-a-z0-9]*[a-z0-9])?$/;
const KUSTOMIZATION_PATH = 'k8s/prod/kustomization.yaml';
const MIGRATIONS_DIR = 'supabase/migrations';
const VERSION_TS_PATH = 'src/version.ts';
const PATCHNOTES_PATH = 'src/game/content/patchnotes.ts';

export function parseArgs(argv = []) {
  let staticOnly = false;
  let release = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      return { ok: true, help: true };
    } else if (arg === '--static-only') {
      staticOnly = true;
    } else if (arg === '--release') {
      const val = argv[i + 1];
      if (!val || val.startsWith('--') || !/^v?\d+\.\d+\.\d+$/.test(val)) {
        return { ok: false, error: '--release 옵션에는 유효한 버전(vX.Y.Z)이 필요합니다.' };
      }
      release = val.replace(/^v/, '');
      i += 1;
    } else if (arg.startsWith('--release=')) {
      const val = arg.slice('--release='.length);
      if (!/^v?\d+\.\d+\.\d+$/.test(val)) {
        return { ok: false, error: '--release 옵션에는 유효한 버전(vX.Y.Z)이 필요합니다.' };
      }
      release = val.replace(/^v/, '');
    } else if (/^v?\d+\.\d+\.\d+$/.test(arg)) {
      release = arg.replace(/^v/, '');
    } else {
      return { ok: false, error: `알 수 없는 인자입니다: ${arg}` };
    }
  }

  return { ok: true, help: false, staticOnly, release };
}

export function checkVersionParity(rootDir) {
  const errors = [];
  const pkgPath = join(rootDir, 'package.json');
  const tsPath = join(rootDir, VERSION_TS_PATH);

  if (!existsSync(pkgPath)) {
    return { pkgVersion: null, tsVersion: null, errors: ['package.json을 찾을 수 없습니다.'] };
  }
  if (!existsSync(tsPath)) {
    return { pkgVersion: null, tsVersion: null, errors: [`${VERSION_TS_PATH}를 찾을 수 없습니다.`] };
  }

  const pkgVersion = JSON.parse(readFileSync(pkgPath, 'utf8')).version;
  const tsSrc = readFileSync(tsPath, 'utf8');
  const m = /export\s+const\s+APP_VERSION\s*=\s*['"](\d+\.\d+\.\d+)['"]/.exec(tsSrc);
  const tsVersion = m ? m[1] : null;

  if (!/^\d+\.\d+\.\d+$/.test(String(pkgVersion))) {
    errors.push(`package.json version 형식이 올바르지 않습니다: ${pkgVersion}`);
  }
  if (!tsVersion) {
    errors.push(`${VERSION_TS_PATH}에서 APP_VERSION 상수를 읽지 못했습니다.`);
  }
  if (pkgVersion && tsVersion && pkgVersion !== tsVersion) {
    errors.push(`버전 불일치: package.json(${pkgVersion}) !== ${VERSION_TS_PATH}(${tsVersion})`);
  }

  return { pkgVersion, tsVersion, errors };
}

export function checkProdKustomizationAndSentry(
  rootDir,
  { release = null, pkgVersion = null } = {},
) {
  const errors = [];
  const warnings = [];
  const kustPath = join(rootDir, KUSTOMIZATION_PATH);

  if (!existsSync(kustPath)) {
    return { tags: {}, errors: [`${KUSTOMIZATION_PATH}가 없습니다.`], warnings };
  }

  const kustYaml = readFileSync(kustPath, 'utf8');
  const tags = {};
  const imgRe =
    /-\s*name:\s*(ghcr\.io\/abyss-works\/pixel-fishing(?:-admin)?)\s*\r?\n\s*newTag:\s*([^\s#]+)/g;
  for (const m of kustYaml.matchAll(imgRe)) {
    tags[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }

  const gameTag = tags['ghcr.io/abyss-works/pixel-fishing'];
  const adminTag = tags['ghcr.io/abyss-works/pixel-fishing-admin'];
  if (!gameTag || !/^v\d+\.\d+\.\d+$/.test(gameTag)) {
    errors.push(`${KUSTOMIZATION_PATH}: pixel-fishing 이미지 태그가 유효하지 않습니다 (${gameTag ?? '없음'})`);
  }
  if (!adminTag || !/^v\d+\.\d+\.\d+$/.test(adminTag)) {
    errors.push(`${KUSTOMIZATION_PATH}: pixel-fishing-admin 이미지 태그가 유효하지 않습니다 (${adminTag ?? '없음'})`);
  }
  if (gameTag && adminTag && gameTag !== adminTag) {
    errors.push(`${KUSTOMIZATION_PATH}: 게임 태그(${gameTag})와 관리자 태그(${adminTag})가 다릅니다.`);
  }
  let expectedPkgVersion = pkgVersion;
  if (!expectedPkgVersion) {
    const pkgPath = join(rootDir, 'package.json');
    if (existsSync(pkgPath)) {
      try {
        const parsed = JSON.parse(readFileSync(pkgPath, 'utf8')).version;
        if (/^\d+\.\d+\.\d+$/.test(String(parsed))) expectedPkgVersion = parsed;
      } catch {
        // package.json 파싱 오류는 checkVersionParity에서 보고한다.
      }
    }
  }
  if (release && gameTag && gameTag !== `v${release}`) {
    errors.push(`${KUSTOMIZATION_PATH}: 릴리즈 대상(v${release})과 이미지 태그(${gameTag})가 다릅니다.`);
  } else if (!release && expectedPkgVersion && gameTag && gameTag !== `v${expectedPkgVersion}`) {
    errors.push(
      `${KUSTOMIZATION_PATH}: package.json 버전(v${expectedPkgVersion})과 이미지 태그(${gameTag})가 다릅니다.`,
    );
  }

  const workloads = ['k8s/prod/deployment.yaml', 'k8s/prod/realtime.yaml', 'k8s/prod/admin.yaml'];
  for (const rel of workloads) {
    const abs = join(rootDir, rel);
    if (!existsSync(abs)) {
      errors.push(`${rel} 매니페스트가 없습니다.`);
      continue;
    }
    const yaml = readFileSync(abs, 'utf8');
    const hasSecretRef = /secretRef:\s*\r?\n\s*name:\s*[a-z0-9](?:[-a-z0-9]*[a-z0-9])?\b/.test(yaml);
    const sentryMatch = /name:\s*SENTRY_DSN\s*\r?\n\s*value:\s*["']?([^"'\r\n#]*)["']?/.exec(yaml);
    if (sentryMatch) {
      const val = sentryMatch[1].trim();
      if (!val || /placeholder|replace|your_|change_me|todo|example\.com/i.test(val)) {
        errors.push(`${rel}: SENTRY_DSN 값이 비어 있거나 플레이스홀더입니다.`);
      }
    } else if (!hasSecretRef) {
      errors.push(`${rel}: SENTRY_DSN 설정 또는 secretRef 마운트가 없습니다.`);
    }
  }

  return { tags, errors, warnings };
}

export function checkMigrationOrder(rootDir) {
  const errors = [];
  const dir = join(rootDir, MIGRATIONS_DIR);
  if (!existsSync(dir)) {
    return { count: 0, latest: null, errors: [`${MIGRATIONS_DIR} 디렉터리가 없습니다.`] };
  }

  const sqlFiles = readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort();
  const upFiles = sqlFiles.filter((name) => !name.endsWith('.down.sql'));

  const seenNumbers = new Map();
  let prevNum = -1;
  for (const name of upFiles) {
    const m = /^(\d{4})_[a-z0-9_]+\.sql$/.exec(name);
    if (!m) {
      errors.push(`${MIGRATIONS_DIR}/${name}: 파일 이름 규칙(NNNN_slug.sql) 위반`);
      continue;
    }
    const num = Number(m[1]);
    if (seenNumbers.has(num)) {
      errors.push(
        `${MIGRATIONS_DIR}: 중복 마이그레이션 번호 ${m[1]} (${seenNumbers.get(num)}, ${name})`,
      );
    } else {
      seenNumbers.set(num, name);
    }
    if (num < prevNum) {
      errors.push(`${MIGRATIONS_DIR}/${name}: 번호 정렬 순서가 오름차순이 아닙니다.`);
    }
    prevNum = num;
  }

  return { count: upFiles.length, latest: upFiles.at(-1) ?? null, errors };
}

function runOptionalRemoteCheck({ env = process.env, execFn = execFileSync } = {}) {
  const sshHost = env.DEPLOY_SSH_HOST?.trim();
  const kubeconfig = env.KUBECONFIG?.trim();
  if (!sshHost && !kubeconfig) {
    return { executed: false, source: null, errors: [], info: '환경변수 미설정으로 원격 점검 생략' };
  }

  const namespace = env.DEPLOY_K8S_NAMESPACE?.trim();
  const secretName = env.DEPLOY_K8S_SECRET?.trim();
  if (!namespace || !K8S_NAME_RE.test(namespace)) {
    return {
      executed: true,
      source: kubeconfig ? 'kubectl' : 'ssh',
      errors: ['원격 점검에는 유효한 DEPLOY_K8S_NAMESPACE 환경변수가 필요합니다.'],
      info: null,
    };
  }
  if (!secretName || !K8S_NAME_RE.test(secretName)) {
    return {
      executed: true,
      source: kubeconfig ? 'kubectl' : 'ssh',
      errors: ['원격 점검에는 유효한 DEPLOY_K8S_SECRET 환경변수가 필요합니다.'],
      info: null,
    };
  }

  const errors = [];
  try {
    let rawKeys = '';
    let source = '';
    if (kubeconfig) {
      source = 'kubectl (KUBECONFIG)';
      rawKeys = execFn(
        'kubectl',
        [
          '-n',
          namespace,
          'get',
          'secret',
          secretName,
          '-o',
          'go-template={{range $k, $v := .data}}{{println $k}}{{end}}',
        ],
        { encoding: 'utf8', timeout: 15_000, stdio: ['ignore', 'pipe', 'pipe'] },
      );
    } else if (sshHost) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._@-]*$/.test(sshHost)) {
        return {
          executed: true,
          source: 'ssh',
          errors: ['DEPLOY_SSH_HOST 형식이 올바르지 않습니다.'],
          info: null,
        };
      }
      source = `ssh (${sshHost})`;
      rawKeys = execFn(
        'ssh',
        [
          '-o',
          'BatchMode=yes',
          '--',
          sshHost,
          `kubectl -n ${namespace} get secret ${secretName} -o 'go-template={{range $k, $v := .data}}{{println $k}}{{end}}'`,
        ],
        { encoding: 'utf8', timeout: 15_000, stdio: ['ignore', 'pipe', 'pipe'] },
      );
    }

    const keys = new Set(
      rawKeys
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean),
    );
    if (!keys.has('SENTRY_DSN')) {
      errors.push(`원격 Secret(${secretName})에 SENTRY_DSN 키가 없습니다.`);
    }
    return {
      executed: true,
      source,
      errors,
      info: `Secret ${secretName} 키 ${keys.size}개 확인 (SENTRY_DSN ${keys.has('SENTRY_DSN') ? '있음' : '없음'})`,
    };
  } catch (err) {
    return {
      executed: true,
      source: kubeconfig ? 'kubectl' : 'ssh',
      errors: [`원격 클러스터 조회 실패: ${err.message}`],
      info: null,
    };
  }
}

export async function runReleasePrecheck(
  { staticOnly = false, release = null } = {},
  deps = {},
) {
  const rootDir = deps.rootDir ?? ROOT;
  const env = deps.env ?? process.env;
  const out = deps.out ?? ((s) => process.stdout.write(s));
  const err = deps.err ?? ((s) => process.stderr.write(s));

  const errors = [];
  const warnings = [];

  // 1. 버전 일치
  const ver = checkVersionParity(rootDir);
  errors.push(...ver.errors);

  // 2. 체인지로그 및 패치노트 동기화
  const changelogDir = join(rootDir, 'changelog');
  let changelogSummary = '';
  if (!existsSync(changelogDir)) {
    errors.push('changelog 디렉터리가 없습니다.');
  } else {
    let versions = null;
    try {
      versions = await loadVersions(changelogDir);
    } catch (e) {
      errors.push(`체인지로그를 읽지 못했습니다: ${e.message}`);
    }

    if (versions !== null) {
      const git = deps.git === undefined ? createGit(rootDir) : deps.git;
      const tagVersions = git ? git.tagVersions : null;
      const lastReleased =
        tagVersions && tagVersions.length > 0 ? [...tagVersions].sort(compareVersions).pop() : null;
      const releasedVersions =
        tagVersions && tagVersions.length > 0 ? [...tagVersions].sort(compareVersions) : null;

      const val = validate(versions, { lastReleased, releasedVersions });
      errors.push(...val.errors);
      warnings.push(...val.warnings);

      if (ver.pkgVersion) {
        const included = versions.filter((v) => compareVersions(v.version, ver.pkgVersion) <= 0);
        const patchnotesPath = join(rootDir, PATCHNOTES_PATH);
        const patchnotesSrc = existsSync(patchnotesPath)
          ? readFileSync(patchnotesPath, 'utf8')
          : null;
        errors.push(...checkPatchNotes(included, patchnotesSrc));
        errors.push(...findLeaks(PATCHNOTES_PATH, renderPatchNotesRegion(patchNotesView(included))));
        errors.push(...findLeaks('공개 체인지로그', renderChangelog(included)));
        const diskChangelogPath = join(rootDir, 'CHANGELOG.md');
        const diskChangelogSrc = existsSync(diskChangelogPath)
          ? readFileSync(diskChangelogPath, 'utf8')
          : null;
        errors.push(...checkDiskChangelog(diskChangelogSrc, included));
      }

      if (release) {
        const tags = tagVersions ?? [];
        errors.push(...checkRelease(versions, release, tags));
        const range = releaseRange(versions, release, tags).map((v) => v.version);
        errors.push(...findLeaks('릴리즈 본문', renderReleaseBody(versions, range)));
      }

      changelogSummary = `버전 ${versions.length}개`;
    }
  }

  // 3. k8s/prod kustomization 및 SENTRY_DSN 확인
  const k8s = checkProdKustomizationAndSentry(rootDir, { release, pkgVersion: ver.pkgVersion });
  errors.push(...k8s.errors);
  warnings.push(...k8s.warnings);

  // 4. 마이그레이션 번호 정렬 확인
  const mig = checkMigrationOrder(rootDir);
  errors.push(...mig.errors);

  // 5. 선택적 원격 클러스터 점검
  const remote = staticOnly
    ? { executed: false, source: null, errors: [], info: '--static-only 지정으로 원격 점검 생략' }
    : runOptionalRemoteCheck({ env, execFn: deps.execFn });
  errors.push(...remote.errors);

  out(`# 릴리즈 사전 점검${staticOnly ? ' (--static-only)' : ''}\n`);
  out(`- 버전 일치: package.json=${ver.pkgVersion ?? '없음'}, src/version.ts=${ver.tsVersion ?? '없음'}\n`);
  out(`- 체인지로그: ${changelogSummary || '실패'}\n`);
  out(
    `- k8s/prod 이미지 태그: game=${k8s.tags['ghcr.io/abyss-works/pixel-fishing'] ?? '없음'}, admin=${k8s.tags['ghcr.io/abyss-works/pixel-fishing-admin'] ?? '없음'} (SENTRY_DSN/secretRef 확인 완료)\n`,
  );
  out(`- 마이그레이션: 총 ${mig.count}개 (최신 ${mig.latest ?? '없음'})\n`);
  out(`- 원격 점검: ${remote.executed ? `${remote.source} - ${remote.info ?? '실패'}` : remote.info}\n`);

  for (const w of warnings) err(`경고: ${w}\n`);
  if (errors.length > 0) {
    for (const e of errors) err(`오류: ${e}\n`);
    return 1;
  }

  out('릴리즈 사전 점검 통과.\n');
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const parsed = parseArgs(process.argv.slice(2));
  if (!parsed.ok) {
    console.error(`[release-precheck] 오류: ${parsed.error}`);
    process.exit(2);
  }
  if (parsed.help) {
    console.log('사용법: node tools/release-precheck.mjs [--static-only] [--release vX.Y.Z]');
    process.exit(0);
  }
  const code = await runReleasePrecheck(parsed);
  process.exit(code);
}
