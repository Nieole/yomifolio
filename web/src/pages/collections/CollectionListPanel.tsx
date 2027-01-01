import { FolderHeart, SlidersHorizontal, Trash2, ChevronRight } from 'lucide-react';
import type { CollectionView } from '../../api/generated';
import { SmartFilterChips } from './SmartFilterChips';
import { isReadOnlyCollection, type TFunc } from './types';

export type CollectionTab = 'all' | 'picks' | 'manual' | 'smart';

interface CollectionListPanelProps {
  collections: CollectionView[];
  kindTab: CollectionTab;
  onKindTabChange: (tab: CollectionTab) => void;
  selected: CollectionView | null;
  onSelect: (c: CollectionView) => void;
  onRequestDeleteCollection: (c: CollectionView) => void;
  onRequestDeleteSmart: (c: CollectionView) => void;
  // canManage 为假时不给任何删除入口：合集与智能书架的删除在后端都是管理员专属。
  canManage: boolean;
  t: TFunc;
}

export function CollectionListPanel({
  collections,
  kindTab,
  onKindTabChange,
  selected,
  onSelect,
  onRequestDeleteCollection,
  onRequestDeleteSmart,
  canManage,
  t,
}: CollectionListPanelProps) {
  const manual = collections.filter(c => c.kind === 'collection' && !isReadOnlyCollection(c));
  const smart = collections.filter(c => c.kind === 'smart');
  const groups = { all: collections, manual, smart };
  const filtered = kindTab === 'picks' ? [] : groups[kindTab];

  return (
    <div className="min-w-0 lg:col-span-1 space-y-3">
      <div className="grid grid-cols-2 gap-1 rounded-xl border border-gray-800 bg-gray-950/60 p-1">
        {(['all', 'picks', 'manual', 'smart'] as const).map((key) => {
          const isActive = kindTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onKindTabChange(key)}
              aria-pressed={isActive}
              className={`min-h-11 rounded-lg px-1 py-1.5 text-xs font-medium transition-colors ${
                isActive ? 'bg-komgaPrimary text-white' : 'text-gray-400 hover:bg-gray-800/60 hover:text-white'
              }`}
            >
              {t(`collections.kindTab.${key}`)}
              {key !== 'picks' && <span className={`ml-1.5 text-[10px] ${isActive ? 'text-white/80' : 'text-gray-500'}`}>{groups[key].length}</span>}
            </button>
          );
        })}
      </div>
      {kindTab === 'picks' ? null : filtered.length === 0 ? (
        <div className="text-center py-16 text-gray-600">
          <FolderHeart className="w-12 h-12 mx-auto mb-3 opacity-50" />
          <p className="text-sm">{t('collections.empty')}</p>
          {canManage && kindTab !== 'smart' && <p className="text-xs mt-1">{t('collections.emptyHint')}</p>}
        </div>
      ) : (
        filtered.map((c) => (
          <div
            key={c.view_id}
            onClick={() => onSelect(c)}
            className={`group flex items-center justify-between p-4 rounded-xl border cursor-pointer transition-all duration-200 ${selected?.view_id === c.view_id
                ? 'bg-komgaPrimary/10 border-komgaPrimary/40 shadow-lg shadow-komgaPrimary/5'
                : 'bg-komgaSurface border-gray-800 hover:border-gray-700 hover:bg-gray-900'
              }`}
          >
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                {c.kind === 'smart' ? (
                  <SlidersHorizontal className={`w-4 h-4 shrink-0 ${selected?.view_id === c.view_id ? 'text-cyan-300' : 'text-gray-600'}`} />
                ) : (
                  <FolderHeart className={`w-4 h-4 shrink-0 ${selected?.view_id === c.view_id ? 'text-komgaPrimary' : 'text-gray-600'}`} />
                )}
                <p className="font-medium text-white truncate">{c.name}</p>
              </div>
              <div className="mt-1 ml-6 flex flex-wrap items-center gap-2">
                <p className="text-xs text-gray-500">{t('common.seriesCount', { count: c.series_count })}</p>
                <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-gray-400">{t(`collections.source.${c.source_type || 'manual'}`)}</span>
              </div>
              {c.kind === 'smart' && <SmartFilterChips filter={c.smart_filter} t={t} />}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {canManage && c.kind === 'collection' && !isReadOnlyCollection(c) && (
                <button
                  onClick={(e) => { e.stopPropagation(); onRequestDeleteCollection(c); }}
                  title={t('common.delete')}
                  aria-label={t('common.delete')}
                  className="p-1.5 rounded-lg text-gray-600 hover:text-red-400 hover:bg-red-900/20 transition opacity-0 group-hover:opacity-100"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
              {canManage && c.kind === 'smart' && (
                <button
                  onClick={(e) => { e.stopPropagation(); onRequestDeleteSmart(c); }}
                  title={t('common.delete')}
                  aria-label={t('common.delete')}
                  className="p-1.5 rounded-lg text-gray-600 hover:text-red-400 hover:bg-red-900/20 transition opacity-0 group-hover:opacity-100"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
              <ChevronRight className={`w-4 h-4 transition-colors ${selected?.view_id === c.view_id ? 'text-komgaPrimary' : 'text-gray-700'}`} />
            </div>
          </div>
        ))
      )}
    </div>
  );
}
