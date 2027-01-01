import type { RunSnapshot, RunEventsResponse, RunSamplesResponse, TaskSummary } from '../../api/generated';
export type { RunLimits, RunSnapshot, RunLive, TaskSummary, RunEvent, RunPhaseSpan, RunEventsResponse, RunSample, RunSamplesResponse } from '../../api/generated';

export type TaskAction = 'pause' | 'resume' | 'cancel' | 'retry';

export interface TaskCenterFilters {
  status: string;
  scope: string;
  type: string;
  scopeId: string;
  query: string;
}

/** Navigation scope for a task target. */
export type TaskTarget = Pick<TaskSummary, 'scope' | 'scope_id'>;

/** History belongs to the selected task, including its loading state. */
export interface TaskRunHistory {
  taskId: number;
  /** runs 为 undefined 表示还没取回来；空数组表示这个任务确实没留下运行记录。 */
  runs?: RunSnapshot[];
  loading?: boolean;
}

/** Events and samples belong to one selected run card. */
export interface RunDetailView {
  cardId: string;
  events?: RunEventsResponse;
  samples?: RunSamplesResponse;
  loading?: boolean;
}

/** One sidebar bubble: one run, with when the bubble last changed. */
export type TaskBubbleEntry = Pick<RunSnapshot, 'run_id' | 'type' | 'status' | 'metrics' | 'params' | 'message' | 'message_code' | 'message_params' | 'error' | 'current' | 'total' | 'scope_name'> & {
  updatedAt: number;
};
