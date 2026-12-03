import { useCallback } from 'react';
import { useToast } from '../../../components/ToastProvider';
import { useI18n } from '../../../i18n/LocaleProvider';

/**
 * useCommandNotice 提示一次已经写进去的系列命令：重读落地时说 done 这句；重读失败时仍是错误提示，先说写进去了，
 * 再说系列信息没加载出来，免得用户以为没写成而重做一遍。
 */
export function useCommandNotice() {
  const { showToast } = useToast();
  const { t } = useI18n();
  return useCallback((done: string, refresh: 'landed' | 'failed') => {
    if (refresh === 'landed') showToast(t(done), 'success');
    else showToast(`${t(done)} / ${t('series.content.loadFailed')}`, 'error');
  }, [showToast, t]);
}
