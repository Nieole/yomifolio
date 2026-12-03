import { useCallback } from 'react';
import type { MaintenanceNotice } from '../../api/generated';
import { sendJSON } from '../../api/http';
import { useI18n } from '../../i18n/LocaleProvider';
import { useToast } from '../../components/ToastProvider';
import { useLatestRequest } from '../../hooks/useLatestRequest';

export function useSettingsMaintenance() {
  const { t } = useI18n();
  const { showToast } = useToast();
  // 维护动作是彼此独立的写；卸载或会话结束后迟到的结果不再提示。
  const request = useLatestRequest();
  const handleAction = useCallback(async (path: string, successMessage: string, errorMessage?: string) => {
    // 重建与 KOReader 维护答 MaintenanceNotice；作品群重建答作品群状态，没有 message。
    await request.write((signal) => sendJSON<Partial<MaintenanceNotice>>('POST', path, { signal }), {
      onSuccess: (data) => showToast(data.message || successMessage, 'success'),
      onError: (error) => {
        console.error(error);
        showToast(errorMessage || t('settings.toast.actionFailed'), 'error');
      },
    });
  }, [request, showToast, t]);

  return { handleAction };
}
