import { useEffect, useRef } from 'react';
import { localeHeaders, throwIfNotOk } from '../../api/http';
import type { RelocationOperation, RunSnapshot } from '../../api/generated';
import { useLatestRequest } from '../../hooks/useLatestRequest';

interface Options {
  libraryID: number;
  operationID?: number;
  status?: string;
  onOperation: (operation: RelocationOperation) => boolean;
  /** loadProgress 把 signal 原样交给 fetch：轮询换了操作或弹窗关闭时，它随本次轮询一起中止。 */
  loadProgress?: (operation: RelocationOperation, signal: AbortSignal) => Promise<RunSnapshot | null>;
  onProgress?: (run: RunSnapshot | null) => void;
  onCompleted?: () => void;
  onError: () => void;
}

const pending = (status: string) => ['pending', 'prepared', 'paths_committed'].includes(status);

export function useRelocationOperation({ libraryID, operationID, status, ...callbacks }: Options) {
  const latest = useRef(callbacks);
  useEffect(() => { latest.current = callbacks; });
  const request = useLatestRequest();

  useEffect(() => {
    if (!operationID || (status && !pending(status))) {
      request.invalidate();
      return;
    }
    let timer: number | undefined;
    const schedule = () => { timer = window.setTimeout(refresh, 1000); };
    const refresh = () => void request.run(async (signal) => {
      const res = await fetch(`/api/relocation-operations/${operationID}`, { headers: localeHeaders(), signal });
      await throwIfNotOk(res);
      return (await res.json()) as RelocationOperation;
    }, {
      onSuccess: (data) => {
        if (!latest.current.onOperation(data)) return;
        if (data.status === 'completed') latest.current.onCompleted?.();
        if (!pending(data.status)) return;
        const loadProgress = latest.current.loadProgress;
        if (!loadProgress) { schedule(); return; }
        // Persisted results remain available without live progress, so a failed progress read only waits for the next poll.
        void request.follow((signal) => loadProgress(data, signal), {
          onSuccess: (progress) => latest.current.onProgress?.(progress),
          onSettled: schedule,
        });
      },
      onError: () => latest.current.onError(),
    });
    refresh();
    return () => { request.invalidate(); window.clearTimeout(timer); };
  }, [libraryID, operationID, status, request]);
}
