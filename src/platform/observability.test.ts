// 초대 링크의 조각(초대 키)과 쿼리가 Sentry 브레드크럼·오류 문맥에 남지 않는지 지키는 회귀 테스트다.
import { describe, expect, it } from 'vitest';
import { scrubBreadcrumb, scrubEvent, scrubGuildInviteUrl } from './observability';

const INVITE_KEY = 'abcdefghijklmnopqrstuv';

describe('scrubGuildInviteUrl', () => {
  it('상대·절대 /g/ 주소에서 조각과 쿼리를 지운다', () => {
    expect(scrubGuildInviteUrl(`/g/ABCD2345?x=1#${INVITE_KEY}`)).toBe('/g/ABCD2345');
    expect(scrubGuildInviteUrl(`https://pixel.example/g/ABCD2345?x=1#${INVITE_KEY}`)).toBe('https://pixel.example/g/ABCD2345');
  });

  it('/g/가 아닌 주소는 그대로 둔다', () => {
    expect(scrubGuildInviteUrl(`/api/action?x=1#${INVITE_KEY}`)).toBe(`/api/action?x=1#${INVITE_KEY}`);
    expect(scrubGuildInviteUrl(`https://pixel.example/#${INVITE_KEY}`)).toBe(`https://pixel.example/#${INVITE_KEY}`);
  });
});

describe('scrubBreadcrumb', () => {
  it('url·from·to에서 초대 키를 지운다', () => {
    const crumb = scrubBreadcrumb({
      category: 'navigation',
      data: { url: `https://pixel.example/g/ABCD2345#${INVITE_KEY}`, from: `/g/ABCD2345#${INVITE_KEY}`, to: `/g/ABCD2345?x#${INVITE_KEY}`, method: 'GET' },
    });
    expect(crumb.data).toEqual({ url: 'https://pixel.example/g/ABCD2345', from: '/g/ABCD2345', to: '/g/ABCD2345', method: 'GET' });
    expect(JSON.stringify(crumb)).not.toContain(INVITE_KEY);
  });
});

describe('scrubEvent', () => {
  it('요청 주소와 Referer에서 초대 키를 지운다', () => {
    const event = scrubEvent({
      request: {
        url: `https://pixel.example/g/ABCD2345#${INVITE_KEY}`,
        headers: { Referer: `https://pixel.example/g/ABCD2345?x#${INVITE_KEY}`, 'User-Agent': 'test' },
      },
    });
    expect(event.request).toEqual({
      url: 'https://pixel.example/g/ABCD2345',
      headers: { Referer: 'https://pixel.example/g/ABCD2345', 'User-Agent': 'test' },
    });
    expect(JSON.stringify(event)).not.toContain(INVITE_KEY);
  });
});
