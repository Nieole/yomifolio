import { createContext, useContext, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { getApiErrorMessage, sendJSON } from '../../api/http';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { getClientLocale, translateInLocale, useI18n } from '../../i18n/LocaleProvider';
import { useToast } from '../../components/ToastProvider';
import { useSettings } from '../settings-editor/SettingsEditorProvider';
import type { LLMTestRequest, LLMTestResult } from '../../api/generated';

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
    // 连接测试虽是 POST，却不改任何状态，所以按读发出而不是写：输入一换、再测一次或离开页面，就中止在途的那一次。
    await request.run((signal) => sendJSON<LLMTestResult>('POST', '/api/system/test-llm', { body: { ...config.llm, prompt: llmTestPrompt } satisfies LLMTestRequest, signal }), {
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
