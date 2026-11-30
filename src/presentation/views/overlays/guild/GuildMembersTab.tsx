import { useState } from 'react';
import {
  GUILD_ERROR_TEXT, GUILD_LEAVE_COOLDOWN_NOTE, dailyContributionRows, leaveConfirm, memberActions, memberConfirm,
  memberRows, splitMembers,
} from '../../../../features/guild/model/guild';
import type { MemberRow } from '../../../../features/guild/model/guild';
import type { ArtifactHolder } from '../../../../game/rules/artifactLevel';
import Badge from '../../../ui/Badge';
import Button from '../../../ui/Button';
import { cx } from '../../../ui/cx';
import { NOTCH_SM } from '../../../ui/notch';
import ProgressCount from '../../../ui/ProgressCount';
import TableBox from '../../../ui/TableBox';
import DataTable from '../../../ui/DataTable';
import Tip, { TipBullets, TipList } from '../../../ui/Tip';
import type { GuildAsk, GuildPartProps } from './guildProps';

// 길드원 탭: 길드원 표(접속 점, 이름, 오늘 기여, 누적 기여, 기부)와 맨 아래 한 줄(초대 링크, 떠나기). 고유 코드는 관리 탭에 있다.
// 길드장에게는 다른 길드원 행 끝에 관리 버튼이 있고, 누르면 행 아래로 넘기기와 내보내기가 펼쳐진다.
// 관리 칸은 역할과 무관하게 같은 크기로 두어, 길드장이든 길드원이든 표의 크기가 같다.
export default function GuildMembersTab({ guild, me, busy, ask, artifacts, onOpenInviteKeys }: GuildPartProps & {
  ask: GuildAsk;
  artifacts: ArtifactHolder;
  /** 초대 링크 창을 연다 */
  onOpenInviteKeys: () => void;
}) {
  /** 관리 메뉴를 펼친 길드원 */
  const [menu, setMenu] = useState<string | null>(null);
  const active = splitMembers(guild.members).active;
  const askAndClose: GuildAsk = c => { setMenu(null); ask(c); };
  const leaveSpec = leaveConfirm(guild, me);
  const needsHandover = leaveSpec === null;
  const leaveButton = (
    <Button size="sm" variant="ghost" disabled={busy || needsHandover} onClick={() => { if (leaveSpec) ask(leaveSpec); }}>
      길드 떠나기
    </Button>
  );

  return (
    <div className="flex flex-col gap-3 flex-1 min-h-0">
      <TableBox className="flex-1 min-h-0 px-3 pb-2">
        <DataTable cols={[null, '4rem', '5rem', '7rem', '2rem']} nameMin="11rem">
          <thead>
            <tr className="sticky top-0 bg-[color-mix(in_oklab,var(--c-bg)_45%,var(--c-surface))] text-2xs text-text-dim">
              <th className="h-8 text-left font-normal border-b border-line">이름</th>
              <th className="h-8 px-2 text-right font-normal border-b border-line">
                <Tip text={<TipList rows={dailyContributionRows(artifacts)} note={<TipBullets items={['하루 상한이에요.', '매일 새로 세요.']} />} />}>오늘 기여</Tip>
              </th>
              <th className="h-8 px-2 text-right font-normal border-b border-line">누적 기여</th>
              <th className="h-8 px-2 text-right font-normal border-b border-line">기부</th>
              <th className="h-8 border-b border-line" aria-label="관리" />
            </tr>
          </thead>
          <tbody>
            {memberRows(guild, me).map((row, i) => {
              const target = active.find(m => m.uid === row.uid);
              const can = target ? memberActions(guild, me, target) : { kick: false, handover: false };
              const open = menu === row.uid;
              return (
                <MemberLine key={row.uid} row={row} first={i === 0} busy={busy} open={open}
                            onToggle={can.kick || can.handover ? () => setMenu(open ? null : row.uid) : null}
                            onHandover={can.handover && target ? () => askAndClose(memberConfirm(guild, target, 'handover')) : null}
                            onKick={can.kick && target ? () => askAndClose(memberConfirm(guild, target, 'kick')) : null} />
              );
            })}
          </tbody>
        </DataTable>
      </TableBox>
      <div className="min-h-8 shrink-0 pt-1.5 border-t border-line flex items-center justify-between gap-2 flex-wrap">
        <span className="text-2xs text-text-dim">{GUILD_LEAVE_COOLDOWN_NOTE}</span>
        <span className="flex items-center gap-2">
          <Button size="sm" variant="primary" disabled={busy} onClick={onOpenInviteKeys}>초대 링크</Button>
          {needsHandover ? <Tip wraps text={GUILD_ERROR_TEXT['handover-first']}>{leaveButton}</Tip> : leaveButton}
        </span>
      </div>
    </div>
  );
}

/** 길드원 한 행과, 펼쳤을 때 그 아래 관리 동작 행 */
function MemberLine({ row, first, busy, open, onToggle, onHandover, onKick }: {
  row: MemberRow; first: boolean; busy: boolean; open: boolean;
  /** 할 수 있는 관리 동작이 없으면 null이고, 그 칸은 비워 둔다 */
  onToggle: (() => void) | null;
  onHandover: (() => void) | null;
  onKick: (() => void) | null;
}) {
  const line = cx('h-9', !first && 'border-t border-line/60');
  return (
    <>
      <tr>
        <td className={line}>
          <span className="flex items-center gap-2 min-w-0">
            <Tip plain text={row.online ? '접속 중' : '접속 안 함'} className="flex">
              <span className={cx('size-2 shrink-0', row.online ? 'bg-accent' : 'bg-line')} aria-label={row.online ? '접속 중' : '접속 안 함'} />
            </Tip>
            <b className={cx('truncate', row.me ? 'text-gold' : 'font-normal')}>{row.name}</b>
            {row.leader && <Badge>길드장</Badge>}
          </span>
        </td>
        <td className={cx(line, 'px-2 text-right text-xs')}><ProgressCount value={row.today} /></td>
        <td className={cx(line, 'px-2 text-right text-xs')}><ProgressCount value={row.total} /></td>
        <td className={cx(line, 'px-2 text-right text-xs')}><ProgressCount value={row.gave} /></td>
        <td className={cx(line, 'text-center')}>
          {onToggle && (
            <Button size="xs" pressed={open} aria-pressed={undefined} aria-expanded={open}
                    aria-label={`${row.name} 관리`} onClick={onToggle}
                    className={cx('size-6 p-0 inline-flex items-center justify-center gap-0.5 flex-col', NOTCH_SM)}>
              <span className="size-[3px] bg-text-dim" /><span className="size-[3px] bg-text-dim" /><span className="size-[3px] bg-text-dim" />
            </Button>
          )}
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={5} className="h-11">
            <span className="flex justify-end gap-2 pr-8">
              {onHandover && <Button size="sm" disabled={busy} onClick={onHandover}>길드장 넘기기</Button>}
              {onKick && <Button size="sm" disabled={busy} onClick={onKick}>내보내기</Button>}
            </span>
          </td>
        </tr>
      )}
    </>
  );
}
