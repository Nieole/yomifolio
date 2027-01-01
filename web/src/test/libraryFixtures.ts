/**
 * 资料库管理测试的共享夹具：按生成的契约类型定型，后端改了视图或拒绝详情，夹具在 tsc 里先红。
 */
import type { LibraryConflict, LibraryDeletion, LibraryView, RefusalCode, RefusalDetails } from '../api/generated';

export function libraryView(overrides: Partial<LibraryView> = {}): LibraryView {
  return {
    id: 1, name: 'Comics', path: '/comics', scan_mode: 'none', koreader_sync_enabled: true,
    scan_interval: 60, scan_formats: 'cbz', created_at: null, relocation_protected: false, pinned: false,
    ...overrides,
  };
}

export function libraryDeletion(overrides: Partial<LibraryDeletion> = {}): LibraryDeletion {
  return { deleted: false, library_id: 1, ...overrides };
}

type RefusalDetail<C extends RefusalCode> = C extends keyof RefusalDetails ? RefusalDetails[C] : Record<never, never>;

/** refusal 是一条拒绝的响应体：code、按界面语言给出的 error（意外错误没有），以及这个 code 的详情。 */
export function refusal<C extends RefusalCode>(code: C, error?: string, detail?: RefusalDetail<C>) {
  return { ...detail, code, ...(error === undefined ? {} : { error }) };
}

export function libraryConflict(overrides: Partial<LibraryConflict> = {}): LibraryConflict {
  return { library_id: 1, can_cancel_for_library: false, can_cancel: false, reason: 'finish_or_cancel_run', ...overrides };
}
