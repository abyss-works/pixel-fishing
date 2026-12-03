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
} from '../../../features/gameplay/service/timeOverride';
import Badge from '../../ui/Badge';
import { cx } from '../../ui/cx';
import Divider from '../../ui/Divider';
import Frame from '../../ui/Frame';
import IconButton from '../../ui/IconButton';
import PixelIcon from '../../ui/PixelIcon';
import Select from '../../ui/Select';
import ToggleChip from '../../ui/ToggleChip';
import { DevChipButton } from './DevSection';

export interface MiniQaBarProps {
  game: GameState;
  tools: ReturnType<typeof useDevTools>;
  accountInfo: DevAccountInfo;
  studioOpen: boolean;
  previewBlocker: DevBlockerPreview | null;
  onClearBlockerPreview: () => void;
  onToggleStudio: () => void;
  onMinimizeToIcon: () => void;
}

const REGULAR_SPOTS = DEV_SPOTS.filter(s => !s.isEvent);
const EVENT_SPOTS_LIST = DEV_SPOTS.filter(s => s.isEvent);

// 스테이지 하단 좌측 고정 미니 테스트 바 (고정 배치와 계층 토큰은 상위 DevTools 셸이 소유한다)
export default function MiniQaBar({
  game,
  tools,
  accountInfo,
  studioOpen,
  previewBlocker,
  onClearBlockerPreview,
  onToggleStudio,
  onMinimizeToIcon,
}: MiniQaBarProps) {
  const phaseOverride = usePhaseOverride();
  const forceArmed = useForceEncounterArmed();

  const activeSpotId = currentSpotIdOf(game);
  const power = spotPowerInfo(game, activeSpotId);
  const powerTone = power.status === 'under'
    ? 'text-danger'
    : power.status === 'exact'
      ? 'text-gold'
      : 'text-accent';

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

  const togglePhase = (next: 'day' | 'night') => {
    if (phaseOverride === next) {
      setPhaseOverride(null);
      setTimeOverride(null);
      return;
    }
    setPhaseOverride(next);
  };

  return (
    <Frame
      role="region"
      aria-label="미니 QA 바"
      className="pointer-events-auto border-gold-dark shadow-(--shadow-panel) px-2.5 py-1.5 flex flex-wrap items-center gap-1.5 text-xs mobile:px-2 mobile:py-1 mobile:gap-1"
    >
      {/* QA 식별 및 계정 상태 */}
      <div className="inline-flex items-center gap-1.5 shrink-0">
        <Badge tone="gold" size="xs" pixel>QA</Badge>
        {accountInfo.isGuest ? (
          <>
            <Badge tone="orange" size="xs" inline>
              <PixelIcon glyph="warn" size={10} />
              게스트
            </Badge>
            <DevChipButton
              disabled={tools.busy}
              className="border-orange text-orange hover:border-gold hover:text-gold"
              onClick={() => void tools.promoteTestAccount()}
            >
              1클릭 승격
            </DevChipButton>
          </>
        ) : (
          <Badge tone="accent" size="xs" inline>
            <PixelIcon glyph="key" size={10} />
            정식
          </Badge>
        )}
      </div>

      <Divider vertical className="mobile:hidden" />

      {/* 빠른 위치 이동 (거점 8곳, 해역 17곳, 대회장, 배 자동 승급) */}
      <Select
        compact="sm"
        aria-label="빠른 위치 이동"
        disabled={tools.busy}
        value={locationValue}
        className="w-40 mobile:w-36 min-w-0"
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

      <Divider vertical className="mobile:hidden" />

      {/* 합산 파워 대비 해역 요구 파워 및 원클릭 맞춤 */}
      <div className="inline-flex items-center gap-1 flex-wrap">
        <span
          aria-label={`현재 파워 ${power.currentPower} 요구 파워 ${power.reqPower}`}
          className="inline-flex items-center gap-1 px-2 min-h-[26px] bg-bg border border-line text-2xs whitespace-nowrap"
        >
          <span className="text-text-dim">파워</span>
          <span className={cx('pf-accent font-bold', powerTone)}>{power.currentPower}</span>
          <span className="pf-accent text-text-dim">/ {power.reqPower}</span>
        </span>
        <div className="inline-flex items-center gap-1" role="group" aria-label="해역 파워 맞춤">
          <ToggleChip
            variant="choice"
            size="sm"
            className="min-h-[26px]"
            pressed={power.status === 'under'}
            emphasis={power.status === 'under'}
            disabled={tools.busy}
            onClick={() => void tools.applySpotPower(activeSpotId, 'under1', game)}
          >
            미달
          </ToggleChip>
          <ToggleChip
            variant="choice"
            size="sm"
            className="min-h-[26px]"
            pressed={power.status === 'exact'}
            emphasis={power.status === 'exact'}
            disabled={tools.busy}
            onClick={() => void tools.applySpotPower(activeSpotId, 'exact', game)}
          >
            딱렙
          </ToggleChip>
          <ToggleChip
            variant="choice"
            size="sm"
            className="min-h-[26px]"
            pressed={power.status === 'good' || power.status === 'perfect'}
            emphasis={power.status === 'good' || power.status === 'perfect'}
            disabled={tools.busy}
            onClick={() => void tools.applySpotPower(activeSpotId, 'perfect', game)}
          >
            초과
          </ToggleChip>
        </div>
      </div>

      <Divider vertical className="mobile:hidden" />

      {/* 시간대 및 강제 조우 토글 */}
      <div className="inline-flex items-center gap-1" role="group" aria-label="시간대 및 강제 조우">
        <ToggleChip
          variant="choice"
          size="sm"
          className="min-h-[26px]"
          pressed={phaseOverride === 'day'}
          emphasis={phaseOverride === 'day'}
          onClick={() => togglePhase('day')}
        >
          <PixelIcon glyph="sun" size={11} />
          낮
        </ToggleChip>
        <ToggleChip
          variant="choice"
          size="sm"
          className="min-h-[26px]"
          pressed={phaseOverride === 'night'}
          emphasis={phaseOverride === 'night'}
          onClick={() => togglePhase('night')}
        >
          <PixelIcon glyph="moon" size={11} />
          밤
        </ToggleChip>
        <ToggleChip
          variant="choice"
          size="sm"
          className="min-h-[26px]"
          pressed={forceArmed}
          emphasis={forceArmed}
          aria-label="네임드 조우 강제"
          onClick={() => (forceArmed ? disarmForceEncounter() : armForceEncounter())}
        >
          <PixelIcon glyph="target" size={11} />
          강제 조우
        </ToggleChip>
      </div>

      {/* 우측 실행 및 스튜디오 제어 */}
      <div className="ml-auto inline-flex items-center gap-1.5 shrink-0 mobile:ml-0">
        {previewBlocker && (
          <DevChipButton variant="danger" onClick={onClearBlockerPreview}>
            미리보기 닫기
          </DevChipButton>
        )}
        <DevChipButton
          disabled={tools.busy || !tools.lastScenario}
          aria-label={tools.lastScenario ? `마지막 시나리오 반복: ${tools.lastScenario.label}` : '반복할 시나리오 없음'}
          onClick={() => void tools.repeatLast()}
        >
          <PixelIcon glyph="refresh" size={10} />
          반복
        </DevChipButton>
        <DevChipButton variant="primary" onClick={onToggleStudio}>
          {studioOpen ? '닫기 F9' : '스튜디오 F9'}
        </DevChipButton>
        <IconButton
          type="button"
          glyph="minus"
          size={12}
          tone="dim"
          boxed
          aria-label="미니 바 접기"
          className="min-h-[26px] min-w-[26px] px-1.5 border-line hover:border-accent hover:text-text"
          onClick={onMinimizeToIcon}
        />
      </div>
    </Frame>
  );
}
