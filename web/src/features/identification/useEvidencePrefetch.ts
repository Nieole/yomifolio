import { useCallback } from 'react';
import { getApiErrorMessage, sendJSON } from '../../api/http';
import type { IdentificationPrefetchRequest, PrefetchLaunch } from '../../api/generated';
import { useI18n } from '../../i18n/LocaleProvider';
import { useToast } from '../../components/ToastProvider';
import { useLatestRequest } from '../../hooks/useLatestRequest';

/**
 * 启动证据包预取并用一条提示报告结果。给了资料库只预取它，不给就覆盖全部资料库；
 * 没有待预取的系列时服务端不建运行，提示也照实说；被拒绝时提示服务端给的原因。
 */
export function useEvidencePrefetch() {
  const { t } = useI18n();
  const { showToast } = useToast();
  // 每次启动是一次写，各报各的结果，后一次不取代前一次；菜单关掉或会话结束之后回来的结果不再提示。
  // 启动只建一次运行、不改藏书，所以不声明失效。
  const request = useLatestRequest();
  return useCallback(async (libraryId?: number) => {
    const body: IdentificationPrefetchRequest = libraryId === undefined ? {} : { library_id: libraryId };
    await request.write((signal) => sendJSON<PrefetchLaunch>('POST', '/api/identification/prefetch', { body, signal }), {
      onSuccess: (launch) => showToast(launch.series > 0 ? t('identification.prefetch.started', { series: launch.series }) : t('identification.prefetch.nothingPending'), 'success'),
      onError: (error) => {
        console.error(error);
        showToast(getApiErrorMessage(error, t('identification.prefetch.failed')), 'error');
      },
    });
  }, [request, showToast, t]);
}
