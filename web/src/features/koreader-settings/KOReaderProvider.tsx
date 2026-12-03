import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLatestRequest, type LatestRequest, type Load } from '../../hooks/useLatestRequest';
import { REQUEST_TIMEOUT_MS, csrfHeaders, getApiErrorMessage, localeHeaders, query, throwIfNotOk } from '../../api/http';
import { getClientLocale, translateInLocale, useI18n } from '../../i18n/LocaleProvider';
import { useToast } from '../../components/ToastProvider';
import { copyFailureKey } from '../../utils/clipboard';
import { useKOReaderEditor } from '../settings-editor/SettingsEditorProvider';
import type { CreateKOReaderAccountRequest, KOReaderAccountResponse, KOReaderDeviceDiagnosticsResponse, KOReaderSystemResponse, KOReaderUnmatchedItem, MaintenanceNotice } from '../../api/generated';

interface KOReaderContextValue {
  koreaderStatus: KOReaderSystemResponse | null;
  koreaderAccounts: KOReaderAccountResponse[];
  koreaderAccountForm: CreateKOReaderAccountRequest;
  setKOReaderAccountForm: React.Dispatch<React.SetStateAction<CreateKOReaderAccountRequest>>;
  unmatchedItems: KOReaderUnmatchedItem[];
  koreaderDevices: KOReaderDeviceDiagnosticsResponse | null;
  creatingAccount: boolean;
  accountActionId: number | null;
  applyingMatching: boolean;
  needsMatchingMaintenance: boolean;
  setNeedsMatchingMaintenance: React.Dispatch<React.SetStateAction<boolean>>;
  fetchKOReaderUnmatched: () => Promise<void>;
  fetchKOReaderDevices: () => Promise<void>;
  handleApplyMatchingChanges: () => Promise<void>;
  handleCreateKOReaderAccount: () => Promise<void>;
  handleCopySyncKey: (account: KOReaderAccountResponse) => Promise<void>;
  handleRotateKOReaderAccount: (account: KOReaderAccountResponse) => Promise<void>;
  handleToggleKOReaderAccount: (account: KOReaderAccountResponse) => Promise<void>;
  handleDeleteKOReaderAccount: (account: KOReaderAccountResponse) => Promise<void>;
  formatKOReaderLatestSync: (value?: string | null) => string;
  formatKOReaderIndexLabel: (matchMode: string, pathIgnoreExtension: boolean) => string;
}

type EditingValue = Omit<ReturnType<typeof useKOReaderEditor>, 'saveKOReader'> & { saveKOReader: () => Promise<void> };
const EditingContext = createContext<EditingValue | null>(null);
const KOReaderContext = createContext<KOReaderContextValue | null>(null);

export function formatKOReaderLatestSync(value?: string | null): string {
  const locale = getClientLocale();
  if (!value) return translateInLocale(locale, 'settings.koreader.noSyncRecord');
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return translateInLocale(locale, 'settings.koreader.noSyncRecord');
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
}

export function formatKOReaderIndexLabel(matchMode: string, pathIgnoreExtension: boolean): string {
  const locale = getClientLocale();
  if (matchMode === 'file_path') {
    return pathIgnoreExtension
      ? translateInLocale(locale, 'task.koreader.pathIndexIgnoreExtension')
      : translateInLocale(locale, 'task.koreader.pathIndex');
  }
  return translateInLocale(locale, 'task.koreader.binaryHashIndex');
}

// latestOrThrow 让一份投影最新者胜：卸载或会话结束一律静默；这一次或接手它的链尾失败时抛给调用方，
// 由调用方合并几份投影的失败、决定提示哪一句。
async function latestOrThrow<T>(request: LatestRequest, load: Load<T>, apply: (value: T) => void) {
  const outcome = await request.run(load, { onSuccess: apply });
  if (outcome.status === 'failed') throw outcome.error;
}

export function KOReaderProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { showToast } = useToast();
  const editor = useKOReaderEditor();
  const statusRequest = useLatestRequest();
  const accountsRequest = useLatestRequest();
  const unmatchedRequest = useLatestRequest();
  const devicesRequest = useLatestRequest();
  // 保存与账号操作只 follow，彼此不取代；卸载或会话结束后迟到的结果不再提示，也不再重取。
  const actions = useLatestRequest();
  const [koreaderStatus, setKOReaderStatus] = useState<KOReaderSystemResponse | null>(null);
  const [koreaderAccounts, setKOReaderAccounts] = useState<KOReaderAccountResponse[]>([]);
  const [koreaderAccountForm, setKOReaderAccountForm] = useState<CreateKOReaderAccountRequest>({ username: '' });
  const [unmatchedItems, setUnmatchedItems] = useState<KOReaderUnmatchedItem[]>([]);
  const [koreaderDevices, setKOReaderDevices] = useState<KOReaderDeviceDiagnosticsResponse | null>(null);
  const [applyingMatching, setApplyingMatching] = useState(false);
  const [needsMatchingMaintenance, setNeedsMatchingMaintenance] = useState(false);
  const [creatingAccount, setCreatingAccount] = useState(false);
  const [accountActionId, setAccountActionId] = useState<number | null>(null);
  const fetchKOReader = useCallback(() => latestOrThrow(statusRequest, async (signal) => {
    const res = await fetch('/api/system/koreader', { headers: localeHeaders(), signal });
    await throwIfNotOk(res);
    return (await res.json()) as KOReaderSystemResponse;
  }, setKOReaderStatus), [statusRequest]);

  const fetchKOReaderAccounts = useCallback(() => latestOrThrow(accountsRequest, async (signal) => {
    const res = await fetch('/api/system/koreader/accounts', { headers: localeHeaders(), signal });
    await throwIfNotOk(res);
    return (await res.json()) as KOReaderAccountResponse[];
  }, setKOReaderAccounts), [accountsRequest]);

  const fetchKOReaderUnmatched = useCallback(() => latestOrThrow(unmatchedRequest, async (signal) => {
    const res = await fetch(`/api/system/koreader/unmatched${query({ limit: 12 })}`, { headers: localeHeaders(), signal });
    await throwIfNotOk(res);
    return (await res.json()) as KOReaderUnmatchedItem[];
  }, setUnmatchedItems), [unmatchedRequest]);

  const fetchKOReaderDevices = useCallback(() => latestOrThrow(devicesRequest, async (signal) => {
    const res = await fetch(`/api/system/koreader/devices${query({ limit: 20 })}`, { headers: localeHeaders(), signal });
    await throwIfNotOk(res);
    return (await res.json()) as KOReaderDeviceDiagnosticsResponse;
  }, setKOReaderDevices), [devicesRequest]);

  useEffect(() => {
    void Promise.all([fetchKOReader(), fetchKOReaderAccounts()]).catch((error) => { console.error(error); showToast(t('settings.toast.fetchFailed'), 'error'); });
  }, [fetchKOReader, fetchKOReaderAccounts, showToast, t]);

  const refreshAfterAction = useCallback(async (refresh: () => Promise<unknown>) => {
    try { await refresh(); }
    catch (error) { console.error(error); showToast(t('settings.toast.configRefreshFailed'), 'error'); }
  }, [showToast, t]);

  // Only an explicit successful discard invalidates published status, not draft edits.
  useEffect(() => {
    if (editor.koreaderReloadVersion === 0) return;
    void refreshAfterAction(fetchKOReader);
  }, [editor.koreaderReloadVersion, fetchKOReader, refreshAfterAction]);

  const saveKOReader = useCallback(async () => {
    const result = await actions.follow(() => editor.saveKOReader(), {
      onSuccess: (saved) => {
        if (!saved.committed) return;
        if (saved.status) setKOReaderStatus(saved.status);
        setNeedsMatchingMaintenance(saved.requiresMaintenance);
      },
    });
    if (result.status !== 'landed' || !result.value.committed) return;
    await refreshAfterAction(() => Promise.all([fetchKOReader(), fetchKOReaderAccounts(), fetchKOReaderUnmatched(), fetchKOReaderDevices()]));
  }, [actions, editor, refreshAfterAction, fetchKOReader, fetchKOReaderAccounts, fetchKOReaderUnmatched, fetchKOReaderDevices]);

  // accountAction 发一次写请求，成功与失败的提示都只在仍有效时给出；成功时返回 true，调用方据此重取。
  // 写请求不接 follow 的 signal：已经发出的写不因离开页面半路断开。
  const accountAction = useCallback((url: string, init: RequestInit, success: () => void, failureMessage: string) =>
    actions.follow(async () => {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      await throwIfNotOk(res);
      return res;
    }, {
      onSuccess: success,
      onError: (error) => {
        console.error(error);
        showToast(getApiErrorMessage(error, failureMessage), 'error');
      },
    }).then((outcome) => outcome.status === 'landed'), [actions, showToast]);

  const handleApplyMatchingChanges = useCallback(async () => {
    setApplyingMatching(true);
    const message = await actions.follow(async () => {
      const res = await fetch('/api/system/koreader/apply-matching', {
        method: 'POST',
        headers: { ...localeHeaders(), ...csrfHeaders() },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      await throwIfNotOk(res);
      return ((await res.json()) as MaintenanceNotice).message || t('settings.toast.koreaderApplyMatchingStarted');
    }, {
      onSuccess: (started) => {
        showToast(started, 'success');
        setNeedsMatchingMaintenance(false);
      },
      onError: (error) => {
        console.error(error);
        showToast(getApiErrorMessage(error, t('settings.toast.koreaderApplyMatchingFailed')), 'error');
      },
    });
    if (message.status === 'landed') await refreshAfterAction(fetchKOReader);
    setApplyingMatching(false);
  }, [actions, refreshAfterAction, fetchKOReader, showToast, t]);

  const handleCreateKOReaderAccount = useCallback(async () => {
    const username = koreaderAccountForm.username;
    if (!username.trim()) return;
    setCreatingAccount(true);
    const created = await actions.follow(async () => {
      const res = await fetch('/api/system/koreader/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
        body: JSON.stringify({ username: username.trim() }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      await throwIfNotOk(res);
      return (await res.json()) as KOReaderAccountResponse;
    }, {
      onSuccess: (account) => {
        showToast(t('settings.toast.koreaderAccountCreated', { username: account.username }), 'success');
        setKOReaderAccountForm((current) => current.username === username ? { username: '' } : current);
      },
      onError: (error) => {
        console.error(error);
        showToast(getApiErrorMessage(error, t('settings.toast.koreaderAccountCreateFailed')), 'error');
      },
    });
    if (created.status === 'landed') await refreshAfterAction(() => Promise.all([fetchKOReader(), fetchKOReaderAccounts(), fetchKOReaderDevices()]));
    setCreatingAccount(false);
  }, [actions, refreshAfterAction, fetchKOReader, fetchKOReaderAccounts, fetchKOReaderDevices, koreaderAccountForm.username, showToast, t]);

  const handleCopySyncKey = useCallback(async (account: KOReaderAccountResponse) => {
    await actions.follow(() => navigator.clipboard.writeText(account.sync_key), {
      onSuccess: () => showToast(t('settings.toast.koreaderSyncKeyCopied', { username: account.username }), 'success'),
      onError: (error) => {
        console.error(error);
        showToast(t(copyFailureKey('settings.toast.koreaderSyncKeyCopyFailed')), 'error');
      },
    });
  }, [actions, showToast, t]);

  const handleRotateKOReaderAccount = useCallback(async (account: KOReaderAccountResponse) => {
    setAccountActionId(account.id);
    const done = await accountAction(`/api/system/koreader/accounts/${account.id}/rotate-key`, {
      method: 'POST',
      headers: { ...localeHeaders(), ...csrfHeaders() },
    }, () => showToast(t('settings.toast.koreaderSyncKeyRotated', { username: account.username }), 'success'),
    t('settings.toast.koreaderSyncKeyRotateFailed'));
    if (done) await refreshAfterAction(() => Promise.all([fetchKOReaderAccounts(), fetchKOReaderDevices()]));
    setAccountActionId((current) => current === account.id ? null : current);
  }, [accountAction, refreshAfterAction, fetchKOReaderAccounts, fetchKOReaderDevices, showToast, t]);

  const handleToggleKOReaderAccount = useCallback(async (account: KOReaderAccountResponse) => {
    setAccountActionId(account.id);
    const done = await accountAction(`/api/system/koreader/accounts/${account.id}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
      body: JSON.stringify({ enabled: !account.enabled }),
    }, () => showToast(
      t('settings.toast.koreaderAccountToggled', {
        username: account.username,
        action: account.enabled ? t('settings.toast.koreaderAccountDisabled') : t('settings.toast.koreaderAccountEnabled'),
      }),
      'success',
    ), t('settings.toast.koreaderAccountToggleFailed'));
    if (done) await refreshAfterAction(() => Promise.all([fetchKOReader(), fetchKOReaderAccounts(), fetchKOReaderDevices()]));
    setAccountActionId((current) => current === account.id ? null : current);
  }, [accountAction, refreshAfterAction, fetchKOReader, fetchKOReaderAccounts, fetchKOReaderDevices, showToast, t]);

  const handleDeleteKOReaderAccount = useCallback(async (account: KOReaderAccountResponse) => {
    setAccountActionId(account.id);
    const done = await accountAction(`/api/system/koreader/accounts/${account.id}`, {
      method: 'DELETE',
      headers: { ...localeHeaders(), ...csrfHeaders() },
    }, () => showToast(t('settings.toast.koreaderAccountDeleted', { username: account.username }), 'success'),
    t('settings.toast.koreaderAccountDeleteFailed'));
    if (done) await refreshAfterAction(() => Promise.all([fetchKOReader(), fetchKOReaderAccounts(), fetchKOReaderDevices()]));
    setAccountActionId((current) => current === account.id ? null : current);
  }, [accountAction, refreshAfterAction, fetchKOReader, fetchKOReaderAccounts, fetchKOReaderDevices, showToast, t]);

  const koreaderValue = useMemo<KOReaderContextValue>(
    () => ({
      koreaderStatus,
      koreaderAccounts,
      koreaderAccountForm,
      setKOReaderAccountForm,
      unmatchedItems,
      koreaderDevices,
      creatingAccount,
      accountActionId,
      applyingMatching,
      needsMatchingMaintenance,
      setNeedsMatchingMaintenance,
      fetchKOReaderUnmatched,
      fetchKOReaderDevices,
      handleApplyMatchingChanges,
      handleCreateKOReaderAccount,
      handleCopySyncKey,
      handleRotateKOReaderAccount,
      handleToggleKOReaderAccount,
      handleDeleteKOReaderAccount,
      formatKOReaderLatestSync,
      formatKOReaderIndexLabel,
    }),
    [
      accountActionId,
      applyingMatching,
      creatingAccount,
      fetchKOReaderDevices,
      fetchKOReaderUnmatched,
      handleApplyMatchingChanges,
      handleCopySyncKey,
      handleCreateKOReaderAccount,
      handleDeleteKOReaderAccount,
      handleRotateKOReaderAccount,
      handleToggleKOReaderAccount,
      koreaderAccountForm,
      koreaderAccounts,
      koreaderDevices,
      koreaderStatus,
      needsMatchingMaintenance,
      unmatchedItems,
    ],
  );

  const editingValue = useMemo(() => ({ ...editor, saveKOReader }), [editor, saveKOReader]);
  return <KOReaderContext.Provider value={koreaderValue}><EditingContext.Provider value={editingValue}>{children}</EditingContext.Provider></KOReaderContext.Provider>;
}

export function useKOReaderDiagnostics() {
  const context = useContext(KOReaderContext);
  if (!context) throw new Error('useKOReader must be used within KOReaderProvider');
  return context;
}

export function useKOReaderEditing() {
  const value = useContext(EditingContext);
  if (!value) throw new Error('useKOReaderEditing must be used within KOReaderProvider');
  return value;
}
