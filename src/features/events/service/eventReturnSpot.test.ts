import { beforeEach, describe, expect, it } from 'vitest';
import { clearEventReturn, readEventReturn, rememberEventReturn } from './eventReturnSpot';

describe('eventReturnSpot — 같은 탭 이벤트 구역 복귀 자리', () => {
  beforeEach(() => {
    clearEventReturn('u1');
    clearEventReturn('u2');
  });

  it('입장 전 장소와 좌표를 남기고 같은 계정에서 읽는다', () => {
    rememberEventReturn('u1', { kind: 'region', id: 'world' }, { x: 120.4, y: 88.6 });
    expect(readEventReturn('u1')).toEqual({ scene: { kind: 'region', id: 'world' }, x: 120.4, y: 88.6 });
  });

  it('다른 계정과 계정 없음에는 값을 돌려주지 않는다', () => {
    rememberEventReturn('u1', { kind: 'base', id: 'manila' }, { x: 1, y: 2 });
    expect(readEventReturn('u2')).toBeNull();
    expect(readEventReturn(null)).toBeNull();
    rememberEventReturn(null, { kind: 'region', id: 'world' }, { x: 1, y: 2 });
    expect(readEventReturn(null)).toBeNull();
  });

  it('깨진 값과 모양이 틀린 장소·좌표는 없는 것으로 본다', () => {
    sessionStorage.setItem('pf-event-return:u1', '{');
    expect(readEventReturn('u1')).toBeNull();
    sessionStorage.setItem('pf-event-return:u1', JSON.stringify({ scene: { kind: 'region' }, x: 1, y: 2 }));
    expect(readEventReturn('u1')).toBeNull();
    sessionStorage.setItem('pf-event-return:u1', JSON.stringify({ scene: { kind: 'region', id: 'world' }, x: '1', y: 2 }));
    expect(readEventReturn('u1')).toBeNull();
  });

  it('지우면 다시 읽히지 않는다', () => {
    rememberEventReturn('u1', { kind: 'region', id: 'village' }, { x: 3, y: 4 });
    clearEventReturn('u1');
    expect(readEventReturn('u1')).toBeNull();
  });
});
