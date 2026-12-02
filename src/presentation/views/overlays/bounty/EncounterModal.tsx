// 조우 창 — 바다 위 스테이지 모달. 흔적 카드의 추적 버튼이 연다.
// 들어가며(목격담 + 조우 버튼) → 결투(멈추지 않고 왕복하는 커서로 존을 맞힌다. 맞히면 네임드 체력이
// 줄고 존이 다른 자리로 옮겨 가며 빨라진다. 놓치거나 벽 도달 후 두 번 왕복하도록 치지 않으면 남은 기회가 준다) →
// 이기면 이름이 드러나고 토벌 버튼이 결과를 서버로 보낸다. 지면 즉시 실패를 보내고 잠시 뒤 결과 화면으로 넘어간다.
// 횟수 규칙(네임드 체력만큼 히트면 성공·3번째 실패 탈락)은 strikeChallenge가 정본이고, 움직임은 결투 모델이 정한다.
// 승부 중과 이긴 뒤 토벌 전에는 닫을 수 없다 — 닫기가 도망이 되면 실패가 흔적을 지우는 규칙이 비고,
// 이긴 뒤 닫으면 결과가 서버에 가지 않는다.
// 시도 판정은 클라 주장(PERFECT 선례) — 서버는 티켓 유효+수주 활성+주장 정합성만 본다.
// 키는 exclusive 스코프로 가져간다 — 아래 필드 낚시로 새지 않는다 (hotkeys 계층).
import { useCallback, useEffect, useRef, useState } from 'react';
import { CHALLENGE_MISS_LIMIT, CHALLENGE_YELLOW } from '../../../../game/rules/balance.js';
import { newChallenge, strikeChallenge } from '../../../../game/rules/challenge.js';
import type { ChallengeRun } from '../../../../game/rules/challenge.js';
import type { EncounterData } from '../../../../features/bounty/model/challenge';
import {
  DUEL_IDLE_WARN_RATIO,
  DUEL_LOSS_HOLD_MS,
  DUEL_START_DELAY_MS,
  DUEL_STRIKE_DEBOUNCE_MS,
  duelCursor,
  duelHit,
  duelIdleLimitU,
  duelIdleProgress,
  duelSweepMs,
  duelZoneCenter,
} from '../../../../features/bounty/model/duel';
import {
  emitNamedClearSound,
  emitNamedEscapeSound,
  emitNamedHitSound,
  emitNamedMissSound,
  emitNamedSpawnSound,
} from '../../../../features/sound/service/soundEvents';
import { HOTKEY_TIER, hasModifier, useKeyScope } from '../../../ui/hotkeys';
import { cx } from '../../../ui/cx';
import Button from '../../../ui/Button';
import FishSprite from '../../../ui/fish/FishSprite';
import Modal from '../../../ui/Modal';
import ModalCard from '../../../ui/ModalCard';
import SlotGauge from '../../../ui/SlotGauge';
import { josa } from '../../../ui/format';

/** 남은 기회 칸 수 — 이만큼 실패하면 놓친다 */
const ESCAPE_SLOTS = CHALLENGE_MISS_LIMIT;
const DUEL_GUIDE_TEXT = '커서가 금색 칸에 들어왔을 때 챔질해 주세요.\n두 번 왕복하는 동안 챔질하지 않으면 기회가 줄어요.';

export interface EncounterResult { hits: number; misses: number; success: boolean }

type Phase = 'intro' | 'run' | 'won' | 'lost';
/** 판정 표시 — 기회는 빗나간 챔질(miss)과 치지 않고 흘려보낸 왕복(idle) 둘 다로 줄어 문구를 나눈다 */
type Flash = 'hit' | 'miss' | 'idle' | null;
type Escape = Exclude<Flash, 'hit' | null>;
const ESCAPE_TEXT: Record<Escape, { flash: string; lost: string }> = {
  miss: { flash: '빗나갔어요. 그림자가 멀어져요.', lost: '놓쳤어요.\n흔적이 사라졌으니 다시 조우해야 해요.' },
  idle: {
    flash: '챔질하지 않았어요',
    lost: '챔질하지 않는 사이 놓쳤어요.\n흔적이 사라졌으니 다시 조우해야 해요.',
  },
};

export default function EncounterModal({ data, onResolve, onClose }: {
  data: EncounterData;
  /** 승부 결과 확정 — 이기면 토벌 버튼이, 지면 승부가 끝나는 즉시 부른다 */
  onResolve: (r: EncounterResult) => void;
  onClose: () => void;
}) {
  const { named, fish, found, sighting, sweepMs, hp, maxHp, speedupScale } = data;
  const [phase, setPhase] = useState<Phase>('intro');
  // 결투 진입 시점의 체력을 스냅샷으로 고정한다 — 종료 정지 구간 중 외부 data.hp 갱신에 따른
  // 체력 게이지 이중 차감과 rAF 루프 재초기화를 막는다.
  const [startHp, setStartHp] = useState<number | null>(null);
  const duelHp = startHp ?? hp;
  const [run, setRun] = useState<ChallengeRun>(newChallenge);
  const [cursor, setCursor] = useState(0);
  const [zoneCenter, setZoneCenter] = useState(() => duelZoneCenter(0));
  const [idleProgress, setIdleProgress] = useState(0);
  const [flash, setFlash] = useState<Flash>(null);
  const [lostBy, setLostBy] = useState<Escape>('miss');
  // 진행량 u(편도 1)를 시간에 따라 적분한다 — 속도가 바뀌어도 커서가 순간이동하지 않는다.
  // ref가 정본이고 state는 표시용이다(렌더가 배치돼도 같은 베이스에 중복 집계되지 않게).
  const uRef = useRef(0);
  const strikeURef = useRef(0);
  const lastTickRef = useRef(0);
  const readyAtRef = useRef(0);
  const lastManualStrikeAtRef = useRef(-Infinity);
  const zoneCenterRef = useRef(duelZoneCenter(0));
  const sweepRef = useRef(sweepMs);
  const runRef = useRef(run);
  const doneRef = useRef(false);
  const lossTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resolveRef = useRef(onResolve);
  // ref 대입은 이펙트에서만 — 렌더 중 ref를 읽거나 쓰지 않는다 (Field 선례)
  useEffect(() => { resolveRef.current = onResolve; });
  useEffect(() => { emitNamedSpawnSound(); }, []);
  useEffect(() => () => {
    if (lossTimerRef.current !== null) clearTimeout(lossTimerRef.current);
  }, []);

  /** 지금 시각까지 진행량을 적분해 커서 위치를 돌려준다 */
  const sample = useCallback((now: number): number => {
    if (now <= lastTickRef.current) return duelCursor(uRef.current);
    uRef.current += (now - lastTickRef.current) / sweepRef.current;
    lastTickRef.current = now;
    return duelCursor(uRef.current);
  }, []);

  const advance = useCallback((hit: boolean, idle = false, pos?: number) => {
    const next = strikeChallenge(runRef.current, hit, duelHp);
    runRef.current = next;
    setRun(next);
    const escape: Escape = idle ? 'idle' : 'miss';
    setFlash(hit ? 'hit' : escape);
    if (!hit) setLostBy(escape);
    sweepRef.current = duelSweepMs(sweepMs, next.hits, speedupScale);
    if (!next.done) {
      strikeURef.current = idle ? Math.floor(uRef.current) : uRef.current;
      setIdleProgress(duelIdleProgress(uRef.current, strikeURef.current));
      if (hit) {
        const nextCenter = duelZoneCenter(next.hits, pos);
        zoneCenterRef.current = nextCenter;
        setZoneCenter(nextCenter);
        emitNamedHitSound(next.hits);
      } else {
        emitNamedMissSound();
      }
      return;
    }
    doneRef.current = true;
    if (idle) setIdleProgress(1);
    if (next.success) {
      setPhase('won');
      emitNamedClearSound();
      return;
    }
    emitNamedEscapeSound();
    // 실패는 확정 버튼 없이 바로 보낸다 — 서버가 도전권을 지우고 흔적이 사라진다
    resolveRef.current({ hits: next.hits, misses: next.misses, success: false });
    if (lossTimerRef.current !== null) clearTimeout(lossTimerRef.current);
    lossTimerRef.current = setTimeout(() => {
      lossTimerRef.current = null;
      setPhase('lost');
    }, DUEL_LOSS_HOLD_MS);
  }, [sweepMs, duelHp, speedupScale]);

  const strike = () => {
    if (phase !== 'run' || runRef.current.done || doneRef.current) return;
    const now = Date.now();
    if (now < readyAtRef.current) return;
    if (now - lastManualStrikeAtRef.current < DUEL_STRIKE_DEBOUNCE_MS) return;
    lastManualStrikeAtRef.current = now;
    const pos = sample(now);
    setCursor(pos);
    advance(duelHit(pos, zoneCenterRef.current), false, pos);
  };
  const strikeRef = useRef(strike);
  useEffect(() => { strikeRef.current = strike; });

  // 결투 중과 이긴 뒤(토벌 전)에는 닫을 수 없다 — 이긴 뒤 닫으면 결과를 보내지 않은 채 사라진다
  const closable = phase === 'intro' || phase === 'lost';
  const closableRef = useRef(closable);
  useEffect(() => { closableRef.current = closable; });
  useKeyScope(e => {
    if (e.code === 'Space') {
      if (e.repeat) { e.preventDefault(); return true; }
      e.preventDefault();
      strikeRef.current();
      return true;
    }
    // 모달 자체의 Esc는 이 exclusive 스코프 아래라 닿지 않는다 — 여기서 같은 출구를 연다
    if (e.key === 'Escape' && !hasModifier(e)) { e.preventDefault(); if (closableRef.current) onClose(); return true; }
  }, { exclusive: true, tier: HOTKEY_TIER.STAGE_MODAL });

  useEffect(() => {
    if (phase !== 'run') return;
    const start = Date.now();
    const moveStart = start + DUEL_START_DELAY_MS;
    readyAtRef.current = moveStart;
    uRef.current = 0;
    strikeURef.current = 0;
    lastTickRef.current = moveStart;
    lastManualStrikeAtRef.current = -Infinity;
    zoneCenterRef.current = duelZoneCenter(0);
    sweepRef.current = duelSweepMs(sweepMs, 0, speedupScale);
    let rafId = 0;
    const tick = () => {
      if (runRef.current.done || doneRef.current) return;
      const now = Date.now();
      if (now >= moveStart) {
        const pos = sample(now);
        setCursor(pos);
        // 벽 도달 후 두 번 왕복하도록 치지 않으면 기회 1칸 차감 — 기다리기만 해서는 이길 수 없다
        if (uRef.current >= duelIdleLimitU(strikeURef.current)) {
          advance(false, true, pos);
          if (runRef.current.done || doneRef.current) return;
        } else {
          setIdleProgress(duelIdleProgress(uRef.current, strikeURef.current));
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [phase, sweepMs, speedupScale, sample, advance]);

  // 명중·빗나감 표시는 잠깐만 보인다 — 마지막 실패 직후 대기 중에는 실패 사유를 유지한다
  useEffect(() => {
    if (!flash || run.done) return;
    const id = setTimeout(() => setFlash(null), 400);
    return () => clearTimeout(id);
  }, [flash, run]);

  const startDuel = () => {
    setStartHp(hp);
    setPhase('run');
  };
  const revealed = found || phase === 'won';
  const remaining = Math.max(0, ESCAPE_SLOTS - run.misses);
  // 단계마다 하나뿐인 주 버튼은 카드 하단 고정 자리에 둔다 — 본문이 넘쳐 스크롤해도 버튼은 화면 안에 남는다
  const confirm = phase === 'intro' ? <Button variant="primary" full onClick={startDuel}>조우</Button>
    : phase === 'run' ? <Button variant="primary" full disabled={run.done} onClick={() => strikeRef.current()}>챔질</Button>
    : phase === 'won' ? (
      <Button variant="primary" full onClick={() => onResolve({ hits: run.hits, misses: run.misses, success: true })}>토벌</Button>
    ) : <Button full onClick={onClose}>돌아가기</Button>;
  return (
    <Modal layer="stage" onClose={onClose} closable={closable}>
      <ModalCard title={phase === 'won' ? '토벌' : '조우'} onClose={closable ? onClose : undefined}
                 centered confirm={confirm}>
        <div data-duel="body" className="flex flex-col items-center gap-2 min-h-[260px]">
          <FishSprite fish={fish} preset="portrait" discovered={revealed} animate={revealed}
                      ariaLabel={revealed ? named.name : '그림자'}
                      className={cx('block mx-auto transition-transform', flash === 'hit' && 'translate-x-1')} />
          {phase === 'intro' && (
            <>
              <span className="text-text-dim italic text-xs">{sighting}</span>
              <span>그림자가 돌아선다.</span>
              {hp < maxHp && <span className="text-text-dim text-xs">지난 결투에서 입힌 상처가 아직 아물지 않았다.</span>}
              <span className="text-text-dim text-xs">조우하면 끝날 때까지 창을 닫을 수 없어요.<br />놓치면 흔적이 사라져요.</span>
            </>
          )}
          {phase === 'run' && (
            <>
              <span className="flex flex-col items-center gap-1">
                <SlotGauge label="체력" total={maxHp} filled={Math.max(0, duelHp - run.hits)} tone="danger" />
                <SlotGauge label="남은 기회" total={ESCAPE_SLOTS} filled={remaining} tone={remaining === 1 ? 'danger' : 'gold'} />
              </span>
              <span className="h-4 text-xs text-danger">
                {remaining === 1 ? '마지막 기회예요.' : ''}
              </span>
              {/* 결투 바 — 커서는 멈추지 않고 왕복한다. 존은 맞힐 때마다 자리를 옮긴다 */}
              <div className="w-full flex flex-col gap-1">
                <div
                  className={cx('relative w-full h-8 bg-surface-2 border cursor-pointer',
                    flash === 'hit' ? 'border-gold' : flash ? 'border-text-dim' : 'border-line')}
                  onClick={() => strikeRef.current()}
                  role="button"
                  aria-label="결투 바"
                >
                  <div
                    data-duel="zone"
                    className="absolute top-0 bottom-0 bg-gold/70"
                    style={{ left: `${(zoneCenter - CHALLENGE_YELLOW / 2) * 100}%`, width: `${CHALLENGE_YELLOW * 100}%` }}
                  />
                  <div
                    data-duel="cursor"
                    className="absolute top-[-3px] bottom-[-3px] w-1 -translate-x-1/2 bg-text"
                    style={{ left: `${cursor * 100}%` }}
                  />
                </div>
                <div className="w-full h-1 bg-surface-2 overflow-hidden" aria-hidden="true">
                  <div
                    data-duel="idle-bar"
                    className={cx('h-full', idleProgress >= DUEL_IDLE_WARN_RATIO ? 'bg-danger' : 'bg-text-dim')}
                    style={{ width: `${idleProgress * 100}%` }}
                  />
                </div>
              </div>
              <span className={cx('min-h-10 flex items-center justify-center whitespace-pre-line text-xs',
                flash && flash !== 'hit' ? 'text-text-dim' : 'text-gold')}>
                {flash === 'hit' ? '명중' : flash ? ESCAPE_TEXT[flash].flash
                  : <span className="text-text-dim">{DUEL_GUIDE_TEXT}</span>}
              </span>
            </>
          )}
          {phase === 'won' && (
            <>
              <b className="pf-accent text-gold text-lg">{named.name}</b>
              <span>{josa(named.name, '이/가')} 수면 위로 떠올랐다.</span>
              <span className="text-text-dim text-xs">토벌을 눌러야 결과가 남아요.</span>
            </>
          )}
          {phase === 'lost' && (
            <>
              <span className="whitespace-pre-line">{ESCAPE_TEXT[lostBy].lost}</span>
            </>
          )}
        </div>
      </ModalCard>
    </Modal>
  );
}
