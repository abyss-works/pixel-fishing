export default {
  version: '0.17.1',
  date: '2026-11-06',
  summary: '모바일 조작과 자동 잠금 문제를 고쳤어요',
  approvedHash: 'sha256:04b4c6479aa287e8c53c46841ddcadf37785ba05560f18b527420a29f7a54081',
  entries: [
    {
      id: '0.17.1-01',
      tier: 'public',
      tag: 'UI',
      kind: 'ui',
      public: '모바일에서도 PC처럼 열려 있는 가방 탭이나 도감 탭을 다시 누르면 보기가 바뀌어요.',
      refs: { commits: ['5428a08', 'afb067f', 'fc24779', '2dabfe0', '7b63ee8', 'cc4618a'] },
    },
    {
      id: '0.17.1-02',
      tier: 'public',
      tag: '수정',
      kind: 'fix',
      public: '도감과 가방의 지역 줄에 작은 스크롤이 생기던 문제를 고쳤어요.',
      refs: { commits: ['5428a08', 'afb067f', 'fc24779', '2dabfe0', '7b63ee8', 'cc4618a'] },
    },
    {
      id: '0.17.1-03',
      tier: 'public',
      tag: '수정',
      kind: 'fix',
      public: '자동 잠금을 처음 눌렀을 때 정리가 끝나지 않던 문제를 고쳤어요.',
      refs: { commits: ['5428a08', 'afb067f', 'fc24779', '2dabfe0', '7b63ee8', 'cc4618a'] },
    },
  ],
};
