import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const BOUNDARY_RULES = [
  {
    name: 'file-uri',
    re: new RegExp(['file', ':///'].join('')),
  },
  {
    name: 'unix-home-path',
    re: new RegExp(['/', 'home/', '[a-zA-Z0-9._-]+/'].join('')),
  },
  {
    name: 'macos-users-path',
    re: new RegExp(['/', 'Users/', '[a-zA-Z0-9._-]+/'].join('')),
  },
  {
    name: 'windows-users-path',
    re: new RegExp(
      ['[A-Za-z]:', '[\\\\/]{1,2}', 'Users', '[\\\\/]{1,2}', '[a-zA-Z0-9._-]+[\\\\/]{1,2}'].join(
        '',
      ),
      'i',
    ),
  },
  {
    name: 'private-key',
    re: new RegExp(['BEGIN ', '[A-Z ]*', 'PRIVATE KEY'].join('')),
  },
  {
    name: 'github-classic-token',
    re: new RegExp(['ghp', '_[A-Za-z0-9]{10,}'].join('')),
  },
  {
    name: 'github-fine-token',
    re: new RegExp(['github_pat', '_[A-Za-z0-9_]{10,}'].join('')),
  },
  {
    name: 'postgres-credentials',
    re: new RegExp(['postgres', '(?:ql)?://[^:@\\s\'"`]+:[^@\\s\'"`]+@'].join('')),
    ignore: (line) =>
      line.includes('${') ||
      /@(?:localhost|127\.0\.0\.1|db\.example\.test|example\.com)\b/.test(line) ||
      line.includes('test-only-password'),
  },
  {
    name: 'internal-tracker-key',
    re: new RegExp(['\\b', 'P', 'F', '-(?:EPIC-)?\\d+\\b'].join('')),
  },
];

const ALLOWED_SUBJECT_PATTERNS = [
  /^(feat|fix|refactor|perf|test|docs|chore|ci|build|revert)(\([a-z0-9-]+\))?!?: .+/,
  /^merge(\([a-z0-9-]+\))?: .+/,
  /^Merge /,
  /^Revert "/,
  /^v\d+\.\d+\.\d+$/,
];

const ZERO_SHA = '0000000000000000000000000000000000000000';

/**
 * Validates a single-line commit subject against repository commit conventions.
 */
export function checkCommitSubject(subject) {
  const cleaned = String(subject ?? '').replace(/\r$/, '');
  if (cleaned.trim().length === 0) {
    return {
      ok: false,
      reason: 'Commit subject must not be empty.',
    };
  }
  const matchesAllowed = ALLOWED_SUBJECT_PATTERNS.some((pattern) => {
    if (!pattern.test(cleaned)) return false;
    // Reject conventional/merge subjects with trailing whitespace-only summary like "feat(ui): " or "merge(away): "
    if (pattern === ALLOWED_SUBJECT_PATTERNS[0] || pattern === ALLOWED_SUBJECT_PATTERNS[1]) {
      const colonIdx = cleaned.indexOf(': ');
      return colonIdx !== -1 && cleaned.slice(colonIdx + 2).trim().length > 0;
    }
    return true;
  });

  if (!matchesAllowed) {
    return {
      ok: false,
      reason:
        'Commit subject must match `<type>(<scope>): <summary>` (or `merge[(<scope>)]: ...`, `Merge ...`, `Revert "..."`, `vX.Y.Z`).',
    };
  }
  return { ok: true };
}

/**
 * Scans an array of text lines against all public-boundary rules.
 */
export function scanLines(lines, locationPrefix) {
  const violations = [];
  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = String(lines[idx] ?? '').replace(/\r$/, '');
    for (const rule of BOUNDARY_RULES) {
      if (rule.re.test(line) && !(rule.ignore && rule.ignore(line))) {
        violations.push({
          location: `${locationPrefix} line ${idx + 1}`,
          rule: rule.name,
        });
      }
    }
  }
  return violations;
}

/**
 * Scans added lines in a unified git diff against all public-boundary rules.
 */
export function scanDiff(diffText) {
  const violations = [];
  let currentFile = '<unknown>';
  const lines = String(diffText ?? '').split('\n');

  for (const rawLine of lines) {
    const line = rawLine.replace(/\r$/, '');
    if (line.startsWith('+++ b/')) {
      currentFile = line.slice(6);
      continue;
    }
    if (!line.startsWith('+') || line.startsWith('+++ ')) {
      continue;
    }
    const body = line.slice(1);
    for (const rule of BOUNDARY_RULES) {
      if (rule.re.test(body) && !(rule.ignore && rule.ignore(body))) {
        violations.push({
          location: currentFile,
          rule: rule.name,
        });
      }
    }
  }

  return violations;
}

/**
 * Validates a full commit message (subject format + public-boundary rules).
 * When `stripComments` is true (used only for the local `--commit-msg` hook),
 * git editor comment lines and diff content below scissor markers are ignored.
 * When `skipSubjectCheck` is true (used for 2+ parent merge commits in ranges),
 * subject format validation is skipped while boundary scanning still runs on all lines.
 */
export function checkCommitMessage(rawMessage, optionsOrLabel = {}) {
  const options =
    typeof optionsOrLabel === 'string' ? { label: optionsOrLabel } : (optionsOrLabel ?? {});
  const {
    label = 'commit message',
    stripComments = false,
    skipSubjectCheck = false,
  } = options;

  const rawLines = String(rawMessage ?? '').split('\n');
  const activeLines = [];
  for (const rawLine of rawLines) {
    const line = rawLine.replace(/\r$/, '');
    if (stripComments) {
      if (/^# -+ >8 -+$/.test(line)) {
        break;
      }
      if (line.startsWith('#')) {
        continue;
      }
    }
    activeLines.push(line);
  }

  const violations = [];
  if (!skipSubjectCheck) {
    const firstNonEmpty = activeLines.find((line) => line.trim().length > 0) ?? '';
    const subjectResult = checkCommitSubject(firstNonEmpty);
    if (!subjectResult.ok) {
      violations.push({
        location: `${label} subject`,
        rule: 'commit-subject',
        detail: subjectResult.reason,
      });
    }
  }

  violations.push(...scanLines(activeLines, label));

  return {
    ok: violations.length === 0,
    violations,
  };
}

function runGit(args) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 50 * 1024 * 1024,
  });
}

function commitExists(ref) {
  try {
    execFileSync('git', ['rev-parse', '--verify', `${ref}^{commit}`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

export function resolveRangeFromEnv(env) {
  const eventName = env.EVENT_NAME ?? '';
  if (eventName === 'pull_request') {
    const base = env.PR_BASE_SHA ?? '';
    const head = env.PR_HEAD_SHA ?? '';
    if (!base || !head) {
      throw new Error('governance: pull_request requires PR_BASE_SHA and PR_HEAD_SHA.');
    }
    return {
      logRange: `${base}..${head}`,
      diffRange: `${base}...${head}`,
    };
  }

  const head = env.GITHUB_SHA || env.PUSH_SHA || '';
  if (head) {
    const before = env.BEFORE_SHA || env.PUSH_BEFORE || '';
    if (!before || before === ZERO_SHA) {
      return {
        logRange: `${head}~1..${head}`,
        diffRange: `${head}~1..${head}`,
      };
    }
    return {
      logRange: `${before}..${head}`,
      diffRange: `${before}..${head}`,
    };
  }

  return null;
}

function checkRange(logRange, diffRange) {
  const violations = [];
  const rawLog = runGit(['log', '--format=%H%x1f%P%x1f%B%x1e', logRange]);
  const records = rawLog.split('\x1e').filter((entry) => entry.trim().length > 0);

  for (const record of records) {
    const firstSep = record.indexOf('\x1f');
    const secondSep = firstSep === -1 ? -1 : record.indexOf('\x1f', firstSep + 1);
    const hash = firstSep === -1 ? '<unknown>' : record.slice(0, firstSep).trim().slice(0, 8);
    const parentsRaw =
      firstSep === -1 || secondSep === -1 ? '' : record.slice(firstSep + 1, secondSep).trim();
    const parentCount = parentsRaw ? parentsRaw.split(/\s+/).filter(Boolean).length : 0;
    const body = secondSep === -1 ? record : record.slice(secondSep + 1);
    const msgResult = checkCommitMessage(body, {
      label: `commit ${hash}`,
      stripComments: false,
      skipSubjectCheck: parentCount >= 2,
    });
    violations.push(...msgResult.violations);
  }

  const diffText = runGit(['diff', diffRange]);
  violations.push(...scanDiff(diffText));

  return violations;
}

function formatViolation(v) {
  return v.detail ? `${v.location}: ${v.rule} (${v.detail})` : `${v.location}: matched ${v.rule}`;
}

function main() {
  const argv = process.argv.slice(2);
  let violations = [];

  if (argv.includes('--staged')) {
    const diffText = runGit(['diff', '--cached']);
    violations = scanDiff(diffText);
  } else if (argv.includes('--commit-msg')) {
    const idx = argv.indexOf('--commit-msg');
    const msgPath = argv[idx + 1];
    if (!msgPath) {
      console.error('governance: --commit-msg requires a file path.');
      process.exit(1);
    }
    const rawMessage = readFileSync(msgPath, 'utf8');
    violations = checkCommitMessage(rawMessage, {
      label: 'commit message',
      stripComments: true,
    }).violations;
  } else if (argv.includes('--range')) {
    const idx = argv.indexOf('--range');
    const base = argv[idx + 1];
    const head = argv[idx + 2];
    if (!base || !head) {
      console.error('governance: --range requires <base> and <head>.');
      process.exit(1);
    }
    violations = checkRange(`${base}..${head}`, `${base}...${head}`);
  } else {
    const envRange = resolveRangeFromEnv(process.env);
    if (envRange) {
      violations = checkRange(envRange.logRange, envRange.diffRange);
    } else {
      // Local default (`pnpm run check:governance`): inspect staged changes plus commits ahead of origin/dev if present.
      const stagedDiff = runGit(['diff', '--cached']);
      violations.push(...scanDiff(stagedDiff));
      if (commitExists('origin/dev')) {
        violations.push(...checkRange('origin/dev..HEAD', 'origin/dev...HEAD'));
      }
    }
  }

  if (violations.length > 0) {
    console.error('Public boundary / commit governance violations detected:');
    for (const v of violations) {
      console.error(`- ${formatViolation(v)}`);
    }
    process.exit(1);
  }

  console.log('Governance check passed.');
}

const isMainEntry =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMainEntry) {
  main();
}
