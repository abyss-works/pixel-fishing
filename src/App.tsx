import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { BASE_PACKS, HARBORS, LIVE_REGIONS, REGION_PACKS, V_POND, V_SCHOOLS, boardingOf, resumePoint, schoolsOf } from './game/world';
import type { Point, SceneRef } from './game/world';
import type { BaseId, LocationRef, RegionId } from './game/content/places';
import { spotById } from './game/content/spots';
import type { SpotId } from './game/content/spots';
import { boatGateText } from './game/content/boats';
import { zoneOfPort } from './game/content/bounties';
import { topZoneOfSpot, zoneById } from './game/content/zones';
import { canEnterBase } from './game/rules/rules';
import { minLevelOfPower } from './game/rules/stats';
import { getSchoolDay } from './features/gameplay/service/schoolDay';
import { settleAction, useGame } from './features/gameplay/service/useGame';
import { consumeSailReturn, isSailReturnReady } from './features/account/service/sailReturn';
import { useAccount } from './features/account/service/useAccount';
import { useLastPosition } from './features/gameplay/service/useLastPosition';
import { useGameSound } from './features/sound/service/useSound';
import { useMessageLog } from './presentation/layouts/hud/useMessageLog';
import { sendNotice } from './features/display/model/toastPolicy';
import { bindFxEnvironment } from './features/display/service/fxPlayback';
import { hasBlockingWindows } from './presentation/ui/openWindows';
import GameView from './presentation/views/game/GameView';
import UpdateModal from './presentation/views/overlays/update/UpdateModal';
import SessionReplacedModal from './presentation/views/overlays/update/SessionReplacedModal';
import UnsavedModal from './presentation/views/overlays/update/UnsavedModal';
import RateLimitModal from './presentation/views/overlays/update/RateLimitModal';
import ConsentModal from './presentation/views/overlays/account/ConsentModal';
import RestrictedModal from './presentation/views/overlays/account/RestrictedModal';
import LoadingOverlay from './presentation/views/overlays/update/LoadingOverlay';
import { DevEnvContext, devEnvOf } from './presentation/views/devtools/devEnv';
import type { DevAccountInfo, DevBlockerPreview, DevUiBridge } from './features/devtools/model/bridge';
import { BUILD_LABEL, DEPLOY_ENV } from './buildId';
import { QueryProvider } from './core/QueryProvider';
import { initClientMetrics, markWindowClaim } from './platform/api';

// 장소 복원 규칙: 지금 열린 바다 지역이면 그 지역에서, 닫힌·알 수 없는 지역이면 배 1단계 미만은 마을·이상은 고향 항구에서 시작하고,
// 거점(집·항구)은 그대로 재개한다. 바다 지역 안의 좌표는 마지막 위치(resumePoint)가 정한다.
function sceneOf(location: LocationRef, boat: number): SceneRef {
  if (
    (location.kind === 'region' && !LIVE_REGIONS.includes(location.id))
    || (location.kind === 'base' && !Object.hasOwn(BASE_PACKS, location.id))
  ) {
    return boat < 1 ? { kind: 'region', id: 'village' } : { kind: 'base', id: 'harbor' };
  }
  return location;
}

/** 빌드 때 정해지는 값 — 비허용/운영 빌드는 컴파일 타임 가드로 개발 도구 청크와 배지를 완전히 제외한다 */
declare const __DEPLOY_ENV__: string | undefined;
const DEV_TOOLS_BUILD =
  typeof __DEPLOY_ENV__ !== 'undefined' &&
  (__DEPLOY_ENV__ === 'preview' || __DEPLOY_ENV__ === 'development' || __DEPLOY_ENV__ === 'local');
const DEV_ENV = DEV_TOOLS_BUILD ? devEnvOf(DEPLOY_ENV) : null;
const DEV_PREVIEW_CONSENT = DEV_TOOLS_BUILD
  ? { required: true, version: '2026-11-25', effectiveAt: '2026-11-25T00:00:00.000Z' }
  : null;
const LazyDevTools = DEV_TOOLS_BUILD ? lazy(() => import('./presentation/views/devtools/DevTools')) : null;
const LazyEnvBadge = DEV_TOOLS_BUILD ? lazy(() => import('./presentation/views/devtools/EnvBadge')) : null;
const LazyLayoutAuditFixture = DEV_TOOLS_BUILD
  ? lazy(() => import('./presentation/views/devtools/LayoutAuditFixture'))
  : null;
const IS_LAYOUT_AUDIT = DEV_TOOLS_BUILD
  && typeof window !== 'undefined'
  && new URLSearchParams(window.location.search).has('__layout_audit');

function AppContent() {
  useEffect(() => initClientMetrics(), []);
  useEffect(() => bindFxEnvironment({ windowsOpen: hasBlockingWindows }), []);
  const { log, setToast, toasts, dismissToast, setMirrorEnv } = useMessageLog([]);
  const {
    game, dispatch, nickname, profileStatus, devTools, rename, sync, syncLabel,
    blocker, loading, consentPrompt, acceptConsent, retryLoadConsent,
    guestProgress, adoptAccount, resync, applyDevReset, refreshAccountStatus, saveVersion,
  } = useGame({ setToast });
  const [previewBlocker, setPreviewBlocker] = useState<DevBlockerPreview | null>(null);
  const devBridgeRef = useRef<DevUiBridge | null>(null);
  const activePreviewBlocker: DevBlockerPreview | null = DEV_TOOLS_BUILD ? previewBlocker : null;
  useEffect(() => {
    setMirrorEnv({ blocked: blocker !== null || activePreviewBlocker !== null, loading });
  }, [blocker, activePreviewBlocker, loading, setMirrorEnv]);
  const { account, accountChecked, accountFailed, uid, onAuthChanged } = useAccount({
    game, setToast, adoptAccount,
  });
  const accountInfo: DevAccountInfo = {
    isGuest: accountChecked && account === null,
    email: account,
    uid,
  };

  const [scene, setScene] = useState<SceneRef>(() => sceneOf(game.location, game.boat));
  const region: RegionId = scene.kind === 'region' ? scene.id : BASE_PACKS[scene.id].region;
  useGameSound(region);
  const [entryPos, setEntryPos] = useState<Point | null>(null);
  // 장소를 지정할 때마다 늘어나는 순번 — 같은 지역 안에서 같은 좌표로 다시 옮기는 경우도 Field가 알아챈다
  const [placeSeq, setPlaceSeq] = useState(0);
  // 접속 복원 — 저장된 장소로 옮기고, 바다면 마지막 위치를 읽은 뒤 그 자리에서 시작한다(갈 수 없는 자리면 출발점)
  // 단, 포구 출항 차단 뒤 구글 인증으로 돌아온 경우에는 부팅·계정 확인이 끝난 뒤 1회 표지를 소비해 대양 출항 위치로 바로 이동한다.
  const last = useLastPosition();
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || sync !== 'on' || !last.settled) return;
    if (isSailReturnReady() && (loading || (!accountChecked && !accountFailed))) return;

    const next = sceneOf(game.location, game.boat);
    restored.current = true;

    if (consumeSailReturn() && account !== null && game.boat >= 1 && next.id !== 'world') {
      const { region, at, msg } = boardingOf('harbor');
      const worldScene: SceneRef = { kind: 'region', id: region };
      const departure = at ?? HARBORS.harbor.departure;
      setScene(worldScene);
      setEntryPos(departure);
      setPlaceSeq(seq => seq + 1);
      sendNotice(setToast, { kind: 'travel.routineMove', text: msg });
      void settleAction(() => dispatch({ type: 'travel', to: worldScene })).then(settled => {
        if (settled.ok) return;
        setScene(next);
        setEntryPos(next.kind === 'region' ? resumePoint(next.id, last.position) : null);
        setPlaceSeq(seq => seq + 1);
        if (settled.notice) sendNotice(setToast, { kind: 'travel.blocked', text: settled.notice, cooldownKey: 'travel.blocked:go' });
      });
      return;
    }

    setScene(next);
    setEntryPos(next.kind === 'region' ? resumePoint(next.id, last.position) : null);
  }, [sync, loading, accountChecked, accountFailed, account, game.location, game.boat, last.settled, last.position, dispatch, setToast]);

  const place = (nextScene: SceneRef, position?: Point) => {
    setScene(nextScene);
    setEntryPos(position ?? null);
    setPlaceSeq(seq => seq + 1);
  };

  // 장소를 먼저 바꾸고 서버에 알린다. 거부나 실패가 오면 떠난 장소로 되돌린다.
  // 필드에서 떠났다면 returnPos(트리거에 닿기 직전의 자리)로, 아니면 그 장소의 진입 자리로 돌아온다
  const go = (nextScene: SceneRef, message: string, position?: Point, returnPos?: Point) => {
    const from = { scene, entryPos: returnPos ?? entryPos };
    const back = () => place(from.scene, from.entryPos ?? undefined);
    place(nextScene, position);
    sendNotice(setToast, { kind: 'travel.routineMove', text: message });
    void settleAction(() => dispatch({ type: 'travel', to: nextScene })).then(settled => {
      if (settled.ok) return;
      back();
      if (settled.notice) sendNotice(setToast, { kind: 'travel.blocked', text: settled.notice, cooldownKey: 'travel.blocked:go' });
    });
  };

  const teleportBase = async (base: BaseId, opts?: { skipBoatCheck?: boolean }): Promise<boolean> => {
    if (!opts?.skipBoatCheck && !canEnterBase(game, base).ok) {
      const zone = zoneOfPort(base);
      const reqBoat = zone ? Math.max(1, zoneById(zone)?.entryBoat ?? 0) : 1;
      const baseName = BASE_PACKS[base].name;
      sendNotice(setToast, {
        kind: 'travel.blocked',
        text: `${baseName}에는 ${boatGateText(reqBoat)}이 필요해요.`,
        toastText: `${baseName} 배 단계가 부족해요.`,
        cooldownKey: `travel.blocked:tp-base:${base}`,
      });
      return false;
    }
    const from = { scene, entryPos };
    const nextScene: SceneRef = { kind: 'base', id: base };
    place(nextScene);
    const settled = await settleAction(() => dispatch({ type: 'travel', to: nextScene }));
    if (settled.ok) {
      sendNotice(setToast, { kind: 'travel.routineMove', text: `${BASE_PACKS[base].name}으로 순간이동했어요.` });
      return true;
    }
    place(from.scene, from.entryPos ?? undefined);
    if (settled.notice) sendNotice(setToast, { kind: 'travel.blocked', text: settled.notice, cooldownKey: 'travel.blocked:tp-base' });
    return false;
  };

  const teleportSpot = async (spotId: SpotId, opts?: { skipBoatCheck?: boolean }): Promise<boolean> => {
    const spot = spotById(spotId);
    if (!spot) return false;
    if (spotId === 'championship') {
      const settled = await settleAction(() => dispatch({ type: 'enterEventZone' }));
      if (settled.ok) {
        place({ kind: 'region', id: 'championship' }, REGION_PACKS.championship.spawn);
        sendNotice(setToast, {
          kind: 'travel.routineMove',
          text: `${REGION_PACKS.championship.name}에 도착했어요.`,
        });
        return true;
      }
      if (settled.notice) {
        sendNotice(setToast, {
          kind: 'travel.blocked',
          text: settled.notice,
          cooldownKey: 'travel.blocked:tp-championship',
        });
      }
      return false;
    }
    const zone = topZoneOfSpot(spotId);
    const reqBoat = Math.max(spot.boatTier, (zone && zoneById(zone)?.entryBoat) ?? 0);
    if (!opts?.skipBoatCheck && game.boat < reqBoat) {
      sendNotice(setToast, {
        kind: 'travel.blocked',
        text: `${spot.name} 해역에는 ${boatGateText(reqBoat)}이 필요해요.`,
        toastText: `${spot.name} 배 단계가 부족해요.`,
        cooldownKey: `travel.blocked:tp:${spotId}`,
      });
      return false;
    }
    const region = spotId === 'pond' || spotId === 'river' ? 'village' : 'world';
    let pos: Point;
    if (spotId === 'pond') {
      const s = V_SCHOOLS.find(v => v.spot === 'pond');
      pos = { x: s?.x ?? V_POND.x + 20, y: V_POND.y - 3 };
    } else if (spotId === 'river') {
      const s = V_SCHOOLS.find(v => v.spot === 'river');
      pos = { x: s?.x ?? 100, y: (s?.y ?? 222) - 26 };
    } else {
      const school = schoolsOf('world', getSchoolDay()).find(s => s.spot === spotId);
      pos = school ? { x: school.x, y: school.y } : HARBORS.harbor.departure;
    }
    const from = { scene, entryPos };
    const nextScene: SceneRef = { kind: 'region', id: region };
    place(nextScene, pos);
    const settled = await settleAction(() => dispatch({ type: 'travel', to: nextScene }));
    if (settled.ok) {
      const reqRod = minLevelOfPower(spot.powerReq ?? 0);
      const rodHint = game.rod < reqRod ? ` (권장 낚싯대 Lv.${reqRod})` : '';
      sendNotice(setToast, { kind: 'travel.routineMove', text: `${spot.name} 해역으로 순간이동했어요.${rodHint}` });
      return true;
    }
    place(from.scene, from.entryPos ?? undefined);
    if (settled.notice) sendNotice(setToast, { kind: 'travel.blocked', text: settled.notice, cooldownKey: 'travel.blocked:tp-spot' });
    return false;
  };

  // 게임 화면 위에 개발용 층 둘을 나란히 조합한다 — 환경 배지와 개발 도구 패널(비운영 빌드에서 로컬 또는 서버 판정이 참일 때만).
  // 운영 빌드에서는 컴파일 타임 가드로 두 컴포넌트와 청크가 완전히 제거된다.
  return (
    <>
      <GameView
        game={game} scene={scene} entryPos={entryPos} placeSeq={placeSeq}
        dispatch={dispatch} setToast={setToast} toasts={toasts} onDismissToast={dismissToast} onMirrorEnv={setMirrorEnv} onScene={go} onPlace={place}
        log={log} syncLabel={syncLabel} syncState={sync} guestProgress={guestProgress}
        account={account} accountChecked={accountChecked} accountFailed={accountFailed} uid={uid} nickname={nickname} profileStatus={profileStatus}
        onRename={rename} onAuthChanged={onAuthChanged} onResync={resync} saveVersion={saveVersion}
        devBridgeRef={DEV_TOOLS_BUILD ? devBridgeRef : undefined}
        blocker={
          blocker === 'restricted' ? (
            <RestrictedModal account={account} uid={uid} />
          ) : blocker === 'consent' ? (
            <ConsentModal
              consent={consentPrompt.consent}
              mismatch={consentPrompt.mismatch}
              error={consentPrompt.error}
              busy={consentPrompt.busy}
              entry={sync !== 'on'}
              onAccept={acceptConsent}
              onRetryLoad={retryLoadConsent}
            />
          ) : blocker === 'update' ? (
            <UpdateModal />
          ) : blocker === 'replaced' ? (
            <SessionReplacedModal onContinue={() => { markWindowClaim(); window.location.reload(); }} />
          ) : blocker === 'rate-limited' ? (
            <RateLimitModal />
          ) : blocker === 'unsaved' ? (
            <UnsavedModal />
          ) : DEV_TOOLS_BUILD && activePreviewBlocker === 'restricted' ? (
            <RestrictedModal account={account} uid={uid} />
          ) : DEV_TOOLS_BUILD && activePreviewBlocker === 'consent' ? (
            <ConsentModal
              consent={DEV_PREVIEW_CONSENT}
              mismatch={false}
              error={null}
              busy={false}
              entry={false}
              onAccept={() => setPreviewBlocker(null)}
            />
          ) : DEV_TOOLS_BUILD && activePreviewBlocker === 'update' ? (
            <UpdateModal />
          ) : DEV_TOOLS_BUILD && activePreviewBlocker === 'replaced' ? (
            <SessionReplacedModal onContinue={() => setPreviewBlocker(null)} />
          ) : DEV_TOOLS_BUILD && activePreviewBlocker === 'rate-limited' ? (
            <RateLimitModal />
          ) : loading ? (
            <LoadingOverlay />
          ) : null
        }
        badge={DEV_ENV && LazyEnvBadge ? (
          <Suspense fallback={null}>
            <DevEnvContext.Provider value={DEV_ENV}>
              <LazyEnvBadge build={BUILD_LABEL} />
            </DevEnvContext.Provider>
          </Suspense>
        ) : null}
      />
      {DEV_ENV && LazyDevTools && (
        <Suspense fallback={null}>
          <DevEnvContext.Provider value={DEV_ENV}>
            <LazyDevTools
              game={game}
              dispatch={dispatch}
              setToast={setToast}
              granted={profileStatus === 'loaded' && devTools}
              onTeleportBase={teleportBase}
              onTeleportSpot={teleportSpot}
              onAccountPromoted={async () => {
                await onAuthChanged();
                await refreshAccountStatus();
              }}
              onAccountReset={applyDevReset}
              onConsentRequired={retryLoadConsent}
              onConsentGranted={async () => {
                if (blocker === 'consent') {
                  if (consentPrompt.consent) await acceptConsent();
                  else retryLoadConsent();
                }
                await onAuthChanged();
                await refreshAccountStatus();
              }}
              bridgeRef={devBridgeRef}
              accountInfo={accountInfo}
              previewBlocker={previewBlocker}
              onPreviewBlocker={setPreviewBlocker}
              onStateSynced={async (nextState) => {
                if (nextState) await applyDevReset(nextState);
                else await resync();
              }}
            />
          </DevEnvContext.Provider>
        </Suspense>
      )}
    </>
  );
}

// 읽기 캐시는 셸 바깥에서 연다 — useGame(dispatch 무효화)·useBounty가 Provider 안에서 돈다.
export default function App() {
  if (IS_LAYOUT_AUDIT && LazyLayoutAuditFixture) {
    return (
      <Suspense fallback={null}>
        <LazyLayoutAuditFixture />
      </Suspense>
    );
  }
  return (
    <QueryProvider>
      <AppContent />
    </QueryProvider>
  );
}
