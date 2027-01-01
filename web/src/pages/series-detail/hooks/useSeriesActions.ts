import { useCallback, useState } from 'react';
import { getApiErrorMessage, sendJSON } from '../../../api/http';
import type { BookView, ComicInfoWriteRequest, ComicInfoWriteStart } from '../../../api/generated';
import { useLatestRequest } from '../../../hooks/useLatestRequest';
import { useToast } from '../../../components/ToastProvider';
import { useI18n } from '../../../i18n/LocaleProvider';
import type { SeriesWorkspace } from '../../../features/series-workspace/useSeriesWorkspace';

/**
 * useSeriesActions 是系列页上只看成败的动作：重扫、打开目录、把 ComicInfo 写回归档。它们排任务或改磁盘上的文件，
 * 不改上下文投影，所以不重读也不声明失效；扫描与写回完成后由后端推送刷新。
 */
export function useSeriesActions({ seriesId, books }: Pick<SeriesWorkspace, 'seriesId' | 'books'>) {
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

  const [pending, setPending] = useState<{ series: boolean; books: BookView[] } | null>(null);
  const writeBookComicInfo = (book: BookView) => setPending({ series: false, books: [book] });
  const writeSeriesComicInfo = () => {
    if (!books.length) {
      showToast(t('series.content.empty'), 'error');
      return;
    }
    setPending({ series: true, books });
  };
  const cancelWrite = () => {
    setPending(null);
    showToast(t('series.book.writeCancelled'), 'success');
  };
  const confirmWrite = async () => {
    if (!pending || !seriesId || !pending.books.length) return;
    setPending(null);
    const onError = (err: unknown) => showToast(getApiErrorMessage(err, t('series.book.writeComicInfoFailed')), 'error');
    if (!pending.series) {
      await writes.write((signal) => sendJSON('POST', `/api/books/${pending.books[0].id}/comicinfo`, { signal }), {
        onSuccess: () => showToast(t('series.book.writeComicInfoDone'), 'success'),
        onError,
      });
      return;
    }
    const targets = pending.books.map(({ id, name, volume }) => ({ id, name, volume }));
    await writes.write((signal) => sendJSON<ComicInfoWriteStart>('POST', `/api/series/${seriesId}/comicinfo`, {
      signal, body: { targets } satisfies ComicInfoWriteRequest,
    }), {
      onSuccess: (started) => showToast(t('series.header.writeComicInfoStarted', { count: started.total }), 'success'),
      onError,
    });
  };

  return { isRescanning, isOpeningDirectory, rescan, openDirectory, writeBookComicInfo, writeSeriesComicInfo, pending, confirmWrite, cancelWrite };
}
