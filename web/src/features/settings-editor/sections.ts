import type { Config } from './types';

// connections 也是一个配置分区（协议开关落在 config.protocols 下），沿用同一套分区基线和版本规则。
export type ConfigSectionKey = 'library' | 'media' | 'ai' | 'connections' | 'mcp';
export type EditorSectionKey = ConfigSectionKey | 'koreader';

// DRAFT_SECTIONS 是有草稿与保存条的分区：改动先进草稿，按保存条才提交。导航脏点、离页拦截与冲突横幅
// 只认这份名单。connections 不在其中：它的开关即时保存，没有草稿，也就没有未保存与冲突可言。
export const DRAFT_SECTIONS = ['library', 'media', 'ai', 'mcp', 'koreader'] as const satisfies readonly EditorSectionKey[];
export type DraftSectionKey = (typeof DRAFT_SECTIONS)[number];

export function isDraftSection(section: string): section is DraftSectionKey {
  return (DRAFT_SECTIONS as readonly string[]).includes(section);
}

// SECTION_FIELD_PATHS 是「哪些配置字段属于哪个分区」的**唯一**事实源。
//
// 脏标记与保存必须用同一份定义，否则两者会漂移：脏标记说这个分区没改，保存却把它写了出去。
// 路径用点号表示，只到需要区分的那一层——例如 scanner 下只有部分字段属于 library 分区，
// 其余属于 media 分区，所以这里必须写到叶子。
export const SECTION_FIELD_PATHS: Record<EditorSectionKey, string[]> = {
  library: [
    'server',
    'database',
    'library',
    'logging',
    'scanner.workers',
    'scanner.scan_profile',
    'scanner.archive_pool_size',
    // 后台运行槽位与上面那几个并发数是同一排问题（「一次并行多少」），因此同属这个分区。
    'tasks',
  ],
  media: [
    'cache',
    'scanner.thumbnail_format',
    'scanner.waifu2x_path',
    'scanner.realcugan_path',
    'scanner.max_ai_concurrency',
  ],
  ai: ['llm'],
  // protocols 整块属于连接分区：opds / mihon 两个子键没有被别的分区瓜分，无需写到叶子。
  connections: ['protocols'],
  // mcp 整个子对象属于 MCP 分区：设置页只改这两项，其余字段原样带回。
  mcp: ['mcp'],
  koreader: ['koreader'],
};

function readPath(source: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((acc, key) => {
    if (acc && typeof acc === 'object') return (acc as Record<string, unknown>)[key];
    return undefined;
  }, source);
}

// writePath 在 target 上按路径写值，沿途只复制被改动的那一层，其余保持原引用。
function writePath(target: Record<string, unknown>, path: string, value: unknown): void {
  const keys = path.split('.');
  let node = target;
  for (let i = 0; i < keys.length - 1; i += 1) {
    const key = keys[i];
    const child = node[key];
    node[key] = child && typeof child === 'object' ? { ...(child as Record<string, unknown>) } : {};
    node = node[key] as Record<string, unknown>;
  }
  node[keys[keys.length - 1]] = value;
}

export function pickSectionSnapshot(config: Config, section: EditorSectionKey) {
  const snapshot: Record<string, unknown> = {};
  for (const path of SECTION_FIELD_PATHS[section]) {
    writePath(snapshot, path, readPath(config, path));
  }
  return snapshot;
}

// applySectionSnapshot 把 draft 里**只属于该分区**的字段叠到 base 上。
//
// 这是「保存本分区」真正的语义：saveConfig 不得把整份 config state 发出去，否则
// 用户在**其他分区**改了却没保存的草稿会被一并静默写进后端，界面上不会有任何提示。
export function applySectionSnapshot(base: Config, draft: Config, section: EditorSectionKey): Config {
  const merged = { ...(base as unknown as Record<string, unknown>) };
  for (const path of SECTION_FIELD_PATHS[section]) {
    writePath(merged, path, readPath(draft, path));
  }
  return merged as unknown as Config;
}

// SECTION_PAYLOAD_NORMALIZERS 是「草稿 → 落盘」的收尾步骤。输入框里存用户真正敲的原文（否则打字中途
// 会被改写：`https://` 的两个斜杠会被当成末尾斜杠吞掉），要保存的规范形式在这里统一。
type PayloadNormalizer = (payload: Config) => Config;

const SECTION_PAYLOAD_NORMALIZERS: Partial<Record<EditorSectionKey, PayloadNormalizer>> = {
  // 公开地址存成不带末尾斜杠的形式，客户端地址与配置里存的值才一致。
  mcp: (payload) => ({
    ...payload,
    mcp: { ...payload.mcp, public_url: payload.mcp.public_url.trim().replace(/\/+$/, '') },
  }),
};

export function normalizeSectionPayload(payload: Config, section: EditorSectionKey): Config {
  return SECTION_PAYLOAD_NORMALIZERS[section]?.(payload) ?? payload;
}

function acceptUnedited(current: unknown, sent: unknown, saved: unknown): unknown {
  if (JSON.stringify(current) === JSON.stringify(sent)) return saved;
  if (current && sent && saved && typeof current === 'object' && typeof sent === 'object' && typeof saved === 'object'
    && !Array.isArray(current) && !Array.isArray(sent) && !Array.isArray(saved)) {
    const result = { ...current } as Record<string, unknown>;
    for (const key of new Set([...Object.keys(sent), ...Object.keys(saved)])) {
      result[key] = acceptUnedited((current as Record<string, unknown>)[key], (sent as Record<string, unknown>)[key], (saved as Record<string, unknown>)[key]);
    }
    return result;
  }
  return current;
}

export function acceptSectionSave(current: Config, sent: Config, saved: Config, section: EditorSectionKey): Config {
  const next = { ...current } as unknown as Record<string, unknown>;
  for (const path of SECTION_FIELD_PATHS[section]) {
    writePath(next, path, acceptUnedited(readPath(current, path), readPath(sent, path), readPath(saved, path)));
  }
  return next as unknown as Config;
}
