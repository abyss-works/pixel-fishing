import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

function defaultRunGit(args, cwd) {
  execFileSync('git', args, {
    cwd,
    stdio: 'ignore',
  });
}

/**
 * Configures local Git hooks and commit template when running inside a Git checkout.
 * Silently no-ops (exit code 0) in non-Git environments such as Docker builds or tarballs.
 */
export function setupHooks(options = {}) {
  const cwd = resolve(options.cwd ?? process.cwd());
  const runGit = options.runGit ?? defaultRunGit;

  const hasGit = existsSync(join(cwd, '.git'));
  const hasHooksDir = existsSync(join(cwd, '.githooks'));
  if (!hasGit || !hasHooksDir) {
    return { configured: false, reason: 'missing-git-or-hooks' };
  }

  try {
    runGit(['config', 'core.hooksPath', '.githooks'], cwd);
    if (existsSync(join(cwd, '.gitmessage'))) {
      runGit(['config', 'commit.template', '.gitmessage'], cwd);
    }
    return { configured: true };
  } catch {
    return { configured: false, reason: 'git-unavailable' };
  }
}

const isMainEntry =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMainEntry) {
  setupHooks();
  process.exit(0);
}
