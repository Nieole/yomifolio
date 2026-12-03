import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { getApiErrorMessage, localeHeaders, query, sendJSON, throwIfNotOk } from '../../api/http';
import { getClientLocale, translateInLocale, useI18n } from '../../i18n/LocaleProvider';
import { useToast } from '../../components/ToastProvider';
import { copyFailureKey } from '../../utils/clipboard';
import { useKOReaderEditor } from '../settings-editor/SettingsEditorProvider';
import type { CreateKOReaderAccountRequest, KOReaderAccountResponse, KOReaderDeviceDiagnosticsResponse, KOReaderSystemResponse, KOReaderUnmatchedItem, MaintenanceNotice, ToggleKOReaderAccountRequest } from '../../api/generated';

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

// Refetch 重取一份投影：最新者胜，失败只交给 onError，而且只在它仍是这份投影最新那次重取时调用。
type Refetch = (onError: (error: unknown) => void) => Promise<unknown>;

export function KOReaderProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { showToast } = useToast();
  const editor = useKOReaderEditor();
  // 每份投影一个实例，写挂在它改动的那份投影的实例上：账号操作挂在 accounts，保存与重新匹配挂在 status。
  const statusRequest = useLatestRequest();
  const accountsRequest = useLatestRequest();
  const unmatchedRequest = useLatestRequest();
  const devicesRequest = useLatestRequest();
  const [koreaderStatus, setKOReaderStatus] = useState<KOReaderSystemResponse | null>(null);
  const [koreaderAccounts, setKOReaderAccounts] = useState<KOReaderAccountResponse[]>([]);
  const [koreaderAccountForm, setKOReaderAccountForm] = useState<CreateKOReaderAccountRequest>({ username: '' });
  const [unmatchedItems, setUnmatchedItems] = useState<KOReaderUnmatchedItem[]>([]);
  const [koreaderDevices, setKOReaderDevices] = useState<KOReaderDeviceDiagnosticsResponse | null>(null);
  const [applyingMatching, setApplyingMatching] = useState(false);
  const [needsMatchingMaintenance, setNeedsMatchingMaintenance] = useState(false);
  const [creatingAccount, setCreatingAccount] = useState(false);
  const [accountActionId, setAccountActionId] = useState<number | null>(null);
  const fetchStatus = useCallback<Refetch>((onError) => statusRequest.run(async (signal) => {
    const res = await fetch('/api/system/koreader', { headers: localeHeaders(), signal });
    await throwIfNotOk(res);
    return (await res.json()) as KOReaderSystemResponse;
  }, { onSuccess: setKOReaderStatus, onError }), [statusRequest]);

  const fetchAccounts = useCallback<Refetch>((onError) => accountsRequest.run(async (signal) => {
    const res = await fetch('/api/system/koreader/accounts', { headers: localeHeaders(), signal });
    await throwIfNotOk(res);
    return (await res.json()) as KOReaderAccountResponse[];
  }, { onSuccess: setKOReaderAccounts, onError }), [accountsRequest]);

  const fetchUnmatched = useCallback<Refetch>((onError) => unmatchedRequest.run(async (signal) => {
    const res = await fetch(`/api/system/koreader/unmatched${query({ limit: 12 })}`, { headers: localeHeaders(), signal });
    await throwIfNotOk(res);
    return (await res.json()) as KOReaderUnmatchedItem[];
  }, { onSuccess: setUnmatchedItems, onError }), [unmatchedRequest]);

  const fetchDevices = useCallback<Refetch>((onError) => devicesRequest.run(async (signal) => {
    const res = await fetch(`/api/system/koreader/devices${query({ limit: 20 })}`, { headers: localeHeaders(), signal });
    await throwIfNotOk(res);
    return (await res.json()) as KOReaderDeviceDiagnosticsResponse;
  }, { onSuccess: setKOReaderDevices, onError }), [devicesRequest]);

  // refresh 一起重取几份投影，这一轮的失败只提示一次。提示写在各份投影的 onError 里：被后一轮重取取代的那份
  // 不调用，所以几轮重叠时只由接手的那一轮提示。
  const refresh = useCallback((failureMessage: string, ...projections: Refetch[]) => {
    let reported = false;
    const report = (error: unknown) => {
      console.error(error);
      if (reported) return;
      reported = true;
      showToast(failureMessage, 'error');
    };
    return Promise.all(projections.map((refetch) => refetch(report)));
  }, [showToast]);

  useEffect(() => {
    void refresh(t('settings.toast.fetchFailed'), fetchStatus, fetchAccounts);
  }, [refresh, fetchStatus, fetchAccounts, t]);

  // 页面上的「刷新」只重取一份诊断，失败只记日志。
  const fetchKOReaderUnmatched = useCallback(async () => { await fetchUnmatched(console.error); }, [fetchUnmatched]);
  const fetchKOReaderDevices = useCallback(async () => { await fetchDevices(console.error); }, [fetchDevices]);

  // Only an explicit successful discard invalidates published status, not draft edits.
  useEffect(() => {
    if (editor.koreaderReloadVersion === 0) return;
    void refresh(t('settings.toast.configRefreshFailed'), fetchStatus);
  }, [editor.koreaderReloadVersion, fetchStatus, refresh, t]);

  // 保存由编辑器提交并提示；这里收下它答复的发布状态，提交了再重取各份诊断。
  const saveKOReader = useCallback(async () => {
    const saved = await statusRequest.write(() => editor.saveKOReader(), {
      onSuccess: ({ committed, status, requiresMaintenance }) => {
        if (!committed) return;
        if (status) setKOReaderStatus(status);
        setNeedsMatchingMaintenance(requiresMaintenance);
      },
    });
    if (saved.status !== 'done' || !saved.value.committed) return;
    await refresh(t('settings.toast.configRefreshFailed'), fetchStatus, fetchAccounts, fetchUnmatched, fetchDevices);
  }, [statusRequest, editor, refresh, fetchStatus, fetchAccounts, fetchUnmatched, fetchDevices, t]);

  // accountAction 对一个账号发一次写，提交了再重取受它影响的投影；进行中标记要等重取结束才清掉。
  const accountAction = useCallback(async (
    account: KOReaderAccountResponse,
    send: (signal: AbortSignal) => Promise<unknown>,
    texts: { success: string; failure: string },
    affected: Refetch[],
  ) => {
    setAccountActionId(account.id);
    const done = await accountsRequest.write(send, {
      onSuccess: () => showToast(texts.success, 'success'),
      onError: (error) => {
        console.error(error);
        showToast(getApiErrorMessage(error, texts.failure), 'error');
      },
    });
    if (done.status === 'done') await refresh(t('settings.toast.configRefreshFailed'), ...affected);
    setAccountActionId((current) => current === account.id ? null : current);
  }, [accountsRequest, refresh, showToast, t]);

  const handleApplyMatchingChanges = useCallback(async () => {
    setApplyingMatching(true);
    const started = await statusRequest.write((signal) => sendJSON<MaintenanceNotice>('POST', '/api/system/koreader/apply-matching', { signal }), {
      onSuccess: (notice) => {
        showToast(notice.message || t('settings.toast.koreaderApplyMatchingStarted'), 'success');
        setNeedsMatchingMaintenance(false);
      },
      onError: (error) => {
        console.error(error);
        showToast(getApiErrorMessage(error, t('settings.toast.koreaderApplyMatchingFailed')), 'error');
      },
    });
    if (started.status === 'done') await refresh(t('settings.toast.configRefreshFailed'), fetchStatus);
    setApplyingMatching(false);
  }, [statusRequest, refresh, fetchStatus, showToast, t]);

  const handleCreateKOReaderAccount = useCallback(async () => {
    const username = koreaderAccountForm.username;
    if (!username.trim()) return;
    setCreatingAccount(true);
    const created = await accountsRequest.write((signal) => sendJSON<KOReaderAccountResponse>('POST', '/api/system/koreader/accounts', {
      body: { username: username.trim() } satisfies CreateKOReaderAccountRequest,
      signal,
    }), {
      onSuccess: (account) => {
        showToast(t('settings.toast.koreaderAccountCreated', { username: account.username }), 'success');
        setKOReaderAccountForm((current) => current.username === username ? { username: '' } : current);
      },
      onError: (error) => {
        console.error(error);
        showToast(getApiErrorMessage(error, t('settings.toast.koreaderAccountCreateFailed')), 'error');
      },
    });
    if (created.status === 'done') await refresh(t('settings.toast.configRefreshFailed'), fetchStatus, fetchAccounts, fetchDevices);
    setCreatingAccount(false);
  }, [accountsRequest, refresh, fetchStatus, fetchAccounts, fetchDevices, koreaderAccountForm.username, showToast, t]);

  const handleCopySyncKey = useCallback(async (account: KOReaderAccountResponse) => {
    await accountsRequest.write(() => navigator.clipboard.writeText(account.sync_key), {
      onSuccess: () => showToast(t('settings.toast.koreaderSyncKeyCopied', { username: account.username }), 'success'),
      onError: (error) => {
        console.error(error);
        showToast(t(copyFailureKey('settings.toast.koreaderSyncKeyCopyFailed')), 'error');
      },
    });
  }, [accountsRequest, showToast, t]);

  const handleRotateKOReaderAccount = useCallback((account: KOReaderAccountResponse) => accountAction(
    account,
    (signal) => sendJSON('POST', `/api/system/koreader/accounts/${account.id}/rotate-key`, { signal }),
    { success: t('settings.toast.koreaderSyncKeyRotated', { username: account.username }), failure: t('settings.toast.koreaderSyncKeyRotateFailed') },
    [fetchAccounts, fetchDevices],
  ), [accountAction, fetchAccounts, fetchDevices, t]);

  const handleToggleKOReaderAccount = useCallback((account: KOReaderAccountResponse) => accountAction(
    account,
    (signal) => sendJSON('POST', `/api/system/koreader/accounts/${account.id}/toggle`, { body: { enabled: !account.enabled } satisfies ToggleKOReaderAccountRequest, signal }),
    {
      success: t('settings.toast.koreaderAccountToggled', {
        username: account.username,
        action: account.enabled ? t('settings.toast.koreaderAccountDisabled') : t('settings.toast.koreaderAccountEnabled'),
      }),
      failure: t('settings.toast.koreaderAccountToggleFailed'),
    },
    [fetchStatus, fetchAccounts, fetchDevices],
  ), [accountAction, fetchStatus, fetchAccounts, fetchDevices, t]);

  const handleDeleteKOReaderAccount = useCallback((account: KOReaderAccountResponse) => accountAction(
    account,
    (signal) => sendJSON('DELETE', `/api/system/koreader/accounts/${account.id}`, { signal }),
    { success: t('settings.toast.koreaderAccountDeleted', { username: account.username }), failure: t('settings.toast.koreaderAccountDeleteFailed') },
    [fetchStatus, fetchAccounts, fetchDevices],
  ), [accountAction, fetchStatus, fetchAccounts, fetchDevices, t]);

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
