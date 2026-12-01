// 设置文档、校验结果与能力清单都由 cmd/tsgen 从系统配置路由的视图生成（web/src/api/generated.ts），
// 这里按设置编辑器里的叫法重导出；Capabilities 是 SystemCapabilitiesResponse 的别名。
import type { SystemCapabilitiesResponse } from '../../api/generated';

export type { Config, LibraryStoragePolicy, StorageIOPolicy, ValidationResult } from '../../api/generated';
export type Capabilities = SystemCapabilitiesResponse;
