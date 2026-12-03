import type { ComponentProps, HTMLAttributes, ReactNode } from 'react';
import Button from '../../ui/Button';
import { cx } from '../../ui/cx';
import Inset from '../../ui/Inset';
import { NOTCH_SM } from '../../ui/notch';
import type { GlyphId } from '../../ui/PixelIcon';

export type DevSectionKey =
  | 'scenarios'
  | 'moveStats'
  | 'fishingIdle'
  | 'bountyRelic'
  | 'kitchenFortune'
  | 'wardrobeAch'
  | 'guildSocial'
  | 'eventsSystem';

export interface DevSectionMeta {
  readonly key: DevSectionKey;
  readonly label: string;
  readonly icon: GlyphId;
  readonly keywords: string;
}

export const DEV_SECTIONS: readonly DevSectionMeta[] = [
  {
    key: 'scenarios',
    label: '원클릭 시나리오',
    icon: 'sparkle',
    keywords: '시나리오 프리셋 패키지 v0.20 신콘텐츠 네임드 결투 방치 복귀 보고서 유물 비교 길드 샌드박스 운세 출항 게스트 승격 약관',
  },
  {
    key: 'moveStats',
    label: '이동과 스탯',
    icon: 'compass',
    keywords: '이동 순간이동 거점 항구 해역 배 낚싯대 골드 명성 파워 스탯 낮 밤 시간 시각 슬라이더 마을 부산항 마닐라항 마리아나 해구 대회장',
  },
  {
    key: 'fishingIdle',
    label: '낚시와 방치',
    icon: 'fish',
    keywords: '낚시 캐치 판정 입질 돌연변이 가방 물고기 어종 방치 시뮬레이터 정산 복귀 보고서 어군 도감 미끼 자동',
  },
  {
    key: 'bountyRelic',
    label: '수배와 유물',
    icon: 'target',
    keywords: '수배 현상금 의뢰 네임드 결투 도전권 조우 강제 상처 실패 유물 재료 해금 강화 레벨 비교 토벌',
  },
  {
    key: 'kitchenFortune',
    label: '부엌과 운세',
    icon: 'lunch',
    keywords: '부엌 요리 도시락 비약 생명의 기운 기운 레시피 조리 슬롯 운세 오늘의 운세 달력 대길 풍어 만월 금비늘 신기루 그림자',
  },
  {
    key: 'wardrobeAch',
    label: '옷장과 업적',
    icon: 'crown',
    keywords: '옷장 모자 의상 코스튬 배 스킨 치장 외형 업적 칭호 누적 보너스 카운터 단계 도감 트로피',
  },
  {
    key: 'guildSocial',
    label: '길드와 소셜',
    icon: 'flag',
    keywords: '길드 샌드박스 길드장 길드원 탈퇴 기부 스킬 초대 친구 소셜 우편 우편함 차단 랭킹 채팅',
  },
  {
    key: 'eventsSystem',
    label: '이벤트와 시스템',
    icon: 'gear',
    keywords: '이벤트 삼총사 강태공 선수권 대회 행운왕 랭킹 공지 채팅 운영자 배지 튜토리얼 업데이트 소식 차단 모달 약관 동의 무결성 계정 승격 초기화 게스트 스냅샷 백업 복원 이사 코드 관리자 대시보드',
  },
];

/** 공백 구분 토큰이 대상 키워드에 모두 포함되는지 판정한다 */
export function matchesDevQuery(query: string, keywords: string): boolean {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return true;
  const haystack = keywords.toLowerCase();
  return trimmed.split(/\s+/).every(token => haystack.includes(token));
}

/** 8개 탭과 셸이 공통으로 쓰는 직각 픽셀 노치 소형 버튼 클래스 */
export const DEV_BTN_CLS = cx(
  NOTCH_SM,
  'min-h-[26px] px-2 py-1 text-2xs font-semibold leading-tight whitespace-nowrap',
);

export function DevSection({
  title,
  right,
  hint,
  className,
  children,
}: {
  title: string;
  right?: ReactNode;
  hint?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Inset border="line" className={cx('p-3 flex flex-col gap-2.5', className)}>
      <div className="flex flex-col gap-1 border-b border-line-dim/70 pb-2">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <span className="text-xs font-bold text-text tracking-wide">{title}</span>
          {right && <div className="flex items-center gap-1.5 shrink-0">{right}</div>}
        </div>
        {hint && <p className="text-2xs text-text-dim leading-snug">{hint}</p>}
      </div>
      {children}
    </Inset>
  );
}

export function DevSubBlock({
  title,
  right,
  className,
  children,
}: {
  title?: string;
  right?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cx('border-t border-line-dim/70 pt-2 flex flex-col gap-1.5', className)}>
      {(title || right) && (
        <div className="flex items-center justify-between gap-2 min-w-0">
          {title ? <DevLabel>{title}</DevLabel> : <span />}
          {right && <div className="flex items-center gap-1.5 shrink-0">{right}</div>}
        </div>
      )}
      {children}
    </div>
  );
}

export function DevChipRow({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx('flex flex-wrap items-center gap-1.5', className)} {...rest}>
      {children}
    </div>
  );
}

export function DevLabel({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <span className={cx('text-2xs font-medium text-text-dim shrink-0', className)}>
      {children}
    </span>
  );
}

export interface DevChipButtonProps extends Omit<ComponentProps<typeof Button>, 'size'> {
  active?: boolean;
}

export function DevChipButton({
  active,
  variant = 'default',
  type = 'button',
  pressed,
  className,
  ...props
}: DevChipButtonProps) {
  return (
    <Button
      type={type}
      size="xs"
      variant={variant}
      pressed={active ?? pressed}
      className={cx(DEV_BTN_CLS, className)}
      {...props}
    />
  );
}
