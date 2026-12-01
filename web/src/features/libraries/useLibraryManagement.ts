import { useCallback, useEffect, useRef, useState } from 'react';
import { PREFERENCE_KEYS, readPreference, writePreference } from '../../utils/browserPreferences';
import { csrfHeaders, errorBody, errorCode, localeHeaders, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../../api/http';
import { useToast } from '../../components/ToastProvider';
import { useI18n } from '../../i18n/LocaleProvider';
import { useLibraryInvalidation } from '../../session/ApplicationSessionProvider';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { DEFAULT_SCAN_FORMATS, DEFAULT_SCAN_INTERVAL } from './constants';
import { libraryFormPayload, useLibraryForm, type LibraryFormValues } from './useLibraryForm';
import { useDirectoryBrowser } from './useDirectoryBrowser';
import type { Library } from './types';

const EMPTY: LibraryFormValues = { name: '', path: '', scanMode: 'none', koreaderSyncEnabled: true, scanInterval: DEFAULT_SCAN_INTERVAL, scanFormats: DEFAULT_SCAN_FORMATS };
interface SaveResult { saved: boolean; warnings?: string[]; initial_scan?: { admitted: boolean; run_id?: number; status?: string } }
interface SaveFailure { error?: string; validation?: { issues?: { field: string; message: string }[] } }

async function fetchLibraryList(signal: AbortSignal): Promise<Library[]> {
  const res = await fetch('/api/libraries', { headers: localeHeaders(), signal });
  await throwIfNotOk(res);
  return (await res.json()) as Library[];
}
async function fetchCapabilities(signal: AbortSignal): Promise<{ default_scan_formats?: string } | null> {
  const res = await fetch('/api/system/capabilities', { headers: localeHeaders(), signal });
  await throwIfNotOk(res);
  return (await res.json()) as { default_scan_formats?: string } | null;
}
async function saveLibrary(method: 'POST' | 'PUT', url: string, values: LibraryFormValues): Promise<SaveResult> {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
    body: JSON.stringify(libraryFormPayload(values)),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await throwIfNotOk(res);
  return (await res.json()) as SaveResult;
}

export function useLibraryManagement(isAdmin: boolean, onRelocation: (id: string, path: string) => void) {
  const { t } = useI18n();
  const { showToast } = useToast();
  const invalidate = useLibraryInvalidation();
  // 目录刷新只重取资料库列表，不重置表单与目录浏览器。
  const navigation = useLatestRequest({ refresh: { area: 'catalog' }, onRefresh: () => { void fetchLibraries(); } });
  const capabilities = useLatestRequest();
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [loading, setLoading] = useState(true);
  const [librariesError, setLibrariesError] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editLibId, setEditLibId] = useState('');
  const [supportedScanFormats, setSupportedScanFormats] = useState(DEFAULT_SCAN_FORMATS);
  const [recentLibraryPaths, setRecentLibraryPaths] = useState<string[]>(() => {
    try { const saved: unknown = JSON.parse(readPreference(PREFERENCE_KEYS.recentLibraryPaths) ?? '[]'); return Array.isArray(saved) ? saved.filter((v): v is string => typeof v === 'string') : []; } catch { return []; }
  });
  const addForm = useLibraryForm(EMPTY);
  const editForm = useLibraryForm(EMPTY);
  const directory = useDirectoryBrowser();

  // 列表读取只认最新一次。被取代的那次（保存后刷新订阅或服务端刷新帧又取了一遍）把结果交给取代它的那次：
  // 保存要知道的是列表最终刷没刷出来，而不是自己发的那次有没有被别人抢先。
  const latestList = useRef<Promise<boolean | undefined>>(Promise.resolve(undefined));
  /** fetchLibraries 重取资料库列表：落地成功为 true，失败为 false，卸载或会话结束而放弃时为 undefined。 */
  const fetchLibraries = useCallback((): Promise<boolean | undefined> => {
    setLoading(true); setLibrariesError(false);
    let landed: boolean | undefined;
    const read: Promise<boolean | undefined> = navigation.run(fetchLibraryList, {
      onSuccess: (list) => { landed = true; setLibraries(list); },
      onError: () => { landed = false; setLibrariesError(true); },
      onSettled: () => setLoading(false),
    }).then(() => landed ?? (latestList.current === read ? undefined : latestList.current));
    latestList.current = read;
    return read;
  }, [navigation]);
  useEffect(() => {
    void fetchLibraries();
  }, [fetchLibraries]);
  // 默认扫描格式按登录角色取一次，之后不覆盖用户改过的草稿。
  const { setScanFormats: setAddScanFormats } = addForm;
  const { setScanFormats: setEditScanFormats } = editForm;
  useEffect(() => {
    if (!isAdmin) return;
    void capabilities.run(fetchCapabilities, {
      onSuccess: (result) => {
        const formats = result?.default_scan_formats;
        if (formats) { setSupportedScanFormats(formats); setAddScanFormats(formats); setEditScanFormats(formats); }
      },
    });
  }, [isAdmin, capabilities, setAddScanFormats, setEditScanFormats]);

  const openEditLibraryModal = (id: string | number) => {
    const target = libraries.find(lib => String(lib.id) === String(id));
    if (!target) return;
    setEditLibId(String(target.id));
    editForm.reset({name: target.name || '', path: target.path || '', scanMode: target.scan_mode || 'none', koreaderSyncEnabled: target.koreader_sync_enabled ?? true, scanInterval: target.scan_interval || DEFAULT_SCAN_INTERVAL, scanFormats: target.scan_formats || supportedScanFormats});
    setShowEditModal(true);
  };
  const rememberPath = (path: string) => {
    const clean = path.trim(); if (!clean) return;
    const next = [clean, ...recentLibraryPaths.filter(value => value !== clean)].slice(0, 5);
    setRecentLibraryPaths(next);
    try { writePreference(PREFERENCE_KEYS.recentLibraryPaths, JSON.stringify(next)); } catch { /* The save remains committed if local preferences cannot be written. */ }
  };
  const errorMessage = (error: unknown, fallback: string) => {
    const failure = errorBody<SaveFailure>(error);
    if (!failure) return fallback;
    if (errorCode(error) === 'library_unavailable') return t('librarySave.unavailable');
    const issues = failure.validation?.issues;
    return Array.isArray(issues) && issues.length ? issues.map(issue => `${issue.field}: ${issue.message}`).join('\n') : failure.error || fallback;
  };
  const afterSave = async (result: SaveResult, path: string) => {
    rememberPath(path); invalidate();
    const refreshed = await fetchLibraries();
    if (refreshed === undefined) return;
    if (!refreshed) showToast(t('librarySave.refreshFailed'), 'error');
    else if (result.warnings?.length) showToast(t('librarySave.savedWarning'), 'error');
  };
  const handleAddLibrary = async (event: React.FormEvent) => {
    event.preventDefault(); addForm.setSubmitting(true);
    try {
      const result = await saveLibrary('POST', '/api/libraries', addForm.values);
      if (!result.saved) throw new Error('Library was not saved');
      setShowAddModal(false); addForm.reset(EMPTY);
      await afterSave(result, addForm.values.path);
    } catch (error) { showToast(errorMessage(error, t('layout.toast.addLibraryFailed')), 'error'); }
    finally { addForm.setSubmitting(false); }
  };
  const handleEditLibrarySubmit = async (event: React.FormEvent) => {
    event.preventDefault(); editForm.setSubmitting(true);
    try {
      const result = await saveLibrary('PUT', `/api/libraries/${editLibId}`, editForm.values);
      if (!result.saved) throw new Error('Library was not saved');
      setShowEditModal(false); await afterSave(result, editForm.values.path);
    } catch (error) {
      const code = errorCode(error);
      if (code === 'relocation_required') { setShowEditModal(false); onRelocation(editLibId, editForm.values.path); showToast(t('relocation.editRedirect')); }
      else showToast(code === 'relocation_protected' ? t('relocation.protection.explanation') : errorMessage(error, t('layout.toast.editLibraryFailed')), 'error');
    } finally { editForm.setSubmitting(false); }
  };
  return { libraries, loading, librariesError, fetchLibraries, showAddModal, setShowAddModal, showEditModal, setShowEditModal, addForm, editForm, supportedScanFormats, recentLibraryPaths, openEditLibraryModal, handleAddLibrary, handleEditLibrarySubmit, ...directory };
}
