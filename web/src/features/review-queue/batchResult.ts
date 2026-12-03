/** BatchResult 是审阅队列执行标记的结局：每条标记归进 6 个桶中的一个，桶里是条目 id。 */
export interface BatchResult {
  /** applied 与 rejected：同意或拒绝已落定，条目离开收件箱。 */
  readonly applied: readonly number[];
  readonly rejected: readonly number[];
  /** partial：只应用了一部分，条目仍留在收件箱里等处理。 */
  readonly partial: readonly number[];
  /** skipped：没什么可做，比如字段都已锁定、要用的系列都已删除。 */
  readonly skipped: readonly number[];
  /** conflict：已在别处处理过。 */
  readonly conflict: readonly number[];
  /** failed：没做成，可以重试。整批请求失败时，这一批的每条都算 failed。 */
  readonly failed: readonly number[];
  /** failure 是第一个失败的请求错误，汇总凭它说出服务端给的原因；只有各条结局、没有请求失败时不带。 */
  readonly failure?: unknown;
}

const BUCKETS = ['applied', 'rejected', 'partial', 'skipped', 'conflict', 'failed'] as const;

/** emptyBatchResult 是一条都还没归桶的结局。 */
export function emptyBatchResult(): BatchResult {
  return { applied: [], rejected: [], partial: [], skipped: [], conflict: [], failed: [] };
}

/** mergeBatchResults 逐桶拼接两份结局，failure 保留先到的那个。 */
export function mergeBatchResults(a: BatchResult, b: BatchResult): BatchResult {
  const merged = Object.fromEntries(BUCKETS.map((bucket) => [bucket, [...a[bucket], ...b[bucket]]])) as Record<(typeof BUCKETS)[number], number[]>;
  const failure = a.failure !== undefined ? a.failure : b.failure;
  return failure === undefined ? merged : { ...merged, failure };
}

/**
 * batchSeverity 只看 failed。被抢先、被跳过、只应用了一部分都不是错误：让它们把汇总置成错误色，用户会去找一个
 * 并不存在的故障。
 */
export function batchSeverity(result: BatchResult): 'error' | 'success' {
  return result.failed.length > 0 ? 'error' : 'success';
}
