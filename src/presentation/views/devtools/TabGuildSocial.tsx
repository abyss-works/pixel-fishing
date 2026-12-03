import { useState } from 'react';
import type { GameState } from '../../../game/rules/logic';
import type {
  DevAccountInfo,
  DevBlockerPreview,
  DevOverlayTarget,
  DevUiBridge,
} from '../../../features/devtools/model/bridge';
import type { useDevTools } from '../../../features/devtools/service/useDevTools';
import Badge from '../../ui/Badge';
import Button from '../../ui/Button';
import Divider from '../../ui/Divider';
import Inset from '../../ui/Inset';
import LinkButton from '../../ui/LinkButton';
import Note from '../../ui/Note';
import Select from '../../ui/Select';
import TitledCell from '../../ui/TitledCell';
import { copyText } from '../../ui/copyText';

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
const GUILD_BONUS_RANKS = [1, 3, 5] as const;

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

function GuildSandboxSection({
  tools,
  guildLevel,
  setGuildLevel,
  inviteResult,
  onCreateInvite,
  onOpenGuild,
}: {
  tools: ReturnType<typeof useDevTools>;
  guildLevel: number;
  setGuildLevel: (level: number) => void;
  inviteResult: InviteKeyDisplay | null;
  onCreateInvite: (expired: boolean) => void;
  onOpenGuild: () => void;
}) {
  const copyInvitePath = async (path: string) => {
    const ok = await copyText(path);
    tools.pushLog(ok, ok ? `초대 경로 복사 (${path})` : '초대 경로 복사 실패 (클립보드 차단)');
  };

  return (
    <TitledCell title="길드 1인 샌드박스">
      <Inset border="line" className="p-2.5 flex flex-col gap-2.5">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-text-dim">공개 길드 목록 테스트 세트</span>
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="xs"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'guild.seedPublic' }, '더미 길드 4종 생성')}
            >
              더미 길드 4종 생성 (자유·승인·닫힘·만석)
            </Button>
            <Button
              size="xs"
              variant="ghost"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'guild.seedPublic', clean: true }, '더미 길드 정리')}
            >
              더미 길드 정리
            </Button>
          </div>
        </div>

        <Divider className="my-0" />

        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-text-dim">내 소속 원클릭 전환</span>
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="xs"
              variant="ghost"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'guild.joinSandbox', role: 'none' }, '비소속으로 탈퇴')}
            >
              비소속으로 탈퇴
            </Button>
            <Button
              size="xs"
              disabled={tools.busy}
              onClick={() => void tools.runQa(
                { op: 'guild.joinSandbox', role: 'member', memberCount: 4 },
                '다인 길드 길드원으로 가입',
              )}
            >
              다인 길드 길드원으로 가입
            </Button>
            <Button
              size="xs"
              disabled={tools.busy}
              onClick={() => void tools.runQa(
                { op: 'guild.joinSandbox', role: 'leader', memberCount: 4 },
                '다인 길드 길드장으로 생성(4명)',
              )}
            >
              다인 길드 길드장으로 생성(4명)
            </Button>
            <Button size="xs" variant="primary" disabled={tools.busy} onClick={onOpenGuild}>
              길드 창 열기
            </Button>
          </div>
        </div>

        <Divider className="my-0" />

        <div className="flex flex-col gap-2">
          <span className="text-xs text-text-dim">내 길드 구성·성장 제어</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-2xs text-text-dim">더미 길드원</span>
            <Button
              size="xs"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'guild.addDummyMembers', count: 2 }, '더미 길드원 +2명')}
            >
              +2명
            </Button>
            <Button
              size="xs"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'guild.addDummyMembers', count: 5 }, '더미 길드원 +5명')}
            >
              +5명
            </Button>
            <Button
              size="xs"
              variant="ghost"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'guild.addDummyMembers', count: -2 }, '더미 길드원 -2명')}
            >
              -2명
            </Button>
            <Divider vertical />
            <span className="text-2xs text-text-dim">가입 신청</span>
            <Button
              size="xs"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'guild.seedRequests', count: 3 }, '가입 신청 +3건 넣기')}
            >
              +3건 넣기
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-2xs text-text-dim">길드 레벨</span>
            <Select
              compact="sm"
              value={String(guildLevel)}
              aria-label="길드 레벨 선택"
              onChange={e => setGuildLevel(Number(e.target.value))}
            >
              {GUILD_LEVELS.map(lv => (
                <option key={lv} value={String(lv)}>Lv.{lv}</option>
              ))}
            </Select>
            <Button
              size="xs"
              disabled={tools.busy}
              onClick={() => void tools.runQa(
                { op: 'guild.setLevel', level: guildLevel },
                `길드 레벨 Lv.${guildLevel} 적용`,
              )}
            >
              적용
            </Button>
            <Divider vertical />
            <span className="text-2xs text-text-dim">공용 보너스 5종</span>
            {GUILD_BONUS_RANKS.map(rank => (
              <Button
                key={rank}
                size="xs"
                disabled={tools.busy}
                onClick={() => void tools.runQa(
                  { op: 'guild.setBonuses', rank },
                  `길드 공용 보너스 5종 ${rank}단계`,
                )}
              >
                {rank}단계
              </Button>
            ))}
          </div>

          <div>
            <Button
              size="xs"
              variant="ghost"
              disabled={tools.busy}
              onClick={() => void tools.runQa(
                { op: 'guild.resetLimits' },
                '일일 기여·개명·초기화 횟수 리셋',
              )}
            >
              일일 기여·개명·초기화 횟수 리셋
            </Button>
          </div>
        </div>

        <Divider className="my-0" />

        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-text-dim">초대 링크 확인 창 테스트</span>
          <div className="flex flex-wrap gap-1.5">
            <Button size="xs" disabled={tools.busy} onClick={() => onCreateInvite(false)}>
              유효 초대 키 발급
            </Button>
            <Button size="xs" variant="ghost" disabled={tools.busy} onClick={() => onCreateInvite(true)}>
              만료 초대 키 발급
            </Button>
          </div>
          {inviteResult && (
            <Inset tone="deep" border="line-dim" className="p-2 flex flex-col gap-1 text-xs">
              <div className="flex items-center justify-between gap-2">
                <Badge tone={inviteResult.expired ? 'danger' : 'gold'} size="xs">
                  {inviteResult.expired ? '만료 초대 키' : '유효 초대 키'}
                </Badge>
                {inviteResult.urlPath && (
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => void copyInvitePath(inviteResult.urlPath!)}
                    >
                      경로 복사
                    </Button>
                    <LinkButton
                      href={inviteResult.urlPath}
                      target="_blank"
                      rel="noopener noreferrer"
                      variant="ghost"
                      className="text-2xs px-1.5 py-0.5"
                    >
                      새 탭 열기
                    </LinkButton>
                  </div>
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
            </Inset>
          )}
        </div>
      </Inset>
    </TitledCell>
  );
}

function GuildFriendsBlocksSection({
  tools,
}: {
  tools: ReturnType<typeof useDevTools>;
}) {
  return (
    <TitledCell title="친구와 차단">
      <Inset border="line" className="p-2.5 flex flex-col gap-2.5">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-text-dim">친구 시나리오</span>
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="xs"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'friends.seed', mode: 'incoming' }, '받은 요청 생성')}
            >
              받은 요청 생성
            </Button>
            <Button
              size="xs"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'friends.seed', mode: 'accepted' }, '친구 즉시 추가')}
            >
              친구 즉시 추가
            </Button>
            <Button
              size="xs"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'friends.seed', mode: 'outgoing' }, '보낸 요청 생성')}
            >
              보낸 요청 생성
            </Button>
            <Button
              size="xs"
              variant="ghost"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'friends.seed', mode: 'clear' }, '친구 전체 비우기')}
            >
              친구 전체 비우기
            </Button>
          </div>
        </div>

        <Divider className="my-0" />

        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-text-dim">차단 시나리오</span>
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="xs"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'blocks.seed', mode: 'add' }, '테스트 봇 차단 추가')}
            >
              테스트 봇 차단 추가
            </Button>
            <Button
              size="xs"
              variant="ghost"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'blocks.seed', mode: 'clear' }, '차단 목록 비우기')}
            >
              차단 목록 비우기
            </Button>
          </div>
        </div>
      </Inset>
    </TitledCell>
  );
}

function GuildMailCodesSection({
  tools,
  codeResult,
  onResetCouponHistory,
  onCreateTestCode,
}: {
  tools: ReturnType<typeof useDevTools>;
  codeResult: GeneratedCodeDisplay | null;
  onResetCouponHistory: () => void;
  onCreateTestCode: (kind: 'coupon-active' | 'coupon-expired' | 'relief') => void;
}) {
  const copyCode = async (code: string) => {
    const ok = await copyText(code);
    tools.pushLog(ok, ok ? `코드 복사 (${code})` : '코드 복사 실패 (클립보드 차단)');
  };

  return (
    <TitledCell title="우편함과 쿠폰·지원 코드">
      <Inset border="line" className="p-2.5 flex flex-col gap-2.5">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-text-dim">내게 즉시 테스트 우편 발송</span>
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="xs"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'mail.sendTest', preset: 'notice' }, '공지 우편 발송')}
            >
              공지 우편
            </Button>
            <Button
              size="xs"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'mail.sendTest', preset: 'rewards' }, '골드·재화·비약 우편 발송')}
            >
              골드·재화·비약 우편
            </Button>
            <Button
              size="xs"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'mail.sendTest', preset: 'cosmetics' }, '모자·강태공 코스튬 우편 발송')}
            >
              모자·강태공 코스튬 우편
            </Button>
            <Button
              size="xs"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'mail.sendTest', preset: 'boatSkin' }, '강태공 뗏목 배 스킨 우편 발송')}
            >
              강태공 뗏목 배 스킨 우편
            </Button>
            <Button
              size="xs"
              variant="ghost"
              disabled={tools.busy}
              onClick={() => void tools.runQa({ op: 'mail.clearMine' }, '내 우편함 비우기')}
            >
              내 우편함 비우기
            </Button>
          </div>
        </div>

        <Divider className="my-0" />

        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-text-dim">쿠폰·지원 코드</span>
          <div className="flex flex-wrap gap-1.5">
            <Button size="xs" variant="ghost" disabled={tools.busy} onClick={onResetCouponHistory}>
              쿠폰 사용 기록 초기화
            </Button>
            <Button size="xs" disabled={tools.busy} onClick={() => onCreateTestCode('coupon-active')}>
              활성 쿠폰 생성
            </Button>
            <Button size="xs" variant="ghost" disabled={tools.busy} onClick={() => onCreateTestCode('coupon-expired')}>
              만료 쿠폰 생성
            </Button>
            <Button size="xs" disabled={tools.busy} onClick={() => onCreateTestCode('relief')}>
              지원 코드 생성
            </Button>
          </div>

          {codeResult && (
            <Inset tone="deep" border="line-dim" className="p-2 flex flex-col gap-1 text-xs">
              <div className="flex items-center justify-between gap-2">
                <Badge tone={codeResult.tone} size="xs">{codeResult.label}</Badge>
                {codeResult.code && (
                  <Button size="xs" variant="ghost" onClick={() => void copyCode(codeResult.code!)}>
                    코드 복사
                  </Button>
                )}
              </div>
              {codeResult.code && (
                <div className="flex items-center gap-1.5 text-2xs">
                  <span className="text-text-dim shrink-0">생성 코드:</span>
                  <span className="text-gold select-all break-all">{codeResult.code}</span>
                </div>
              )}
              <span className="text-2xs text-text-dim">{codeResult.msg}</span>
            </Inset>
          )}
        </div>
      </Inset>
    </TitledCell>
  );
}

/** 7구역: 길드와 소셜 QA 스튜디오 탭 */
export default function TabGuildSocial({
  tools,
  accountInfo,
  query,
  onAutoCollapse,
  openOverlay,
  bridgeRef,
}: TabGuildSocialProps) {
  const [guildLevel, setGuildLevel] = useState<number>(5);
  const [inviteResult, setInviteResult] = useState<InviteKeyDisplay | null>(null);
  const [codeResult, setCodeResult] = useState<GeneratedCodeDisplay | null>(null);

  const q = query.trim().toLowerCase();
  const matches = (keywords: string) => !q || keywords.toLowerCase().includes(q);

  const showGuild = matches(
    '길드 샌드박스 공개 더미 소속 가입 탈퇴 길드장 길드원 신청 레벨 보너스 기여 개명 초기화 초대 링크 키 guild sandbox invite',
  );
  const showFriends = matches('친구 요청 차단 봇 friend block');
  const showMailCodes = matches(
    '우편함 우편 공지 골드 재화 비약 모자 강태공 코스튬 뗏목 배 스킨 쿠폰 지원 코드 mail coupon relief',
  );

  const handleOpenGuild = () => {
    if (openOverlay) {
      openOverlay('guild');
    } else if (bridgeRef?.current) {
      bridgeRef.current.openOverlay('guild');
    } else {
      tools.pushLog(false, '길드 창 열기 실패 — 화면 브리지 미연결');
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

  return (
    <div className="flex flex-col gap-3">
      {accountInfo.isGuest && (
        <Inset border="gold" tone="deep" className="p-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Badge tone="gold" size="xs">게스트</Badge>
            <span className="text-2xs text-text-dim">
              길드·친구·우편·코드 QA는 정식 계정 승격 후 동작한다.
            </span>
          </div>
          <Button
            size="xs"
            variant="primary"
            disabled={tools.busy}
            onClick={() => void tools.promoteTestAccount()}
          >
            정식 계정 승격
          </Button>
        </Inset>
      )}

      {showGuild && (
        <GuildSandboxSection
          tools={tools}
          guildLevel={guildLevel}
          setGuildLevel={setGuildLevel}
          inviteResult={inviteResult}
          onCreateInvite={handleCreateInvite}
          onOpenGuild={handleOpenGuild}
        />
      )}

      {showFriends && <GuildFriendsBlocksSection tools={tools} />}

      {showMailCodes && (
        <GuildMailCodesSection
          tools={tools}
          codeResult={codeResult}
          onResetCouponHistory={handleResetCouponHistory}
          onCreateTestCode={handleCreateTestCode}
        />
      )}

      {!showGuild && !showFriends && !showMailCodes && (
        <Note size="xs" className="my-0">검색 조건에 맞는 길드·소셜 항목이 없다.</Note>
      )}
    </div>
  );
}
