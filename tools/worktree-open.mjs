#!/usr/bin/env node
// 저장소 루트 아래 .worktrees/<slug> 격리 워크트리를 생성하고 node_modules를 연결한다.
// 사용법: node tools/worktree-open.mjs <branch> [slug] [--base origin/dev] [--dry-run]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, symlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(join(fileURLToPath(new URL('.', import.meta.url)), '..'));

function printUsage() {
  console.log(
    '사용법: node tools/worktree-open.mjs <branch> [slug] [--base origin/dev] [--dry-run]',
  );
}

function validateBaseRef(raw) {
  const val = String(raw ?? '').trim();
  if (
    !val ||
    val.startsWith('-') ||
    val.startsWith('.') ||
    val.endsWith('/') ||
    val.includes('..') ||
    val.includes('//') ||
    val.includes('/-') ||
    val.includes('/.') ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/.test(val)
  ) {
    throw new Error(`--base 기준 브랜치 형식이 올바르지 않습니다: ${raw ?? '(없음)'}`);
  }
  return val;
}

function validateSafeSegment(val, label) {
  if (
    !val ||
    val === '.' ||
    val === '..' ||
    val.startsWith('-') ||
    val.startsWith('.') ||
    val.includes('..') ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(val)
  ) {
    throw new Error(`${label} 형식이 올바르지 않습니다: ${val}`);
  }
  return val;
}

export function parseArgs(argv) {
  let base = 'origin/dev';
  let dryRun = false;
  const positional = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      return { help: true };
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--base') {
      const next = argv[i + 1];
      if (!next) {
        throw new Error('--base 옵션에는 기준 브랜치(예: origin/dev)가 필요합니다.');
      }
      base = validateBaseRef(next);
      i += 1;
    } else if (arg.startsWith('--base=')) {
      base = validateBaseRef(arg.slice('--base='.length));
    } else if (arg.startsWith('-')) {
      throw new Error(`알 수 없는 옵션: ${arg}`);
    } else {
      positional.push(arg);
    }
  }

  if (positional.length < 1 || positional.length > 2) {
    throw new Error('<branch> [slug] 인자가 필요합니다.');
  }

  const branch = positional[0];
  const parts = branch.split('/');
  if (parts.length !== 2 || !/^[a-zA-Z0-9][a-zA-Z0-9-]*$/.test(parts[0])) {
    throw new Error(`브랜치 형식이 올바르지 않습니다(<type>/<slug>): ${branch}`);
  }
  validateSafeSegment(parts[1], '브랜치 슬러그');

  const slug = validateSafeSegment(positional[1] ?? parts[1], '워크트리 슬러그');

  return { help: false, branch, slug, base, dryRun };
}

export function buildCommands({ branch, slug, base }, rootDir = ROOT) {
  const worktreeRel = `.worktrees/${slug}`;
  const worktreeAbs = join(rootDir, '.worktrees', slug);
  const nodeModulesSrc = join(rootDir, 'node_modules');
  const nodeModulesDst = join(worktreeAbs, 'node_modules');

  const fetchArgs = base.startsWith('origin/')
    ? ['fetch', 'origin', '--', base.slice('origin/'.length)]
    : ['fetch', 'origin'];
  const worktreeArgs = ['worktree', 'add', '-b', branch, '--', worktreeRel, base];

  return {
    worktreeRel,
    worktreeAbs,
    nodeModulesSrc,
    nodeModulesDst,
    fetchArgs,
    worktreeArgs,
  };
}

function formatCmd(cmd, args) {
  return [cmd, ...args.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a))].join(' ');
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printUsage();
    return;
  }

  const cmds = buildCommands(opts, ROOT);
  if (opts.dryRun) {
    console.log(`[worktree-open --dry-run] 대상 경로: ${cmds.worktreeRel}`);
    console.log(formatCmd('git', cmds.fetchArgs));
    console.log(formatCmd('git', cmds.worktreeArgs));
    console.log(
      `link node_modules (${process.platform === 'win32' ? 'junction' : 'symlink'}): ${cmds.nodeModulesSrc} -> ${cmds.nodeModulesDst}`,
    );
    return;
  }

  if (existsSync(cmds.worktreeAbs)) {
    throw new Error(`워크트리 경로가 이미 존재합니다: ${cmds.worktreeRel}`);
  }
  if (!existsSync(cmds.nodeModulesSrc)) {
    throw new Error(`node_modules가 없습니다. 먼저 pnpm install을 실행하세요: ${cmds.nodeModulesSrc}`);
  }

  mkdirSync(join(ROOT, '.worktrees'), { recursive: true });
  execFileSync('git', cmds.fetchArgs, { cwd: ROOT, stdio: 'inherit' });
  execFileSync('git', cmds.worktreeArgs, { cwd: ROOT, stdio: 'inherit' });
  symlinkSync(
    cmds.nodeModulesSrc,
    cmds.nodeModulesDst,
    process.platform === 'win32' ? 'junction' : 'dir',
  );
  console.log(`[worktree-open] 생성 완료: ${cmds.worktreeRel} (${opts.branch})`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (err) {
    console.error(`[worktree-open] 오류: ${err.message}`);
    process.exit(1);
  }
}
