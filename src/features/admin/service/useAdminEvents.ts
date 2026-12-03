import { useQueryClient } from '@tanstack/react-query';
import type {
  AdminEventDrawOutcome,
  AdminLiveEventDrawRequest,
  AdminLiveEventRequest,
} from '../../../platform/api';
import { readAdminEventDraws, readAdminEvents, writeAdminEvent } from './queries';
import { adminKeys } from './queryKeys';
import { useAdminQuery } from './useAdminQuery';

type CreateEventPayload = Omit<Extract<AdminLiveEventRequest, { op: 'create' }>, 'op'>;
type UpdateEventPayload = Omit<Extract<AdminLiveEventRequest, { op: 'update' }>, 'op'>;

/** 특정 라이브 이벤트의 추첨 확정 내역을 단독 조회한다 */
export function useAdminEventDraws(granted: boolean, eventId: string | null) {
  return useAdminQuery(
    adminKeys.eventDraws(eventId ?? ''),
    () => readAdminEventDraws(eventId!),
    granted && eventId !== null,
  );
}

/** 라이브 이벤트 목록과 선택한 이벤트의 추첨 확정 내역을 조회하고, 생성과 수정 및 조기 종료와 추첨 실행 뒤 캐시를 무효화한다 */
export function useAdminEvents(granted: boolean, selectedEventId: string | null) {
  const client = useQueryClient();
  const eventsQuery = useAdminQuery(adminKeys.events(), readAdminEvents, granted);
  const drawsQuery = useAdminEventDraws(granted, selectedEventId);

  const writeEvent = async (request: AdminLiveEventRequest) => {
    const result = await writeAdminEvent(request);
    const eventId = request.op === 'draw' ? request.eventId : request.id;
    await Promise.all([
      client.invalidateQueries({ queryKey: adminKeys.events() }),
      client.invalidateQueries({ queryKey: adminKeys.eventDraws(eventId) }),
      ...(request.op === 'draw'
        ? [client.invalidateQueries({ queryKey: adminKeys.mails })]
        : []),
    ]);
    return result;
  };

  const createEvent = (request: CreateEventPayload) => writeEvent({ op: 'create', ...request });

  const updateEvent = (request: UpdateEventPayload) => writeEvent({ op: 'update', ...request });

  const endEvent = (id: string) => writeEvent({ op: 'end', id });

  const drawEvent = (request: Omit<AdminLiveEventDrawRequest, 'op'>) =>
    writeEvent({ op: 'draw', ...request }) as Promise<AdminEventDrawOutcome>;

  const refresh = () => {
    eventsQuery.refresh();
    if (selectedEventId !== null) drawsQuery.refresh();
  };

  return {
    eventsQuery,
    drawsQuery,
    writeEvent,
    createEvent,
    updateEvent,
    endEvent,
    drawEvent,
    refresh,
  };
}
