import { useState } from 'react';
import type { GameState } from '../../../../game/rules/logic';
import type { GameAction } from '../../../../game/rules/actions';
import type { RejectReason } from '../../../../game/rules/rules';
import type { DispatchResult, MaybePromise, ProfileStatus } from '../../../../features/gameplay/service/types';
import type { FormId } from '../../../../game/content/fish';
import { ZONE_IDS, defaultZoneOfRegion } from '../../../../game/content/zones';
import type { ZoneId } from '../../../../game/content/zones';
import type { RegionId } from '../../../../game/content/places';
import { accountLockState } from '../../../../features/account/service/accountActions';
import { DEX_VIEWS, TAB_ORDER, tabHasViews, type DexView, type TabKey } from './tabs';
import type { EventDexSnapshot } from '../../../../features/dex/model/eventCatalog';
import { selectNamedDex } from '../../../../features/dex/model/catalog';
import { hasModifier, useKeyScope } from '../../../ui/hotkeys';
import PixelIcon from '../../../ui/PixelIcon';
import type { GlyphId } from '../../../ui/PixelIcon';
import VHelp from './help/VHelp';
import VRegion from './region/VRegion';
import BagTab from './bag/BagTab';
import DexTab from './dex/DexTab';
import SettingsTab from './settings/SettingsTab';
import { BAG_SECTIONS, setBagSection, useBagView } from './bag/bagView';
import Sidebar from '../../../layouts/sidebar';
import { pressSheetTab } from '../../../layouts/sidebar/sheet';
import { useMobileLayout } from '../../../layouts/useMobileLayout';
import type { Notify } from '../../../ui/hud/messageFeed';

interface GameTabsProps {
  /** 길드 판매가 보너스 비율 */
  sellBonus: number;
  /** 길드 가방 용량 보너스 비율 */
  bagBonus: number;
  region: RegionId;
  eventDex?: EventDexSnapshot;
  activeTab: TabKey;
  setActiveTab: (tab: TabKey) => void;
  game: GameState;
  dispatch: (action: GameAction) => MaybePromise<DispatchResult>;
  setToast: Notify;
  syncLabel: string | null;
  syncState: string;
  account: string | null;
  /** 계정 확인이 끝났는가 */
  accountChecked?: boolean;
  /** 세션 확인에 실패했는가 */
  accountFailed: boolean;
  nickname: string | null;
  profileStatus?: ProfileStatus;
  onRename: (name: string) => Promise<null | RejectReason>;
  uid: string | null;
  onAuthChanged: () => Promise<void>;
  /** 모바일 시트가 열려 있는가와 그 변경 — 열림은 HUD 배치도 따르므로 화면 조립이 소유한다 */
  sheetOpen: boolean;
  onSheetOpenChange: (open: boolean) => void;
  /** 설정 탭 계정 관리 창 제어 — 구글 전환 되돌아가기 복귀에 쓴다 */
  manageAccountOpen?: boolean;
  onManageAccountOpenChange?: (open: boolean) => void;
}

/** 탭 아이콘 — 지역 나침반, 가방 배낭, 도감 책, 도움말 물음표, 설정 톱니 */
const TAB_GLYPH: Record<TabKey, GlyphId> = {
  region: 'compass', bag: 'backpack', dex: 'book', help: 'question', settings: 'gear',
};

export default function GameTabs(props: GameTabsProps) {
  const { activeTab, setActiveTab, game } = props;
  const [dexView, setDexView] = useState<DexView>('base');
  const [dexForm, setDexForm] = useState<FormId>('normal');
  const [dexZone, setDexZone] = useState<ZoneId>(defaultZoneOfRegion(props.region));
  const { section } = useBagView();
  const mobile = useMobileLayout();

  const tabs = [
    { key: 'region' as const, label: '지역' },
    { key: 'bag' as const, label: '가방' },
    { key: 'dex' as const, label: '도감' },
    { key: 'help' as const, label: '도움말' },
    { key: 'settings' as const, label: '설정' },
  ].map(tab => ({ ...tab, icon: <PixelIcon glyph={TAB_GLYPH[tab.key]} size={16} /> }));

  // 메뉴 탭 선택(클릭·숫자키). 이미 열린 탭을 다시 고르면 그 탭의 보기를 순환한다
  // (가방: 물고기→아이템→유물 · 도감: 일반→네임드→이벤트).
  const select = (tab: TabKey) => {
    if (tab === activeTab && tab === 'dex') {
      setDexView(DEX_VIEWS[(DEX_VIEWS.indexOf(dexView) + 1) % DEX_VIEWS.length]);
    }
    if (tab === activeTab && tab === 'bag') {
      setBagSection(BAG_SECTIONS[(BAG_SECTIONS.indexOf(section) + 1) % BAG_SECTIONS.length]);
    }
    setActiveTab(tab);
  };

  // 모바일은 탭을 누르면 시트가 열린다. 열린 시트에서 같은 탭을 다시 누르면 보기가 있는 탭은 보기를 순환하고, 없는 탭은 닫힌다
  const onTab = (tab: TabKey) => {
    if (!mobile) { select(tab); return; }
    const next = pressSheetTab({ open: props.sheetOpen, active: activeTab }, tab, tabHasViews);
    props.onSheetOpenChange(next.open);
    if (next.select) select(tab);
  };

  // 도감 지역 서브탭 순서 — 네임드는 수배가 있는 존만 서브탭에 있다(selectNamedDex).
  // 이벤트 보기는 구역 서브탭이 없어 순환하지 않는다.
  // 열람 존이 목록에 없으면 화면은 첫 존을 보이므로 그 위치에서 출발한다.
  const cycleDexZone = (direction: 1 | -1) => {
    if (dexView === 'event') return;
    const ids = dexView === 'named' ? selectNamedDex(game, dexZone).zones.map(z => z.id) : ZONE_IDS;
    const at = Math.max(0, ids.indexOf(dexZone));
    setDexZone(ids[(at + direction + ids.length) % ids.length]);
  };

  const cycleBagSection = (direction: 1 | -1) => {
    const at = Math.max(0, BAG_SECTIONS.indexOf(section));
    setBagSection(BAG_SECTIONS[(at + direction + BAG_SECTIONS.length) % BAG_SECTIONS.length]);
  };

  useKeyScope(event => {
    if (hasModifier(event)) return;
    // Tab / Shift+Tab = 활성 탭의 서브탭 순환(가방: 물고기↔아이템↔유물 · 도감: 지역).
    // 서브탭이 없는 화면(지역·도움말·설정 등)에서는 아무것도 하지 않는다. 메뉴 탭은 숫자키만 바꾼다.
    if (event.key === 'Tab') {
      event.preventDefault();
      const direction = event.shiftKey ? -1 : 1;
      if (activeTab === 'bag') cycleBagSection(direction);
      else if (activeTab === 'dex') cycleDexZone(direction);
      return true;
    }

    const index = Number(event.key) - 1;
    if (Number.isInteger(index) && index >= 0 && index < TAB_ORDER.length) {
      event.preventDefault();
      select(TAB_ORDER[index]);
      return true;
    }
  });

  return (
    <Sidebar tabs={tabs} activeKey={activeTab} onSelect={onTab}
             sheetOpen={props.sheetOpen} onSheetClose={() => props.onSheetOpenChange(false)}>
      {activeTab === 'region' && <VRegion region={props.region} game={game} eventDex={props.eventDex} />}
      {activeTab === 'bag' && <BagTab game={game} accountState={accountLockState(props.account, props.accountFailed)} sellBonus={props.sellBonus} bagBonus={props.bagBonus} dispatch={props.dispatch} setToast={props.setToast} />}
      {activeTab === 'dex' && (
        <DexTab
          game={game}
          view={dexView}
          onView={setDexView}
          form={dexForm}
          onToggleForm={() => setDexForm(f => (f === 'normal' ? 'variant' : 'normal'))}
          sub={dexZone}
          onSub={setDexZone}
        />
      )}
      {activeTab === 'help' && <VHelp />}
      {activeTab === 'settings' && (
        <SettingsTab autoLockOnCatch={game.autoLockOnCatch} dispatch={props.dispatch} setToast={props.setToast}
                     syncLabel={props.syncLabel} syncState={props.syncState}
                     account={props.account} accountChecked={props.accountChecked} accountFailed={props.accountFailed} uid={props.uid}
                     nickname={props.nickname} profileStatus={props.profileStatus} onRename={props.onRename}
                     onAuthChanged={props.onAuthChanged}
                     manageAccountOpen={props.manageAccountOpen}
                     onManageAccountOpenChange={props.onManageAccountOpenChange} />
      )}
    </Sidebar>
  );
}
