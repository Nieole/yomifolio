import { useCallback, useMemo, useState } from 'react';
import type { LibraryConflict, LibraryInput, LibraryIssue } from '../../api/generated';

export interface LibraryFormValues {
  name: string;
  path: string;
  scanMode: string;
  koreaderSyncEnabled: boolean;
  scanInterval: number;
  scanFormats: string;
}

// LibrarySaveFailure 是一次被拒的保存：按界面语言的说明，加上拒绝详情里的字段问题或占着资料库的阅读与运行。
export interface LibrarySaveFailure {
  message: string;
  issues: LibraryIssue[];
  conflicts: LibraryConflict[];
}

// LibraryFormBindings 的形状与 LibraryFormModal 的受控 props 一一对应，
// 调用点可以整个展开进去，不必再逐字段接线。
export interface LibraryFormBindings {
  name: string;
  path: string;
  scanMode: string;
  koreaderSyncEnabled: boolean;
  scanInterval: number;
  scanFormats: string;
  submitting: boolean;
  failure: LibrarySaveFailure | null;
  onNameChange: (value: string) => void;
  onPathChange: (value: string) => void;
  onScanModeChange: (value: string) => void;
  onKOReaderSyncEnabledChange: (value: boolean) => void;
  onScanIntervalChange: (value: number) => void;
  onScanFormatsChange: (value: string) => void;
}

export interface LibraryFormState {
  values: LibraryFormValues;
  submitting: boolean;
  setSubmitting: (value: boolean) => void;
  // setFailure 记下这份草稿上一次保存被拒的说明；再提交或 reset 时清掉。
  setFailure: (value: LibrarySaveFailure | null) => void;
  // reset 用于「打开编辑弹窗时载入这一行的值」与「新增成功后清空」。
  reset: (next: LibraryFormValues) => void;
  setPath: (value: string) => void;
  // setScanFormats 单独暴露：挂载时探测到后端支持的格式集合后要覆盖这一个字段，
  // 不能整份 reset（那会连用户可能已经填的内容一起清掉）。
  setScanFormats: (value: string) => void;
  bindings: LibraryFormBindings;
}

export function useLibraryForm(initial: LibraryFormValues): LibraryFormState {
  const [values, setValues] = useState<LibraryFormValues>(initial);
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<LibrarySaveFailure | null>(null);

  const reset = useCallback((next: LibraryFormValues) => { setValues(next); setFailure(null); }, []);
  // setPath 单独暴露：目录选择器选中当前目录时只改路径，不碰其他字段。
  const setPath = useCallback((value: string) => setValues((prev) => ({ ...prev, path: value })), []);
  const setScanFormats = useCallback(
    (value: string) => setValues((prev) => ({ ...prev, scanFormats: value })),
    [],
  );

  const bindings = useMemo<LibraryFormBindings>(
    () => ({
      ...values,
      submitting,
      failure,
      onNameChange: (value) => setValues((prev) => ({ ...prev, name: value })),
      onPathChange: (value) => setValues((prev) => ({ ...prev, path: value })),
      onScanModeChange: (value) => setValues((prev) => ({ ...prev, scanMode: value })),
      onKOReaderSyncEnabledChange: (value) => setValues((prev) => ({ ...prev, koreaderSyncEnabled: value })),
      onScanIntervalChange: (value) => setValues((prev) => ({ ...prev, scanInterval: value })),
      onScanFormatsChange: (value) => setValues((prev) => ({ ...prev, scanFormats: value })),
    }),
    [values, submitting, failure],
  );

  return { values, submitting, setSubmitting, setFailure, reset, setPath, setScanFormats, bindings };
}

// libraryFormPayload 把表单值转成后端契约的字段名。
// 新增与编辑发的是同一份载荷（只是方法与 URL 不同），字段名转换不得在调用点各写一份，否则漂移。
export function libraryFormPayload(values: LibraryFormValues): LibraryInput {
  return {
    name: values.name,
    path: values.path,
    scan_mode: values.scanMode,
    koreader_sync_enabled: values.koreaderSyncEnabled,
    scan_interval: values.scanInterval,
    scan_formats: values.scanFormats,
  };
}
