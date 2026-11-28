/** 효과 길이 기준값(ms)과 가감속. 정본은 스타일 테마(index.css의 --duration-*, --ease-*)이고
 *  캔버스와 TS가 쓰도록 같은 값을 복제한다. 동기는 motion.test가 검사한다 */
export const MOTION_MS = {
  /** 눌림과 토글 */
  instant: 80,
  /** 값 갱신과 배지 등장 */
  short: 160,
  /** 카드와 목록 행의 진입과 이동 */
  base: 240,
  /** 창 열림과 큰 카드 등장 */
  long: 400,
} as const;

export const MOTION_EASE = {
  /** 나타나는 움직임 - 감속 */
  enter: 'cubic-bezier(0, 0, 0.58, 1)',
  /** 바뀌는 움직임 - 가감속 */
  change: 'cubic-bezier(0.42, 0, 0.58, 1)',
} as const;
