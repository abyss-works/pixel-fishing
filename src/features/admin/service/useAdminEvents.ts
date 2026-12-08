import { useQueryClient } from '@tanstack/react-query';
import type {
  AdminLiveEventCreateRequest,
  AdminLiveEventRequest,
  AdminLiveEventUpdateRequest,
} from '../../../platform/api';
import { readAdminEventEmission, readAdminEvents, writeAdminEvent } from './queries';
import { adminKeys } from './queryKeys';
import { useAdminQuery } from './useAdminQuery';

type CreateEventPayload = Omit<AdminLiveEventCreateRequest, 'op'>;
type UpdateEventPayload = Omit<AdminLiveEventUpdateRequest, 'op'>;

/** 특정 라이브 이벤트의 실시간 당첨 배출 현황과 입상자 내역을 단독 조회한다 */
export function useAdminEventEmission(granted: boolean, eventId: string | null) {
  return useAdminQuery(
    adminKeys.eventEmission(eventId ?? ''),
    () => readAdminEventEmission(eventId!),
    granted && eventId !== null,
  );
}

/** 라이브 이벤트 목록과 선택한 이벤트의 실시간 당첨 배출 현황을 조회하고, 생성·수정·조기 종료 뒤 캐시를 무효화한다 */
export function useAdminEvents(granted: boolean, selectedEventId: string | null) {
  const client = useQueryClient();
  const eventsQuery = useAdminQuery(adminKeys.events(), readAdminEvents, granted);
  const emissionQuery = useAdminEventEmission(granted, selectedEventId);

  const writeEvent = async (request: Exclude<AdminLiveEventRequest, { op: 'draw' }>) => {
    const result = await writeAdminEvent(request);
    await Promise.all([
      client.invalidateQueries({ queryKey: adminKeys.events() }),
      client.invalidateQueries({ queryKey: adminKeys.eventEmission(request.id) }),
      client.invalidateQueries({ queryKey: adminKeys.eventDraws(request.id) }),
    ]);
    return result;
  };

  const createEvent = (request: CreateEventPayload) => writeEvent({ op: 'create', ...request });

  const updateEvent = (request: UpdateEventPayload) => writeEvent({ op: 'update', ...request });

  const endEvent = (id: string) => writeEvent({ op: 'end', id });

  const refresh = () => {
    eventsQuery.refresh();
    if (selectedEventId !== null) emissionQuery.refresh();
  };

  return {
    eventsQuery,
    emissionQuery,
    writeEvent,
    createEvent,
    updateEvent,
    endEvent,
    refresh,
  };
}
