import { useEffect, useState, type KeyboardEvent } from 'react';
import { HttpError, getApiErrorMessage, sendJSON } from '../api/http';
import type { SeriesMaintenanceResult, SeriesMaintenanceRequest, TagUsageView } from '../api/generated';
import { useBulkSeriesEdit } from '../features/series-metadata/useBulkSeriesEdit';
import { useLatestRequest } from '../hooks/useLatestRequest';
import { Tags, Loader2, X } from 'lucide-react';
import { ModalShell } from './ui/ModalShell';
import { modalPrimaryButtonClass, modalSectionClass } from './ui/modalStyles';
import { useI18n } from '../i18n/LocaleProvider';
import { isImeComposing } from '../utils/keyboard';

interface Props {
  seriesIds: number[];
  scope: string;
  libraryName?: string;
  onClose: (failed?: number[]) => void;
  onSuccess: (updated: number) => void;
  onError: (message: string) => void;
}

const STATUS_OPTIONS = ['completed', 'ongoing', 'cancelled', 'hiatus'] as const;

export default function BulkEditSeriesModal({ seriesIds, scope, libraryName, onClose, onSuccess, onError }: Props) {
  const { t } = useI18n();
  const [allTags, setAllTags] = useState<string[]>([]);
  const [addTags, setAddTags] = useState<string[]>([]);
  const [removeTags, setRemoveTags] = useState<string[]>([]);
  const [addInput, setAddInput] = useState('');
  const [removeInput, setRemoveInput] = useState('');
  const [status, setStatus] = useState('');
  const [publisher, setPublisher] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [preview, setPreview] = useState<{ request: SeriesMaintenanceRequest; data: SeriesMaintenanceResult }>();
  const [result, setResult] = useState<SeriesMaintenanceResult>();
  const [warning, setWarning] = useState('');
  const [unknown, setUnknown] = useState(false);
  const tagOptions = useLatestRequest();
  const editSelection = useBulkSeriesEdit(scope);

  useEffect(() => {
    void tagOptions.run((signal) => sendJSON<TagUsageView[]>('GET', '/api/tags/all', { signal }), {
      onSuccess: (tags) => setAllTags(tags.map((tag) => tag.name)),
      onError: () => setAllTags([]),
    });
  }, [tagOptions]);

  const addChip = (list: string[], setList: (v: string[]) => void, raw: string, clear: () => void) => {
    const value = raw.trim();
    if (value && !list.includes(value)) setList([...list, value]);
    clear();
  };

  const chipKeyDown = (
    e: KeyboardEvent<HTMLInputElement>,
    list: string[],
    setList: (v: string[]) => void,
    input: string,
    clear: () => void,
  ) => {
    if (isImeComposing(e)) return;
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addChip(list, setList, input, clear);
    }
  };

  const hasChanges = addTags.length > 0 || removeTags.length > 0 || status !== '' || publisher.trim() !== '';

  const close = () => {
    if (!submitting) onClose(unknown ? [] : result?.failed);
  };

  const handleApply = () => {
    if (!hasChanges || submitting) return;
    const request = preview ? {
      ...preview.request, execute: true, series_ids: preview.data.targets.map(target => target.id),
    } : {
      series_ids: seriesIds, execute: false, add_tags: addTags, remove_tags: removeTags,
      status: status || null, publisher: publisher.trim() || null,
    };
    setSubmitting(true);
    setWarning('');
    void editSelection(request, {
      onSuccess: data => {
        if (!preview) {
          setPreview({ request, data });
          return;
        }
        setResult({ ...data, skipped: [...preview.data.skipped, ...data.skipped] });
        if (!data.saved.length) return;
        try {
          onSuccess(data.saved.length);
        } catch {
          setWarning(t('bulkEdit.savedRefreshFailed'));
          return;
        }
        if (data.refresh_failed.length) setWarning(t('bulkEdit.savedRefreshFailed'));
      },
      onError: err => {
        const uncertain = request.execute && (!(err instanceof HttpError) || err.status >= 500);
        setUnknown(uncertain);
        const message = uncertain ? t('bulkEdit.unknown') : getApiErrorMessage(err, t('bulkEdit.failed'));
        setWarning(message);
        onError(message);
      },
      onSettled: () => setSubmitting(false),
    });
  };

  const renderChips = (list: string[], setList: (v: string[]) => void) => (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {list.map((tag) => (
        <span key={tag} className="inline-flex items-center gap-1 rounded-full border border-komgaPrimary/30 bg-komgaPrimary/10 px-2.5 py-1 text-xs text-komgaPrimary">
          {tag}
          <button onClick={() => setList(list.filter((x) => x !== tag))} className="rounded-full p-0.5 hover:bg-komgaPrimary/20" aria-label={t('common.remove')}>
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
    </div>
  );

  const names = new Map(preview?.data.targets.map(row => [row.id, row.name + ' · #' + row.id +
    (scope === '0' ? ' · ' + t('bulkEdit.library', { id: row.library_id }) : '')]));
  return (
    <ModalShell
      open
      onClose={close}
      showCloseButton={!submitting}
      title={t('bulkEdit.title')}
      description={preview ? (scope === '0' ? t('bulkEdit.all') : libraryName || t('bulkEdit.library', { id: scope })) : t('bulkEdit.description', { count: seriesIds.length })}
      icon={<Tags className="h-5 w-5" />}
      size="compact"
    >
      {warning && <p role="alert" className="mb-3 text-sm text-amber-300">{warning}</p>}
      {!preview && <fieldset disabled={submitting}>
        <datalist id="bulk-edit-tag-options">
          {allTags.map((tag) => (
            <option key={tag} value={tag} />
          ))}
        </datalist>
        <div className="space-y-4">
          <div className={modalSectionClass}>
            <label className="text-xs font-semibold text-gray-300">{t('bulkEdit.addTags')}</label>
            <input
              list="bulk-edit-tag-options"
              value={addInput}
              onChange={(e) => setAddInput(e.target.value)}
              onKeyDown={(e) => chipKeyDown(e, addTags, setAddTags, addInput, () => setAddInput(''))}
              onBlur={() => addChip(addTags, setAddTags, addInput, () => setAddInput(''))}
              placeholder={t('bulkEdit.addTagsPlaceholder')}
              className="mt-1.5 w-full rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-sm text-white outline-hidden placeholder:text-gray-500 focus:border-komgaPrimary"
            />
            {renderChips(addTags, setAddTags)}
          </div>

          <div className={modalSectionClass}>
            <label className="text-xs font-semibold text-gray-300">{t('bulkEdit.removeTags')}</label>
            <input
              list="bulk-edit-tag-options"
              value={removeInput}
              onChange={(e) => setRemoveInput(e.target.value)}
              onKeyDown={(e) => chipKeyDown(e, removeTags, setRemoveTags, removeInput, () => setRemoveInput(''))}
              onBlur={() => addChip(removeTags, setRemoveTags, removeInput, () => setRemoveInput(''))}
              placeholder={t('bulkEdit.removeTagsPlaceholder')}
              className="mt-1.5 w-full rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-sm text-white outline-hidden placeholder:text-gray-500 focus:border-komgaPrimary"
            />
            {renderChips(removeTags, setRemoveTags)}
          </div>

          <div className={`${modalSectionClass} grid grid-cols-2 gap-3`}>
            <div>
              <label className="text-xs font-semibold text-gray-300">{t('bulkEdit.status')}</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-sm text-white outline-hidden focus:border-komgaPrimary"
              >
                <option value="">{t('bulkEdit.unchanged')}</option>
                {STATUS_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {t(`status.${s}`)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-300">{t('bulkEdit.publisher')}</label>
              <input
                value={publisher}
                onChange={(e) => setPublisher(e.target.value)}
                placeholder={t('bulkEdit.publisherPlaceholder')}
                className="mt-1.5 w-full rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-sm text-white outline-hidden placeholder:text-gray-500 focus:border-komgaPrimary"
              />
            </div>
          </div>

        </div>
      </fieldset>}
      {preview && <div className="space-y-3 text-sm">
        <div className={modalSectionClass + ' space-y-1 break-words'}>
          {!!addTags.length && <p>{t('bulkEdit.addTags')} · {addTags.join(', ')}</p>}
          {!!removeTags.length && <p>{t('bulkEdit.removeTags')} · {removeTags.join(', ')}</p>}
          {status && <p>{t('bulkEdit.status')} · {t(`status.${status}`)}</p>}
          {publisher.trim() && <p>{t('bulkEdit.publisher')} · {publisher.trim()}</p>}
        </div>
        {!result && !unknown && <p className="text-amber-300">{t('bulkEdit.risk')}</p>}
        {result ? <div role="status" className="space-y-3">
          <TargetList label={t('bulkEdit.saved')} ids={result.saved} names={names} />
          <TargetList label={t('bulkEdit.failures')} ids={result.failed} names={names} />
          <TargetList label={t('bulkEdit.skipped')} ids={result.skipped} names={names} />
          {!!result.refresh_failed.length && <TargetList label={t('bulkEdit.stats')} ids={result.refresh_failed} names={names} />}
          {!!result.failed.length && <p>{t('bulkEdit.retry')}</p>}
        </div> : <>
          <TargetList label={t('bulkEdit.targets')} ids={preview.data.targets.map(target => target.id)} names={names} expanded />
          {!!preview.data.skipped.length && <TargetList label={t('bulkEdit.skipped')} ids={preview.data.skipped} names={names} />}
        </>}
      </div>}
      <div className="mt-4 flex justify-end gap-2">
        {result || unknown ? <button onClick={close} className={modalPrimaryButtonClass}>{t('common.close')}</button> : <>
          <button disabled={submitting} onClick={() => {
            if (!preview) close();
            else { setPreview(undefined); setWarning(''); }
          }} className="rounded-lg border border-white/10 px-4 py-2 text-sm text-gray-300 hover:bg-white/5">
            {t(preview ? 'common.back' : 'common.cancel')}
          </button>
          <button onClick={handleApply} disabled={!hasChanges || submitting || preview?.data.targets.length === 0} className={`${modalPrimaryButtonClass} inline-flex items-center gap-2 px-4 py-2 text-sm disabled:opacity-50`}>
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {t(preview ? (submitting ? 'bulkEdit.applying' : 'bulkEdit.apply') : 'bulkEdit.preview')}
          </button>
        </>}
      </div>
    </ModalShell>
  );
}

function TargetList({ label, ids, names, expanded }: {
  label: string; ids: number[]; names: Map<number, string>; expanded?: boolean;
}) {
  const heading = label + ' ' + ids.length;
  if (!ids.length) return <p>{heading}</p>;
  return <details open={expanded}>
    <summary className="cursor-pointer py-1 font-semibold">{heading}</summary>
    <div className="max-h-40 overflow-y-auto whitespace-pre-line break-words text-gray-300" tabIndex={0}>
      {ids.map(id => names.get(id) ?? '#' + id).join('\n')}
    </div>
  </details>;
}
