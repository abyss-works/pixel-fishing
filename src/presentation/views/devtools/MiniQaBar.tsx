import type { BaseId } from '../../../game/content/places';
import type { SpotId } from '../../../game/content/spots';
import type { GameState } from '../../../game/rules/logic';
import type { DevAccountInfo, DevBlockerPreview } from '../../../features/devtools/model/bridge';
import {
  DEV_BASES,
  DEV_SPOTS,
  currentSpotIdOf,
  spotPowerInfo,
} from '../../../features/devtools/model/catalogs';
import type { useDevTools } from '../../../features/devtools/service/useDevTools';
import {
  armForceEncounter,
  disarmForceEncounter,
  useForceEncounterArmed,
} from '../../../features/bounty/service/forceEncounter';
import {
  setPhaseOverride,
  setTimeOverride,
  usePhaseOverride,
  useTimeOverride,
} from '../../../features/gameplay/service/timeOverride';
import Badge from '../../ui/Badge';
import Button from '../../ui/Button';
import Divider from '../../ui/Divider';
import Frame from '../../ui/Frame';
import IconButton from '../../ui/IconButton';
import PillButton from '../../ui/PillButton';
import PixelIcon from '../../ui/PixelIcon';
import Select from '../../ui/Select';
import ToggleChip from '../../ui/ToggleChip';

export interface MiniQaBarProps {
  game: GameState;
  tools: ReturnType<typeof useDevTools>;
  accountInfo: DevAccountInfo;
  previewBlocker: DevBlockerPreview | null;
  onClearBlockerPreview: () => void;
  onOpenStudio: () => void;
  onMinimizeToIcon: () => void;
}

const REGULAR_SPOTS = DEV_SPOTS.filter(s => !s.isEvent);
const EVENT_SPOTS_LIST = DEV_SPOTS.filter(s => s.isEvent);

function powerBadgeOf(status: 'under' | 'exact' | 'good' | 'perfect'): {
  tone: 'danger' | 'gold' | 'accent';
  label: string;
} {
  if (status === 'under') return { tone: 'danger', label: '미달' };
  if (status === 'exact') return { tone: 'gold', label: '딱렙' };
  return { tone: 'accent', label: '초과' };
}

// 상시 얇은 미니 QA 바 — 고정 배치와 계층 토큰은 상위 DevTools 셸이 소유한다.
export default function MiniQaBar({
  game,
  tools,
  accountInfo,
  previewBlocker,
  onClearBlockerPreview,
  onOpenStudio,
  onMinimizeToIcon,
}: MiniQaBarProps) {
  const phaseOverride = usePhaseOverride();
  const timeOverride = useTimeOverride();
  const forceArmed = useForceEncounterArmed();

  const activeSpotId = currentSpotIdOf(game);
  const power = spotPowerInfo(game, activeSpotId);
  const powerBadge = powerBadgeOf(power.status);
  const locationValue = game.location.kind === 'base'
    ? `base:${game.location.id}`
    : `spot:${activeSpotId}`;

  const handleQuickMove = (raw: string) => {
    if (raw.startsWith('base:')) {
      void tools.teleportBaseAuto(raw.slice(5) as BaseId, true, game);
      return;
    }
    if (raw.startsWith('spot:')) {
      void tools.teleportSpotAuto(raw.slice(5) as SpotId, true, game);
    }
  };

  return (
    <Frame
      role="region"
      aria-label="미니 QA 바"
      className="bg-bg px-2.5 py-1.5 flex flex-wrap items-center gap-1.5 text-xs"
    >
      {/* 계정 상태 */}
      {accountInfo.isGuest ? (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={tools.busy}
          className="border-orange text-orange"
          onClick={() => void tools.promoteTestAccount()}
        >
          <PixelIcon glyph="warn" size={11} />
          게스트 · 정식 승격
        </Button>
      ) : (
        <Badge tone="gold" size="xs" inline>
          <PixelIcon glyph="key" size={10} />
          정식 계정
        </Badge>
      )}

      <Divider vertical />

      {/* 빠른 위치 이동 (배 부족 시 자동 승급) */}
      <Select
        compact="sm"
        aria-label="빠른 위치 이동"
        disabled={tools.busy}
        value={locationValue}
        className="w-40 min-w-0"
        onChange={e => handleQuickMove(e.target.value)}
      >
        <optgroup label={`거점 (${DEV_BASES.length})`}>
          {DEV_BASES.map(b => (
            <option key={b.id} value={`base:${b.id}`}>
              [거점] {b.name} ({b.zoneLabel})
            </option>
          ))}
        </optgroup>
        <optgroup label={`해역 (${REGULAR_SPOTS.length})`}>
          {REGULAR_SPOTS.map(s => (
            <option key={s.id} value={`spot:${s.id}`}>
              [해역] {s.name} (Lv{s.requiredRod})
            </option>
          ))}
        </optgroup>
        {EVENT_SPOTS_LIST.length > 0 && (
          <optgroup label="대회장">
            {EVENT_SPOTS_LIST.map(s => (
              <option key={s.id} value={`spot:${s.id}`}>
                [대회] {s.name}
              </option>
            ))}
          </optgroup>
        )}
      </Select>

      <Divider vertical />

      {/* 현재 해역 파워 표시 및 원클릭 맞춤 */}
      <div className="flex items-center gap-1">
        <span className="text-text-dim whitespace-nowrap">
          파워 <b className="pf-accent text-text">{power.currentPower}/{power.reqPower}</b>
        </span>
        <Badge tone={powerBadge.tone} size="2xs">{powerBadge.label}</Badge>
        <PillButton
          type="button"
          active={power.status === 'under'}
          disabled={tools.busy}
          onClick={() => void tools.applySpotPower(activeSpotId, 'under1', game)}
        >
          미달
        </PillButton>
        <PillButton
          type="button"
          active={power.status === 'exact'}
          disabled={tools.busy}
          onClick={() => void tools.applySpotPower(activeSpotId, 'exact', game)}
        >
          딱렙
        </PillButton>
        <PillButton
          type="button"
          active={power.status === 'good' || power.status === 'perfect'}
          disabled={tools.busy}
          onClick={() => void tools.applySpotPower(activeSpotId, 'perfect', game)}
        >
          초과
        </PillButton>
      </div>

      <Divider vertical />

      {/* 시간 3단 토글 */}
      <div className="flex items-center gap-1" role="group" aria-label="낮밤 고정">
        <PillButton
          type="button"
          active={phaseOverride === null && timeOverride === null}
          aria-pressed={phaseOverride === null && timeOverride === null}
          onClick={() => {
            setPhaseOverride(null);
            setTimeOverride(null);
          }}
        >
          실제
        </PillButton>
        <PillButton
          type="button"
          active={phaseOverride === 'day'}
          aria-pressed={phaseOverride === 'day'}
          onClick={() => setPhaseOverride('day')}
        >
          낮
        </PillButton>
        <PillButton
          type="button"
          active={phaseOverride === 'night'}
          aria-pressed={phaseOverride === 'night'}
          onClick={() => setPhaseOverride('night')}
        >
          밤
        </PillButton>
      </div>

      {/* 조우 강제 토글 */}
      <ToggleChip
        size="sm"
        pressed={forceArmed}
        emphasis={forceArmed}
        aria-label="다음 낚시 네임드 조우 강제"
        onClick={() => (forceArmed ? disarmForceEncounter() : armForceEncounter())}
      >
        조우 강제
      </ToggleChip>

      {/* 마지막 시나리오 반복 */}
      <Button
        type="button"
        size="xs"
        variant={tools.lastScenario ? 'primary' : 'ghost'}
        disabled={tools.busy || !tools.lastScenario}
        aria-label={tools.lastScenario ? `마지막 시나리오 반복: ${tools.lastScenario.label}` : '반복할 시나리오 없음'}
        onClick={() => void tools.repeatLast()}
      >
        <PixelIcon glyph="refresh" size={10} />
        반복
      </Button>

      {/* 차단 창 미리보기 활성 시 해제 버튼 */}
      {previewBlocker && (
        <Button
          type="button"
          size="xs"
          variant="danger"
          onClick={onClearBlockerPreview}
        >
          미리보기 닫기
        </Button>
      )}

      <Divider vertical />

      {/* 스튜디오 열기 & 접기 */}
      <Button
        type="button"
        size="xs"
        variant="accent"
        onClick={onOpenStudio}
      >
        스튜디오 F9
      </Button>
      <IconButton
        type="button"
        glyph="minus"
        size={12}
        tone="dim"
        boxed
        aria-label="미니 바 접기"
        className="p-1 border-line"
        onClick={onMinimizeToIcon}
      />
    </Frame>
  );
}
