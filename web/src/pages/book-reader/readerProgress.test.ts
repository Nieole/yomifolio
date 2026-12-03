import { describe, expect, it } from 'vitest';
import { reportedProgressPage } from './readerProgress';

describe('reportedProgressPage', () => {
  // 回归：双页模式末页跨页(indices 8,9 = pages 9,10)，currentPageIndex 停在 8，
  // 必须上报更靠后的第 10 页(=page_count)，否则书永远不算读完。
  it('reports the rightmost page of the spread in paged double-page mode', () => {
    expect(reportedProgressPage(8, 10, true, true)).toBe(10);
  });

  it('reports the current page in single-page mode', () => {
    expect(reportedProgressPage(8, 10, true, false)).toBe(9);
  });

  it('does not overshoot past the last page for an odd final page', () => {
    expect(reportedProgressPage(8, 9, true, true)).toBe(9);
  });

  it('ignores double-page in webtoon mode', () => {
    expect(reportedProgressPage(8, 10, false, true)).toBe(9);
  });

  it('returns null when the index has no page', () => {
    expect(reportedProgressPage(99, 10, true, true)).toBeNull();
    expect(reportedProgressPage(10, 10, true, false)).toBeNull();
  });

  it('returns null for a negative index or an empty page list', () => {
    expect(reportedProgressPage(-1, 10, true, true)).toBeNull();
    expect(reportedProgressPage(0, 0, true, true)).toBeNull();
  });

  // 双页首跨页：应上报右页(第2页)，而非当前左页(第1页)。
  it('reports the rightmost page of the first spread in paged double-page mode', () => {
    expect(reportedProgressPage(0, 10, true, true)).toBe(2);
  });

  // 双页但只剩一页(奇数末页在索引处)：右页钳制回当前页，不越界。
  it('clamps the spread partner to the current page when there is no partner', () => {
    expect(reportedProgressPage(9, 10, true, true)).toBe(10); // last index, partner clamps to itself
    expect(reportedProgressPage(0, 1, true, true)).toBe(1);
  });

  it('reports the current page in webtoon single-page mode', () => {
    expect(reportedProgressPage(3, 10, false, false)).toBe(4);
  });
});
