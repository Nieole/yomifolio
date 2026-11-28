/**
 * @vitest-environment jsdom
 *
 * 守侧栏失败任务的重试：按任务 id 重试，成功后重读本系列还失败着的任务。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

import { fetchStub, jsonResponse } from '../../../test/fetchStub';
import type { SeriesFailedTask } from '../types';
import { useSeriesFailedTasks } from './useSeriesFailedTasks';

const STILL_FAILING: SeriesFailedTask = {
  task_id: 12, key: 'scan_series_4', type: 'scan_series', message: '扫描失败', retryable: true, updated_at: '2026-01-01T00:00:00Z',
};

function setup() {
  const setFailedTasks = vi.fn();
  const showToast = vi.fn();
  const view = renderHook(() => useSeriesFailedTasks({ seriesId: '4', setFailedTasks, showToast, t: (key: string) => key }));
  return { ...view, setFailedTasks, showToast };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useSeriesFailedTasks', () => {
  it('retries the task by id, then rereads the failed tasks of this series', async () => {
    const stub = fetchStub()
      .on('POST', '/api/system/tasks/11/retry', {})
      .on('GET', '/api/system/tasks', [STILL_FAILING]);
    const { result, setFailedTasks, showToast } = setup();

    await act(async () => result.current.retry(11));

    expect(stub.requests('POST', '/api/system/tasks/11/retry')).toHaveLength(1);
    const [list] = stub.requests('GET', '/api/system/tasks');
    expect(Object.fromEntries(list.query)).toEqual({ scope: 'series', scope_id: '4', status: 'failed', limit: '5' });
    expect(setFailedTasks).toHaveBeenCalledWith([STILL_FAILING]);
    expect(showToast).toHaveBeenCalledWith('series.toast.retryTaskQueued', 'success');
    expect(result.current.retryingTaskId).toBeNull();
  });

  it('reports why the retry was refused and leaves the list alone', async () => {
    const stub = fetchStub().on('POST', '/api/system/tasks/11/retry', jsonResponse({ error: '任务不可重试' }, { status: 409 }));
    const { result, setFailedTasks, showToast } = setup();

    await act(async () => result.current.retry(11));

    expect(showToast).toHaveBeenCalledWith('任务不可重试', 'error');
    expect(stub.requests('GET', '/api/system/tasks')).toHaveLength(0);
    expect(setFailedTasks).not.toHaveBeenCalled();
    expect(result.current.retryingTaskId).toBeNull();
  });
});
