// 우편 구역 — 60:40 2열 작업대(좌 60% 칩 기반 수신자·작성 + 우 40% 실시간 수신 미리보기 및 최근 발송 요약)로 구성한다.
// 상세 보기에서는 하단에 전체 보낸 우편 상세 표를 펼친다. 보내기는 미리보기 확인 뒤에만 열린다.
import { useEffect, useMemo, useState } from 'react';
import Badge from '../../../ui/Badge';
import BoatSkinBadge from '../../../ui/BoatSkinBadge';
import Button from '../../../ui/Button';
import DataTable from '../../../ui/DataTable';
import Field from '../../../ui/Field';
import FilePickerButton from '../../../ui/FilePickerButton';
import { fmtGold } from '../../../ui/format';
import HatBadge from '../../../ui/HatBadge';
import Inset from '../../../ui/Inset';
import ItemBadge from '../../../ui/ItemBadge';
import CostumeBadge from '../../../ui/CostumeBadge';
import OutfitBadge from '../../../ui/OutfitBadge';
import Modal from '../../../ui/Modal';
import Note from '../../../ui/Note';
import NumberStepper from '../../../ui/NumberStepper';
import SelectList from '../../../ui/SelectList';
import Subheading from '../../../ui/Subheading';
import TextArea from '../../../ui/TextArea';
import TextInput from '../../../ui/TextInput';
import { useDialogs } from '../../../ui/useDialogs';
import { fmtDT } from '../../../../features/admin/model/metrics';
import {
  BOAT_SKIN_SOURCE_LABEL,
  COSTUME_SOURCE_LABEL,
  HAT_SOURCE_LABEL,
  MAIL_ATTACHMENT_ACCEPT,
  MAIL_PROBLEM_TEXT,
  MAX_MAIL_BATCH_TOTAL_GOLD,
  STACKABLE_ITEM_KIND_LABEL,
  addMailBoatSkin,
  addMailCostume,
  addMailHat,
  addRecipient,
  boatSkinDisplayName,
  costumeDisplayName,
  findStackableItem,
  formatAttachmentBytes,
  formatMailBoatSkinsSummary,
  formatMailCostumesSummary,
  formatMailHatsSummary,
  formatMailItemsSummary,
  parseRecipients,
  removeMailAttachment,
  removeMailBoatSkin,
  removeMailCostume,
  removeMailHat,
  removeRecipient,
  resolveHatDisplay,
  searchAttachableBoatSkins,
  searchAttachableCostumes,
  searchAttachableHats,
  searchAttachableItems,
  searchRecipients,
  upsertMailAttachment,
  validateMailAttachmentFile,
} from '../../../../features/admin/model/mailDraft';
import type { MailItemAttachment } from '../../../../features/admin/model/mailDraft';
import { ITEM_CAP } from '../../../../features/inventory/model/items';
import { adminIdentityLookup, adminUserLabel } from '../../../../features/admin/model/adminViews';
import { filterSentMails, sentMailStatus } from '../../../../features/admin/model/sentMailView';
import { readAdminMails, readAdminUsers, searchAdminUsers, uploadAdminMailAttachment } from '../../../../features/admin/service/queries';
import type { writeAdminMail } from '../../../../features/admin/service/queries';
import { useAdminMailWriter } from '../../../../features/admin/service/useAdminMail';
import { adminKeys } from '../../../../features/admin/service/queryKeys';
import { useAdminQuery } from '../../../../features/admin/service/useAdminQuery';
import type { AdminSentMailRow, AdminUserRow, MailImageAttachment } from '../../../../features/admin/model/types';
import { useAdminAuth } from '../../../../features/admin/service/accessContext';
import { AdminCard, AdminQueueItem, AdminSplit, AdminTableWrap, TabState } from '../layout';
import SentMailCard from '../SentMailCard';
import UserIdentity from '../UserIdentity';
import { useAdminViewMode } from '../viewMode';
import MetricSwitch from '../widgets/MetricSwitch';

type TargetKind = 'users' | 'all';
type Plan = Awaited<ReturnType<typeof writeAdminMail>>;
const NO_MAILS: AdminSentMailRow[] = [];
const NO_USERS: AdminUserRow[] = [];
const RECENT_QUEUE_LIMIT = 6;
const TARGET_MODE_OPTIONS: readonly { key: TargetKind; label: string }[] = [
  { key: 'users', label: '특정 플레이어' },
  { key: 'all', label: '전체 플레이어' },
];
const newDraftKey = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export default function MailTab({ to = null }: {
  /** 받는 사람 입력에 미리 넣을 계정 id */
  to?: string | null;
}) {
  const { access, canViewEmail } = useAdminAuth();
  const { viewMode } = useAdminViewMode();
  const granted = access === 'granted';
  const writeMail = useAdminMailWriter();
  const mailsQuery = useAdminQuery(adminKeys.mails, readAdminMails, granted);
  const usersQuery = useAdminQuery(adminKeys.users, readAdminUsers, granted);
  const mails = mailsQuery.data ?? NO_MAILS;
  const users = usersQuery.data ?? NO_USERS;
  const loading = mailsQuery.loading || usersQuery.loading;
  const error = mailsQuery.error ?? usersQuery.error;
  const refresh = () => {
    mailsQuery.refresh();
    usersQuery.refresh();
  };
  const { confirm, dialogs } = useDialogs();

  const [kind, setKind] = useState<TargetKind>('users');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [recipientText, setRecipientText] = useState(() => (to ? addRecipient('', to) : ''));
  const [showBulkInput, setShowBulkInput] = useState(false);
  const [userDefaultGold, setUserDefaultGold] = useState('0');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [allGold, setAllGold] = useState('0');
  const [attachments, setAttachments] = useState<MailItemAttachment[]>([]);
  const [itemQuery, setItemQuery] = useState('');
  const [itemQty, setItemQty] = useState(1);
  const [itemError, setItemError] = useState<string | undefined>(undefined);
  const [hatAttachments, setHatAttachments] = useState<string[]>([]);
  const [hatQuery, setHatQuery] = useState('');
  const [hatError, setHatError] = useState<string | undefined>(undefined);
  const [costumeAttachments, setCostumeAttachments] = useState<string[]>([]);
  const [costumeQuery, setCostumeQuery] = useState('');
  const [costumeError, setCostumeError] = useState<string | undefined>(undefined);
  const [boatSkinAttachments, setBoatSkinAttachments] = useState<string[]>([]);
  const [boatSkinQuery, setBoatSkinQuery] = useState('');
  const [boatSkinError, setBoatSkinError] = useState<string | undefined>(undefined);
  const [imageAttachment, setImageAttachment] = useState<MailImageAttachment | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [imagePreviewOpen, setImagePreviewOpen] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(newDraftKey);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [mailQuery, setMailQuery] = useState('');
  const [selectedMailId, setSelectedMailId] = useState<number | null>(null);

  useEffect(() => {
    const trimmed = search.trim();
    if (!trimmed) return;
    const timer = setTimeout(() => setDebouncedSearch(trimmed), 200);
    return () => clearTimeout(timer);
  }, [search]);

  const activeSearch = search.trim() ? debouncedSearch : '';
  const userSearchEnabled = granted && activeSearch.length > 0;
  const userSearchQuery = useAdminQuery(
    adminKeys.userSearch(activeSearch),
    () => searchAdminUsers(activeSearch, 15),
    userSearchEnabled,
  );

  const parsed = parseRecipients(recipientText);
  const gold = Number(allGold);
  const defaultGoldNum = Number(userDefaultGold);
  const isSingleUserTarget = kind === 'users' && parsed.recipients.length === 1;
  const effectiveAttachment = isSingleUserTarget ? imageAttachment : null;
  const request = {
    title, body,
    target: kind === 'all' ? { kind: 'all' as const, gold } : { kind: 'users' as const, recipients: parsed.recipients },
    ...(attachments.length > 0 ? { items: attachments } : {}),
    ...(hatAttachments.length > 0 ? { hats: hatAttachments } : {}),
    ...(costumeAttachments.length > 0 ? { costumes: costumeAttachments } : {}),
    ...(boatSkinAttachments.length > 0 ? { boatSkins: boatSkinAttachments } : {}),
    ...(effectiveAttachment ? { attachmentId: effectiveAttachment.id } : {}),
    idempotencyKey,
  };
  const clientTotalGold = kind === 'users' ? parsed.recipients.reduce((sum, r) => sum + r.gold, 0) : null;
  const clientCapExceeded = clientTotalGold !== null && clientTotalGold > MAX_MAIL_BATCH_TOTAL_GOLD;
  const hasEmptyReward = attachments.length === 0
    && hatAttachments.length === 0
    && costumeAttachments.length === 0
    && boatSkinAttachments.length === 0
    && effectiveAttachment === null
    && (kind === 'users' ? parsed.recipients.every(r => r.gold === 0) : gold === 0);
  const inputBad = kind === 'users'
    ? parsed.badLines.length > 0 || parsed.duplicates.length > 0
    : !Number.isSafeInteger(gold) || gold < 0;

  // 입력이 바뀌면 이전 미리보기와 멱등 키를 새로 만든다
  const edit = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setIdempotencyKey(newDraftKey());
    setPlan(null);
    setFailure(null);
    setDone(null);
  };

  const run = async (op: 'preview' | 'send') => {
    setBusy(true);
    setFailure(null);
    setDone(null);
    const itemsSummary = attachments.length > 0 ? formatMailItemsSummary(attachments) : '';
    const hatsSummary = hatAttachments.length > 0 ? formatMailHatsSummary(hatAttachments) : '';
    const costumesSummary = costumeAttachments.length > 0 ? formatMailCostumesSummary(costumeAttachments) : '';
    const boatSkinsSummary = boatSkinAttachments.length > 0 ? formatMailBoatSkinsSummary(boatSkinAttachments) : '';
    const photoAttached = effectiveAttachment !== null;
    try {
      const result = await writeMail(op, request);
      setPlan(op === 'send' ? null : result);
      if (op === 'send') {
        if (result.idempotent) {
          setDone('이미 발송이 완료된 우편 요청이에요. 중복 발송을 건너뛰었어요.');
        } else if (result.problems.length > 0) {
          const extraDupes = result.duplicates?.length
            ? `\n중복된 계정 id:\n${result.duplicates.join('\n')}`
            : '';
          setFailure(`${result.problems.map(p => MAIL_PROBLEM_TEXT[p] ?? p).join(' ')}${extraDupes}`);
        } else {
          setTitle(''); setBody(''); setRecipientText(''); setAllGold('0'); setUserDefaultGold('0');
          setAttachments([]); setItemQuery(''); setItemQty(1); setItemError(undefined);
          setHatAttachments([]); setHatQuery(''); setHatError(undefined);
          setCostumeAttachments([]); setCostumeQuery(''); setCostumeError(undefined);
          setBoatSkinAttachments([]); setBoatSkinQuery(''); setBoatSkinError(undefined);
          setImageAttachment(null); setImageError(null); setImagePreviewOpen(false);
          setIdempotencyKey(newDraftKey());
          const itemSuffix = itemsSummary ? `. 첨부 아이템 ${itemsSummary}` : '';
          const hatSuffix = hatsSummary ? `. 첨부 모자 ${hatsSummary}` : '';
          const costumeSuffix = costumesSummary ? `. 첨부 코스튬 ${costumesSummary}` : '';
          const boatSkinSuffix = boatSkinsSummary ? `. 첨부 배 스킨 ${boatSkinsSummary}` : '';
          const photoSuffix = photoAttached ? '. 기프티콘 사진 1장 첨부' : '';
          setDone(`${result.sent ?? 0}통을 보냈어요. 골드 합계 ${fmtGold(result.preview?.totalGold ?? 0)}${itemSuffix}${hatSuffix}${costumeSuffix}${boatSkinSuffix}${photoSuffix}.`);
        }
      }
    } catch (e) {
      const msg = String((e as { message?: unknown }).message ?? e);
      setFailure(msg.includes('duplicate-mail')
        ? '최근 10분 이내에 같은 내용(제목과 본문과 보상)과 수신자로 보낸 우편이 있어 중복 발송을 막았어요.'
        : msg);
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    if (!plan?.preview || plan.preview.capExceeded || clientCapExceeded) return;
    const itemSuffix = attachments.length > 0 ? `. 첨부 아이템 ${formatMailItemsSummary(attachments)}` : '';
    const hatSuffix = hatAttachments.length > 0 ? `. 첨부 모자 ${formatMailHatsSummary(hatAttachments)}` : '';
    const costumeSuffix = costumeAttachments.length > 0 ? `. 첨부 코스튬 ${formatMailCostumesSummary(costumeAttachments)}` : '';
    const boatSkinSuffix = boatSkinAttachments.length > 0 ? `. 첨부 배 스킨 ${formatMailBoatSkinsSummary(boatSkinAttachments)}` : '';
    const photoSuffix = effectiveAttachment ? '. 기프티콘 사진 1장 첨부' : '';
    const ok = await confirm({
      layer: 'app', title: '우편 보내기', confirmLabel: '보내기',
      body: `${plan.preview.count}명에게 보내요. 골드 합계 ${fmtGold(plan.preview.totalGold)}${itemSuffix}${hatSuffix}${costumeSuffix}${boatSkinSuffix}${photoSuffix}. 보낸 우편은 되돌릴 수 없어요.`,
    });
    if (ok) await run('send');
  };

  const identityOf = adminIdentityLookup([...users, ...(userSearchQuery.data ?? NO_USERS)]);
  const filteredMails = useMemo(() => filterSentMails(mails, users, mailQuery), [mails, users, mailQuery]);
  const recentMails = useMemo(() => mails.slice(0, RECENT_QUEUE_LIMIT), [mails]);
  const selectedMail = selectedMailId === null ? null : (mails.find(m => m.id === selectedMailId) ?? null);
  const found = userSearchEnabled && userSearchQuery.data
    ? userSearchQuery.data.slice(0, 12)
    : searchRecipients(users, search);

  const pick = (uid: string) => {
    const initialGold = Number.isSafeInteger(defaultGoldNum) && defaultGoldNum >= 0 ? defaultGoldNum : 0;
    edit(setRecipientText)(addRecipient(recipientText, uid, initialGold));
    setSearch('');
  };
  const dropRecipient = (uid: string) => {
    edit(setRecipientText)(removeRecipient(recipientText, uid));
  };
  const applyDefaultGoldToAll = () => {
    if (!Number.isSafeInteger(defaultGoldNum) || defaultGoldNum < 0 || parsed.recipients.length === 0) return;
    const next = parsed.recipients.map(r => `${r.userId} ${defaultGoldNum}`).join('\n');
    edit(setRecipientText)(next);
  };

  const foundItems = searchAttachableItems(itemQuery);
  const pickItem = (id: string) => {
    const next = upsertMailAttachment(attachments, id, itemQty);
    if (next.error) {
      setItemError(next.error);
      return;
    }
    setItemError(undefined);
    edit(setAttachments)(next.items);
    setItemQuery('');
  };
  const removeItem = (id: string) => {
    setItemError(undefined);
    edit(setAttachments)(removeMailAttachment(attachments, id));
  };

  const foundHats = searchAttachableHats(hatQuery);
  const pickHat = (id: string) => {
    const next = addMailHat(hatAttachments, id);
    if (next.error) {
      setHatError(next.error);
      return;
    }
    setHatError(undefined);
    edit(setHatAttachments)(next.hats);
    setHatQuery('');
  };
  const removeHat = (id: string) => {
    setHatError(undefined);
    edit(setHatAttachments)(removeMailHat(hatAttachments, id));
  };

  const foundCostumes = searchAttachableCostumes(costumeQuery);
  const pickCostume = (id: string) => {
    const next = addMailCostume(costumeAttachments, id);
    if (next.error) {
      setCostumeError(next.error);
      return;
    }
    setCostumeError(undefined);
    edit(setCostumeAttachments)(next.costumes);
    setCostumeQuery('');
  };
  const removeCostume = (id: string) => {
    setCostumeError(undefined);
    edit(setCostumeAttachments)(removeMailCostume(costumeAttachments, id));
  };

  const foundBoatSkins = searchAttachableBoatSkins(boatSkinQuery);
  const pickBoatSkin = (id: string) => {
    const next = addMailBoatSkin(boatSkinAttachments, id);
    if (next.error) {
      setBoatSkinError(next.error);
      return;
    }
    setBoatSkinError(undefined);
    edit(setBoatSkinAttachments)(next.boatSkins);
    setBoatSkinQuery('');
  };
  const removeBoatSkin = (id: string) => {
    setBoatSkinError(undefined);
    edit(setBoatSkinAttachments)(removeMailBoatSkin(boatSkinAttachments, id));
  };

  const handleSelectImage = async (file: File) => {
    if (!isSingleUserTarget || uploadingImage) return;
    const validationError = validateMailAttachmentFile(file);
    if (validationError) {
      setImageError(validationError);
      return;
    }
    setUploadingImage(true);
    setImageError(null);
    try {
      const uploaded = await uploadAdminMailAttachment(file, file.name);
      edit(setImageAttachment)(uploaded);
    } catch (e) {
      setImageError(String((e as { message?: unknown }).message ?? e));
    } finally {
      setUploadingImage(false);
    }
  };

  const removeImage = () => {
    setImageError(null);
    setImagePreviewOpen(false);
    edit(setImageAttachment)(null);
  };

  const recipientError = [
    parsed.badLines.length > 0 ? `형식이 틀린 줄:\n${parsed.badLines.join('\n')}` : null,
    parsed.duplicates.length > 0 ? `중복된 계정 id:\n${parsed.duplicates.join('\n')}` : null,
  ].filter(Boolean).join('\n') || undefined;
  const visibleProblems = plan?.problems.filter(p => !(p === 'totalGold' && plan.preview?.capExceeded)) ?? [];

  return (
    <>
      <TabState loading={loading && granted} error={error} onRetry={refresh} />
      {!granted && <Note className="my-0">운영 DB에 연결하거나 admins에 등록하면 채워져요.</Note>}

      <AdminSplit variant="60-40" className="items-start">
        <AdminCard
          title="우편 쓰기"
          badge={<Badge tone="accent" size="xs">운영 한도 적용</Badge>}
        >
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <MetricSwitch
                value={kind}
                options={TARGET_MODE_OPTIONS}
                onChange={edit(setKind)}
                ariaLabel="발송 대상 선택"
              />
              {kind === 'users' && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-expanded={showBulkInput}
                  onClick={() => setShowBulkInput(prev => !prev)}
                >
                  {showBulkInput ? '대량 텍스트 입력 접기' : '대량 텍스트 입력'}
                </Button>
              )}
            </div>

            {kind === 'users' ? (
              <Inset tone="deep" className="flex flex-col gap-2.5 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-text-dim">
                    {`수신 대상 선택 (${parsed.recipients.length}명)`}
                  </span>
                </div>

                {parsed.recipients.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5" aria-label="선택된 수신자 칩">
                    {parsed.recipients.map(r => {
                      const label = adminUserLabel(identityOf(r.userId));
                      return (
                        <span key={r.userId} className="inline-flex items-center gap-1">
                          <Badge tone="gold" size="xs">
                            {r.gold > 0 ? `${label} (${fmtGold(r.gold)})` : label}
                          </Badge>
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => dropRecipient(r.userId)}
                            aria-label={`${label} 수신자 제거`}
                          >
                            x
                          </Button>
                        </span>
                      );
                    })}
                  </div>
                ) : (
                  <Note size="2xs" className="my-0">
                    아래에서 플레이어를 검색해 선택하면 수신자 칩으로 추가돼요.
                  </Note>
                )}

                <Field
                  label="계정 찾기"
                  hint={canViewEmail
                    ? '닉네임 또는 이메일 또는 UUID 일부를 입력하고 결과를 누르면 수신자 칩에 더해요.'
                    : '닉네임 또는 UUID 일부를 입력하고 결과를 누르면 수신자 칩에 더해요.'}
                >
                  <TextInput
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    placeholder={canViewEmail ? '닉네임 또는 이메일 또는 UUID 검색' : '닉네임 또는 UUID 검색'}
                  />
                </Field>
                {found.length > 0 && (
                  <SelectList
                    label="검색 결과"
                    items={found}
                    keyOf={u => u.user_id}
                    selectedKey=""
                    onSelect={pick}
                    renderItem={u => <UserIdentity inline user={u} />}
                  />
                )}
                {search.trim() !== '' && !(userSearchEnabled && userSearchQuery.loading) && found.length === 0 && (
                  <Note size="xs" className="my-0">찾는 계정이 없어요.</Note>
                )}

                {(showBulkInput || Boolean(recipientError)) && (
                  <Field label="받는 사람(한 줄에 '계정 id 골드')" error={recipientError}>
                    <TextArea
                      rows={4}
                      value={recipientText}
                      onChange={e => edit(setRecipientText)(e.target.value)}
                      className="font-mono text-xs"
                    />
                  </Field>
                )}
              </Inset>
            ) : (
              <Inset tone="deep" border="gold" className="px-3 py-2 text-xs text-text-dim">
                전체 플레이어 발송 모드예요. 저장 상태가 있고 제재되지 않은 모든 계정에 보내요.
              </Inset>
            )}

            <Field label="제목">
              <TextInput value={title} maxLength={60} onChange={e => edit(setTitle)(e.target.value)} />
            </Field>
            <Field label="본문">
              <TextArea rows={4} value={body} maxLength={2000} onChange={e => edit(setBody)(e.target.value)} />
            </Field>

            <Inset tone="deep" className="flex min-w-0 flex-col gap-2.5 p-3">
              <Subheading className="mb-0 text-text">골드 첨부</Subheading>
              {kind === 'all' ? (
                <div className="w-full max-w-56">
                  <Field label="한 사람당 골드" hint="0 이상 정수">
                    <TextInput inputMode="numeric" value={allGold} onChange={e => edit(setAllGold)(e.target.value)} />
                  </Field>
                </div>
              ) : (
                <div className="flex min-w-0 flex-col gap-2">
                  <div className="w-full max-w-56">
                    <Field label="기본 골드" hint="새 칩을 추가할 때 적용">
                      <TextInput
                        inputMode="numeric"
                        value={userDefaultGold}
                        onChange={e => setUserDefaultGold(e.target.value)}
                      />
                    </Field>
                  </div>
                  {parsed.recipients.length > 0 && (
                    <Button size="xs" variant="ghost" className="self-start" onClick={applyDefaultGoldToAll}>
                      선택된 {parsed.recipients.length}명 일괄 적용
                    </Button>
                  )}
                </div>
              )}
            </Inset>

            <AdminSplit variant="2" className="items-start">
              <Inset as="section" tone="deep" className="flex min-w-0 flex-col gap-3 p-3">
                <Subheading className="mb-0 text-text">아이템 첨부</Subheading>
                <Field label="아이템 찾기">
                  <TextInput
                    value={itemQuery}
                    onChange={e => setItemQuery(e.target.value)}
                    placeholder="이름 또는 종류"
                  />
                </Field>
                <Field label="수량" hint="아이템을 고를 때 적용" error={itemError}>
                  <NumberStepper
                    ariaLabel="아이템"
                    value={itemQty}
                    min={1}
                    max={ITEM_CAP}
                    onChange={v => { setItemQty(v); setItemError(undefined); }}
                    className="self-start"
                  />
                </Field>
                {foundItems.length > 0 && (
                  <SelectList
                    label="아이템 검색 결과"
                    items={foundItems}
                    keyOf={item => item.id}
                    selectedKey=""
                    onSelect={pickItem}
                    renderItem={item => (
                      <span className="flex min-w-0 items-center gap-2">
                        <Badge size="2xs">{STACKABLE_ITEM_KIND_LABEL[item.kind]}</Badge>
                        <ItemBadge id={item.id} />
                      </span>
                    )}
                  />
                )}
                {itemQuery.trim() !== '' && foundItems.length === 0 && (
                  <Note size="xs" className="my-0">찾는 아이템이 없어요.</Note>
                )}
                {attachments.length > 0 && (
                  <div className="flex min-w-0 flex-wrap gap-1.5" aria-label="첨부된 아이템">
                    {attachments.map(att => (
                      <span key={att.id} className="inline-flex min-w-0 items-center gap-1">
                        <ItemBadge id={att.id} qty={att.qty} />
                        <Button
                          size="xs"
                          onClick={() => removeItem(att.id)}
                          aria-label={`${findStackableItem(att.id)?.name ?? att.id} 첨부 빼기`}
                        >
                          빼기
                        </Button>
                      </span>
                    ))}
                  </div>
                )}
              </Inset>

              <div className="flex min-w-0 flex-col gap-3">
              <Inset as="section" tone="deep" className="flex min-w-0 flex-col gap-3 p-3">
                <Subheading className="mb-0 text-text">모자 첨부</Subheading>
                <Field label="모자 찾기" hint="한 번에 한 개씩 첨부돼요." error={hatError}>
                  <TextInput
                    value={hatQuery}
                    onChange={e => { setHatQuery(e.target.value); setHatError(undefined); }}
                    placeholder="모자 이름 또는 출처"
                  />
                </Field>
                {foundHats.length > 0 && (
                  <SelectList
                    label="모자 검색 결과"
                    items={foundHats}
                    keyOf={hat => hat.id}
                    selectedKey=""
                    onSelect={pickHat}
                    renderItem={hat => (
                      <span className="flex min-w-0 items-center gap-2">
                        <Badge size="2xs">{HAT_SOURCE_LABEL[hat.source]}</Badge>
                        <HatBadge id={hat.id} />
                      </span>
                    )}
                  />
                )}
                {hatQuery.trim() !== '' && foundHats.length === 0 && (
                  <Note size="xs" className="my-0">찾는 모자가 없어요.</Note>
                )}
                {hatAttachments.length > 0 && (
                  <div className="flex min-w-0 flex-wrap gap-1.5" aria-label="첨부된 모자">
                    {hatAttachments.map(hatId => (
                      <span key={hatId} className="inline-flex min-w-0 items-center gap-1">
                        <HatBadge id={hatId} />
                        <Button
                          size="xs"
                          onClick={() => removeHat(hatId)}
                          aria-label={`${resolveHatDisplay(hatId).name} 첨부 빼기`}
                        >
                          빼기
                        </Button>
                      </span>
                    ))}
                  </div>
                )}
              </Inset>
              <Inset as="section" tone="deep" className="flex min-w-0 flex-col gap-3 p-3">
                <Subheading className="mb-0 text-text">코스튬 첨부</Subheading>
                <Field label="코스튬 찾기" hint="한 번에 한 개씩 첨부돼요." error={costumeError}>
                  <TextInput
                    value={costumeQuery}
                    onChange={e => { setCostumeQuery(e.target.value); setCostumeError(undefined); }}
                    placeholder="코스튬 이름 또는 출처"
                  />
                </Field>
                {foundCostumes.length > 0 && (
                  <SelectList
                    label="코스튬 검색 결과"
                    items={foundCostumes}
                    keyOf={costume => costume.id}
                    selectedKey=""
                    onSelect={pickCostume}
                    renderItem={costume => (
                      <span className="flex min-w-0 items-center gap-2">
                        <Badge size="2xs">{COSTUME_SOURCE_LABEL[costume.source]}</Badge>
                        <CostumeBadge id={costume.id} />
                      </span>
                    )}
                  />
                )}
                {costumeQuery.trim() !== '' && foundCostumes.length === 0 && (
                  <Note size="xs" className="my-0">찾는 코스튬이 없어요.</Note>
                )}
                {costumeAttachments.length > 0 && (
                  <div className="flex min-w-0 flex-wrap gap-1.5" aria-label="첨부된 코스튬">
                    {costumeAttachments.map(costumeId => (
                      <span key={costumeId} className="inline-flex min-w-0 items-center gap-1">
                        <CostumeBadge id={costumeId} />
                        <Button
                          size="xs"
                          onClick={() => removeCostume(costumeId)}
                          aria-label={`${costumeDisplayName(costumeId)} 첨부 빼기`}
                        >
                          빼기
                        </Button>
                      </span>
                    ))}
                  </div>
                )}
              </Inset>
              <Inset as="section" tone="deep" className="flex min-w-0 flex-col gap-3 p-3">
                <Subheading className="mb-0 text-text">배 스킨 첨부</Subheading>
                <Field label="배 스킨 찾기" hint="한 번에 한 개씩 첨부돼요." error={boatSkinError}>
                  <TextInput
                    value={boatSkinQuery}
                    onChange={e => { setBoatSkinQuery(e.target.value); setBoatSkinError(undefined); }}
                    placeholder="배 스킨 이름 또는 출처"
                  />
                </Field>
                {foundBoatSkins.length > 0 && (
                  <SelectList
                    label="배 스킨 검색 결과"
                    items={foundBoatSkins}
                    keyOf={skin => skin.id}
                    selectedKey=""
                    onSelect={pickBoatSkin}
                    renderItem={skin => (
                      <span className="flex min-w-0 items-center gap-2">
                        <Badge size="2xs">{BOAT_SKIN_SOURCE_LABEL[skin.source]}</Badge>
                        <BoatSkinBadge id={skin.id} />
                      </span>
                    )}
                  />
                )}
                {boatSkinQuery.trim() !== '' && foundBoatSkins.length === 0 && (
                  <Note size="xs" className="my-0">찾는 배 스킨이 없어요.</Note>
                )}
                {boatSkinAttachments.length > 0 && (
                  <div className="flex min-w-0 flex-wrap gap-1.5" aria-label="첨부된 배 스킨">
                    {boatSkinAttachments.map(skinId => (
                      <span key={skinId} className="inline-flex min-w-0 items-center gap-1">
                        <BoatSkinBadge id={skinId} />
                        <Button
                          size="xs"
                          onClick={() => removeBoatSkin(skinId)}
                          aria-label={`${boatSkinDisplayName(skinId)} 첨부 빼기`}
                        >
                          빼기
                        </Button>
                      </span>
                    ))}
                  </div>
                )}
              </Inset>
              </div>
            </AdminSplit>

            <Inset
              as="section"
              tone="deep"
              border={isSingleUserTarget ? 'gold' : 'line'}
              className="flex min-w-0 flex-col gap-2.5 p-3"
              aria-label="기프티콘 사진 첨부"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Subheading className="mb-0 text-text">기프티콘 사진 첨부</Subheading>
                <Badge tone={isSingleUserTarget ? 'accent' : 'danger'} size="2xs">
                  {isSingleUserTarget ? '개별 1명 전용 활성' : '1명 지정 시 활성'}
                </Badge>
              </div>
              {!isSingleUserTarget ? (
                <>
                  <Note tone="warn" size="xs" className="my-0">
                    기프티콘 사진은 특정 1명에게 보낼 때만 첨부할 수 있어요.
                  </Note>
                  <div>
                    <FilePickerButton
                      size="sm"
                      accept={MAIL_ATTACHMENT_ACCEPT}
                      disabled
                      onSelectFile={() => {}}
                    >
                      사진 첨부 불가
                    </FilePickerButton>
                  </div>
                </>
              ) : (
                <>
                  <Note size="2xs" className="my-0">
                    PNG, JPG, WebP 형식의 장당 2MB 이하 이미지만 첨부할 수 있어요. 사진만 단독으로 첨부해 발송할 수도 있어요.
                  </Note>
                  {imageAttachment && (
                    <Inset tone="base" border="gold" className="flex items-center gap-3 p-2.5">
                      <img
                        src={`/api/admin/mail-attachments/${encodeURIComponent(imageAttachment.id)}`}
                        alt={imageAttachment.filename || '첨부 사진 미리보기'}
                        className="h-14 w-14 shrink-0 border border-line bg-bg object-contain"
                      />
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="truncate text-xs font-medium text-text">{imageAttachment.filename}</span>
                        <span className="text-2xs text-text-dim">{formatAttachmentBytes(imageAttachment.sizeBytes)}</span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button size="xs" variant="accent" onClick={() => setImagePreviewOpen(true)}>크게 보기</Button>
                          <Button size="xs" variant="danger" disabled={busy || uploadingImage} onClick={removeImage}>제거</Button>
                        </div>
                      </div>
                    </Inset>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <FilePickerButton
                      size="sm"
                      variant="accent"
                      accept={MAIL_ATTACHMENT_ACCEPT}
                      disabled={!granted || busy || uploadingImage}
                      onSelectFile={file => void handleSelectImage(file)}
                    >
                      {uploadingImage ? '사진 올리는 중' : imageAttachment ? '다른 사진 선택' : '사진 파일 선택'}
                    </FilePickerButton>
                  </div>
                  {imageError && <Note tone="warn" size="xs" className="my-0">{imageError}</Note>}
                </>
              )}
            </Inset>

            {visibleProblems.length > 0 && (
              <Note tone="warn" className="my-0">
                {visibleProblems.map(p => MAIL_PROBLEM_TEXT[p] ?? p).join(' ')}
                {plan?.duplicates?.length ? `\n중복된 계정 id:\n${plan.duplicates.join('\n')}` : ''}
              </Note>
            )}
            {plan?.preview && (
              <Note className="my-0">
                {`대상 ${plan.preview.recipientCount ?? plan.preview.count}명이에요. 골드 합계 ${fmtGold(plan.preview.totalGold)}.${attachments.length > 0 ? ` 1인당 첨부 아이템 ${formatMailItemsSummary(attachments)}.` : ''}${hatAttachments.length > 0 ? ` 1인당 첨부 모자 ${formatMailHatsSummary(hatAttachments)}.` : ''}${costumeAttachments.length > 0 ? ` 1인당 첨부 코스튬 ${formatMailCostumesSummary(costumeAttachments)}.` : ''}${boatSkinAttachments.length > 0 ? ` 1인당 첨부 배 스킨 ${formatMailBoatSkinsSummary(boatSkinAttachments)}.` : ''}${effectiveAttachment ? ' 기프티콘 사진 1장 첨부.' : ''}`}
                {plan.preview.missing.length > 0 && ` 계정이 없어 빠지는 대상 ${plan.preview.missing.length}명.`}
              </Note>
            )}
            {(plan?.preview?.capExceeded || clientCapExceeded) && (
              <Note tone="warn" className="my-0">
                {plan?.preview?.capExceeded
                  ? `총 지급 골드(${fmtGold(plan.preview.totalGold)})가 일괄 발송 상한(${fmtGold(plan.preview.maxTotalGold)})을 초과해 발송할 수 없어요.`
                  : `입력한 총 지급 골드(${fmtGold(clientTotalGold ?? 0)})가 일괄 발송 상한(${fmtGold(MAX_MAIL_BATCH_TOTAL_GOLD)})을 초과해 발송할 수 없어요.`}
              </Note>
            )}
            {failure && <Note tone="warn" className="my-0">{failure}</Note>}
            {done && <Note className="my-0">{done}</Note>}

            <div className="flex justify-end gap-2">
              <Button size="sm" disabled={!granted || busy || uploadingImage || inputBad} onClick={() => void run('preview')}>미리보기</Button>
              <Button
                size="sm"
                variant="primary"
                disabled={!granted || busy || uploadingImage || !plan?.preview || plan.preview.count === 0 || plan.preview.capExceeded || clientCapExceeded || plan.problems.length > 0 || hasEmptyReward}
                onClick={() => void send()}
              >
                보내기
              </Button>
            </div>
          </div>
        </AdminCard>

        <div className="flex flex-col gap-3">
          <AdminCard title="실시간 수신 미리보기">
            <Inset tone="deep" border="gold" className="flex flex-col gap-2 px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-gold">{title.trim() || '제목 없음'}</span>
                <Badge tone="dim" size="2xs">
                  {kind === 'all' ? '전체 발송' : `${parsed.recipients.length}명 대상`}
                </Badge>
              </div>
              <p className="whitespace-pre-wrap text-xs text-text">
                {body.trim() || '본문을 입력하면 이곳에 미리보기가 표시돼요.'}
              </p>
              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-line">
                {kind === 'all' && gold > 0 && <Badge tone="gold" size="xs">{fmtGold(gold)}</Badge>}
                {kind === 'users' && (clientTotalGold ?? 0) > 0 && (
                  <Badge tone="gold" size="xs">합계 {fmtGold(clientTotalGold ?? 0)}</Badge>
                )}
                {effectiveAttachment && <Badge tone="gold" size="xs">사진 첨부</Badge>}
                {attachments.map(att => <ItemBadge key={att.id} id={att.id} qty={att.qty} />)}
                {hatAttachments.map(hatId => <HatBadge key={hatId} id={hatId} />)}
                {costumeAttachments.map(costumeId => <CostumeBadge key={costumeId} id={costumeId} />)}
                {boatSkinAttachments.map(skinId => <BoatSkinBadge key={skinId} id={skinId} />)}
              </div>
              {effectiveAttachment && (
                <div className="flex items-center gap-2 pt-1">
                  <img
                    src={`/api/admin/mail-attachments/${encodeURIComponent(effectiveAttachment.id)}`}
                    alt={effectiveAttachment.filename || '첨부 사진 미리보기'}
                    className="h-12 w-12 shrink-0 border border-line bg-bg object-contain"
                  />
                  <span className="truncate text-2xs text-text-dim">{effectiveAttachment.filename}</span>
                </div>
              )}
            </Inset>
          </AdminCard>

          <AdminCard
            title="최근 발송 내역"
            badge={<Badge tone="dim" size="2xs">{`${mails.length}건`}</Badge>}
          >
            {recentMails.length > 0 ? (
              <div className="pf-admin-queue-list">
                {recentMails.map(m => {
                  const status = sentMailStatus(m);
                  return (
                    <AdminQueueItem key={m.id}>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-medium text-text">{m.title}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-2xs text-text-dim">
                          <UserIdentity inline user={identityOf(m.userId)} />
                          {m.gold > 0 && <span>{fmtGold(m.gold)}</span>}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {m.imageAttachment && <Badge tone="gold" size="2xs">사진</Badge>}
                        <Badge tone={status === '받음' ? 'gold' : 'dim'} size="2xs">{status}</Badge>
                        <Button size="xs" variant="ghost" onClick={() => setSelectedMailId(m.id)}>보기</Button>
                      </div>
                    </AdminQueueItem>
                  );
                })}
              </div>
            ) : (
              <Note size="xs" className="my-0">보낸 우편이 없어요.</Note>
            )}
          </AdminCard>
        </div>
      </AdminSplit>

      {viewMode === 'detail' && (
        <AdminCard
          title="보낸 우편 상세 내역"
          badge={<Badge tone="dim" size="2xs">{`${filteredMails.length}/${mails.length}건`}</Badge>}
          actions={(
            <TextInput
              value={mailQuery}
              onChange={e => setMailQuery(e.target.value)}
              placeholder="제목 또는 본문 또는 받는 사람 검색"
              className="w-[220px]"
              aria-label="보낸 우편 검색"
            />
          )}
        >
          <AdminTableWrap scroll>
            <DataTable>
              <thead>
                <tr>
                  <th className="text-left">시각</th>
                  <th className="text-left">받는 사람</th>
                  <th className="text-left">제목</th>
                  <th className="text-right">골드</th>
                  <th className="text-left">아이템</th>
                  <th className="text-left">상태</th>
                  <th className="text-left">상세</th>
                </tr>
              </thead>
              <tbody>
                {filteredMails.map(m => {
                  const items = m.items ?? [];
                  const hats = m.hats ?? [];
                  const outfits = m.outfits ?? [];
                  const costumes = m.costumes ?? [];
                  const boatSkins = m.boatSkins ?? [];
                  return (
                    <tr key={m.id}>
                      <td className="text-2xs text-text-dim whitespace-nowrap">{fmtDT(m.createdAt)}</td>
                      <td><UserIdentity user={identityOf(m.userId)} /></td>
                      <td className="text-xs">{m.title}</td>
                      <td className="text-xs text-right">{m.gold > 0 ? fmtGold(m.gold) : '-'}</td>
                      <td className="text-xs">
                        {items.length > 0 || hats.length > 0 || outfits.length > 0 || costumes.length > 0 || boatSkins.length > 0 || m.imageAttachment ? (
                          <div className="flex flex-wrap items-center gap-1">
                            {m.imageAttachment && <Badge tone="gold" size="2xs">사진 첨부</Badge>}
                            {items.map(att => <ItemBadge key={att.id} id={att.id} qty={att.qty} />)}
                            {hats.map(hatId => <HatBadge key={hatId} id={hatId} />)}
                            {outfits.map(outfitId => <OutfitBadge key={outfitId} id={outfitId} />)}
                            {costumes.map(costumeId => <CostumeBadge key={costumeId} id={costumeId} />)}
                            {boatSkins.map(skinId => <BoatSkinBadge key={skinId} id={skinId} />)}
                          </div>
                        ) : <span className="text-text-dim">-</span>}
                      </td>
                      <td className="text-xs text-text-dim">{sentMailStatus(m)}</td>
                      <td>
                        <Button size="sm" variant="ghost" onClick={() => setSelectedMailId(m.id)}>보기</Button>
                      </td>
                    </tr>
                  );
                })}
                {filteredMails.length === 0 && (
                  <tr>
                    <td colSpan={7} className="text-text-dim text-center py-3">
                      {mails.length === 0 ? '보낸 우편이 없어요.' : '검색 결과가 없어요.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </DataTable>
          </AdminTableWrap>
        </AdminCard>
      )}

      {selectedMail && (
        <Modal
          layer="app"
          wide
          title={`보낸 우편 상세: ${selectedMail.title}`}
          onClose={() => setSelectedMailId(null)}
        >
          <SentMailCard mail={selectedMail} recipient={identityOf(selectedMail.userId)} />
        </Modal>
      )}
      {imagePreviewOpen && effectiveAttachment && (
        <Modal
          layer="app"
          wide
          title={`첨부 사진: ${effectiveAttachment.filename}`}
          onClose={() => setImagePreviewOpen(false)}
          footer={<Button size="sm" onClick={() => setImagePreviewOpen(false)}>닫기</Button>}
        >
          <Inset tone="deep" className="flex items-center justify-center p-2">
            <img
              src={`/api/admin/mail-attachments/${encodeURIComponent(effectiveAttachment.id)}`}
              alt={effectiveAttachment.filename || '첨부 사진'}
              className="max-h-[60vh] max-w-full object-contain"
            />
          </Inset>
        </Modal>
      )}
      {dialogs}
    </>
  );
}
