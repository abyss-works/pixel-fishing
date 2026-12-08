export default {
  version: '0.15.2',
  date: '2026-11-05',
  summary: '네임드 결투와 밤 낚시를 조정했어요',
  approvedHash: 'sha256:b2425c72e44ace0a31a2b74a7520813f899eb44e2b6a40ccf09cde7bfcec1f6a',
  entries: [
    {
      id: '0.15.2-01',
      tier: 'public',
      tag: 'UI',
      kind: 'ui',
      public: '네임드 카드에서 네임드가 나타나는 곳을 볼 수 있어요.',
      refs: { commits: ['c8260a6', 'dea69b8', '18de942'] },
    },
    {
      id: '0.15.2-02',
      tier: 'public',
      tag: '밸런스',
      kind: 'balance',
      public: '네임드와의 결투에서 놓치면 다음에 만날 때 체력이 줄어든 채 나타나요.',
      refs: { commits: ['c8260a6', 'dea69b8', '18de942'] },
    },
    {
      id: '0.15.2-03',
      tier: 'public',
      tag: '밸런스',
      kind: 'balance',
      public: '밤에는 밤에만 나오는 물고기가 더 자주 낚여요.',
      refs: { commits: ['c8260a6', 'dea69b8', '18de942'] },
    },
  ],
};
