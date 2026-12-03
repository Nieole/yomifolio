/**
 * 阅读器的页下标运算与页号编码（纯函数）。阅读器内部只用页下标；页号是下标 + 1，只在上报进度、
 * 书签、跳页与恢复位置这些边缘经 pageIndexToNumber / pageNumberToIndex 换算。后端页清单保证
 * 页号从 1 起连续、与清单顺序一一对应，所以换算不查页清单。
 */

// nextPageIndex 计算翻到下一页后的目标索引。
// step：双页模式步进 2，否则 1。
// atEnd=true 表示已到达/越过末页边界（prev+step >= pageCount）——调用方据此决定是否续读下一本，
// 此时索引保持 prev（不前进）。未到末页时钳制到 [.., pageCount-1]。
export function nextPageIndex(
  prev: number,
  pageCount: number,
  doublePage: boolean,
): { index: number; atEnd: boolean } {
  const step = doublePage ? 2 : 1;
  if (prev + step >= pageCount) {
    return { index: prev, atEnd: true };
  }
  return { index: Math.min(prev + step, pageCount - 1), atEnd: false };
}

// prevPageIndex 计算翻到上一页后的目标索引，下界钳制到 0。
export function prevPageIndex(prev: number, doublePage: boolean): number {
  const step = doublePage ? 2 : 1;
  return Math.max(prev - step, 0);
}

// pageIndexToNumber 是下标处那一页的页号。
export function pageIndexToNumber(index: number): number {
  return index + 1;
}

// pageNumberToIndex 是 pageIndexToNumber 的反向，结果钳制到 [0, pageCount-1]；空书为 0。
export function pageNumberToIndex(pageNumber: number, pageCount: number): number {
  return Math.max(0, Math.min(pageCount - 1, pageNumber - 1));
}

// lastPageIndex 返回末页索引（空书为 0）。
export function lastPageIndex(pageCount: number): number {
  return Math.max(0, pageCount - 1);
}

// reportedProgressPage 是停在下标 index 时上报的页号；下标处没有页时为 null。双页翻页时读者看着的是一组跨页，
// 上报其中靠后的那页（没有右页时就是这一页），读到最后一组才能达到页数、书才算读完；单页与条漫上报当前页。
export function reportedProgressPage(
  index: number,
  pageCount: number,
  paged: boolean,
  doublePage: boolean,
): number | null {
  if (index < 0 || index >= pageCount) return null;
  const reported = paged && doublePage ? Math.min(index + 1, pageCount - 1) : index;
  return pageIndexToNumber(reported);
}
