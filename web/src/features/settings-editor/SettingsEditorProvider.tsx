import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { errorBody, errorCode, getApiErrorMessage, REQUEST_TIMEOUT_MS, csrfHeaders, localeHeaders, throwIfNotOk } from '../../api/http';
import { useI18n } from '../../i18n/LocaleProvider';
import { useToast } from '../../components/ToastProvider';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import type { ConfigRejection, FieldEffect, KOReaderSystemResponse, Publication, SystemConfigResponse, SystemConfigSaved, ValidationResult } from '../../api/generated';
import type { Capabilities, Config } from './types';
import { applySectionSnapshot, type ConfigSectionKey, type EditorSectionKey } from './sections';
import { EditSession } from './EditSession';

export type SettingsSectionKey = EditorSectionKey | 'overview' | 'appearance' | 'tags' | 'users' | 'mcp' | 'metadata-operations' | 'maintenance';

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
  saveProtocols: (protocol: 'opds' | 'mihon', enabled: boolean) => Promise<{ committed: boolean }>;
  hasSectionChanges: (section: SettingsSectionKey) => boolean;
  hasSectionConflict: (section: EditorSectionKey) => boolean;
  discardSection: (section: EditorSectionKey) => Promise<void>;
  showToast: (text: string, type?: 'success' | 'error') => void;
  koreaderReloadVersion: number;
  koreaderForm: Config['koreader'] | null;
  setKOReaderForm: React.Dispatch<React.SetStateAction<Config['koreader'] | null>>;
  koreaderValidation: ValidationResult;
  koreaderFieldErrors: (field: string) => string[];
  saveKOReader: () => Promise<{ committed: boolean; requiresMaintenance: boolean; status?: KOReaderSystemResponse }>;
}

const EditorContext = createContext<EditorValue | null>(null);
const validResult: ValidationResult = { valid: true, issues: [] };

// saveInit 是带版本前提的保存请求：If-Match 不是服务端当前的版本时，后端拒绝为 version_changed。
function saveInit(payload: unknown, version: string): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'If-Match': version, ...localeHeaders(), ...csrfHeaders() },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  };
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

  const saveConfig = useCallback<EditorValue['saveConfig']>(async (section, successMessage = t('settings.toast.configSaved')) => {
    if (section === 'connections' || pending.current.has(section)) return;
    const request = session.prepare(section);
    if (!request) return;
    markSaving(section, true);
    const saved = await saves.follow(async () => {
      const res = await fetch('/api/system/config', saveInit(request.payload, request.version));
      await throwIfNotOk(res);
      return { data: (await res.json()) as SystemConfigSaved, etag: res.headers.get('etag') };
    }, {
      onSuccess: ({ data, etag }) => {
        session.acknowledge(section, request.sent, data.config || request.payload, etag || data.publication?.version || request.version);
        publishConfig(session.draft);
        setValidation(data.validation);
        if (data.publication) { setLastPublication(data.publication); setConfigPublication(data.publication); }
        const message = data.publication?.restart_required.length ? t('settings.toast.configSavedRestart')
          : data.publication?.next_operation.length ? t('settings.toast.configSavedNext') : data.message || successMessage;
        showToast(message, 'success');
      },
      onError: (error) => {
        console.error(error);
        const code = errorCode(error);
        if (code === 'version_changed') {
          session.reject(section);
          showToast(getApiErrorMessage(error, t('settings.toast.configChanged')), 'error');
        } else if (code === 'config_invalid') {
          const rejected = rejectedValidation(error);
          if (rejected) setValidation(rejected);
          showToast(getApiErrorMessage(error, t('settings.toast.configInvalid')), 'error');
        } else showToast(t('settings.toast.configSaveFailed'), 'error');
      },
    });
    if (saved) await refreshAfterSave();
    markSaving(section, false);
  }, [saves, markSaving, refreshAfterSave, session, showToast, t]);

  const saveProtocols = useCallback<EditorValue['saveProtocols']>(async (protocol, enabled) => {
    const request = session.prepare('connections');
    if (!request || pending.current.has('connections')) return { committed: false };
    const server = session.server!;
    const draft = { ...server, protocols: { ...server.protocols, [protocol]: { ...server.protocols?.[protocol], enabled } } };
    const payload = applySectionSnapshot(server, draft, 'connections');
    markSaving('connections', true);
    // 失败交给调用方分类提示：在 onError 里记下，收尾之后再抛。
    let failure: { error: unknown } | undefined;
    const saved = await saves.follow(async () => {
      const res = await fetch('/api/system/config', saveInit(payload, request.version));
      await throwIfNotOk(res);
      return { data: (await res.json()) as SystemConfigSaved, etag: res.headers.get('etag') };
    }, {
      onSuccess: ({ data, etag }) => {
        session.acknowledge('connections', request.sent, data.config || payload, etag || data.publication?.version || request.version);
        publishConfig(session.draft);
        setValidation(data.validation);
        if (data.publication) { setLastPublication(data.publication); setConfigPublication(data.publication); }
      },
      onError: (error) => { failure = { error }; },
    });
    if (saved) await refreshAfterSave();
    markSaving('connections', false);
    if (failure) throw failure.error;
    return { committed: saved !== undefined };
  }, [saves, markSaving, refreshAfterSave, session]);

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
    const status = await saves.follow(async () => {
      const res = await fetch('/api/system/koreader', saveInit(request.sent.koreader, request.version));
      await throwIfNotOk(res);
      return { status: (await res.json()) as KOReaderSystemResponse, etag: res.headers.get('etag') };
    }, {
      onSuccess: ({ status, etag }) => {
        const saved: Config = { ...request.payload, koreader: {
          enabled: status.enabled, base_path: status.base_path, allow_registration: status.allow_registration,
          match_mode: status.match_mode, path_ignore_extension: status.path_ignore_extension,
        } };
        session.acknowledge('koreader', request.sent, saved, etag || request.version);
        publishConfig(session.draft);
        setKOReaderValidation(validResult);
        showToast(t('settings.toast.koreaderSaved'), 'success');
      },
      onError: (error) => {
        console.error(error);
        const code = errorCode(error);
        if (code === 'version_changed') {
          session.reject('koreader');
          showToast(getApiErrorMessage(error, t('settings.toast.configChanged')), 'error');
        } else if (code === 'config_invalid') {
          const rejected = rejectedValidation(error);
          if (rejected) setKOReaderValidation(rejected);
          showToast(getApiErrorMessage(error, t('settings.toast.koreaderInvalid')), 'error');
        } else showToast(t('settings.toast.koreaderSaveFailed'), 'error');
      },
    }).then((saved) => saved?.status);
    if (status) await refreshAfterSave();
    markSaving('koreader', false);
    if (!status) return { committed: false, requiresMaintenance: false };
    return { committed: true, requiresMaintenance: previous?.match_mode !== status.match_mode || previous?.path_ignore_extension !== status.path_ignore_extension, status };
  }, [saves, markSaving, refreshAfterSave, session, showToast, t]);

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
    hasSectionChanges: (section) => ['library', 'media', 'ai', 'connections', 'koreader'].includes(section) && session.dirty(section as EditorSectionKey),
    hasSectionConflict: (section) => session.conflicted(section), discardSection, showToast,
    koreaderReloadVersion, koreaderForm: config?.koreader ?? null, setKOReaderForm, koreaderValidation,
    koreaderFieldErrors: (field) => koreaderValidation.issues.filter((issue) => issue.field === field).map((issue) => issue.message),
    saveKOReader,
  }), [koreaderReloadVersion, config, setConfig, validation, capabilities, fieldEffects, configPublication, lastPublication, loading, savingSections, saveConfig, saveProtocols, session, discardSection, showToast, setKOReaderForm, koreaderValidation, saveKOReader]);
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
