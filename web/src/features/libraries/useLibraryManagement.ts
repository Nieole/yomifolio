import { useCallback, useEffect, useState } from 'react';
import { PREFERENCE_KEYS, readPreference, writePreference } from '../../utils/browserPreferences';
import type { LibrarySaveResult, SystemCapabilitiesResponse } from '../../api/generated';
import { errorCode, getApiErrorMessage, refusalDetail, sendJSON } from '../../api/http';
import { useToast } from '../../components/ToastProvider';
import { useI18n } from '../../i18n/LocaleProvider';
import { useLatestRequest, type LatestRequestHandlers } from '../../hooks/useLatestRequest';
import { DEFAULT_SCAN_FORMATS, DEFAULT_SCAN_INTERVAL, LIBRARIES_CHANGED } from './constants';
import { libraryFormPayload, useLibraryForm, type LibraryFormValues, type LibrarySaveFailure } from './useLibraryForm';
import { useDirectoryBrowser } from './useDirectoryBrowser';
import type { Library } from './types';

const EMPTY: LibraryFormValues = { name: '', path: '', scanMode: 'none', koreaderSyncEnabled: true, scanInterval: DEFAULT_SCAN_INTERVAL, scanFormats: DEFAULT_SCAN_FORMATS };

function fetchLibraryList(signal: AbortSignal): Promise<Library[]> {
  return sendJSON<Library[]>('GET', '/api/libraries', { signal });
}
function fetchCapabilities(signal: AbortSignal): Promise<SystemCapabilitiesResponse> {
  return sendJSON<SystemCapabilitiesResponse>('GET', '/api/system/capabilities', { signal });
}

// saveFailure 是保存被拒时表单弹窗里的说明：后端按界面语言给的话（拿不到时用 fallback），
// 以及拒绝详情里的字段问题与占着资料库的阅读和运行。
function saveFailure(error: unknown, fallback: string): LibrarySaveFailure {
  return {
    message: getApiErrorMessage(error, fallback),
    issues: refusalDetail(error, 'library_invalid')?.issues ?? [],
    conflicts: refusalDetail(error, 'library_unavailable')?.conflicts ?? [],
  };
}

export function useLibraryManagement(isAdmin: boolean, onRelocation: (id: number, path: string) => void) {
  const { t } = useI18n();
  const { showToast } = useToast();
  // 目录刷新只重取资料库列表，不重置表单与目录浏览器。保存也发在这个实例上：会话结束之后才答复的不落地。
  const navigation = useLatestRequest({ refresh: { area: 'catalog' }, onRefresh: () => { void fetchLibraries(); } });
  const capabilities = useLatestRequest();
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [loading, setLoading] = useState(true);
  const [librariesError, setLibrariesError] = useState(false);
  const [created, setCreated] = useState<LibrarySaveResult | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editLibId, setEditLibId] = useState<number | null>(null);
  const [supportedScanFormats, setSupportedScanFormats] = useState(DEFAULT_SCAN_FORMATS);
  const [recentLibraryPaths, setRecentLibraryPaths] = useState<string[]>(() => {
    try { const saved: unknown = JSON.parse(readPreference(PREFERENCE_KEYS.recentLibraryPaths) ?? '[]'); return Array.isArray(saved) ? saved.filter((v): v is string => typeof v === 'string') : []; } catch { return []; }
  });
  const addForm = useLibraryForm(EMPTY);
  const editForm = useLibraryForm(EMPTY);
  const directory = useDirectoryBrowser();

  /**
   * fetchLibraries 重取资料库列表。被保存后的刷新订阅或服务端刷新帧取代时，结局是取代链链尾的：
   * 保存要知道的是列表最终刷没刷出来，而不是自己发的那次有没有被别人抢先。
   */
  const fetchLibraries = useCallback(() => {
    setLoading(true); setLibrariesError(false);
    return navigation.run(fetchLibraryList, {
      onSuccess: setLibraries,
      onError: () => setLibrariesError(true),
      onSettled: () => setLoading(false),
    });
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
        const formats = result.default_scan_formats;
        if (formats) { setSupportedScanFormats(formats); setAddScanFormats(formats); setEditScanFormats(formats); }
      },
    });
  }, [isAdmin, capabilities, setAddScanFormats, setEditScanFormats]);

  const openEditLibraryModal = (id: number) => {
    const target = libraries.find(lib => lib.id === id);
    if (!target) return;
    setEditLibId(target.id);
    editForm.reset({name: target.name || '', path: target.path || '', scanMode: target.scan_mode || 'none', koreaderSyncEnabled: target.koreader_sync_enabled ?? true, scanInterval: target.scan_interval || DEFAULT_SCAN_INTERVAL, scanFormats: target.scan_formats || supportedScanFormats});
    setShowEditModal(true);
  };
  const rememberPath = (path: string) => {
    const clean = path.trim(); if (!clean) return;
    const next = [clean, ...recentLibraryPaths.filter(value => value !== clean)].slice(0, 5);
    setRecentLibraryPaths(next);
    try { writePreference(PREFERENCE_KEYS.recentLibraryPaths, JSON.stringify(next)); } catch { /* The save remains committed if local preferences cannot be written. */ }
  };
  // saveLibrary 发出一次保存：提交即声明资料库改动，被拒时把说明交给表单；结局只给之后的列表刷新用。
  const saveLibrary = (method: 'POST' | 'PUT', path: string, values: LibraryFormValues, handlers: LatestRequestHandlers<LibrarySaveResult>) =>
    navigation.write((signal) => sendJSON<LibrarySaveResult>(method, path, { body: libraryFormPayload(values), signal }), { invalidates: LIBRARIES_CHANGED, ...handlers });
  // afterSave 记下路径并等列表刷新：保存要知道的是列表最终刷没刷出来，刷不出来才提示，警告排在其后。
  const afterSave = async (result: LibrarySaveResult, path: string) => {
    rememberPath(path);
    const refreshed = await fetchLibraries();
    if (refreshed.status === 'void') return;
    if (refreshed.status === 'failed') showToast(t('librarySave.refreshFailed'), 'error');
    else if (result.warnings?.some(warning => warning !== 'initial_scan_not_admitted')) showToast(t('librarySave.savedWarning'), 'error');
  };
  const handleAddLibrary = async (event: React.FormEvent) => {
    event.preventDefault();
    if (addForm.submitting) return;
    addForm.setSubmitting(true); addForm.setFailure(null);
    const values = addForm.values;
    const saved = await saveLibrary('POST', '/api/libraries', values, {
      onSuccess: result => { setCreated(result); setShowAddModal(false); addForm.reset({ ...EMPTY, scanFormats: supportedScanFormats }); },
      onError: (error) => addForm.setFailure(saveFailure(error, t('layout.toast.addLibraryFailed'))),
      onSettled: () => addForm.setSubmitting(false),
    });
    if (saved.status === 'done') await afterSave(saved.value, values.path);
  };
  const handleEditLibrarySubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (editLibId === null) return;
    editForm.setSubmitting(true); editForm.setFailure(null);
    const values = editForm.values;
    const saved = await saveLibrary('PUT', `/api/libraries/${editLibId}`, values, {
      onSuccess: () => setShowEditModal(false),
      onError: (error) => {
        if (errorCode(error) === 'relocation_required') { setShowEditModal(false); onRelocation(editLibId, values.path); showToast(t('relocation.editRedirect')); }
        else editForm.setFailure(saveFailure(error, t('layout.toast.editLibraryFailed')));
      },
      onSettled: () => editForm.setSubmitting(false),
    });
    if (saved.status === 'done') await afterSave(saved.value, values.path);
  };
  return { created, setCreated, libraries, loading, librariesError, fetchLibraries, navigation, showAddModal, setShowAddModal, showEditModal, setShowEditModal, addForm, editForm, supportedScanFormats, recentLibraryPaths, openEditLibraryModal, handleAddLibrary, handleEditLibrarySubmit, ...directory };
}
