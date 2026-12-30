import { ArrowDown, ArrowUp } from 'lucide-react';
import { useI18n } from '../../i18n/LocaleProvider';
import type { BrowseOrder, BrowseOrderField } from './hooks/useSeriesBrowseOrder';

interface SeriesBrowseOrderControlProps {
  order: BrowseOrder;
  onFieldChange: (field: BrowseOrderField) => void;
  onToggleDir: () => void;
}

const FIELDS: readonly BrowseOrderField[] = ['series_order', 'name', 'modified_at'];

export function SeriesBrowseOrderControl({
  order,
  onFieldChange,
  onToggleDir,
}: SeriesBrowseOrderControlProps) {
  const { t } = useI18n();
  const isAsc = order.dir === 'asc';
  const toggleLabel = isAsc ? t('series.browseOrder.toggleToDesc') : t('series.browseOrder.toggleToAsc');

  return (
    <div className="flex items-center gap-1.5">
      <select
        aria-label={t('series.browseOrder.label')}
        value={order.field}
        onChange={(e) => onFieldChange(e.target.value as BrowseOrderField)}
        className="h-8 rounded-lg border border-white/10 bg-black/40 px-2.5 text-xs font-medium text-gray-200 outline-hidden transition-colors hover:border-white/20 focus:border-komgaPrimary focus:ring-1 focus:ring-komgaPrimary cursor-pointer shadow-inner"
      >
        {FIELDS.map((field) => (
          <option key={field} value={field} className="bg-gray-900 text-gray-100">
            {t(`series.browseOrder.field.${field}`)}
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={onToggleDir}
        aria-label={toggleLabel}
        title={toggleLabel}
        className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-black/40 px-2.5 text-xs font-medium text-gray-200 transition-colors hover:border-white/20 hover:text-komgaPrimary shadow-inner"
      >
        {isAsc ? <ArrowUp className="w-3.5 h-3.5" /> : <ArrowDown className="w-3.5 h-3.5" />}
        <span>{isAsc ? t('series.browseOrder.dir.asc') : t('series.browseOrder.dir.desc')}</span>
      </button>
    </div>
  );
}
