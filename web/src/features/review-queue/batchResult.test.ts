// 守汇总里 conflict 与 failed 的分野：被别人抢先处理掉、被跳过、只应用了一部分的条目都不算失败，不把汇总提示
// 置成错误色。混回 failed 会让用户为一堆并没有坏掉的东西看到红色提示。

import { describe, expect, it } from 'vitest';
import { batchSeverity, emptyBatchResult } from './batchResult';

describe('batchSeverity', () => {
  it('stays success when everything was preempted, skipped or partially applied', () => {
    expect(batchSeverity({ ...emptyBatchResult(), conflict: [1, 2], skipped: [3], partial: [4] })).toBe('success');
  });

  it('turns to error only when something actually failed', () => {
    expect(batchSeverity({ ...emptyBatchResult(), conflict: [1], failed: [2] })).toBe('error');
  });

  it('is success when nothing failed', () => {
    expect(batchSeverity(emptyBatchResult())).toBe('success');
  });
});
