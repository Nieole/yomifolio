import { useCallback } from 'react';
import { csrfHeaders, getApiErrorMessage, localeHeaders, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../../api/http';
import type { PrefetchLaunch } from '../../api/generated';
import { useI18n } from '../../i18n/LocaleProvider';
import { useToast } from '../../components/ToastProvider';
import { useRequestLifetime } from '../../session/useRequestLifetime';

/**
 * 启动证据包预取并用一条提示报告结果。给了资料库只预取它，不给就覆盖全部资料库；
 * 没有待预取的系列时服务端不建运行，提示也照实说；被拒绝时提示服务端给的原因。
 */
export function useEvidencePrefetch() {
  const { t } = useI18n();
  const { showToast } = useToast();
  const beginRequest = useRequestLifetime();
  return useCallback(async (libraryId?: number) => {
    const alive = beginRequest();
    try {
      const res = await fetch('/api/identification/prefetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
        body: JSON.stringify(libraryId === undefined ? {} : { library_id: libraryId }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      await throwIfNotOk(res);
      const launch = (await res.json()) as PrefetchLaunch;
      if (!alive()) return;
      showToast(launch.series > 0 ? t('identification.prefetch.started', { series: launch.series }) : t('identification.prefetch.nothingPending'), 'success');
    } catch (error) {
      if (!alive()) return;
      console.error(error);
      showToast(getApiErrorMessage(error, t('identification.prefetch.failed')), 'error');
    }
  }, [beginRequest, showToast, t]);
}
