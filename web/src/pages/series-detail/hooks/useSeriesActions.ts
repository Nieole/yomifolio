import { useCallback, useState } from 'react';
import { getApiErrorMessage, sendJSON } from '../../../api/http';
import type { BookView, ComicInfoWriteStart } from '../../../api/generated';
import { useLatestRequest } from '../../../hooks/useLatestRequest';
import { useToast } from '../../../components/ToastProvider';
import { useI18n } from '../../../i18n/LocaleProvider';
import type { SeriesWorkspace } from '../../../features/series-workspace/useSeriesWorkspace';

/**
 * useSeriesActions 是系列页上只看成败的动作：重扫、打开目录、把 ComicInfo 写回归档。它们排任务或改磁盘上的文件，
 * 不改上下文投影，所以不重读也不声明失效；扫描与写回完成后由后端推送刷新。
 */
export function useSeriesActions({ seriesId }: Pick<SeriesWorkspace, 'seriesId'>) {
  const { showToast } = useToast();
  const { t } = useI18n();
  const writes = useLatestRequest();
  const [isRescanning, setIsRescanning] = useState(false);
  const [isOpeningDirectory, setIsOpeningDirectory] = useState(false);

  const rescan = useCallback(async () => {
    if (!seriesId) return;
    setIsRescanning(true);
    await writes.write((signal) => sendJSON('POST', `/api/series/${seriesId}/rescan`, { signal }), {
      onSuccess: () => showToast(t('series.toast.rescanQueued'), 'success'),
      onError: (err) => showToast(getApiErrorMessage(err, t('series.toast.rescanFailed')), 'error'),
      onSettled: () => setIsRescanning(false),
    });
  }, [seriesId, writes, showToast, t]);

  const openDirectory = useCallback(async () => {
    if (!seriesId) return;
    setIsOpeningDirectory(true);
    await writes.write((signal) => sendJSON('POST', `/api/series/${seriesId}/open-dir`, { signal }), {
      onSuccess: () => showToast(t('series.toast.openDirSuccess'), 'success'),
      onError: (err) => showToast(getApiErrorMessage(err, t('series.toast.openDirFailed')), 'error'),
      onSettled: () => setIsOpeningDirectory(false),
    });
  }, [seriesId, writes, showToast, t]);

  // 写回 ComicInfo 修改用户的原始归档（仅 cbz/zip，原子替换、不备份），所以先二次确认。
  const writeBookComicInfo = useCallback(async (book: BookView) => {
    if (!window.confirm(t('series.book.writeComicInfoConfirm'))) return;
    await writes.write((signal) => sendJSON('POST', `/api/books/${book.id}/comicinfo`, { signal }), {
      onSuccess: () => showToast(t('series.book.writeComicInfoDone'), 'success'),
      onError: (err) => showToast(getApiErrorMessage(err, t('series.book.writeComicInfoFailed')), 'error'),
    });
  }, [writes, showToast, t]);

  // 整系列写回在后台对所有可写归档（cbz/zip）进行，rar/cbr 跳过；答复只说开跑了几本。
  const writeSeriesComicInfo = useCallback(async () => {
    if (!seriesId) return;
    if (!window.confirm(t('series.header.writeComicInfoConfirm'))) return;
    await writes.write((signal) => sendJSON<ComicInfoWriteStart>('POST', `/api/series/${seriesId}/comicinfo`, { signal }), {
      onSuccess: (started) => showToast(t('series.header.writeComicInfoStarted', { count: started.total }), 'success'),
      onError: (err) => showToast(getApiErrorMessage(err, t('series.book.writeComicInfoFailed')), 'error'),
    });
  }, [seriesId, writes, showToast, t]);

  return { isRescanning, isOpeningDirectory, rescan, openDirectory, writeBookComicInfo, writeSeriesComicInfo };
}
