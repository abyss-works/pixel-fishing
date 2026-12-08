// API 계층 규약 — 관리자 읽기(http/local 교체)가 인터페이스 뒤에 갇혀 있는지 검증한다.
// 이 계약이 깨지면 기능 계층이 전송 구현을 직접 잡는다. AdminApi 계약을 확인한다.
import { describe, it, expect } from 'vitest';
// 규약 테스트라 구현 팩토리(local)를 직접 잡는다 — 싱글톤(api)은 조립 산출물 쪽
import { api } from './index';
import { createLocalApi } from '../adapters/localApi';

describe('admin 계층 규약', () => {
  it('싱글톤과 두 팩토리 모두 AdminApi 전면을 노출한다', () => {
    const local = createLocalApi().admin;
    for (const m of ['access', 'overview', 'users', 'searchAdminUsers', 'live', 'dailyStats', 'retention', 'sessions', 'economy', 'bountyFunnel',
      'onboardingFunnel', 'socialAdoption', 'httpMetrics', 'clientMetrics', 'opsHealth',
      'spamFlags',
      'recentEvents', 'userEvents', 'userState', 'letters', 'changelog', 'chatReports', 'notices', 'events', 'eventDraws', 'eventEmission', 'coupons', 'balanceLive',
      'restrict', 'letterHandled', 'revokeSessions', 'writeNotice', 'writeEvent', 'writeCoupon', 'setStaffBadge', 'uploadMailAttachment',
      'readIntegrityStages', 'readIntegrityEvents', 'readIntegrityMetrics', 'releaseIntegrityStage', 'deployHost', 'signIn', 'takeSignInReturn', 'signOut'] as const) {
      expect(typeof api.admin[m]).toBe('function');
      expect(typeof local[m]).toBe('function');
    }
  });

  it('local 모드 — 접근 판정은 "local"(권한 실패 아님), 데이터 getter는 reject한다', async () => {
    const { admin } = createLocalApi();
    expect(admin.isConfigured).toBe(false);
    await expect(admin.access()).resolves.toEqual({ kind: 'local', uid: null });
    await expect(admin.signIn()).rejects.toThrow(/클라우드/);
    // 조용한 빈 배열은 "데이터 없음"이라는 거짓말 — 게이트 우회 오용은 시끄럽게 실패한다
    await expect(admin.users()).rejects.toThrow(/클라우드/);
    await expect(admin.searchAdminUsers('test')).rejects.toThrow(/클라우드/);
    await expect(admin.dailyStats('2026-11-01', '2026-11-05')).rejects.toThrow(/클라우드/);
    await expect(admin.live()).rejects.toThrow(/클라우드/);
    await expect(admin.changelog()).rejects.toThrow(/클라우드/);
    await expect(admin.balanceLive()).rejects.toThrow(/클라우드/);
    await expect(admin.balanceLive(3)).rejects.toThrow(/클라우드/);
    await expect(admin.onboardingFunnel()).rejects.toThrow(/클라우드/);
    await expect(admin.socialAdoption()).rejects.toThrow(/클라우드/);
    await expect(admin.httpMetrics()).rejects.toThrow(/클라우드/);
    await expect(admin.httpMetrics(7)).rejects.toThrow(/클라우드/);
    await expect(admin.clientMetrics()).rejects.toThrow(/클라우드/);
    await expect(admin.clientMetrics(7)).rejects.toThrow(/클라우드/);
    await expect(admin.opsHealth()).rejects.toThrow(/클라우드/);
    await expect(admin.opsHealth(7)).rejects.toThrow(/클라우드/);
    await expect(admin.notices()).rejects.toThrow(/클라우드/);
    await expect(admin.writeNotice({ op: 'end', id: 1 })).rejects.toThrow(/클라우드/);
    await expect(admin.events()).rejects.toThrow(/클라우드/);
    await expect(admin.eventDraws('ev-1')).rejects.toThrow(/클라우드/);
    await expect(admin.eventEmission('ev-1')).rejects.toThrow(/클라우드/);
    await expect(admin.writeEvent({ op: 'end', id: 'ev-1' })).rejects.toThrow(/클라우드/);
    await expect(admin.coupons()).rejects.toThrow(/클라우드/);
    await expect(admin.writeCoupon({ op: 'delete', code: 'C1' })).rejects.toThrow(/클라우드/);
    await expect(admin.setStaffBadge(true)).rejects.toThrow(/클라우드/);
    await expect(admin.readIntegrityStages()).rejects.toThrow(/클라우드/);
    await expect(admin.readIntegrityEvents()).rejects.toThrow(/클라우드/);
    await expect(admin.readIntegrityMetrics()).rejects.toThrow(/클라우드/);
    await expect(admin.releaseIntegrityStage('u-1')).rejects.toThrow(/클라우드/);
    await expect(admin.uploadMailAttachment(new Blob(['x']), 'a.png')).rejects.toThrow(/클라우드/);
  });
});
