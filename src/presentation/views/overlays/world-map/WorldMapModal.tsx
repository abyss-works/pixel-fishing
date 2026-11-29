import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import Modal from '../../../ui/Modal';
import ModalCard from '../../../ui/ModalCard';
import { cx } from '../../../ui/cx';
import Button from '../../../ui/Button';
import PixelIcon from '../../../ui/PixelIcon';
import {
  FULL_VIEW, MAP_ZOOM_MAX, MAP_ZOOM_MIN, MAP_ZOOM_STEP, clampView, loadMapView, panBy, saveMapView, zoomAt,
} from './mapView';
import type { MapView } from './mapView';
import { WORLD_MAP } from '../../../../game/world';
import type { CompiledMap, Point } from '../../../../game/world/types';
import { useSpotState } from '../../../../features/travel/service/useSpotState';

// 세계지도 모달 — 미니맵 클릭으로 열린다(이전의 "지역 탭"을 대체한다).
// 지구 전체를 그리되 지금 항해할 수 있는 세계(구현 영역)만 컬러, 나머지는 흑백 —
// "세계는 이만큼 남았다"는 다음 콘텐츠 예고를 색으로만 한다(라벨 없음).
// earth 마스크(~178KB)는 이 화면에서만 쓰므로 아틀라스 모듈째 **동적 import**한다 —
// 첫 오픈 전까지 초기 번들에 녹지 않는다. 로딩 순간엔 캔버스 자리만 유지된다.
// 확대·축소(휠·버튼)와 끌어서 이동을 지원한다. 지형은 배율대로 키워 그리고, 라벨·점은
// 위치만 옮겨 크기를 유지한다. 보던 배율과 위치는 기기에 남겨 창을 닫았다 열어도 이어서 보여 준다.

interface AtlasModule {
  ATLAS_W: number;
  ATLAS_H: number;
  EARTH_MAP: CompiledMap;
  renderAtlasBase: (ctx: CanvasRenderingContext2D, earth: CompiledMap) => void;
  renderAtlasOverlay: (ctx: CanvasRenderingContext2D, worldMap: CompiledMap,
                       player: Point | null, t: number, view: MapView) => void;
}

const DEFAULT_W = 1280, DEFAULT_H = 604;

export default function WorldMapModal({ world, onClose }: {
  /** 병합 바다 씬에서 열렸는가 — 마을 씬이면 위치가 아니라 항구 점을 보여준다 */
  world: boolean;
  onClose: () => void;
}) {
  // 열 때만 위치를 구독해 모달을 닫았을 때 이동 상태가 화면 트리에 전파되지 않게 한다.
  const { pos } = useSpotState();
  const player = world ? pos : null;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playerRef = useRef<Point | null>(player);
  const [atlas, setAtlas] = useState<AtlasModule | null>(null);
  // 아틀라스 로드·렌더 실패는 모달을 닫지 않고 캔버스 자리에 안내와 재시도를 남긴다
  const [loadError, setLoadError] = useState<string | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [renderAttempt, setRenderAttempt] = useState(0);
  const [view, setView] = useState<MapView>(() => clampView(loadMapView() ?? FULL_VIEW, DEFAULT_W, DEFAULT_H));
  const viewRef = useRef(view);
  const dragRef = useRef<{ id: number; x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const w = atlas?.ATLAS_W ?? DEFAULT_W;
  const h = atlas?.ATLAS_H ?? DEFAULT_H;

  useEffect(() => { playerRef.current = player; }, [player]);
  useEffect(() => { viewRef.current = view; saveMapView(view); }, [view]);

  // 화면 좌표 → 캔버스 내부 px (캔버스는 CSS로 늘어나 표시되므로 비율을 곱한다)
  const toCanvas = (clientX: number, clientY: number) => {
    const el = canvasRef.current;
    const r = el?.getBoundingClientRect();
    if (!el || !r || !r.width || !r.height) return { x: w / 2, y: h / 2 };
    return { x: (clientX - r.left) * (el.width / r.width), y: (clientY - r.top) * (el.height / r.height) };
  };
  const zoomBy = (factor: number) => setView(v => zoomAt(v, factor, w / 2, h / 2, w, h));

  // 휠 확대 — React의 onWheel은 passive라 페이지 스크롤을 막을 수 없어 직접 단다
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const p = r.width && r.height
        ? { x: (e.clientX - r.left) * (el.width / r.width), y: (e.clientY - r.top) * (el.height / r.height) }
        : { x: el.width / 2, y: el.height / 2 };
      const factor = e.deltaY < 0 ? MAP_ZOOM_STEP : 1 / MAP_ZOOM_STEP;
      setView(v => zoomAt(v, factor, p.x, p.y, el.width, el.height));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (viewRef.current.scale <= MAP_ZOOM_MIN) return; // 전체 보기에서는 끌 곳이 없다
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const p = toCanvas(e.clientX, e.clientY);
    dragRef.current = { id: e.pointerId, ...p };
    setDragging(true);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d || d.id !== e.pointerId) return;
    const p = toCanvas(e.clientX, e.clientY);
    dragRef.current = { id: d.id, ...p };
    setView(v => panBy(v, p.x - d.x, p.y - d.y, w, h));
  };
  const endDrag = () => { dragRef.current = null; setDragging(false); };

  // 아틀라스 모듈 로드 — 첫 오픈 때 1회 (lazy 청크: earth.mask + 렌더러).
  // 청크 로드가 실패하면(오프라인·배포 교체) 빈 화면 대신 안내와 재시도를 보여 준다.
  useEffect(() => {
    let alive = true;
    import('./atlas').then(m => {
      if (!alive) return;
      setAtlas({
        ATLAS_W: m.ATLAS_W, ATLAS_H: m.ATLAS_H, EARTH_MAP: m.EARTH_MAP,
        renderAtlasBase: m.renderAtlasBase, renderAtlasOverlay: m.renderAtlasOverlay,
      });
    }).catch(() => {
      if (!alive) return;
      setAtlas(null);
      setLoadError('세계지도를 불러오지 못했습니다. 다시 시도해 주세요.');
    });
    return () => { alive = false; };
  }, [loadAttempt]);

  const retry = () => {
    if (loadError) {
      setLoadError(null);
      setAtlas(null);
      setLoadAttempt(n => n + 1);
      return;
    }
    setRenderError(null);
    setRenderAttempt(n => n + 1);
  };

  // 렌더 루프 — 지형은 base 오프스크린에 1회 캐시, 프레임마다 drawImage + 점멸 레이어만.
  // 렌더 예외는 모달을 죽이지 않는다 — 캔버스 자리에 안내와 재시도만 남기고 루프를 멈춘다.
  useEffect(() => {
    if (!atlas) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx || typeof requestAnimationFrame === 'undefined') return;
    const base = document.createElement('canvas');
    base.width = atlas.ATLAS_W;
    base.height = atlas.ATLAS_H;
    const bctx = base.getContext('2d');
    if (!bctx) return;
    let raf = 0;
    let baseReady = false;
    const loop = (now: number) => {
      const v = viewRef.current;
      try {
        // 지형은 첫 프레임에 한 번만 그려 오프스크린에 캐시한다
        if (!baseReady) {
          atlas.renderAtlasBase(bctx, atlas.EARTH_MAP);
          baseReady = true;
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(base, v.x, v.y, base.width / v.scale, base.height / v.scale,
                      0, 0, ctx.canvas.width, ctx.canvas.height);
        atlas.renderAtlasOverlay(ctx, WORLD_MAP, playerRef.current, now / 1000, v);
      } catch {
        setRenderError('세계지도를 그리지 못했습니다. 다시 시도해 주세요.');
        return;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [atlas, renderAttempt]);

  return (
    <Modal layer="stage" worldmap onClose={onClose}>
      <ModalCard title="세계지도" onClose={onClose}>
        <div className="relative">
          <canvas ref={canvasRef} width={w} height={h}
                  className={cx('block w-full h-auto border border-line rounded-sm bg-bg touch-none',
                                '[image-rendering:pixelated]',
                                view.scale > MAP_ZOOM_MIN && (dragging ? 'cursor-grabbing' : 'cursor-grab'))}
                  aria-label="세계지도"
                  onPointerDown={onPointerDown} onPointerMove={onPointerMove}
                  onPointerUp={endDrag} onPointerCancel={endDrag} />
          {!atlas && !loadError && (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-text-dim">
              세계지도를 불러오는 중입니다.
            </div>
          )}
          {(loadError || renderError) && (
            <div role="alert"
                 className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-bg/80 text-center px-4">
              <p className="text-sm text-text-dim">{loadError ?? renderError}</p>
              <Button size="sm" onClick={retry}>다시 시도</Button>
              <p className="text-xs text-text-dim">계속 실패하면 새로고침해 주세요.</p>
            </div>
          )}
          <div className="absolute top-2 right-2 flex items-center gap-1 pf-glass p-1 rounded-sm">
            <Button size="sm" aria-label="축소" disabled={view.scale <= MAP_ZOOM_MIN}
                    onClick={() => zoomBy(1 / MAP_ZOOM_STEP)}>
              <PixelIcon glyph="minus" size={10} />
            </Button>
            <span className="pf-accent text-xs text-text-dim w-10 text-center" aria-live="polite">
              {Math.round(view.scale * 100)}%
            </span>
            <Button size="sm" aria-label="확대" disabled={view.scale >= MAP_ZOOM_MAX}
                    onClick={() => zoomBy(MAP_ZOOM_STEP)}>
              <PixelIcon glyph="plus" size={10} />
            </Button>
            <Button size="sm" disabled={view.scale <= MAP_ZOOM_MIN} onClick={() => setView(FULL_VIEW)}>
              전체
            </Button>
          </div>
        </div>
      </ModalCard>
    </Modal>
  );
}
