import { useState } from 'react';
import { ArrowLeft, Ban, BadgeCheck, BookImage, Building2, CheckCircle2, Download, Edit, FolderOpen, Globe, Info, Lock, Replace, Sparkles, Star } from 'lucide-react';
import type { SeriesIdentification } from '../../api/generated';
import { isSameEntry } from '../../features/identification/ownerPick';
import { isIdentificationSource } from '../../features/identification/sources';
import type { MetaTag, SearchResult, Series } from './types';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ModalShell } from '../../components/ui/ModalShell';
import { modalInputClass, modalPrimaryButtonClass, modalSecondaryButtonClass, modalSectionClass } from '../../components/ui/modalStyles';
import { useI18n } from '../../i18n/LocaleProvider';
import { isImeComposing } from '../../utils/keyboard';

interface SeriesSearchModalProps {
  open: boolean;
  providerLabel: string;
  /** 搜索的来源。目录来源的条目挑中即记为人工确认的识别；其余来源（LLM）仍生成提案。 */
  provider?: string;
  /** 系列此刻的识别，用来提示撤换、标出当前识别与排除候选；读不到时为 null。 */
  identification?: SeriesIdentification | null;
  modalSearchQuery: string;
  isScraping: boolean;
  searchResults: SearchResult[];
  currentOffset: number;
  searchTotal: number;
  currentSeries: Series | null;
  currentTags: MetaTag[];
  lockedFields: Set<string>;
  selectedResult: SearchResult | null;
  onClose: () => void;
  onSearchQueryChange: (value: string) => void;
  onReSearch: (offset?: number) => void;
  onSelectMetadata: (metadata: SearchResult | null) => void;
  onApplyMetadata: (metadata: SearchResult) => void;
}

interface PreviewField {
  key: string;
  label: string;
  currentValue: string;
  nextValue: string;
  /** 当前值为空；标题还停在目录名时也算，识别会把它换成来源标题。 */
  fillable: boolean;
}

// 字段在这次挑选后的去向：提案模式只分「将更新 / 无变化」，识别模式按识别策略只补空字段。
type FieldOutcome = 'locked' | 'update' | 'fill' | 'keep' | 'policy' | 'none';

function confidenceLabel(value: number | undefined) {
  if (!value || !Number.isFinite(value)) return '0%';
  return `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`;
}

export function SeriesSearchModal({
  open,
  providerLabel,
  provider = '',
  identification = null,
  modalSearchQuery,
  isScraping,
  searchResults,
  currentOffset,
  searchTotal,
  currentSeries,
  currentTags,
  lockedFields,
  selectedResult,
  onClose,
  onSearchQueryChange,
  onReSearch,
  onSelectMetadata,
  onApplyMetadata,
}: SeriesSearchModalProps) {
  const { t } = useI18n();
  // 挑中排除候选要先确认：这是之前否决过的条目，挑中会解除排除。
  const [confirmingExcluded, setConfirmingExcluded] = useState<SearchResult | null>(null);
  if (!open) return null;

  const identifying = isIdentificationSource(provider);
  // 同一来源已有的识别：挑中别的条目就是撤换它。
  const replacing = identifying ? identification?.conclusions.find((c) => c.source === provider) ?? null : null;
  const excludedEntries = identifying ? (identification?.excluded_candidates ?? []).filter((x) => x.source === provider) : [];
  const isExcluded = (result: SearchResult) => excludedEntries.some((x) => isSameEntry(result, x));
  const isCurrent = (result: SearchResult) => Boolean(replacing && isSameEntry(result, replacing));
  const titlePlaceholder = Boolean(currentSeries && (!currentSeries.title?.Valid || !currentSeries.title.String || currentSeries.title.String === currentSeries.name));

  const previewFields: PreviewField[] = selectedResult && currentSeries ? [
    {
      key: 'title',
      label: t('series.searchModal.field.title'),
      currentValue: currentSeries.title?.Valid ? currentSeries.title.String : currentSeries.name,
      nextValue: selectedResult.Title || t('series.searchModal.notProvided'),
      fillable: titlePlaceholder,
    },
    {
      key: 'summary',
      label: t('series.searchModal.field.summary'),
      currentValue: currentSeries.summary?.Valid ? currentSeries.summary.String : t('series.searchModal.notFilled'),
      nextValue: selectedResult.Summary || t('series.searchModal.notProvided'),
      fillable: !currentSeries.summary?.Valid || !currentSeries.summary.String,
    },
    {
      key: 'publisher',
      label: t('series.searchModal.field.publisher'),
      currentValue: currentSeries.publisher?.Valid ? currentSeries.publisher.String : t('series.searchModal.notFilled'),
      nextValue: selectedResult.Publisher || t('series.searchModal.notProvided'),
      fillable: !currentSeries.publisher?.Valid || !currentSeries.publisher.String,
    },
    {
      key: 'status',
      label: t('series.searchModal.field.status'),
      currentValue: currentSeries.status?.Valid ? currentSeries.status.String : t('series.searchModal.notFilled'),
      nextValue: selectedResult.Status || t('series.searchModal.notProvided'),
      fillable: !currentSeries.status?.Valid || !currentSeries.status.String,
    },
    {
      key: 'rating',
      label: t('series.searchModal.field.rating'),
      currentValue: currentSeries.rating?.Valid ? currentSeries.rating.Float64.toFixed(1) : t('series.searchModal.notFilled'),
      nextValue: selectedResult.Rating > 0 ? selectedResult.Rating.toFixed(1) : t('series.searchModal.notProvided'),
      fillable: !currentSeries.rating?.Valid,
    },
    {
      key: 'tags',
      label: t('series.searchModal.field.tags'),
      currentValue: currentTags.length > 0 ? [...currentTags].map((tag) => tag.name).sort((a, b) => a.localeCompare(b)).join(' / ') : t('series.searchModal.notFilled'),
      nextValue: selectedResult.Tags?.length ? [...selectedResult.Tags].sort((a, b) => a.localeCompare(b)).join(' / ') : t('series.searchModal.notProvided'),
      fillable: false,
    },
  ] : [];

  // Tag comparison uses sorted sets for order-independent matching
  const areTagsEqual = (current: MetaTag[], next: string[] | undefined): boolean => {
    if (!next?.length && !current.length) return true;
    if (!next?.length || !current.length) return false;
    const currentSet = new Set(current.map((t) => t.name.toLowerCase()));
    const nextSet = new Set(next.map((t) => t.toLowerCase()));
    if (currentSet.size !== nextSet.size) return false;
    for (const tag of currentSet) {
      if (!nextSet.has(tag)) return false;
    }
    return true;
  };

  const selectedExcluded = Boolean(selectedResult && isExcluded(selectedResult));
  const replacesCurrent = Boolean(replacing && selectedResult && !isCurrent(selectedResult));
  const outcomeOf = (field: PreviewField): FieldOutcome => {
    const provided = field.nextValue !== t('series.searchModal.notProvided');
    const locked = lockedFields.has(field.key);
    if (!identifying) {
      if (locked) return 'locked';
      if (!provided) return 'none';
      if (field.key === 'tags') return areTagsEqual(currentTags, selectedResult?.Tags) ? 'none' : 'update';
      return field.currentValue !== field.nextValue ? 'update' : 'none';
    }
    // 识别只补空字段；目录名标题是扫描设下的占位值，带着锁也会换成来源标题。撤换时，标题若还是
    // 原条目带来的那个，会先撤回成占位值再换成新条目的标题。
    const placeholderTitle = field.key === 'title' && currentSeries?.title?.Valid &&
      (currentSeries.title.String === currentSeries.name || (replacesCurrent && currentSeries.title.String === replacing?.title));
    if (placeholderTitle && provided) return 'fill';
    if (locked && !placeholderTitle) return 'locked';
    if (!provided) return 'none';
    if (field.key === 'tags') return 'policy';
    return field.fillable ? 'fill' : 'keep';
  };
  const changedFieldCount = previewFields.filter((field) => ['update', 'fill'].includes(outcomeOf(field))).length;

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title={t(identifying ? 'series.searchModal.identifyTitle' : 'series.searchModal.title')}
      description={t(identifying ? 'series.searchModal.identifyDescription' : 'series.searchModal.description', { provider: providerLabel || t('series.searchModal.externalSource') })}
      icon={<Globe className="h-5 w-5" />}
      size="wide"
      zIndexClassName="z-60"
      panelClassName="max-w-7xl"
      bodyClassName="min-h-0 overflow-hidden p-0"
      headerContent={
        <div className="flex w-full max-w-xl gap-2">
          <div className="relative flex-1">
            <input
              type="text"
              value={modalSearchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              onKeyDown={(e) => !isImeComposing(e) && e.key === 'Enter' && onReSearch(0)}
              placeholder={t('series.searchModal.searchPlaceholder')}
              className={`${modalInputClass} pl-10`}
            />
            <Edit className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500" />
          </div>
          <button
            onClick={() => onReSearch(0)}
            disabled={isScraping}
            className={`${modalPrimaryButtonClass} shrink-0`}
          >
            {isScraping ? (
              <div className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            {t('series.searchModal.research')}
          </button>
        </div>
      }
      footer={
        <div className="flex w-full flex-col items-center justify-between gap-4 lg:flex-row">
          <div className="flex items-center gap-3">
            <button
              onClick={() => onReSearch(Math.max(0, currentOffset - 20))}
              disabled={isScraping || currentOffset === 0}
              className={modalSecondaryButtonClass}
            >
              {t('home.pagination.prev')}
            </button>
            <span className="text-sm text-gray-500">
              {t('home.pagination.currentPage', { page: Math.floor(currentOffset / 20) + 1, total: Math.max(1, Math.ceil(searchTotal / 20)) })}
            </span>
            <button
              onClick={() => onReSearch(currentOffset + 20)}
              disabled={isScraping || currentOffset + 20 >= searchTotal}
              className={modalSecondaryButtonClass}
            >
              {t('home.pagination.next')}
            </button>
          </div>
          {selectedResult ? (
            <div className="flex w-full flex-col sm:w-auto sm:flex-row items-center gap-3 sm:gap-4 lg:w-auto lg:ml-auto">
              <div className="text-sm text-gray-400 hidden sm:block text-right">
                {selectedExcluded ? (
                  <p className="mb-0.5 leading-relaxed text-amber-400">{t('series.searchModal.excludedHint')}</p>
                ) : (
                  <p className="mb-0.5 leading-relaxed">{t(identifying ? 'series.searchModal.identifyPolicyHint' : 'series.searchModal.lockHint')}</p>
                )}
                <p className="text-xs text-gray-500">{t('series.searchModal.compareHint')}</p>
              </div>
              <button
                onClick={() => (selectedExcluded ? setConfirmingExcluded(selectedResult) : onApplyMetadata(selectedResult))}
                disabled={isScraping}
                className={`${modalPrimaryButtonClass} w-full sm:w-auto shrink-0 shadow-lg shadow-komgaPrimary/20 hover:shadow-xl hover:shadow-komgaPrimary/30 px-6 py-2.5 justify-center`}
              >
                {isScraping ? <div className="w-4 h-4 animate-spin rounded-full border-2 border-white/30 border-t-white" /> : replacesCurrent ? <Replace className="w-5 h-5" /> : <CheckCircle2 className="w-5 h-5" />}
                <span className="font-bold">
                  {t(!identifying ? 'series.searchModal.apply' : replacesCurrent ? 'series.searchModal.replaceApply' : 'series.searchModal.identifyApply')}
                </span>
              </button>
            </div>
          ) : (
            <p className="flex items-center gap-2 text-xs italic text-gray-500">
              <Info className="h-4 w-4" />
              {t(identifying ? 'series.searchModal.identifyFooterHint' : 'series.searchModal.footerHint')}
            </p>
          )}
        </div>
      }
    >
        <div className="flex h-full min-h-0 flex-col flex-1 xl:grid xl:grid-cols-[1.1fr_0.9fr]">
          <div className={`border-gray-800 min-h-0 min-w-0 xl:border-r ${selectedResult ? 'hidden xl:block' : 'block flex-1'}`}>
            <div className="p-4 sm:p-6 overflow-y-auto space-y-4 h-full xl:max-h-full">
              {replacing && (
                <div data-testid="search-replacing" className="flex gap-3 rounded-2xl border border-amber-500/25 bg-amber-500/10 p-4 text-sm leading-relaxed text-amber-200">
                  <Replace className="mt-0.5 h-4 w-4 shrink-0" />
                  <p>{t('series.searchModal.replacing', { provider: providerLabel, title: replacing.title || replacing.entry_id })}</p>
                </div>
              )}
              {searchResults.length > 0 ? (
                searchResults.map((result, idx) => {
                  const isSelected = selectedResult?.SourceID === result.SourceID && selectedResult?.Title === result.Title;
                  return (
                    <button
                      key={`${result.SourceID}-${idx}`}
                      type="button"
                      onClick={() => onSelectMetadata(result)}
                      className={`group w-full text-left flex gap-5 p-5 rounded-2xl border transition-all cursor-pointer relative overflow-hidden ${isSelected ? 'border-komgaPrimary bg-komgaPrimary/10 shadow-lg shadow-komgaPrimary/10' : 'bg-gray-900/40 border-gray-800 hover:border-komgaPrimary/40 hover:bg-komgaPrimary/5'}`}
                    >
                      <div className="w-24 sm:w-28 shrink-0 aspect-3/4 bg-gray-800 rounded-xl overflow-hidden border border-gray-700 shadow-xl self-start">
                        {result.CoverURL ? (
                          <img src={result.CoverURL} alt={result.Title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <BookImage className="w-10 h-10 text-gray-700" />
                          </div>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h4 className="text-lg font-bold text-white leading-tight wrap-break-word">{result.Title}</h4>
                            {result.OriginalTitle && result.OriginalTitle !== result.Title && (
                              <p className="text-sm text-gray-500 truncate mt-1 italic">{result.OriginalTitle}</p>
                            )}
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            {isSelected && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-komgaPrimary/30 bg-komgaPrimary/10 px-2 py-1 text-xs text-komgaPrimary">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                {t('series.searchModal.selected')}
                              </span>
                            )}
                            {isCurrent(result) && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-cyan-400/30 bg-cyan-400/10 px-2 py-1 text-xs text-cyan-200">
                                <BadgeCheck className="w-3.5 h-3.5" />
                                {t('series.searchModal.currentIdentification')}
                              </span>
                            )}
                            {isExcluded(result) && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-xs text-amber-400">
                                <Ban className="w-3.5 h-3.5" />
                                {t('series.searchModal.excludedEntry')}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-3">
                          {result.Publisher && (
                            <p className="text-purple-400 text-xs font-semibold flex items-center gap-1.5 bg-purple-400/5 px-2 py-1 rounded-sm border border-purple-400/10">
                              <Building2 className="w-3.5 h-3.5" />
                              {result.Publisher}
                            </p>
                          )}
                          {result.ReleaseDate && (
                            <p className="text-blue-400 text-xs font-semibold flex items-center gap-1.5 bg-blue-400/5 px-2 py-1 rounded-sm border border-blue-400/10">
                              <Info className="w-3.5 h-3.5" />
                              {result.ReleaseDate}
                            </p>
                          )}
                          {result.VolumeCount > 0 && (
                            <p className="text-green-400 text-xs font-semibold flex items-center gap-1.5 bg-green-400/5 px-2 py-1 rounded-sm border border-green-400/10">
                              <FolderOpen className="w-3.5 h-3.5" />
                              {t('series.searchModal.volumeCount', { count: result.VolumeCount })}
                            </p>
                          )}
                          {result.Rating > 0 && (
                            <p className="text-yellow-400 text-xs font-semibold flex items-center gap-1.5 bg-yellow-400/5 px-2 py-1 rounded-sm border border-yellow-400/10">
                              <Star className="w-3.5 h-3.5 fill-current" />
                              {result.Rating.toFixed(1)}
                            </p>
                          )}
                          {(result.Confidence || result.Provider || result.SourceURL) && (
                            <p className="text-cyan-300 text-xs font-semibold flex items-center gap-1.5 bg-cyan-400/5 px-2 py-1 rounded-sm border border-cyan-400/10">
                              <Sparkles className="w-3.5 h-3.5" />
                              {result.Provider || providerLabel || t('series.searchModal.externalSource')} · {confidenceLabel(result.Confidence)}
                            </p>
                          )}
                        </div>

                        <div className="mt-3 flex flex-wrap gap-2">
                          {result.Tags?.slice(0, 6).map((tag) => (
                            <span key={tag} className="text-[11px] bg-gray-800/60 text-gray-400 px-2.5 py-1 rounded-full border border-gray-700/50 truncate max-w-full">
                              {tag}
                            </span>
                          ))}
                        </div>

                        <p className="text-gray-400 text-sm mt-4 line-clamp-3 leading-relaxed">
                          {result.Summary || t('series.searchModal.noSummary')}
                        </p>
                      </div>
                    </button>
                  );
                })
              ) : (
                <div className="flex flex-col items-center justify-center py-20 text-gray-500 gap-4">
                  <Globe className="w-16 h-16 opacity-20" />
                  <p>{t('series.searchModal.noResult')}</p>
                </div>
              )}
            </div>
          </div>

          <div className={`flex-col bg-gray-950/30 min-w-0 h-full ${selectedResult ? 'flex flex-1' : 'hidden xl:flex'}`}>
            {selectedResult ? (
              <>
                <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
                  <button
                    type="button"
                    onClick={() => onSelectMetadata(null)}
                    className="xl:hidden flex items-center gap-2 text-sm text-gray-400 hover:text-white mb-2 transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    {t('common.back')}
                  </button>
                  <div className="rounded-2xl border border-gray-800 bg-gray-900/60 p-4 sm:p-5">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="text-xs uppercase tracking-[0.18em] text-gray-500">{t('series.searchModal.preview')}</p>
                        <h4 className="mt-2 text-xl font-bold text-white">{selectedResult.Title}</h4>
                        <p className="text-sm text-gray-500 mt-1">{t('series.searchModal.source', { provider: selectedResult.Provider || providerLabel || t('series.searchModal.externalSource'), id: selectedResult.SourceID })}</p>
                        <p className="mt-1 text-xs text-cyan-300">{t('series.searchModal.confidence', { value: confidenceLabel(selectedResult.Confidence) })}</p>
                        {selectedResult.SourceURL && (
                          <a href={selectedResult.SourceURL} target="_blank" rel="noreferrer" className="mt-2 inline-flex max-w-full items-center gap-1 truncate text-xs text-cyan-300 hover:text-cyan-200">
                            <Globe className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{selectedResult.SourceURL}</span>
                          </a>
                        )}
                      </div>
                      <div className="rounded-full border border-komgaPrimary/20 bg-komgaPrimary/10 px-3 py-1 text-sm text-komgaPrimary">
                        {t(identifying ? 'series.searchModal.filledFields' : 'series.searchModal.changedFields', { count: changedFieldCount })}
                      </div>
                    </div>
                  </div>

                  <div className={`${modalSectionClass} bg-gray-900/40 p-5`}>
                    <div className="flex items-center gap-2 mb-4 text-white">
                      <Sparkles className="w-4 h-4 text-komgaPrimary" />
                      <h5 className="font-semibold">{t('series.searchModal.diffTitle')}</h5>
                    </div>
                    {replacesCurrent && <p className="-mt-2 mb-4 text-xs leading-relaxed text-gray-400">{t('series.searchModal.replacePreviewHint')}</p>}
                    <div className="space-y-3">
                      {previewFields.map((field) => {
                        const outcome = outcomeOf(field);
                        const changed = outcome === 'update' || outcome === 'fill';
                        return (
                          <div key={field.key} data-testid={`preview-${field.key}`} data-outcome={outcome} className={`rounded-xl border p-4 ${changed ? 'border-komgaPrimary/20 bg-komgaPrimary/5' : 'border-gray-800 bg-black/10'}`}>
                            <div className="flex items-center justify-between gap-3 mb-3">
                              <span className="text-sm font-medium text-white">{field.label}</span>
                              {outcome === 'locked' ? (
                                <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/20 bg-amber-500/10 px-2 py-1 text-xs font-medium text-amber-500">
                                  <Lock className="w-3 h-3" />
                                  {t('series.searchModal.locked')}
                                </span>
                              ) : changed ? (
                                <span className="rounded-full border border-komgaPrimary/20 bg-komgaPrimary/10 px-2 py-1 text-xs text-komgaPrimary">
                                  {t(outcome === 'fill' ? 'series.searchModal.willFill' : 'series.searchModal.willUpdate')}
                                </span>
                              ) : outcome === 'policy' ? (
                                <span className="rounded-full border border-cyan-400/20 bg-cyan-400/10 px-2 py-1 text-xs text-cyan-200">{t('series.searchModal.tagsByPolicy')}</span>
                              ) : (
                                <span className="rounded-full border border-gray-700 bg-gray-800 px-2 py-1 text-xs text-gray-400">
                                  {t(outcome === 'keep' ? 'series.searchModal.keepValue' : 'series.searchModal.noChange')}
                                </span>
                              )}
                            </div>
                            <div className="grid gap-3 md:grid-cols-2">
                              <div>
                                <p className="text-[11px] uppercase tracking-[0.16em] text-gray-500 mb-1">{t('series.searchModal.current')}</p>
                                <div className="rounded-lg border border-gray-800 bg-black/20 px-3 py-2 text-sm text-gray-300 whitespace-pre-wrap wrap-break-word">
                                  {field.currentValue}
                                </div>
                              </div>
                              <div>
                                <p className="text-[11px] uppercase tracking-[0.16em] text-gray-500 mb-1">{t('series.searchModal.next')}</p>
                                <div className="rounded-lg border border-gray-800 bg-black/20 px-3 py-2 text-sm text-gray-200 whitespace-pre-wrap wrap-break-word">
                                  {field.nextValue}
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>
              </div>
            </>
            ) : (
              <div className="flex-1 flex items-center justify-center p-6">
                <div className="flex h-full w-full min-h-[360px] items-center justify-center rounded-2xl border border-dashed border-gray-800 bg-gray-900/20 p-6 text-center text-gray-500">
                  {t('series.searchModal.pickCandidate')}
                </div>
              </div>
            )}
          </div>
        </div>
      <ConfirmDialog
        open={confirmingExcluded !== null}
        tone="warning"
        zIndexClassName="z-70"
        title={t('series.searchModal.liftExclusionTitle')}
        description={t('series.searchModal.liftExclusionDescription', { title: confirmingExcluded?.Title ?? '' })}
        confirmLabel={t('series.searchModal.liftExclusionConfirm')}
        onClose={() => setConfirmingExcluded(null)}
        onConfirm={() => {
          const picked = confirmingExcluded;
          setConfirmingExcluded(null);
          if (picked) onApplyMetadata(picked);
        }}
      />
    </ModalShell>
  );
}
