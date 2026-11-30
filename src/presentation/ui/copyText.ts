/** 클립보드에 복사한다. 브라우저가 막았거나 지원하지 않으면 false를 돌려준다 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
