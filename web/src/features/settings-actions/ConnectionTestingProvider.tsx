import { createContext, useContext, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { csrfHeaders, getApiErrorMessage, localeHeaders, throwIfNotOk } from '../../api/http';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { getClientLocale, translateInLocale, useI18n } from '../../i18n/LocaleProvider';
import { useToast } from '../../components/ToastProvider';
import { useSettings } from '../settings-editor/SettingsEditorProvider';
import type { LLMTestResult } from '../../api/generated';

interface ConnectionTest { testingLLM: boolean; llmTestPrompt: string; setLlmTestPrompt: (value: string) => void; llmTestResult: string | null; handleTestLLM: () => Promise<void> }
const ConnectionContext = createContext<ConnectionTest | null>(null);

export function ConnectionTestingProvider({ children }: { children: ReactNode }) {
  const { config } = useSettings();
  const { t } = useI18n();
  const { showToast } = useToast();
  const [testingLLM, setTestingLLM] = useState(false);
  const [llmTestPrompt, setLlmTestPrompt] = useState(() =>
    translateInLocale(getClientLocale(), 'settings.ai.defaultTestPrompt'),
  );
  const [llmTestResult, setLlmTestResult] = useState<string | null>(null);
  const request = useLatestRequest();
  const inputKey = JSON.stringify({ connection: config?.llm, prompt: llmTestPrompt });
  // testedInput 是最近一次测试发起时的输入。输入换掉时作废在途测试、清掉结果；但这个 effect 在提交之后才跑，
  // 按钮随新输入出现、用户立刻点下的测试早于它发起，测的正是这份输入，不能被它作废。
  const testedInput = useRef<string | null>(null);
  useEffect(() => {
    if (testedInput.current === inputKey) return;
    request.invalidate();
    setLlmTestResult(null);
    setTestingLLM(false);
  }, [inputKey, request]);
  const handleTestLLM = useCallback(async () => {
    if (!config) return;
    testedInput.current = inputKey;
    setTestingLLM(true);
    setLlmTestResult(null);
    // 连接测试不改任何状态：输入一换、再测一次或离开页面，就中止在途的那一次。
    await request.run(async (signal) => {
      const res = await fetch('/api/system/test-llm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
        body: JSON.stringify({ ...config.llm, prompt: llmTestPrompt }),
        signal,
      });
      await throwIfNotOk(res);
      return (await res.json()) as LLMTestResult;
    }, {
      onSuccess: (data) => {
        setLlmTestResult(data.response);
        showToast(t('settings.toast.llmTestSucceeded'), 'success');
      },
      onError: (error) => {
        const message = getApiErrorMessage(error, t('settings.toast.llmTestFallback'));
        setLlmTestResult(`${t('common.errorPrefix')}: ${message}`);
        showToast(t('settings.toast.llmTestFailed'), 'error');
      },
      onSettled: () => setTestingLLM(false),
    });
  }, [request, config, inputKey, llmTestPrompt, showToast, t]);

  return <ConnectionContext.Provider value={{ testingLLM, llmTestPrompt, setLlmTestPrompt, llmTestResult, handleTestLLM }}>{children}</ConnectionContext.Provider>;
}

export function useConnectionTest() {
  const value = useContext(ConnectionContext);
  if (!value) throw new Error('useConnectionTest must be used within ConnectionTestingProvider');
  return value;
}
