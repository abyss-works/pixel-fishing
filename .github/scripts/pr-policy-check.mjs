import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const INTERNAL_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);

function normalizePath(filePath) {
  return String(filePath).replaceAll('\\', '/').replace(/^\.\//, '');
}

function escapeRegexChar(ch) {
  return ch.replace(/[.+^$()[\]{}|\\]/g, '\\$&');
}

/**
 * Matches a repository-relative POSIX path against a glob pattern supporting
 * `**`, `*`, and `?`.
 */
export function matchGlob(filePath, pattern) {
  const normalizedPath = normalizePath(filePath);
  const normalizedPattern = normalizePath(pattern);

  let regex = '^';
  let i = 0;
  while (i < normalizedPattern.length) {
    if (normalizedPattern.startsWith('/**/', i)) {
      regex += '/(?:.+/)?';
      i += 4;
      continue;
    }
    if (normalizedPattern.startsWith('**/', i)) {
      regex += '(?:.+/)?';
      i += 3;
      continue;
    }
    if (normalizedPattern.startsWith('/**', i) && i + 3 === normalizedPattern.length) {
      regex += '/.*';
      i += 3;
      continue;
    }
    if (normalizedPattern.startsWith('**', i)) {
      regex += '.*';
      i += 2;
      continue;
    }
    const ch = normalizedPattern[i];
    if (ch === '*') {
      regex += '[^/]*';
    } else if (ch === '?') {
      regex += '[^/]';
    } else {
      regex += escapeRegexChar(ch);
    }
    i += 1;
  }
  regex += '$';

  return new RegExp(regex, 's').test(normalizedPath);
}

/**
 * Classifies a repository-relative path into 'red' | 'yellow' | 'green'.
 * Red globs and guard test files always take highest precedence.
 * Green globs take precedence over broader yellow globs (e.g. specific display/sound
 * subdirectories inside features) while unknown paths fail-safe to 'yellow'.
 */
export function classifyPath(filePath, policy) {
  const normalized = normalizePath(filePath);
  const guardTests = policy.guardTestFiles ?? [];
  if (guardTests.some((g) => normalizePath(g) === normalized)) {
    return 'red';
  }
  if ((policy.redGlobs ?? []).some((pattern) => matchGlob(normalized, pattern))) {
    return 'red';
  }
  const uiGuardTests = policy.uiGuardTestFiles ?? [];
  if (uiGuardTests.some((g) => normalizePath(g) === normalized)) {
    return 'green';
  }
  if ((policy.greenGlobs ?? []).some((pattern) => matchGlob(normalized, pattern))) {
    return 'green';
  }
  if ((policy.yellowGlobs ?? []).some((pattern) => matchGlob(normalized, pattern))) {
    return 'yellow';
  }
  return 'yellow';
}

function canEditGeneratedFiles(input, isExternal, touchedPathSet) {
  const headRef = input.headRef ?? '';
  if (!isExternal && headRef === 'main' && input.baseRef === 'dev') {
    return true;
  }
  if (!isExternal && touchedPathSet.has('package.json') && touchedPathSet.has('src/version.ts')) {
    return true;
  }
  return (
    headRef === 'dev' ||
    headRef.startsWith('chore/release-') ||
    headRef.startsWith('release/') ||
    headRef.startsWith('hotfix/')
  );
}

function stripHtmlComments(text) {
  return String(text ?? '').replace(/<!--[\s\S]*?-->/g, '');
}

function parseH2Sections(markdown) {
  const sections = [];
  const lines = stripHtmlComments(markdown).split('\n');
  let inFence = false;
  let current = null;

  for (const rawLine of lines) {
    const line = rawLine.replace(/\r$/, '');
    if (/^\s*(?:```|~~~)/.test(line)) {
      inFence = !inFence;
      if (current) current.lines.push(line);
      continue;
    }
    if (!inFence) {
      const headingMatch = line.match(/^##\s+(.+?)\s*$/);
      if (headingMatch) {
        current = { heading: headingMatch[1].trim(), lines: [] };
        sections.push(current);
        continue;
      }
    }
    if (current) {
      current.lines.push(line);
    }
  }

  return sections.map((s) => ({
    heading: s.heading,
    body: s.lines.join('\n').trim(),
  }));
}

function findSection(sections, matcher) {
  return sections.find((s) => matcher(s.heading.toLowerCase()));
}

/**
 * Validates required PR body sections and checkboxes.
 * Exempts PRs targeting `main`, internal `main -> dev` sync PRs, and bot authors.
 */
export function checkPrBody(prBody, ctx = {}) {
  const author = String(ctx.author ?? '');
  const isBot = author === 'github-actions' || author.endsWith('[bot]');
  const isMainTarget = ctx.baseRef === 'main';
  const isInternalMainToDevSync =
    !ctx.isExternal && ctx.headRef === 'main' && ctx.baseRef === 'dev';

  if (isMainTarget || isInternalMainToDevSync || isBot) {
    return { ok: true, skipped: true, errors: [] };
  }

  const errors = [];
  const sections = parseH2Sections(prBody);

  const summarySection = findSection(
    sections,
    (h) => h.includes('변경 요약') || h.includes('summary'),
  );
  if (!summarySection || summarySection.body.length === 0) {
    errors.push(
      "PR description must include a non-empty '## 변경 요약 / Summary' section.",
    );
  }

  const verificationSection = findSection(
    sections,
    (h) => h.includes('검증') || h.includes('verification'),
  );
  if (!verificationSection || verificationSection.body.length === 0) {
    errors.push(
      "PR description must include a non-empty '## 검증 실행 결과 / Local Verification' section.",
    );
  }

  const aiSection = findSection(
    sections,
    (h) =>
      h.includes('ai 도구 사용 고지') ||
      h.includes('ai 고지') ||
      h.includes('ai assistance disclosure') ||
      h.includes('ai disclosure'),
  );
  if (!aiSection || !/^\s*[-*]\s*\[[xX]\]/m.test(aiSection.body)) {
    errors.push(
      "PR description must include '## AI 도구 사용 고지 / AI Assistance Disclosure' with at least one checked `[x]` item.",
    );
  }

  const boundarySection = findSection(
    sections,
    (h) => h.includes('공개 경계') || h.includes('public boundary'),
  );
  const hasCheckedBoundary =
    boundarySection !== undefined && /^\s*[-*]\s*\[[xX]\]/m.test(boundarySection.body);
  const hasUncheckedBoundary =
    boundarySection !== undefined && /^\s*[-*]\s*\[\s\]/m.test(boundarySection.body);
  if (!boundarySection || !hasCheckedBoundary || hasUncheckedBoundary) {
    errors.push(
      "PR description must include '## 공개 경계 점검 / Public Boundary Check' with at least one checked `[x]` item and zero unchecked `[ ]` items.",
    );
  }

  return {
    ok: errors.length === 0,
    skipped: false,
    errors,
  };
}

/**
 * Evaluates pull request metadata and diff stats against declarative PR policy.
 */
export function evaluatePrPolicy(input, policy) {
  const errors = [];
  const warnings = [];
  const labels = new Set(input.labels ?? []);
  const guardTestSet = new Set((policy.guardTestFiles ?? []).map(normalizePath));
  const uiGuardTestSet = new Set((policy.uiGuardTestFiles ?? []).map(normalizePath));
  const generatedSet = new Set((policy.generatedFiles ?? []).map(normalizePath));

  const fileStatuses = (input.fileStatuses ?? []).map((entry) => ({
    status: String(entry.status ?? ''),
    path: normalizePath(entry.path),
    previousPath: entry.previousPath ? normalizePath(entry.previousPath) : undefined,
  }));

  const rawChangedFiles =
    input.changedFiles !== undefined
      ? input.changedFiles.map(normalizePath)
      : fileStatuses.map((entry) => entry.path);

  const uniqueChangedFiles = [...new Set(rawChangedFiles)];
  const touchedPathSet = new Set(uniqueChangedFiles);
  for (const entry of fileStatuses) {
    if (entry.path) touchedPathSet.add(entry.path);
    if (entry.previousPath) touchedPathSet.add(entry.previousPath);
  }
  const touchedPaths = [...touchedPathSet];

  const isExternal =
    input.isFork === true || !INTERNAL_ASSOCIATIONS.has(input.authorAssociation ?? '');

  const redFiles = [];
  const yellowFiles = [];
  const greenFiles = [];
  const guardFiles = [];
  const uiGuardFiles = [];

  for (const filePath of touchedPaths) {
    const zone = classifyPath(filePath, policy);
    const isGuard = guardTestSet.has(filePath);
    if (isGuard) guardFiles.push(filePath);
    if (uiGuardTestSet.has(filePath)) uiGuardFiles.push(filePath);
    if (zone === 'red') redFiles.push(filePath);
    else if (zone === 'yellow') yellowFiles.push(filePath);
    else greenFiles.push(filePath);
  }

  const isAllowlistedExternal =
    isExternal && (policy.allowedExternalAuthors ?? []).includes(input.author);

  if (isExternal && !isAllowlistedExternal) {
    errors.push(
      'External pull requests are limited to pre-approved contributors. Please contact the maintainer before submitting a PR.',
    );
  }

  if (isExternal && input.baseRef !== 'dev') {
    errors.push("External pull requests must target the 'dev' branch.");
  }

  if (
    !isExternal &&
    input.baseRef === 'main' &&
    !(input.headRef === 'dev' || (input.headRef ?? '').startsWith('hotfix/'))
  ) {
    errors.push("Pull requests to 'main' must originate from 'dev' or a 'hotfix/*' branch.");
  }

  if (isExternal && isAllowlistedExternal) {
    if (redFiles.length > 0 || guardFiles.length > 0 || uiGuardFiles.length > 0) {
      const restricted = [...new Set([...redFiles, ...guardFiles, ...uiGuardFiles])];
      errors.push(
        `External pull requests cannot modify Red-zone or guard test files: ${restricted.join(', ')}`,
      );
    }

    if (yellowFiles.length > 0 && !labels.has('allow-yellow')) {
      errors.push(
        `External pull requests touching Yellow-zone files require the maintainer 'allow-yellow' label: ${yellowFiles.join(', ')}`,
      );
    }

    const totalChangedLines = Number(input.totalChangedLines ?? 0);
    const exceedsFiles = uniqueChangedFiles.length > policy.maxExternalFiles;
    const exceedsLines = totalChangedLines > policy.maxExternalChangedLines;
    if ((exceedsFiles || exceedsLines) && !labels.has('allow-large-pr')) {
      errors.push(
        `External pull request exceeds size limits (${uniqueChangedFiles.length}/${policy.maxExternalFiles} files, ${totalChangedLines}/${policy.maxExternalChangedLines} lines). Request the maintainer 'allow-large-pr' label.`,
      );
    }
  }

  if (!isExternal && (redFiles.length > 0 || guardFiles.length > 0)) {
    const flagged = [...new Set([...redFiles, ...guardFiles])];
    warnings.push(
      `[RISK:RED] Internal PR modifies restricted Red-zone or guard test files (${flagged.length}): ${flagged.join(', ')}`,
    );
  }

  const existingMainMigrations = new Set(
    [...(input.existingMainMigrations ?? [])].map(normalizePath),
  );
  for (const entry of fileStatuses) {
    const code = entry.status.charAt(0).toUpperCase();
    if (code === 'R') {
      if (entry.previousPath && existingMainMigrations.has(entry.previousPath)) {
        errors.push(
          `Historical migration file cannot be renamed: ${entry.previousPath} -> ${entry.path} (status: ${entry.status}). Add a new numbered migration instead.`,
        );
      } else if (existingMainMigrations.has(entry.path)) {
        errors.push(
          `Historical migration file cannot be overwritten: ${entry.path} (status: ${entry.status}). Add a new numbered migration instead.`,
        );
      }
    } else if (code !== 'A' && existingMainMigrations.has(entry.path)) {
      errors.push(
        `Historical migration file cannot be modified or deleted: ${entry.path} (status: ${entry.status}). Add a new numbered migration instead.`,
      );
    }
  }

  const touchedGenerated = touchedPaths.filter((p) => generatedSet.has(p));
  if (touchedGenerated.length > 0 && !canEditGeneratedFiles(input, isExternal, touchedPathSet)) {
    errors.push(
      `Generated file(s) cannot be edited on branch '${input.headRef}': ${touchedGenerated.join(', ')}. Use a release, hotfix, or version-bump PR.`,
    );
  }

  if (input.prBody !== undefined) {
    const bodyResult = checkPrBody(input.prBody, {
      baseRef: input.baseRef,
      headRef: input.headRef,
      isExternal,
      author: input.author,
    });
    errors.push(...bodyResult.errors);
  }

  return {
    ok: errors.length === 0,
    isExternal,
    errors,
    warnings,
    zones: {
      red: redFiles,
      yellow: yellowFiles,
      green: greenFiles,
      guard: guardFiles,
    },
    fileCount: uniqueChangedFiles.length,
    totalChangedLines: Number(input.totalChangedLines ?? 0),
  };
}

/**
 * Parses `git diff --name-status -z` output into structured entries.
 */
export function parseNameStatusZ(raw) {
  if (!raw) return [];
  const tokens = raw.split('\0').filter((t) => t.length > 0);
  const entries = [];
  let i = 0;
  while (i < tokens.length) {
    const status = tokens[i];
    const code = status.charAt(0).toUpperCase();
    if ((code === 'R' || code === 'C') && i + 2 < tokens.length) {
      entries.push({
        status,
        previousPath: normalizePath(tokens[i + 1]),
        path: normalizePath(tokens[i + 2]),
      });
      i += 3;
    } else if (i + 1 < tokens.length) {
      entries.push({
        status,
        path: normalizePath(tokens[i + 1]),
      });
      i += 2;
    } else {
      break;
    }
  }
  return entries;
}

/**
 * Sums added and deleted lines from `git diff --numstat` output.
 */
export function parseNumstatTotal(raw) {
  if (!raw) return 0;
  let total = 0;
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    const [addedStr, deletedStr] = line.split('\t');
    const added = addedStr === '-' ? 0 : Number.parseInt(addedStr, 10);
    const deleted = deletedStr === '-' ? 0 : Number.parseInt(deletedStr, 10);
    if (!Number.isNaN(added)) total += added;
    if (!Number.isNaN(deleted)) total += deleted;
  }
  return total;
}

function escapeMarkdownLine(value) {
  return String(value ?? '').replace(/[\r\n]+/g, ' ');
}

function formatMarkdownCode(value) {
  const sanitized = escapeMarkdownLine(value).replaceAll('|', '\\|');
  const runs = sanitized.match(/`+/g);
  const maxRun = runs ? Math.max(...runs.map((r) => r.length)) : 0;
  const fence = '`'.repeat(maxRun + 1);
  const needsPadding = sanitized.startsWith('`') || sanitized.endsWith('`');
  return needsPadding ? `${fence} ${sanitized} ${fence}` : `${fence}${sanitized}${fence}`;
}

export function formatStepSummary(input, result) {
  const lines = [
    '## PR Policy Check',
    '',
    `- **Author**: ${formatMarkdownCode(input.author)} (${result.isExternal ? 'external' : 'internal'}, ${formatMarkdownCode(input.authorAssociation)})`,
    `- **Branch**: ${formatMarkdownCode(input.headRef)} -> ${formatMarkdownCode(input.baseRef)}`,
    `- **Diff**: ${result.fileCount} files, ${result.totalChangedLines} changed lines`,
    `- **Status**: ${result.ok ? 'PASS' : 'FAIL'}`,
    '',
  ];

  if (!result.isExternal && (result.zones.red.length > 0 || result.zones.guard.length > 0)) {
    const flagged = [...new Set([...result.zones.red, ...result.zones.guard])];
    const guardSet = new Set(result.zones.guard);
    lines.push('### [RISK:RED] Restricted Files Modified', '');
    lines.push('| File | Classification |');
    lines.push('| --- | --- |');
    for (const filePath of flagged) {
      const kind = guardSet.has(filePath) ? 'Guard Test (Red)' : 'Red Zone';
      lines.push(`| ${formatMarkdownCode(filePath)} | ${kind} |`);
    }
    lines.push('');
  }

  if (result.warnings.length > 0) {
    lines.push('### Warnings', '');
    for (const warning of result.warnings) {
      lines.push(`- ${escapeMarkdownLine(warning)}`);
    }
    lines.push('');
  }

  if (result.errors.length > 0) {
    lines.push('### Policy Violations', '');
    for (const error of result.errors) {
      lines.push(`- ${escapeMarkdownLine(error)}`);
    }
    lines.push('');
  }

  return `${lines.join('\n')}\n`;
}

function runGit(args) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  });
}

function resolvePolicyPath(argv, env) {
  const idx = argv.indexOf('--policy');
  if (idx !== -1 && argv[idx + 1]) {
    return resolve(argv[idx + 1]);
  }
  if (env.POLICY_PATH) {
    return resolve(env.POLICY_PATH);
  }
  return new URL('../pr-policy.json', import.meta.url);
}

function main() {
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (!eventPath) {
    console.error('PR policy check failed: GITHUB_EVENT_PATH is not set.');
    process.exit(1);
  }

  const event = JSON.parse(readFileSync(eventPath, 'utf8'));
  const pr = event.pull_request;
  if (!pr) {
    console.error('PR policy check failed: pull_request payload is missing.');
    process.exit(1);
  }

  const policyPath = resolvePolicyPath(process.argv.slice(2), process.env);
  const policy = JSON.parse(readFileSync(policyPath, 'utf8'));

  const baseSha = pr.base?.sha ?? '';
  const headSha = pr.head?.sha ?? '';
  if (!baseSha || !headSha) {
    console.error('PR policy check failed: base or head commit SHA is missing.');
    process.exit(1);
  }

  runGit(['rev-parse', '--verify', `${baseSha}^{commit}`]);
  runGit(['rev-parse', '--verify', `${headSha}^{commit}`]);
  runGit(['rev-parse', '--verify', 'origin/main^{commit}']);

  const nameStatusRaw = runGit(['diff', '--name-status', '-z', `${baseSha}...${headSha}`]);
  const numstatRaw = runGit(['diff', '--numstat', `${baseSha}...${headSha}`]);
  const mainMigrationsRaw = runGit([
    'ls-tree',
    '-r',
    '--name-only',
    'origin/main',
    '--',
    'supabase/migrations',
  ]);

  const fileStatuses = parseNameStatusZ(nameStatusRaw);
  const totalChangedLines = parseNumstatTotal(numstatRaw);
  const existingMainMigrations = mainMigrationsRaw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.endsWith('.sql'));

  const isFork =
    pr.head?.repo == null ||
    pr.head.repo.full_name !== pr.base?.repo?.full_name ||
    Boolean(pr.head.repo.fork);

  const prBody = process.env.PR_BODY !== undefined ? process.env.PR_BODY : (pr.body ?? '');

  const input = {
    author: pr.user?.login ?? '',
    authorAssociation: pr.author_association ?? 'NONE',
    isFork,
    baseRef: pr.base?.ref ?? '',
    headRef: pr.head?.ref ?? '',
    labels: (pr.labels ?? []).map((label) => (typeof label === 'string' ? label : label.name)),
    fileStatuses,
    totalChangedLines,
    existingMainMigrations,
    prBody,
  };

  const result = evaluatePrPolicy(input, policy);
  const summary = formatStepSummary(input, result);

  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary, 'utf8');
  }

  console.log(summary);

  if (!result.ok) {
    for (const err of result.errors) {
      console.error(`ERROR: ${err}`);
    }
    process.exit(1);
  }
}

const isMainEntry =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMainEntry) {
  main();
}
