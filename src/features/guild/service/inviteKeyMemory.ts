// 이 접속에서 만든 초대 키의 평문. 창을 닫았다 다시 열어도 복사할 수 있게 메모리에만 둔다.
// 저장소에 남기지 않으므로 새로 접속하면 사라진다.
const keys = new Map<string, string>();

export const rememberInviteKey = (inviteId: string, key: string): void => { keys.set(inviteId, key); };
export const recallInviteKey = (inviteId: string): string | null => keys.get(inviteId) ?? null;
export const forgetInviteKey = (inviteId: string): void => { keys.delete(inviteId); };
