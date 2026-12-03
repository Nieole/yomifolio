import { useCallback, useState } from 'react';
import { csrfHeaders, getApiErrorMessage, localeHeaders, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../../../api/http';

interface UseSeriesActionsParams {
  seriesId: string | undefined;
  showToast: (message: string, level: 'success' | 'error') => void;
  t: (key: string, params?: Record<string, unknown>) => string;
}

export function useSeriesActions({ seriesId, showToast, t }: UseSeriesActionsParams) {
  const [isRescanning, setIsRescanning] = useState(false);
  const [isOpeningDirectory, setIsOpeningDirectory] = useState(false);

  const rescan = useCallback(async () => {
    if (!seriesId) return;
    setIsRescanning(true);
    try {
      await postSeriesAction(seriesId, 'rescan');
      showToast(t('series.toast.rescanQueued'), 'success');
    } catch (err) {
      showToast(`${t('series.toast.rescanFailed')}: ${getApiErrorMessage(err, t('series.toast.rescanFailed'))}`, 'error');
    } finally {
      setIsRescanning(false);
    }
  }, [seriesId, showToast, t]);

  const openDirectory = useCallback(async () => {
    if (!seriesId) return;
    setIsOpeningDirectory(true);
    try {
      await postSeriesAction(seriesId, 'open-dir');
      showToast(t('series.toast.openDirSuccess'), 'success');
    } catch (err) {
      showToast(`${t('series.toast.openDirFailed')}: ${getApiErrorMessage(err, t('series.toast.openDirFailed'))}`, 'error');
    } finally {
      setIsOpeningDirectory(false);
    }
  }, [seriesId, showToast, t]);

  const exportComicInfo = useCallback(() => {
    if (!seriesId) return;
    window.location.href = `/api/series/${seriesId}/comicinfo.zip`;
  }, [seriesId]);

  return { isRescanning, isOpeningDirectory, rescan, openDirectory, exportComicInfo };
}

async function postSeriesAction(seriesId: string, action: 'rescan' | 'open-dir'): Promise<void> {
  const res = await fetch(`/api/series/${seriesId}/${action}`, {
    method: 'POST',
    headers: { ...localeHeaders(), ...csrfHeaders() },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await throwIfNotOk(res);
}
