// 공지 구역 — 전체 폭 목록 카드 + 우측 상단 새 공지 등록 버튼으로 동작하며, 버튼이나 수정 클릭 시에만 작성 폼을 연다.
import { useEffect, useRef, useState } from 'react';
import type { NoticeItem } from '../../../../game/rules/live';
import Badge from '../../../ui/Badge';
import Button from '../../../ui/Button';
import ButtonRow from '../../../ui/ButtonRow';
import DataTable from '../../../ui/DataTable';
import EmptyState from '../../../ui/EmptyState';
import Field from '../../../ui/Field';
import Inset from '../../../ui/Inset';
import Modal from '../../../ui/Modal';
import ModalCard from '../../../ui/ModalCard';
import Note from '../../../ui/Note';
import { stripNoticeMarkdown } from '../../../ui/noticeMarkdownText';
import SectionTitle from '../../../ui/SectionTitle';
import Skeleton from '../../../ui/Skeleton';
import TextArea from '../../../ui/TextArea';
import TextInput from '../../../ui/TextInput';
import { useDialogs } from '../../../ui/useDialogs';
import { NoticeModalCard } from '../../overlays/live/NoticeModal';
import { NoticeBanner } from '../../overlays/live/NoticeStack';
import { fmtDT, isoToLocalInput, toLocalInputValue } from '../../../../features/admin/model/metrics';
import { readAdminNotices } from '../../../../features/admin/service/queries';
import { adminKeys } from '../../../../features/admin/service/queryKeys';
import { useAdminNotices } from '../../../../features/admin/service/useAdminNotices';
import { useAdminQuery } from '../../../../features/admin/service/useAdminQuery';
import type { AdminNoticeRow } from '../../../../features/admin/model/types';
import { useAdminAuth } from '../../../../features/admin/service/accessContext';
import { nextNoticeBoundaryMs, NOTICE_BODY_MAX, NOTICE_TITLE_MAX, normalizeNoticeDraft } from '../../../../features/live/model/notice';
import { AdminCard, AdminSplit, AdminTableWrap, TabState } from '../layout';

const NO_NOTICES: AdminNoticeRow[] = [];
const BODY_PREVIEW_CHARS = 70;
const currentNowMs = () => Date.now();

type NoticeStatus = '활성' | '예약' | '마감';

const STATUS_TONE: Record<NoticeStatus, 'gold' | 'accent' | 'dim'> = {
  활성: 'gold',
  예약: 'accent',
  마감: 'dim',
};

function noticeStatusOf(notice: Pick<AdminNoticeRow, 'startsAt' | 'endsAt'>, now: number): NoticeStatus {
  const start = Date.parse(notice.startsAt);
  const end = Date.parse(notice.endsAt);
  if (Number.isFinite(start) && now < start) return '예약';
  if (Number.isFinite(end) && now < end) return '활성';
  return '마감';
}

function localInputToIso(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : '';
}

function bodyPreview(body: string): { summary: string; truncated: boolean } {
  const firstLine = body.split('\n')[0] ?? '';
  const chars = [...firstLine];
  if (body.includes('\n') || chars.length > BODY_PREVIEW_CHARS) {
    return { summary: `${chars.slice(0, BODY_PREVIEW_CHARS).join('')}...`, truncated: true };
  }
  return { summary: body, truncated: false };
}

type MarkdownFormatKind = 'bold' | 'italic' | 'code' | 'codeblock' | 'list';

function applyMarkdownFormat(
  text: string,
  start: number,
  end: number,
  kind: MarkdownFormatKind,
): { nextText: string; selectStart: number; selectEnd: number } {
  const selected = text.slice(start, end);
  const before = text.slice(0, start);
  const after = text.slice(end);
  const needsLeadingNewline = start > 0 && text[start - 1] !== '\n';

  if (kind === 'bold' || kind === 'italic' || kind === 'code') {
    const marker = kind === 'bold' ? '**' : kind === 'italic' ? '*' : '`';
    const content = selected || (kind === 'code' ? '코드' : '텍스트');
    const inserted = `${marker}${content}${marker}`;
    const nextStart = start + marker.length;
    return {
      nextText: `${before}${inserted}${after}`,
      selectStart: nextStart,
      selectEnd: nextStart + content.length,
    };
  }

  if (kind === 'codeblock') {
    const prefix = needsLeadingNewline ? '\n```\n' : '```\n';
    const content = selected || '코드';
    const suffix = after.length > 0 && after[0] !== '\n' ? '\n```\n' : '\n```';
    const nextStart = start + prefix.length;
    return {
      nextText: `${before}${prefix}${content}${suffix}${after}`,
      selectStart: nextStart,
      selectEnd: nextStart + content.length,
    };
  }

  const prefix = needsLeadingNewline ? '\n' : '';
  const suffix = after.length > 0 && after[0] !== '\n' ? '\n' : '';
  if (selected) {
    const formatted = selected
      .split('\n')
      .map(line => (line.startsWith('- ') ? line : `- ${line}`))
      .join('\n');
    const nextStart = start + prefix.length;
    return {
      nextText: `${before}${prefix}${formatted}${suffix}${after}`,
      selectStart: nextStart,
      selectEnd: nextStart + formatted.length,
    };
  }
  const placeholder = '항목';
  const inserted = `${prefix}- ${placeholder}${suffix}`;
  const nextStart = start + prefix.length + 2;
  return {
    nextText: `${before}${inserted}${after}`,
    selectStart: nextStart,
    selectEnd: nextStart + placeholder.length,
  };
}

const DRAFT_ERROR_TEXT: Record<'bad-title' | 'bad-body' | 'bad-window', string> = {
  'bad-title': `제목은 1자 이상 ${NOTICE_TITLE_MAX}자 이하로 입력해 주세요.`,
  'bad-body': `본문은 1자 이상 ${NOTICE_BODY_MAX}자 이하로 입력해 주세요.`,
  'bad-window': '시작 시각과 마감 시각을 확인해 주세요. 마감 시각은 시작 시각보다 뒤여야 해요.',
};

export default function NoticesTab() {
  const { access } = useAdminAuth();
  const granted = access === 'granted';
  const noticesQuery = useAdminQuery(adminKeys.notices, readAdminNotices, granted);
  const writeNotice = useAdminNotices();
  const notices = noticesQuery.data ?? NO_NOTICES;
  const { confirm, dialogs } = useDialogs();

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [startsInput, setStartsInput] = useState(() => toLocalInputValue(Date.now()));
  const [endsInput, setEndsInput] = useState(() => toLocalInputValue(Date.now() + 24 * 3600_000));
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<number>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

  const insertFormat = (kind: MarkdownFormatKind) => {
    const el = bodyRef.current;
    const start = el?.selectionStart ?? body.length;
    const end = el?.selectionEnd ?? body.length;
    const { nextText, selectStart, selectEnd } = applyMarkdownFormat(body, start, end, kind);
    setBody(nextText);
    setFailure(null);
    setDone(null);
    requestAnimationFrame(() => {
      const target = bodyRef.current;
      if (!target) return;
      target.focus();
      target.setSelectionRange(selectStart, selectEnd);
    });
  };

  const resetForm = () => {
    const current = Date.now();
    setEditingId(null);
    setTitle('');
    setBody('');
    setStartsInput(toLocalInputValue(current));
    setEndsInput(toLocalInputValue(current + 24 * 3600_000));
  };

  const openCreate = () => {
    resetForm();
    setFailure(null);
    setDone(null);
    setFormOpen(true);
  };

  const closeForm = () => {
    if (busy) return;
    resetForm();
    setFailure(null);
    setFormOpen(false);
  };

  const startEdit = (n: AdminNoticeRow) => {
    setEditingId(n.id);
    setTitle(n.title);
    setBody(n.body);
    setStartsInput(isoToLocalInput(n.startsAt));
    setEndsInput(isoToLocalInput(n.endsAt));
    setFailure(null);
    setDone(null);
    setFormOpen(true);
  };

  const toggleExpand = (id: number) => {
    setExpandedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const submit = async () => {
    setFailure(null);
    setDone(null);
    const normalized = normalizeNoticeDraft({
      title,
      body,
      startsAt: localInputToIso(startsInput),
      endsAt: localInputToIso(endsInput),
    });
    if (!normalized.ok) {
      setFailure(DRAFT_ERROR_TEXT[normalized.code]);
      return;
    }
    const editing = editingId !== null;
    const ok = await confirm({
      layer: 'app',
      title: editing ? '공지 수정 저장' : '공지 등록',
      confirmLabel: editing ? '저장' : '등록',
      body: editing
        ? `'${normalized.draft.title}' 공지 수정을 저장하면 게임의 공지 목록에 바로 반영돼요.`
        : `'${normalized.draft.title}' 공지를 등록하면 게임의 공지 목록에 바로 반영돼요.`,
    });
    if (!ok) return;
    setBusy(true);
    try {
      if (editingId !== null) {
        await writeNotice({ op: 'update', id: editingId, ...normalized.draft });
        setDone('공지를 수정했어요.');
      } else {
        await writeNotice({ op: 'create', ...normalized.draft });
        setDone('새 공지를 등록했어요.');
      }
      setNow(currentNowMs());
      resetForm();
      setFormOpen(false);
    } catch (e) {
      setFailure(String((e as { message?: unknown }).message ?? e));
    } finally {
      setBusy(false);
    }
  };

  const handleEnd = async (n: AdminNoticeRow) => {
    const ok = await confirm({
      layer: 'app',
      title: '공지 즉시 마감',
      confirmLabel: '즉시 마감',
      body: `'${n.title}' 공지를 지금 바로 마감할까요?`,
    });
    if (!ok) return;
    setBusyId(n.id);
    setFailure(null);
    setDone(null);
    try {
      await writeNotice({ op: 'end', id: n.id });
      setNow(currentNowMs());
      setDone('공지를 마감했어요.');
    } catch (e) {
      setFailure(String((e as { message?: unknown }).message ?? e));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (n: AdminNoticeRow) => {
    const ok = await confirm({
      layer: 'app',
      title: '공지 삭제',
      confirmLabel: '삭제',
      body: `'${n.title}' 공지를 삭제할까요? 삭제한 공지는 되돌릴 수 없어요.`,
    });
    if (!ok) return;
    setBusyId(n.id);
    setFailure(null);
    setDone(null);
    try {
      await writeNotice({ op: 'delete', id: n.id });
      if (editingId === n.id) closeForm();
      setDone('공지를 삭제했어요.');
    } catch (e) {
      setFailure(String((e as { message?: unknown }).message ?? e));
    } finally {
      setBusyId(null);
    }
  };

  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const delay = nextNoticeBoundaryMs(notices, now);
    if (delay === null) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(delay, 2_147_483_647));
    return () => clearTimeout(timer);
  }, [notices, now]);

  const previewNotice: NoticeItem = {
    id: editingId ?? 0,
    title: title.trim() || '공지 제목 미리보기',
    body: body || '본문을 입력하면 이곳에 실제 게임 내 공지 모양으로 표시돼요.',
    startsAt: localInputToIso(startsInput) || new Date(now).toISOString(),
    endsAt: localInputToIso(endsInput) || new Date(now + 24 * 3600_000).toISOString(),
    createdAt: new Date(now).toISOString(),
  };

  return (
    <>
      <TabState error={noticesQuery.error} onRetry={noticesQuery.refresh} />
      {!granted && <Note className="my-0">운영 DB에 연결하거나 admins에 등록하면 채워져요.</Note>}
      {!formOpen && failure && <Note tone="warn" className="my-0">{failure}</Note>}
      {done && <Note className="my-0">{done}</Note>}

      {formOpen && (
        <Modal layer="app" xl bare frameless onClose={closeForm}>
          <ModalCard
            title={editingId !== null ? '공지 수정' : '새 공지'}
            onClose={busy ? undefined : closeForm}
            confirm={(
              <ButtonRow>
                <Button size="sm" variant="ghost" disabled={busy} onClick={closeForm}>취소</Button>
                <Button size="sm" variant="primary" disabled={!granted || busy} onClick={() => void submit()}>
                  {editingId !== null ? '수정 저장' : '공지 등록'}
                </Button>
              </ButtonRow>
            )}
          >
            <AdminSplit variant="2">
              <div className="flex flex-col gap-3">
                <Field label="제목" hint={`최대 ${NOTICE_TITLE_MAX}자`}>
                  <TextInput
                    value={title}
                    maxLength={NOTICE_TITLE_MAX}
                    onChange={e => { setTitle(e.target.value); setFailure(null); setDone(null); }}
                  />
                </Field>
                <AdminSplit variant="2">
                  <Field label="시작 시각">
                    <TextInput
                      type="datetime-local"
                      value={startsInput}
                      onChange={e => { setStartsInput(e.target.value); setFailure(null); setDone(null); }}
                    />
                  </Field>
                  <Field label="마감 시각">
                    <TextInput
                      type="datetime-local"
                      value={endsInput}
                      onChange={e => { setEndsInput(e.target.value); setFailure(null); setDone(null); }}
                    />
                  </Field>
                </AdminSplit>
                <div className="flex flex-1 flex-col gap-1.5">
                  <Inset
                    tone="base"
                    role="toolbar"
                    aria-label="마크다운 빠른 서식"
                    className="flex flex-wrap items-center gap-1 p-1.5"
                  >
                    <Button type="button" size="xs" onClick={() => insertFormat('bold')}>굵게</Button>
                    <Button type="button" size="xs" onClick={() => insertFormat('italic')}>기울임</Button>
                    <Button type="button" size="xs" onClick={() => insertFormat('code')}>인라인 코드</Button>
                    <Button type="button" size="xs" onClick={() => insertFormat('codeblock')}>코드블록</Button>
                    <Button type="button" size="xs" onClick={() => insertFormat('list')}>목록</Button>
                  </Inset>
                  <Field label="본문" hint={`최대 ${NOTICE_BODY_MAX}자`}>
                    <TextArea
                      ref={bodyRef}
                      rows={10}
                      className="min-h-[220px] flex-1"
                      value={body}
                      maxLength={NOTICE_BODY_MAX}
                      onChange={e => { setBody(e.target.value); setFailure(null); setDone(null); }}
                    />
                  </Field>
                </div>
                {failure && <Note tone="warn" className="my-0">{failure}</Note>}
              </div>

              <Inset tone="deep" className="flex flex-col gap-3 p-3">
                <SectionTitle className="my-0">게임 내 공지 미리보기</SectionTitle>
                <div className="flex flex-col gap-1.5">
                  <span className="text-2xs font-bold text-text-dim">상단 공지 배너</span>
                  <NoticeBanner notice={previewNotice} onDismiss={() => {}} />
                </div>
                <div className="flex flex-1 flex-col gap-1.5">
                  <span className="text-2xs font-bold text-text-dim">공지사항 창</span>
                  <Inset tone="base" className="flex min-h-[220px] flex-1 flex-col">
                    <NoticeModalCard notice={previewNotice} />
                  </Inset>
                </div>
              </Inset>
            </AdminSplit>
          </ModalCard>
        </Modal>
      )}

      <AdminCard
        title={`공지 목록 (${notices.length})`}
        actions={(
          <Button size="sm" variant="primary" disabled={!granted} onClick={openCreate}>
            새 공지 등록
          </Button>
        )}
      >
        {granted && noticesQuery.loading ? (
          <div role="status" aria-label="공지 목록을 불러오는 중" className="flex flex-col gap-2 p-3">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        ) : notices.length === 0 ? (
          <EmptyState message="등록된 공지가 없어요." />
        ) : (
        <AdminTableWrap scroll>
          <DataTable>
            <thead>
              <tr>
                <th className="text-left">내용</th>
                <th className="text-left">기간</th>
                <th className="text-left">상태</th>
                <th className="text-left">조치</th>
              </tr>
            </thead>
            <tbody>
              {notices.map(n => {
                const status = noticeStatusOf(n, now);
                const plainBody = stripNoticeMarkdown(n.body);
                const preview = bodyPreview(plainBody);
                const expanded = expandedIds.has(n.id);
                return (
                  <tr key={n.id}>
                    <td className="align-top text-xs min-w-[180px]">
                      <div className="font-bold text-text">{n.title}</div>
                      <div className="mt-1 whitespace-pre-wrap text-text-dim break-words">
                        {expanded || !preview.truncated ? plainBody : preview.summary}
                      </div>
                      {preview.truncated && (
                        <Button
                          size="xs"
                          variant="ghost"
                          className="mt-1"
                          onClick={() => toggleExpand(n.id)}
                        >
                          {expanded ? '접기' : '펼치기'}
                        </Button>
                      )}
                    </td>
                    <td className="align-top text-2xs text-text-dim whitespace-nowrap">
                      <div>{`시작 ${fmtDT(n.startsAt)}`}</div>
                      <div>{`마감 ${fmtDT(n.endsAt)}`}</div>
                    </td>
                    <td className="align-top">
                      <Badge tone={STATUS_TONE[status]} size="xs">{status}</Badge>
                    </td>
                    <td className="align-top">
                      <div className="flex flex-wrap gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={!granted || busyId === n.id}
                          onClick={() => startEdit(n)}
                        >
                          수정
                        </Button>
                        <Button
                          size="sm"
                          disabled={!granted || busyId === n.id}
                          onClick={() => void handleEnd(n)}
                        >
                          즉시 마감
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={!granted || busyId === n.id}
                          onClick={() => void handleDelete(n)}
                        >
                          삭제
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </DataTable>
        </AdminTableWrap>
        )}
      </AdminCard>
      {dialogs}
    </>
  );
}
