import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { errorBody, errorCode, getApiErrorMessage, REQUEST_TIMEOUT_MS, csrfHeaders, localeHeaders, throwIfNotOk } from '../../api/http';
import { useI18n } from '../../i18n/LocaleProvider';
import { useToast } from '../../components/ToastProvider';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import type { ConfigRejection, FieldEffect, KOReaderSystemResponse, Publication, SystemConfigResponse, SystemConfigSaved, ValidationResult } from '../../api/generated';
import type { Capabilities, Config } from './types';
import { applySectionSnapshot, isDraftSection, type ConfigSectionKey, type DraftSectionKey, type EditorSectionKey } from './sections';
import { EditSession } from './EditSession';

export type SettingsSectionKey = EditorSectionKey | 'overview' | 'appearance' | 'tags' | 'users' | 'metadata-operations' | 'maintenance';

interface EditorValue {
  config: Config | null;
  setConfig: React.Dispatch<React.SetStateAction<Config | null>>;
  validation: ValidationResult;
  capabilities: Capabilities | null;
  fieldEffects: FieldEffect[];
  configPublication: Publication | null;
  lastPublication: Publication | null;
  loading: boolean;
  saving: boolean;
  isSectionSaving: (section: EditorSectionKey) => boolean;
  fieldErrors: (field: string) => string[];
  saveConfig: (section: ConfigSectionKey, successMessage?: string) => Promise<void>;
  /**
   * saveProtocols 即时保存一个协议开关。版本已在别处变了时不抛出：重读配置换上新版本，答复 reloaded，
   * 由调用方请用户再操作一次；重读也失败时已按版本冲突提示过。其余失败原样抛出，交给调用方分类提示。
   */
  saveProtocols: (protocol: 'opds' | 'mihon', enabled: boolean) => Promise<{ committed: boolean; reloaded: boolean }>;
  /** hasSectionChanges 报告这个设置分区有没有未保存的草稿；不在草稿名单里的分区总是 false。 */
  hasSectionChanges: (section: SettingsSectionKey) => boolean;
  hasSectionConflict: (section: DraftSectionKey) => boolean;
  discardSection: (section: DraftSectionKey) => Promise<void>;
  koreaderReloadVersion: number;
  koreaderForm: Config['koreader'] | null;
  setKOReaderForm: React.Dispatch<React.SetStateAction<Config['koreader'] | null>>;
  koreaderValidation: ValidationResult;
  koreaderFieldErrors: (field: string) => string[];
  saveKOReader: () => Promise<{ committed: boolean; requiresMaintenance: boolean; status?: KOReaderSystemResponse }>;
}

const EditorContext = createContext<EditorValue | null>(null);
const validResult: ValidationResult = { valid: true, issues: [] };

// saveVersioned 带版本前提保存 payload，答复连同服务端给的新版本（ETag）：If-Match 不是服务端当前的版本时，
// 后端拒绝为 version_changed。
async function saveVersioned<T>(url: string, payload: unknown, version: string): Promise<{ data: T; etag: string | null }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'If-Match': version, ...localeHeaders(), ...csrfHeaders() },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await throwIfNotOk(res);
  return { data: (await res.json()) as T, etag: res.headers.get('etag') };
}

// savedVersion 是保存之后的新版本：ETag 优先，其次发布记录里的版本，都没有时沿用发出时的版本。
function savedVersion(etag: string | null, publication: Publication | null | undefined, sent: string): string {
  return etag || publication?.version || sent;
}

// rejectedValidation 取校验拒绝（config_invalid）里的字段级校验结果；响应体不带它时为 undefined。
function rejectedValidation(error: unknown): ValidationResult | undefined {
  return errorBody<Partial<ConfigRejection>>(error)?.validation;
}

export function SettingsEditorProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { showToast } = useToast();
  // 配置读取最新者胜；保存只 follow，彼此不取代，卸载或会话结束后迟到的结果不再落地、不再提示。
  const configRequest = useLatestRequest();
  const saves = useLatestRequest();
  const [session] = useState(() => new EditSession());
  const [config, publishConfig] = useState<Config | null>(null);
  const [validation, setValidation] = useState<ValidationResult>(validResult);
  const [koreaderValidation, setKOReaderValidation] = useState<ValidationResult>(validResult);
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [fieldEffects, setFieldEffects] = useState<FieldEffect[]>([]);
  const [configPublication, setConfigPublication] = useState<Publication | null>(null);
  const [lastPublication, setLastPublication] = useState<Publication | null>(null);
  const [koreaderReloadVersion, setKOReaderReloadVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const pending = useRef(new Set<EditorSectionKey>());
  const [savingSections, setSavingSections] = useState<ReadonlySet<EditorSectionKey>>(new Set());
  const markSaving = useCallback((section: EditorSectionKey, saving: boolean) => {
    if (saving) pending.current.add(section); else pending.current.delete(section);
    setSavingSections(new Set(pending.current));
  }, []);

  const setConfig = useCallback<EditorValue['setConfig']>((update) => {
    session.edit(typeof update === 'function' ? update(session.draft) : update);
    publishConfig(session.draft);
  }, [session]);

  // fetchConfig 重取服务端配置；失败按 failureMessage 提示。afterReceive 只在这一次仍有效、配置已收下之后调用。
  const fetchConfig = useCallback((failureMessage: string, afterReceive?: () => void) => configRequest.run(async (signal) => {
    const res = await fetch('/api/system/config', { headers: localeHeaders(), signal });
    await throwIfNotOk(res);
    return { data: (await res.json()) as SystemConfigResponse, etag: res.headers.get('etag') };
  }, {
    onSuccess: ({ data, etag }) => {
      session.receive(data.config, etag || data.publication?.version || '');
      publishConfig(session.draft);
      setValidation(data.validation);
      setCapabilities(data.capabilities);
      setFieldEffects(data.field_effects ?? []);
      setConfigPublication(data.publication ?? null);
      afterReceive?.();
    },
    onError: (error) => {
      console.error(error);
      showToast(failureMessage, 'error');
    },
    onSettled: () => setLoading(false),
  }), [configRequest, session, showToast]);

  useEffect(() => {
    void fetchConfig(t('settings.toast.fetchFailed'));
  }, [fetchConfig, t]);

  const refreshAfterSave = useCallback(() => fetchConfig(t('settings.toast.configRefreshFailed')), [fetchConfig, t]);

  // acceptSavedConfig 收下一次系统配置保存的答复：这一分区以服务端留下的配置为新基线，校验结果与发布记录随之更新。
  const acceptSavedConfig = useCallback((section: ConfigSectionKey, sent: Config, fallback: Config, version: string, saved: { data: SystemConfigSaved; etag: string | null }) => {
    const { data, etag } = saved;
    session.acknowledge(section, sent, data.config || fallback, savedVersion(etag, data.publication, version));
    publishConfig(session.draft);
    setValidation(data.validation);
    if (data.publication) { setLastPublication(data.publication); setConfigPublication(data.publication); }
  }, [session]);

  // reportSaveFailure 提示一次保存的失败：版本已变时这一分区记为冲突；校验不过时按字段标出问题；其余按通用失败提示。
  const reportSaveFailure = useCallback((error: unknown, section: EditorSectionKey, showValidation: (validation: ValidationResult) => void, texts: { invalid: string; failed: string }) => {
    console.error(error);
    const code = errorCode(error);
    if (code === 'version_changed') {
      session.reject(section);
      showToast(getApiErrorMessage(error, t('settings.toast.configChanged')), 'error');
    } else if (code === 'config_invalid') {
      const rejected = rejectedValidation(error);
      if (rejected) showValidation(rejected);
      showToast(getApiErrorMessage(error, t(texts.invalid)), 'error');
    } else showToast(t(texts.failed), 'error');
  }, [session, showToast, t]);

  const saveConfig = useCallback<EditorValue['saveConfig']>(async (section, successMessage = t('settings.toast.configSaved')) => {
    if (section === 'connections' || pending.current.has(section)) return;
    const request = session.prepare(section);
    if (!request) return;
    markSaving(section, true);
    const saved = await saves.follow(() => saveVersioned<SystemConfigSaved>('/api/system/config', request.payload, request.version), {
      onSuccess: (answer) => {
        acceptSavedConfig(section, request.sent, request.payload, request.version, answer);
        const { data } = answer;
        const message = data.publication?.restart_required.length ? t('settings.toast.configSavedRestart')
          : data.publication?.next_operation.length ? t('settings.toast.configSavedNext') : data.message || successMessage;
        showToast(message, 'success');
      },
      onError: (error) => reportSaveFailure(error, section, setValidation, { invalid: 'settings.toast.configInvalid', failed: 'settings.toast.configSaveFailed' }),
    });
    if (saved.status === 'landed') await refreshAfterSave();
    markSaving(section, false);
  }, [saves, markSaving, refreshAfterSave, session, showToast, t, acceptSavedConfig, reportSaveFailure]);

  const saveProtocols = useCallback<EditorValue['saveProtocols']>(async (protocol, enabled) => {
    const request = session.prepare('connections');
    if (!request || pending.current.has('connections')) return { committed: false, reloaded: false };
    const server = session.server!;
    const draft = { ...server, protocols: { ...server.protocols, [protocol]: { ...server.protocols?.[protocol], enabled } } };
    const payload = applySectionSnapshot(server, draft, 'connections');
    markSaving('connections', true);
    const saved = await saves.follow(() => saveVersioned<SystemConfigSaved>('/api/system/config', payload, request.version), {
      onSuccess: (answer) => acceptSavedConfig('connections', request.sent, payload, request.version, answer),
    });
    let failure = saved.status === 'failed' ? saved.error : undefined;
    let reloaded = false;
    if (saved.status === 'landed') await refreshAfterSave();
    else if (errorCode(failure) === 'version_changed') {
      // 连接分区没有草稿要保住，版本过时就换上服务端的新版本；别的分区的草稿照重读的规则留着。
      const conflict = failure;
      failure = undefined;
      reloaded = (await fetchConfig(getApiErrorMessage(conflict, t('settings.toast.configChanged')))).status === 'landed';
    }
    markSaving('connections', false);
    // 其余失败交给调用方分类提示。
    if (failure !== undefined) throw failure;
    return { committed: saved.status === 'landed', reloaded };
  }, [saves, markSaving, refreshAfterSave, fetchConfig, session, acceptSavedConfig, t]);

  const setKOReaderForm = useCallback<EditorValue['setKOReaderForm']>((update) => {
    if (!session.draft) return;
    const form = typeof update === 'function' ? update(session.draft.koreader) : update;
    if (form) setConfig({ ...session.draft, koreader: form });
  }, [session, setConfig]);

  const saveKOReader = useCallback<EditorValue['saveKOReader']>(async () => {
    const request = session.prepare('koreader');
    if (!request || pending.current.has('koreader')) return { committed: false, requiresMaintenance: false };
    const previous = session.server?.koreader;
    markSaving('koreader', true);
    const status = await saves.follow(() => saveVersioned<KOReaderSystemResponse>('/api/system/koreader', request.sent.koreader, request.version), {
      onSuccess: ({ data: status, etag }) => {
        const saved: Config = { ...request.payload, koreader: {
          enabled: status.enabled, base_path: status.base_path, allow_registration: status.allow_registration,
          match_mode: status.match_mode, path_ignore_extension: status.path_ignore_extension,
        } };
        session.acknowledge('koreader', request.sent, saved, savedVersion(etag, null, request.version));
        publishConfig(session.draft);
        setKOReaderValidation(validResult);
        showToast(t('settings.toast.koreaderSaved'), 'success');
      },
      onError: (error) => reportSaveFailure(error, 'koreader', setKOReaderValidation, { invalid: 'settings.toast.koreaderInvalid', failed: 'settings.toast.koreaderSaveFailed' }),
    }).then((saved) => (saved.status === 'landed' ? saved.value.data : undefined));
    if (status) await refreshAfterSave();
    markSaving('koreader', false);
    if (!status) return { committed: false, requiresMaintenance: false };
    return { committed: true, requiresMaintenance: previous?.match_mode !== status.match_mode || previous?.path_ignore_extension !== status.path_ignore_extension, status };
  }, [saves, markSaving, refreshAfterSave, session, showToast, t, reportSaveFailure]);

  const discardSection = useCallback<EditorValue['discardSection']>(async (section) => {
    await fetchConfig(t('settings.toast.configRefreshFailed'), () => {
      session.discard(section);
      publishConfig(session.draft);
      if (section === 'koreader') setKOReaderReloadVersion((version) => version + 1);
    });
  }, [fetchConfig, session, t]);

  const value = useMemo<EditorValue>(() => ({
    config, setConfig, validation, capabilities, fieldEffects, configPublication, lastPublication, loading,
    saving: savingSections.size > 0, isSectionSaving: (section) => savingSections.has(section),
    fieldErrors: (field) => validation.issues.filter((issue) => issue.field === field).map((issue) => issue.message),
    saveConfig, saveProtocols,
    hasSectionChanges: (section) => isDraftSection(section) && session.dirty(section),
    hasSectionConflict: (section) => session.conflicted(section), discardSection,
    koreaderReloadVersion, koreaderForm: config?.koreader ?? null, setKOReaderForm, koreaderValidation,
    koreaderFieldErrors: (field) => koreaderValidation.issues.filter((issue) => issue.field === field).map((issue) => issue.message),
    saveKOReader,
  }), [koreaderReloadVersion, config, setConfig, validation, capabilities, fieldEffects, configPublication, lastPublication, loading, savingSections, saveConfig, saveProtocols, session, discardSection, setKOReaderForm, koreaderValidation, saveKOReader]);
  return <EditorContext.Provider value={value}>{children}</EditorContext.Provider>;
}

export function useSettings() {
  const value = useContext(EditorContext);
  if (!value) throw new Error('useSettings must be used within SettingsEditorProvider');
  return value;
}

export function useKOReaderEditor() {
  const { koreaderReloadVersion, koreaderForm, setKOReaderForm, koreaderValidation, koreaderFieldErrors, isSectionSaving, saveKOReader } = useSettings();
  return useMemo(() => ({ koreaderReloadVersion, koreaderForm, setKOReaderForm, koreaderValidation, koreaderFieldErrors, savingKOReader: isSectionSaving('koreader'), saveKOReader }), [koreaderReloadVersion, koreaderForm, setKOReaderForm, koreaderValidation, koreaderFieldErrors, isSectionSaving, saveKOReader]);
}
