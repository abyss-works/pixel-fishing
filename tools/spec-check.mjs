#!/usr/bin/env node
// 명세 갱신 뒤의 확인을 한 번에 한다. 바뀐 옛 값이 저장소에 남았는지 찾고, 명세 린트를 돌린다.
// 실행: 저장소 루트에서
//   node tools/spec-check.mjs [--] <옛 값>...
// 옛 값은 고정 문자열로 찾는다(정규식 아님). 옛 값이 없으면 명세 린트만 돌린다.
// 검색 범위는 저장소의 추적 파일과 무시되지 않은 새 파일이다. 바이너리 파일은 건너뛴다.
// 고치지 않는 자리(`CHANGELOG.md`와 패치노트 생성물)의 검색 결과는 따로 묶어 보여 준다.
// 종료 코드: 0 명세 린트 통과, 1 명세 린트 실패나 검색 실패, 2 사용법 오류.
// 옛 값이 남았는지는 같은 문자열이 다른 뜻으로 쓰였을 수 있어 종료 코드로 판정하지 않는다. 출력의 검토 대상 줄을 읽고 판단한다.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const MAX_LINE = 200;

/** 고치지 않는 자리. 릴리즈 이력 문서와 패치노트 생성물은 과거 값을 사실로 보존한다 */
const FROZEN = [/^CHANGELOG\.md$/, /^src\/game\/content\/patchnotes\.ts$/];

function usage(message) {
  if (message) console.error(message);
  console.error('사용법: node tools/spec-check.mjs [--] <옛 값>...');
  process.exit(2);
}

function parseArgs(argv) {
  const values = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { values.push(...argv.slice(i + 1)); break; }
    if (a.startsWith('--')) usage(`모르는 옵션: ${a}`);
    else values.push(a);
  }
  if (values.some(v => v.trim() === '')) usage('빈 문자열은 옛 값으로 받지 않습니다.');
  return { values };
}

/** 저장소에서 옛 값을 고정 문자열로 찾아 `경로:줄:내용` 목록을 돌려준다. 일치가 없으면 빈 목록이다 */
function grep(repo, values) {
  const args = ['-c', 'core.quotepath=off', '-C', repo, 'grep', '-n', '-I', '-F', '--untracked',
    ...values.flatMap(v => ['-e', v])];
  try {
    return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
      .split(/\r?\n/).filter(Boolean);
  } catch (err) {
    // git grep은 일치가 없으면 종료 코드 1로 끝난다
    if (err.status === 1 && !err.stderr?.toString().trim()) return [];
    throw new Error(`${repo} 검색 실패: ${err.stderr?.toString().trim() || err.message}`);
  }
}

function clip(line) {
  const text = line.replace(/\r$/, '');
  return text.length > MAX_LINE ? `${text.slice(0, MAX_LINE)}…` : text;
}

function report(lines) {
  const review = [];
  const kept = [];
  for (const line of lines) (FROZEN.some(re => re.test(line.split(':', 1)[0])) ? kept : review).push(line);
  console.log(`[저장소] 검토 대상 ${review.length}줄`);
  for (const l of review) console.log(`  ${clip(l)}`);
  console.log(`[저장소] 고치지 않는 자리 ${kept.length}줄`);
  for (const l of kept) console.log(`  ${clip(l)}`);
  return { review: review.length, kept: kept.length };
}

function runSpecLint() {
  try {
    const out = execFileSync(process.execPath, [join(ROOT, 'tools', 'spec-lint.mjs')], { cwd: ROOT, encoding: 'utf8' });
    return { ok: true, out };
  } catch (err) {
    if (typeof err.status !== 'number') throw err;
    return { ok: false, out: `${err.stdout ?? ''}${err.stderr ?? ''}` };
  }
}

const { values } = parseArgs(process.argv.slice(2));
let failed = false;
const total = { review: 0, kept: 0 };

if (values.length) {
  console.log(`옛 값 검색: ${values.map(v => JSON.stringify(v)).join(', ')}`);
  try {
    const r = report(grep(ROOT, values));
    total.review += r.review;
    total.kept += r.kept;
  } catch (err) {
    console.log(err.message);
    failed = true;
  }
} else {
  console.log('옛 값 없음: 명세 린트만 실행합니다.');
}

console.log('명세 린트:');
const lint = runSpecLint();
process.stdout.write(lint.out.split(/\r?\n/).filter(Boolean).map(l => `  ${l}\n`).join(''));
if (!lint.ok) failed = true;

console.log(`요약: 옛 값 검토 대상 ${total.review}줄, 고치지 않는 자리 ${total.kept}줄, 명세 린트 ${lint.ok ? '통과' : '실패'}`);
process.exit(failed ? 1 : 0);
