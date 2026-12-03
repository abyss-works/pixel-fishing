import { useContext, useState } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import type { GameState } from '../../../game/rules/logic';
import type { GuildState } from '../../../platform/api/types';
import type {
  DevAccountInfo,
  DevBlockerPreview,
  DevOverlayTarget,
  DevUiBridge,
} from '../../../features/devtools/model/bridge';
import type { useDevTools } from '../../../features/devtools/service/useDevTools';
import Badge from '../../ui/Badge';
import LinkButton from '../../ui/LinkButton';
import { copyText } from '../../ui/copyText';
import {
  DEV_BTN_CLS,
  DevChipButton,
  DevChipRow,
  DevLabel,
  DevSection,
  DevSubBlock,
  matchesDevQuery,
} from './DevSection';

export interface TabGuildSocialProps {
  game: GameState;
  tools: ReturnType<typeof useDevTools>;
  accountInfo: DevAccountInfo;
  query: string;
  onAutoCollapse: () => void;
  previewBlocker?: DevBlockerPreview | null;
  onPreviewBlocker?: (modal: DevBlockerPreview | null) => void;
  openOverlay?: (target: DevOverlayTarget, arg?: string) => void;
  bridgeRef?: { current: DevUiBridge | null };
}

type GuildRoleSnapshot = 'none' | 'member' | 'leader';

interface InviteKeyDisplay {
  expired: boolean;
  code: string | null;
  key: string | null;
  urlPath: string | null;
  msg: string;
}

interface GeneratedCodeDisplay {
  label: string;
  tone: 'gold' | 'danger' | 'accent';
  code: string | null;
  msg: string;
}

const GUILD_LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
const GUILD_BONUS_RANKS = [1, 2, 3, 4, 5] as const;

const ROLE_LABELS: Record<GuildRoleSnapshot, string> = {
  none: '비소속',
  member: '길드원',
  leader: '길드장',
};

function readStringField(data: Record<string, unknown> | undefined, keys: readonly string[]): string | null {
  if (!data) return null;
  for (const key of keys) {
    const val = data[key];
    if (typeof val === 'string' && val.trim().length > 0) return val.trim();
  }
  return null;
}

function resolveInviteDisplay(
  expired: boolean,
  msg: string,
  data?: Record<string, unknown>,
): InviteKeyDisplay {
  const code = readStringField(data, ['code', 'guildCode']);
  const key = readStringField(data, ['key', 'inviteKey']);
  const rawPath = readStringField(data, ['path', 'urlPath', 'url']);
  const urlPath = rawPath ?? (code && key ? `/g/${code}#${key}` : code ? `/g/${code}` : null);
  return { expired, code, key, urlPath, msg };
}

/** 7구역: 길드와 소셜 */
export default function TabGuildSocial({
  tools,
  accountInfo,
  query,
  onAutoCollapse,
  openOverlay,
  bridgeRef,
}: TabGuildSocialProps) {
  const queryClient = useContext(QueryClientContext);
  const [lastRole, setLastRole] = useState<GuildRoleSnapshot | null>(null);
  const [activeLevel, setActiveLevel] = useState<number | null>(null);
  const [activeBonusRank, setActiveBonusRank] = useState<number | null>(null);
  const [inviteResult, setInviteResult] = useState<InviteKeyDisplay | null>(null);
  const [codeResult, setCodeResult] = useState<GeneratedCodeDisplay | null>(null);

  const cachedGuild = accountInfo.uid
    ? queryClient?.getQueryData<GuildState>(['guild', accountInfo.uid])
    : undefined;
  const resolvedRole: GuildRoleSnapshot | null = lastRole
    ?? (cachedGuild !== undefined
      ? (cachedGuild.guild ? (cachedGuild.guild.role === 'leader' ? 'leader' : 'member') : 'none')
      : null);
  const guildStatusText = resolvedRole ? ROLE_LABELS[resolvedRole] : '길드 상태 확인';

  const showGuild = matchesDevQuery(
    query,
    '길드 1인 샌드박스 소속 비소속 길드원 길드장 공개 더미 시딩 정리 레벨 보너스 더미 길드원 가입 신청 당일 제한 리셋 초대 키 링크 guild sandbox invite',
  );
  const showFriends = matchesDevQuery(query, '친구 요청 차단 봇 목록 friend block');
  const showMail = matchesDevQuery(
    query,
    '테스트 우편 4종 공지 재화 코스메틱 모자 강태공 코스튬 배 스킨 뗏목 우편함 비우기 mail',
  );
  const showCodes = matchesDevQuery(query, '쿠폰 활성 만료 지원 코드 생성 사용 기록 초기화 coupon relief');

  const handleJoinRole = (role: GuildRoleSnapshot, memberCount?: number) => {
    const label = role === 'none'
      ? '비소속 전환'
      : role === 'leader'
        ? '다인 길드장 전환'
        : '다인 길드원 전환';
    void tools.runQa(
      { op: 'guild.joinSandbox', role, ...(memberCount !== undefined ? { memberCount } : {}) },
      label,
    ).then(res => {
      if (res.ok) setLastRole(role);
    });
  };

  const handleOpenGuild = () => {
    if (openOverlay) {
      openOverlay('guild');
    } else if (bridgeRef?.current) {
      bridgeRef.current.openOverlay('guild');
    } else {
      tools.pushLog(false, '길드 창을 열 수 없습니다 (화면 브리지 미연결)');
      return;
    }
    onAutoCollapse();
  };

  const handleCreateInvite = (expired: boolean) => {
    void tools.runQa(
      { op: 'guild.createInvite', expired },
      expired ? '만료 초대 키 발급' : '유효 초대 키 발급',
    ).then(res => {
      if (res.ok) {
        setInviteResult(resolveInviteDisplay(expired, res.msg, res.data));
      }
    });
  };

  const copyInvitePath = async (path: string) => {
    const ok = await copyText(path);
    tools.pushLog(ok, ok ? `초대 경로 복사 (${path})` : '초대 경로 복사에 실패했습니다.');
  };

  const handleResetCouponHistory = () => {
    void tools.runScenario('쿠폰 사용 기록 초기화', async () => {
      await tools.runCommand('coupons.clearStatic', {}, '정적 쿠폰 기록 초기화');
      const res = await tools.runQa({ op: 'codes.resetMine' }, '서버 코드 사용 기록 초기화');
      return res.ok;
    });
  };

  const handleCreateTestCode = (kind: 'coupon-active' | 'coupon-expired' | 'relief') => {
    const meta: Record<typeof kind, { label: string; tone: 'gold' | 'danger' | 'accent' }> = {
      'coupon-active': { label: '활성 쿠폰', tone: 'gold' },
      'coupon-expired': { label: '만료 쿠폰', tone: 'danger' },
      relief: { label: '지원 코드', tone: 'accent' },
    };
    const info = meta[kind];
    void tools.runQa({ op: 'codes.createTest', kind }, `${info.label} 생성`).then(res => {
      if (res.ok) {
        const code = readStringField(res.data, ['code', 'couponCode', 'reliefCode']);
        setCodeResult({ label: info.label, tone: info.tone, code, msg: res.msg });
      }
    });
  };

  const copyCode = async (code: string) => {
    const ok = await copyText(code);
    tools.pushLog(ok, ok ? `코드 복사 (${code})` : '코드 복사에 실패했습니다.');
  };

  return (
    <div className="flex flex-col gap-3">
      {accountInfo.isGuest && (
        <div className="bg-bg border border-orange/60 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Badge tone="orange" size="xs">게스트</Badge>
            <span className="text-2xs text-text-dim">
              길드, 친구, 우편, 코드 테스트는 정식 계정 승격 후 사용할 수 있습니다.
            </span>
          </div>
          <DevChipButton
            disabled={tools.busy}
            onClick={() => void tools.promoteTestAccount()}
          >
            정식 계정 승격
          </DevChipButton>
        </div>
      )}

      {showGuild && (
        <DevSection
          title="길드 1인 샌드박스"
          right={<Badge tone="guild" size="xs">{guildStatusText}</Badge>}
          hint="혼자서 길드 소속, 레벨, 보너스, 가입 신청, 초대 링크 흐름을 바로 시험할 수 있습니다."
        >
          <DevChipRow>
            <DevChipButton
              active={resolvedRole === 'none'}
              disabled={tools.busy}
              onClick={() => handleJoinRole('none')}
            >
              비소속
            </DevChipButton>
            <DevChipButton
              active={resolvedRole === 'member'}
              disabled={tools.busy}
              onClick={() => handleJoinRole('member', 4)}
            >
              다인 길드원
            </DevChipButton>
            <DevChipButton
              active={resolvedRole === 'leader'}
              disabled={tools.busy}
              onClick={() => handleJoinRole('leader', 4)}
            >
              다인 길드장
            </DevChipButton>
            <DevChipButton
              variant="primary"
              disabled={tools.busy}
              onClick={handleOpenGuild}
            >
              길드 창 열기
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'guild.seedPublic' }, '공개 길드 4종 시딩')}
            >
              공개 길드 4종 시딩
            </DevChipButton>
            <DevChipButton
              variant="ghost"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'guild.seedPublic', clean: true }, '공개 길드 정리')}
            >
              공개 길드 정리
            </DevChipButton>
          </DevChipRow>

          <DevSubBlock title="레벨과 공용 보너스">
            <DevChipRow>
              <DevLabel>레벨</DevLabel>
              {GUILD_LEVELS.map(lv => (
                <DevChipButton
                  key={lv}
                  active={activeLevel === lv}
                  disabled={tools.busy}
                  onClick={() =>
                    void tools.runQa({ op: 'guild.setLevel', level: lv }, `길드 레벨 Lv.${lv}`).then(res => {
                      if (res.ok) setActiveLevel(lv);
                    })}
                >
                  Lv.{lv}
                </DevChipButton>
              ))}
            </DevChipRow>
            <DevChipRow>
              <DevLabel>보너스</DevLabel>
              {GUILD_BONUS_RANKS.map(rank => (
                <DevChipButton
                  key={rank}
                  active={activeBonusRank === rank}
                  disabled={tools.busy}
                  onClick={() =>
                    void tools.runQa({ op: 'guild.setBonuses', rank }, `공용 보너스 ${rank}단계`).then(res => {
                      if (res.ok) setActiveBonusRank(rank);
                    })}
                >
                  {rank}단계
                </DevChipButton>
              ))}
            </DevChipRow>
          </DevSubBlock>

          <DevSubBlock title="구성원, 신청, 제한 및 초대 키">
            <DevChipRow>
              <DevLabel>더미 길드원</DevLabel>
              <DevChipButton
                disabled={tools.busy}
                onClick={() => void tools.runQa({ op: 'guild.addDummyMembers', count: 1 }, '더미 길드원 +1명')}
              >
                +1
              </DevChipButton>
              <DevChipButton
                disabled={tools.busy}
                onClick={() => void tools.runQa({ op: 'guild.addDummyMembers', count: 3 }, '더미 길드원 +3명')}
              >
                +3
              </DevChipButton>
              <DevChipButton
                variant="ghost"
                disabled={tools.busy}
                onClick={() => void tools.runQa({ op: 'guild.addDummyMembers', count: -1 }, '더미 길드원 -1명')}
              >
                -1
              </DevChipButton>
              <DevChipButton
                disabled={tools.busy}
                onClick={() => void tools.runQa({ op: 'guild.seedRequests', count: 2 }, '가입 신청 +2건')}
              >
                가입 신청 +2
              </DevChipButton>
              <DevChipButton
                variant="ghost"
                disabled={tools.busy}
                onClick={() => void tools.runQa({ op: 'guild.resetLimits' }, '당일 제한 리셋')}
              >
                당일 제한 리셋
              </DevChipButton>
            </DevChipRow>

            <DevChipRow>
              <DevChipButton disabled={tools.busy} onClick={() => handleCreateInvite(false)}>
                유효 초대 키 발급
              </DevChipButton>
              <DevChipButton variant="ghost" disabled={tools.busy} onClick={() => handleCreateInvite(true)}>
                만료 초대 키 발급
              </DevChipButton>
            </DevChipRow>

            {inviteResult && (
              <div className="bg-bg border border-line-dim p-2 flex flex-col gap-1 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge tone={inviteResult.expired ? 'danger' : 'gold'} size="xs">
                    {inviteResult.expired ? '만료 초대 키' : '유효 초대 키'}
                  </Badge>
                  {inviteResult.urlPath && (
                    <DevChipRow>
                      <DevChipButton variant="ghost" onClick={() => void copyInvitePath(inviteResult.urlPath!)}>
                        경로 복사
                      </DevChipButton>
                      <LinkButton
                        size="xs"
                        href={inviteResult.urlPath}
                        target="_blank"
                        rel="noopener noreferrer"
                        variant="ghost"
                        className={DEV_BTN_CLS}
                      >
                        새 탭 열기
                      </LinkButton>
                    </DevChipRow>
                  )}
                </div>
                {inviteResult.code && (
                  <div className="flex items-center gap-1.5 text-2xs">
                    <span className="text-text-dim shrink-0">초대 코드:</span>
                    <span className="text-text select-all break-all">{inviteResult.code}</span>
                  </div>
                )}
                {inviteResult.key && (
                  <div className="flex items-center gap-1.5 text-2xs">
                    <span className="text-text-dim shrink-0">초대 키:</span>
                    <span className="text-text select-all break-all">{inviteResult.key}</span>
                  </div>
                )}
                {inviteResult.urlPath && (
                  <div className="flex items-center gap-1.5 text-2xs">
                    <span className="text-text-dim shrink-0">URL 경로:</span>
                    <span className="text-gold select-all break-all">{inviteResult.urlPath}</span>
                  </div>
                )}
                {!inviteResult.code && !inviteResult.urlPath && (
                  <span className="text-2xs text-text-dim">{inviteResult.msg}</span>
                )}
              </div>
            )}
          </DevSubBlock>
        </DevSection>
      )}

      {showFriends && (
        <DevSection title="친구와 차단">
          <DevChipRow>
            <DevLabel>친구</DevLabel>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'friends.seed', mode: 'incoming' }, '받은 친구 요청 생성')}
            >
              받은 요청 생성
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'friends.seed', mode: 'accepted' }, '친구 즉시 추가')}
            >
              즉시 친구 추가
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'friends.seed', mode: 'outgoing' }, '보낸 친구 요청 생성')}
            >
              보낸 요청 생성
            </DevChipButton>
            <DevChipButton
              variant="ghost"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'friends.seed', mode: 'clear' }, '친구 목록 비우기')}
            >
              친구 비우기
            </DevChipButton>
          </DevChipRow>

          <DevSubBlock>
            <DevChipRow>
              <DevLabel>차단</DevLabel>
              <DevChipButton
                disabled={tools.busy}
                onClick={() => void tools.runQa({ op: 'blocks.seed', mode: 'add' }, '테스트 봇 차단 추가')}
              >
                테스트 봇 차단 추가
              </DevChipButton>
              <DevChipButton
                variant="ghost"
                disabled={tools.busy}
                onClick={() => void tools.runQa({ op: 'blocks.seed', mode: 'clear' }, '차단 목록 비우기')}
              >
                차단 목록 비우기
              </DevChipButton>
            </DevChipRow>
          </DevSubBlock>
        </DevSection>
      )}

      {showMail && (
        <DevSection
          title="테스트 우편 4종"
          hint="내 우편함으로 첨부 우편을 즉시 발송하거나 우편함을 비울 수 있습니다."
        >
          <DevChipRow>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'mail.sendTest', preset: 'notice' }, '공지 우편 발송')}
            >
              공지 우편
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'mail.sendTest', preset: 'rewards' }, '재화 우편 발송')}
            >
              재화 우편
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'mail.sendTest', preset: 'cosmetics' }, '코스메틱 우편 발송')}
            >
              코스메틱 우편
            </DevChipButton>
            <DevChipButton
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'mail.sendTest', preset: 'boatSkin' }, '배 스킨 우편 발송')}
            >
              배 스킨 우편
            </DevChipButton>
            <DevChipButton
              variant="danger"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'mail.clearMine' }, '내 우편함 비우기')}
            >
              우편함 비우기
            </DevChipButton>
          </DevChipRow>
        </DevSection>
      )}

      {showCodes && (
        <DevSection title="쿠폰과 지원 코드">
          <DevChipRow>
            <DevChipButton disabled={tools.busy} onClick={() => handleCreateTestCode('coupon-active')}>
              활성 쿠폰 생성
            </DevChipButton>
            <DevChipButton variant="ghost" disabled={tools.busy} onClick={() => handleCreateTestCode('coupon-expired')}>
              만료 쿠폰 생성
            </DevChipButton>
            <DevChipButton disabled={tools.busy} onClick={() => handleCreateTestCode('relief')}>
              지원 코드 생성
            </DevChipButton>
            <DevChipButton variant="ghost" disabled={tools.busy} onClick={handleResetCouponHistory}>
              내 사용 기록 초기화
            </DevChipButton>
          </DevChipRow>

          {codeResult && (
            <div className="bg-bg border border-line-dim p-2 flex flex-col gap-1 text-xs">
              <div className="flex items-center justify-between gap-2">
                <Badge tone={codeResult.tone} size="xs">{codeResult.label}</Badge>
                {codeResult.code && (
                  <DevChipButton variant="ghost" onClick={() => void copyCode(codeResult.code!)}>
                    코드 복사
                  </DevChipButton>
                )}
              </div>
              {codeResult.code && (
                <div className="flex items-center gap-1.5 text-2xs">
                  <span className="text-text-dim shrink-0">생성 코드:</span>
                  <span className="text-gold select-all break-all">{codeResult.code}</span>
                </div>
              )}
              <span className="text-2xs text-text-dim">{codeResult.msg}</span>
            </div>
          )}
        </DevSection>
      )}

      {!showGuild && !showFriends && !showMail && !showCodes && (
        <p className="py-6 text-center text-xs text-text-dim">
          검색 조건에 맞는 길드와 소셜 항목이 없습니다.
        </p>
      )}
    </div>
  );
}
