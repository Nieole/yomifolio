import { useCallback } from 'react';
import type { MaintenanceNotice } from '../../api/generated';
import { REQUEST_TIMEOUT_MS, csrfHeaders, localeHeaders, throwIfNotOk } from '../../api/http';
import { useI18n } from '../../i18n/LocaleProvider';
import { useToast } from '../../components/ToastProvider';
import { useLatestRequest } from '../../hooks/useLatestRequest';

export function useSettingsMaintenance() {
  const { t } = useI18n();
  const { showToast } = useToast();
  // 维护动作彼此独立，只 follow 不取代；卸载或会话结束后迟到的结果不再提示。写请求不接 follow 的 signal。
  const actions = useLatestRequest();
  const handleAction = useCallback(async (path: string, successMessage: string, errorMessage?: string) => {
    await actions.follow(async () => {
      const res = await fetch(path, {
        method: 'POST',
        headers: { ...localeHeaders(), ...csrfHeaders() },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      await throwIfNotOk(res);
      // 重建与 KOReader 维护答 MaintenanceNotice；作品群重建答作品群状态，没有 message。
      return (await res.json()) as Partial<MaintenanceNotice>;
    }, {
      onSuccess: (data) => showToast(data.message || successMessage, 'success'),
      onError: (error) => {
        console.error(error);
        showToast(errorMessage || t('settings.toast.actionFailed'), 'error');
      },
    });
  }, [actions, showToast, t]);

  return { handleAction, showToast };
}
