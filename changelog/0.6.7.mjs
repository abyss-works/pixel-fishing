export default {
  version: '0.6.7',
  date: '2026-08-26',
  summary: '코론 침선 지대와 그레이트 배리어 리프의 확률을 조정했어요',
  approvedHash: 'sha256:1e10664607526e5da709eeae988270bb43270057c83a84bd9ae603f9cb27e5e7',
  entries: [
    {
      id: '0.6.7-01',
      tier: 'public',
      tag: 'UI',
      kind: 'ui',
      public: '지역 탭의 확률표에 기본값이라는 안내를 붙였어요. 일부 해역은 확률이 따로 정해져 있어요.',
      refs: { commits: ['5bf7412'] },
    },
    {
      id: '0.6.7-02',
      tier: 'public',
      tag: '밸런스',
      kind: 'balance',
      public: '코론 침선 지대에서 희귀 어군과 영웅 어군이 더 자주 나타나요.',
      refs: { commits: ['5bf7412'] },
    },
    {
      id: '0.6.7-03',
      tier: 'public',
      tag: '밸런스',
      kind: 'balance',
      public: '그레이트 배리어 리프에서 높은 등급의 물고기가 더 자주 낚여요.',
      refs: { commits: ['5bf7412'] },
    },
  ],
};
