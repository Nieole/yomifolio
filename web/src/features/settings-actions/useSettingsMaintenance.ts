import { useCallback } from 'react';
import { REQUEST_TIMEOUT_MS, csrfHeaders, localeHeaders, throwIfNotOk } from '../../api/http';
import { useI18n } from '../../i18n/LocaleProvider';
import { useToast } from '../../components/ToastProvider';
import { useRequestLifetime } from '../../session/useRequestLifetime';

export function useSettingsMaintenance() {
  const { t } = useI18n();
  const { showToast } = useToast();
  const beginRequest = useRequestLifetime();
  const handleAction = useCallback(async (path: string, successMessage: string, errorMessage?: string) => {
    const alive = beginRequest();
    try {
      const res = await fetch(path, {
        method: 'POST',
        headers: { ...localeHeaders(), ...csrfHeaders() },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      await throwIfNotOk(res);
      const data = (await res.json()) as { message?: string } | null;
      if (!alive()) return;
      showToast(data?.message || successMessage, 'success');
    } catch (error) {
      if (!alive()) return;
      console.error(error);
      showToast(errorMessage || t('settings.toast.actionFailed'), 'error');
    }
  }, [beginRequest, showToast, t]);

  return { handleAction, showToast };
}
