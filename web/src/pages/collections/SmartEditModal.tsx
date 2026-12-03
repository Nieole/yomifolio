/**
 * 「编辑智能书架」弹窗。草稿的条件就是资料库的视图条件（LibraryView），输入框里的字符串与条件里的
 * null、数字只在这里互转，读入与提交都不再碰字符串。
 */

import { SlidersHorizontal } from 'lucide-react';
import { ModalShell } from '../../components/ui/ModalShell';
import { modalGhostButtonClass, modalInputClass, modalPrimaryButtonClass } from '../../components/ui/modalStyles';
import { SeriesSortFieldValues } from '../../api/generated';
import type { AdvancedFilters, LibraryView } from '../library/hooks/libraryQuery';
import type { TFunc } from './types';

/** SmartShelfDraft 是编辑中的智能书架：名字加上它的视图条件。 */
export interface SmartShelfDraft {
  name: string;
  view: LibraryView;
}

type TextCondition = 'activeTag' | 'activeAuthor' | 'activeStatus' | 'activeLetter';
type NumberCondition = Exclude<keyof AdvancedFilters, 'readState'>;

// 输入框清空就是「这一维不筛选」。
const textOrNull = (value: string): string | null => value || null;
// 数字输入框在内容不成数（清空、只打了「8.」）时给的是空串，这时这一维不筛选。
const numberOrNull = (value: string): number | null => (value === '' ? null : Number(value));

interface SmartEditModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: () => void;
  draft: SmartShelfDraft;
  onChange: (draft: SmartShelfDraft) => void;
  t: TFunc;
}

export function SmartEditModal({ open, onClose, onSubmit, draft, onChange, t }: SmartEditModalProps) {
  const { view } = draft;
  const setView = (patch: Partial<LibraryView>) => onChange({ ...draft, view: { ...view, ...patch } });
  const setAdvanced = (patch: Partial<AdvancedFilters>) => setView({ advanced: { ...view.advanced, ...patch } });

  const textInput = (key: TextCondition, placeholderKey: string, transform: (value: string) => string = (value) => value) => (
    <input
      value={view[key] ?? ''}
      onChange={(e) => setView({ [key]: textOrNull(transform(e.target.value)) })}
      placeholder={t(placeholderKey)}
      className={modalInputClass}
    />
  );
  const numberInput = (key: NumberCondition, placeholderKey: string, range: { min: string; max: string; step: string }) => (
    <input
      type="number"
      {...range}
      value={view.advanced[key] ?? ''}
      onChange={(e) => setAdvanced({ [key]: numberOrNull(e.target.value) })}
      placeholder={t(placeholderKey)}
      className={modalInputClass}
    />
  );
  const rating = { min: '0', max: '10', step: '0.1' };
  const progress = { min: '0', max: '100', step: '1' };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title={t('collections.editSmartTitle')}
      description={t('collections.editSmartDescription')}
      icon={<SlidersHorizontal className="h-5 w-5" />}
      size="standard"
      footer={
        <div className="flex flex-col-reverse justify-end gap-3 sm:flex-row">
          <button onClick={onClose} className={modalGhostButtonClass}>{t('modal.cancel')}</button>
          <button onClick={onSubmit} className={modalPrimaryButtonClass}>{t('collections.editSubmit')}</button>
        </div>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <input value={draft.name} onChange={(e) => onChange({ ...draft, name: e.target.value })} placeholder={t('collections.namePlaceholder')} className={modalInputClass} />
        {textInput('activeTag', 'collections.smartTagPlaceholder')}
        {textInput('activeAuthor', 'collections.smartAuthorPlaceholder')}
        {textInput('activeStatus', 'collections.smartStatusPlaceholder')}
        {textInput('activeLetter', 'collections.smartLetterPlaceholder', (value) => value.toUpperCase())}
        <select value={view.advanced.readState ?? ''} onChange={(e) => setAdvanced({ readState: textOrNull(e.target.value) })} className={modalInputClass}>
          <option value="">{t('collections.readState.any')}</option>
          <option value="unread">{t('collections.readState.unread')}</option>
          <option value="reading">{t('collections.readState.reading')}</option>
          <option value="completed">{t('collections.readState.completed')}</option>
        </select>
        {numberInput('minRating', 'collections.minRatingPlaceholder', rating)}
        {numberInput('maxRating', 'collections.maxRatingPlaceholder', rating)}
        {numberInput('minProgress', 'collections.minProgressPlaceholder', progress)}
        {numberInput('maxProgress', 'collections.maxProgressPlaceholder', progress)}
        {numberInput('addedWithinDays', 'collections.addedWithinDaysPlaceholder', { min: '1', max: '3650', step: '1' })}
        <select value={view.sortByField} onChange={(e) => setView({ sortByField: e.target.value })} className={modalInputClass}>
          {SeriesSortFieldValues.map((field) => <option key={field} value={field}>{t(`home.toolbar.sort.${field}`)}</option>)}
        </select>
        <select value={view.sortDir} onChange={(e) => setView({ sortDir: e.target.value })} className={modalInputClass}>
          <option value="asc">{t('home.smartFilters.dir.asc')}</option>
          <option value="desc">{t('home.smartFilters.dir.desc')}</option>
        </select>
        <select value={view.pageSize} onChange={(e) => setView({ pageSize: Number(e.target.value) })} className={modalInputClass}>
          {[30, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}
        </select>
      </div>
    </ModalShell>
  );
}
