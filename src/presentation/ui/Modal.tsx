import { useCallback, useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cx } from './cx';
import { HOTKEY_TIER, useKeyBlocker } from './hotkeys';
import { useOpenWindow } from './openWindows';
import PageTitle from './PageTitle';
import CloseButton from './CloseButton';
import { SCROLL_Y } from './scrollArea';
import { useInWindowSlot, useWindowHost } from './windowLayer';
import { ModalTitleContext } from './modalTitleContext';

/** 스테이지 창의 고정 높이(px). 탭 창처럼 높이가 변하지 않는 창이 고른다. 스테이지 높이에서 위아래 16px을 뺀 값을 넘지 않는다 */
export type ModalHeight = 400 | 480 | 500 | 520 | 560;
const HEIGHT_CLASS: Record<ModalHeight, string> = {
  400: 'h-[min(400px,calc(100%-32px))]',
  480: 'h-[min(480px,calc(100%-32px))] mobile:h-auto',
  500: 'h-[min(500px,calc(100%-32px))] mobile:h-auto',
  520: 'h-[min(520px,calc(100%-32px))] mobile:h-auto',
  560: 'h-[min(560px,calc(100%-32px))] mobile:h-auto',
};

// 탭마다 내용 높이가 달라 창이 흔들리는 탭 창은 모바일 레이아웃에서도 높이를 고정한다. 탭을 바꾸거나 내용이 비어도 창 크기와 자리가 그대로이도록
// 가용 높이(스테이지 높이에서 위아래 24px을 뺀 값)를 모두 쓰고, 넘치는 내용은 탭 본문 안에서만 스크롤한다.
const HEIGHT_FIXED_MOBILE: Record<ModalHeight, string> = {
  400: HEIGHT_CLASS[400],
  480: `${HEIGHT_CLASS[480].replace(' mobile:h-auto', '')} mobile:h-[calc(100%-48px)]`,
  500: `${HEIGHT_CLASS[500].replace(' mobile:h-auto', '')} mobile:h-[calc(100%-48px)]`,
  520: `${HEIGHT_CLASS[520].replace(' mobile:h-auto', '')} mobile:h-[calc(100%-48px)]`,
  560: `${HEIGHT_CLASS[560].replace(' mobile:h-auto', '')} mobile:h-[calc(100%-48px)]`,
};

/** 모바일에서 가용 높이보다 작은 고정 높이를 직접 지정하는 변형 */
export type ModalMobileHeight = 552;
const MOBILE_HEIGHT_CLASS: Record<ModalMobileHeight, string> = {
  552: 'mobile:h-[min(552px,calc(100%-48px))]',
};

// 앱 모달의 본문 칸 — 박스가 넘치면 제목은 두고 이 칸만 스크롤한다. 오른쪽 음수 여백 14px은 막대 자리(6px)와 내용 사이 여백(8px)을
// 박스의 안쪽 여백(16px) 쪽으로 내어 내용 폭을 그대로 두고 막대를 박스 안쪽 가장자리에 놓는다.
// 본문 칸은 기본이 블록 흐름이라 자식 사이 margin 겹침이 예전 박스(전체 스크롤)와 같다.
// 줄 수로 높이를 정한 스크롤 칸(max-h)이 직계 자식인 모달은 fill을 켜서 본문 칸을 세로 flex로 두고, 그 칸이 남는 높이에 맞춰 줄어들게 한다.
const APP_BODY = `${SCROLL_Y} -mr-3.5 flex-auto min-h-0`;

interface ModalBase {
  title?: string;
  /** app 전용 — 데이터량이 큰 모달(관리자 대시보드) 확폭 */
  wide?: boolean;
  /** 수배판처럼 2배 너비가 필요한 모달(앱·스테이지 모두) */
  xl?: boolean;
  /** app 전용 — 400 폭 창(설정 탭이 여는 창) */
  narrow?: boolean;
  /** stage 전용 — 단일 열 중간 소형 창(480px) */
  sm?: boolean;
  /** stage 전용 — 목록이나 탭이 있는 중간 너비 창(680px) */
  md?: boolean;
  onClose: () => void;
  /** false면 닫기 X와 백드롭 닫기를 모두 막는다 (새 버전 안내처럼 출구가 하나뿐인 모달) */
  closable?: boolean;
  /** 키 스코프 우선순위 단계 — 생략 시 레이어 기본 단계 */
  hotkeyTier?: number;
  children: ReactNode;
}

// layer: app = 화면 전체(fixed) 박스형 모달(사이드바 메뉴/앱 전역 차단기/관리자) ·
//        devtools = 개발 도구 위 화면 전체(fixed) 대화상자(z-(--z-devtools), body 포털) ·
//        stage = 게임 스테이지 안(absolute) 투명 컨테이너(정비·게임 영역 오버레이 — 내용이 직접 Panel 프레임을 가진다)
// 스테이지 모달의 투명 래퍼는 배치만 맡는다. 그래서 스테이지는 className을 받지 않고(타입으로 막는다),
// 필요한 높이·폭만 명시 prop으로 고른다. 스크롤은 ModalCard의 본문이 맡는다.
type ModalProps = ModalBase & (
  | { layer: 'stage'; width?: 420; height?: ModalHeight; mobileHeight?: ModalMobileHeight; mobileFixed?: boolean; worldmap?: boolean; aside?: ReactNode; className?: never; header?: never; footer?: never; fill?: never; bare?: never; frameless?: never; opaque?: never; above?: never }
  | { layer: 'app'; width?: never; className?: string; height?: never; mobileHeight?: never; mobileFixed?: never; worldmap?: never; aside?: never; header?: ReactNode; footer?: ReactNode; fill?: boolean; bare?: boolean; frameless?: boolean; opaque?: boolean; above?: ReactNode }
  | { layer: 'devtools'; width?: never; className?: string; height?: never; mobileHeight?: never; mobileFixed?: never; worldmap?: never; aside?: never; header?: ReactNode; footer?: ReactNode; fill?: boolean; bare?: boolean; frameless?: never; opaque?: never; above?: never }
);

// 공통 모달 — 백드롭 클릭으로 닫히고, 내용 클릭은 전파를 막는다.
// 모바일 레이아웃에서는 폭 단계 대신 화면 폭에서 좌우 24px을 뺀 폭을 쓰고(바깥을 눌러 닫을 자리), 높이 상한(위아래 24px)을 넘으면 창 안에서 세로로 스크롤한다.
// 스크롤은 보이는 틀 안에서만 하고 제목은 고정이다: 앱 모달은 박스 안의 본문 한 칸(공용 세로 스크롤 칸)이 스크롤하고,
// 스테이지 모달의 투명 래퍼는 배치만 맡고 스크롤은 ModalCard의 본문이 맡는다.
// bare는 앱 모달 안에 ModalCard를 직접 두는 대화상자용이다. 본문 칸을 만들지 않아 스크롤은 카드 본문 한 곳뿐이다.
// 앱 모달에서 제목 줄이 문자열 title로 안 되면 header로, 하단 고정 영역(버튼 줄)은 footer로 넘긴다. 둘 다 스크롤 칸 밖이다.
export default function Modal({ layer, title, wide, xl, md, sm, narrow, width, worldmap, aside, onClose, closable = true, hotkeyTier, children, className, height, mobileHeight, mobileFixed, header, footer, fill, bare, frameless, opaque, above }: ModalProps) {
  // 모달이 떠 있는 동안 아래 레이어(필드 이동·사이드바 단축키)는 키를 못 받는다.
  // 예전엔 각자 `isTyping`으로 막았는데 그건 텍스트 포커스만 걸러서, 모달 버튼에 포커스가
  // 있으면 뒤에서 캐릭터가 움직이고 탭이 바뀌었다 (로그인 모달 키 탈취 사고).
  // Esc는 닫을 수 있는 창에서만 X와 같은 출구다.
  const defaultTier = !closable && layer === 'app'
    ? HOTKEY_TIER.BLOCKER
    : layer === 'app'
      ? HOTKEY_TIER.APP_MODAL
      : layer === 'devtools'
        ? HOTKEY_TIER.BLOCKER
        : HOTKEY_TIER.STAGE_MODAL;
  useKeyBlocker(closable ? onClose : undefined, { tier: hotkeyTier ?? defaultTier });
  // 모달이 떠 있는 동안 열린 창 등록부에 레이어와 함께 기록한다(사이드바는 app 모달일 때만 불활성).
  useOpenWindow(layer);
  // 스테이지 창은 닫을 수 없는 동안에도 스테이지 안에 머물며(--z-stage-modal), 탭 줄(--z-tabs)보다 아래다.
  // 앱 창(--z-app-modal)과 닫을 수 없는 앱 차단기(--z-blocker)는 탭 줄과 시트 위를 덮고,
  // 개발 도구 창(--z-devtools)은 개발 도구 패널 위를 덮는다.
  const isFixed = layer === 'app' || layer === 'devtools';
  const backdrop = layer === 'devtools'
    ? 'fixed inset-0 bg-[rgba(4,9,18,0.7)] z-(--z-devtools)'
    : layer === 'app'
      ? cx('fixed inset-0', opaque ? 'bg-bg' : 'bg-[rgba(4,9,18,0.7)]', closable ? 'z-(--z-app-modal)' : 'z-(--z-blocker)')
      : 'absolute inset-0 bg-[rgba(4,9,18,0.6)] z-(--z-stage-modal)';
  const fixedWidth = xl ? 'w-[min(920px,calc(100%-32px))]' : wide ? 'w-[560px]' : narrow ? 'w-[min(400px,calc(100%-32px))]' : 'w-[480px]';
  const hasAbove = layer === 'app' && Boolean(above);
  const hasAside = layer === 'stage' && Boolean(aside);
  const heightCls = height
    ? mobileHeight
      ? `${HEIGHT_CLASS[height].replace(' mobile:h-auto', '')} ${MOBILE_HEIGHT_CLASS[mobileHeight]}`
      : (mobileFixed ? HEIGHT_FIXED_MOBILE[height] : HEIGHT_CLASS[height])
    : undefined;
  const stageBounds = cx(
    'max-h-[calc(100%-32px)] flex flex-col',
    worldmap
      ? 'pf-modal-worldmap'
      : xl
        ? 'w-[min(920px,calc(100%-32px))]'
        : md
          ? 'w-[min(680px,calc(100%-32px))]'
          : sm
            ? 'w-[min(480px,calc(100%-32px))]'
            : width === 420
              ? 'w-[min(420px,calc(100%-32px))]'
              : 'w-[min(400px,calc(100%-32px))]',
    'mobile:w-[calc(100%-48px)] mobile:max-h-[calc(100%-48px)]',
    heightCls,
  );
  const box = isFixed
    ? cx(
        'relative flex flex-col max-h-[80vh] mobile:max-h-[calc(100dvh-48px)]',
        !frameless && 'pf-frame shadow-panel p-4',
        hasAbove ? 'w-full' : cx(fixedWidth, 'max-w-[90vw] mobile:w-[calc(100%-48px)] mobile:max-w-none'),
      )
    : hasAside
      ? 'w-full min-h-0 flex flex-col flex-1'
      : stageBounds;
  // 앱 모달은 자기를 연 층 바로 위에 쌓인다. 창을 연 층이 정한 자리(useWindowHost)에 포털하므로 창마다 층 값을 따로 정하지 않는다.
  // 기본은 게임 화면의 창 층 자리(호출한 곳이 게임 화면 바깥이어도 탭 줄 아래에 놓인다)이고, 시트처럼 창 층 위에 따로 놓인 층 안에서 연 창은 그 층의 자리에 그려진다.
  // 개발 도구 창은 개발 도구 패널의 clip-path와 쌓임 맥락을 벗어나도록 document.body로 포털한다.
  const windowHost = useWindowHost();
  const inSlot = useInWindowSlot();
  const panelTitleId = useId();
  const [hasPanelTitle, setHasPanelTitle] = useState(false);
  const registerTitle = useCallback(() => setHasPanelTitle(true), []);
  const titleCtx = useMemo(() => (title ? null : { id: panelTitleId, register: registerTitle }), [title, panelTitleId, registerTitle]);
  const dialogNode = (
    <div className={cx(box, className)} onClick={e => e.stopPropagation()}
         role="dialog" aria-modal="true"
         aria-label={title}
         aria-labelledby={!title && hasPanelTitle ? panelTitleId : undefined}>
      {/* 앱·개발 도구 모달의 닫기 X — 스테이지 모달은 내용(Panel)이 자기 X를 가진다 */}
      {isFixed && !frameless && closable && <CloseButton onClose={onClose} className="top-3 right-3" />}
      {!frameless && title && <PageTitle className={cx(isFixed ? 'pr-6' : 'mb-2', bare && 'mb-2')}>{title}</PageTitle>}
      {isFixed && header && <div className="shrink-0">{header}</div>}
      {isFixed && !bare ? (
        <div className={cx(APP_BODY, fill && 'flex flex-col')}>
          {/* 제목과 본문 첫 자식 사이의 간격 8px — 빈 블록의 margin이 첫 자식의 margin과 겹쳐 둘 중 큰 값이 된다(제목이 본문 안에 있던 때와 같다) */}
          {title && <div aria-hidden className="mb-2" />}
          {children}
        </div>
      ) : children}
      {isFixed && footer && <div className="shrink-0">{footer}</div>}
    </div>
  );
  const modal = (
    <ModalTitleContext.Provider value={titleCtx}>
      <div className={cx(backdrop, 'flex items-center justify-center animate-window-in')}
           onClick={closable ? onClose : undefined}>
        {hasAbove ? (
          <div className={cx(fixedWidth, 'max-w-[90vw] mobile:w-[calc(100%-48px)] mobile:max-w-none flex flex-col items-start gap-3.5 mobile:gap-3')}>
            {above}
            {dialogNode}
          </div>
        ) : hasAside ? (
          <div className={cx('relative', stageBounds)}>
            {dialogNode}
            <ModalTitleContext.Provider value={null}>
              <div className="hidden @min-[880px]:block absolute top-0 left-[calc(100%+10px)]"
                   onClick={e => e.stopPropagation()}>
                {aside}
              </div>
            </ModalTitleContext.Provider>
          </div>
        ) : dialogNode}
      </div>
    </ModalTitleContext.Provider>
  );
  if (layer === 'stage') return modal;
  if (layer === 'devtools') return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
  if (windowHost) return createPortal(modal, windowHost);
  // 층의 자리가 아직 만들어지지 않은 첫 렌더에는 그리지 않는다(제자리에 그렸다가 옮기면 창 안의 상태가 사라진다)
  return inSlot ? null : modal;
}
