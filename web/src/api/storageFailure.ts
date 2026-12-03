/**
 * 本文件把后端「读不到书的字节」的存储故障拒绝翻成用户照着能做事的一句话。
 *
 * 四个 code、状态码与详情 StorageFailure 由 internal/api/storage_diagnosis.go 定义，类型经 cmd/tsgen
 * 生成到 generated.ts。这里只做两件事：从一次失败的请求里按 code 认出这种拒绝，以及按 code 选词条。
 * 认不出时返回 null，调用方回退到自己原有的错误文案。
 */

import { errorBody, errorCode } from './http';
import type { RefusalCode, StorageFailure } from './generated';

type StorageFailureCode = Extract<RefusalCode, 'storage_offline' | 'file_missing' | 'path_unreadable' | 'archive_unreadable'>;

/** StorageFailureRefusal 是一条存储故障拒绝：它的 code 与指名资料库、文件的详情。 */
export type StorageFailureRefusal = StorageFailure & { code: StorageFailureCode; error?: string };

type Translate = (key: string, params?: Record<string, string | number | boolean | null | undefined>) => string;

const CODE_KEYS: Record<StorageFailureCode, string> = {
  storage_offline: 'storage.error.offline',
  file_missing: 'storage.error.fileMissing',
  path_unreadable: 'storage.error.pathUnreadable',
  archive_unreadable: 'storage.error.archiveUnreadable',
};

function isStorageFailureCode(code: RefusalCode | undefined): code is StorageFailureCode {
  return code !== undefined && code in CODE_KEYS;
}

/**
 * storageFailureFromError 从一次失败的请求里取出存储故障拒绝；不是这一类则返回 null。
 *
 * 拒绝在 HttpError 的响应体里；拿不到响应的失败（断网、超时）不是存储故障。
 */
export function storageFailureFromError(error: unknown): StorageFailureRefusal | null {
  return isStorageFailureCode(errorCode(error)) ? errorBody<StorageFailureRefusal>(error) ?? null : null;
}

/**
 * storageFailureMessage 按 code 给出提示。
 *
 * 存储离线是唯一需要指名道姓的一类——用户要知道该把哪块盘插回去，所以缺了资料库名时
 * 退到不带名字的说法，而不是印一个空引号。
 */
export function storageFailureMessage(failure: StorageFailureRefusal, t: Translate): string {
  if (failure.code === 'storage_offline') {
    return failure.library_name
      ? t('storage.error.offline', { name: failure.library_name, path: failure.library_path })
      : t('storage.error.offlineUnnamed');
  }
  return t(CODE_KEYS[failure.code], { path: failure.path });
}

/** storageFailureMessageFromError 是上面两步的合流：不是存储故障就返回 null。 */
export function storageFailureMessageFromError(error: unknown, t: Translate): string | null {
  const failure = storageFailureFromError(error);
  return failure ? storageFailureMessage(failure, t) : null;
}
