import { useState } from 'react';
import { ArrowDown, ArrowUp, SlidersHorizontal } from 'lucide-react';
import type { HomeLayout, HomeLayoutRequest } from '../api/generated';
import { getApiErrorMessage, sendJSON } from '../api/http';
import { useAuth } from '../auth/AuthProvider';
import { useLatestRequest } from '../hooks/useLatestRequest';
import { useI18n } from '../i18n/LocaleProvider';
import { homeLabels, homeModules, type HomeModule } from './homeModules';

export function HomeEditor({ visible, onSaved }: { visible: HomeModule[]; onSaved: (layout: HomeLayout) => void }) {
  const { isAdmin } = useAuth();
  const { t } = useI18n();
  const request = useLatestRequest();
  const [draft, setDraft] = useState<HomeModule[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [reason, setReason] = useState('');
  const [failed, setFailed] = useState(false);
  const options = homeModules.filter(id => isAdmin || id !== 'admin');

  function save(body: HomeLayoutRequest) {
    setSaving(true);
    setFailed(false);
    void request.write(signal => sendJSON<HomeLayout>('PUT', '/api/preferences/home', { body, signal }), {
      onSuccess: layout => { onSaved(layout); setDraft(null); },
      onError: err => { setReason(getApiErrorMessage(err, '')); setFailed(true); },
      onSettled: () => setSaving(false),
    });
  }

  return <>
    <button type="button" aria-expanded={!!draft} disabled={saving}
      className="ml-auto flex min-h-11 items-center gap-2 rounded-xl border border-gray-700 px-3 text-sm text-gray-200 hover:bg-gray-800"
      onClick={() => { setFailed(false); setDraft(draft ? null : visible); }}>
      <SlidersHorizontal size={16} />{t('dashboard.edit')}
    </button>
    {draft && <fieldset disabled={saving} className="w-full min-w-0 rounded-2xl border border-gray-800 bg-komgaSurface p-4 text-sm text-gray-200">
      <p className="mb-2 text-gray-400">{t('dashboard.editHint')}</p>
      {[...draft, ...options.filter(id => !draft.includes(id))].map((id, index) => {
        const name = t(homeLabels[id]);
        const checked = index < draft.length;
        function move(delta: number) {
          const next = [...draft!];
          next.splice(index, 1);
          next.splice(index + delta, 0, id);
          setDraft(next);
        }
        return <div key={id} className="flex items-center border-b border-gray-800">
          <label className="flex min-h-11 flex-1 items-center gap-3">
            <input type="checkbox" className="size-4 accent-komgaPrimary" checked={checked}
              onChange={() => setDraft(checked ? draft.filter(item => item !== id) : [...draft, id])} />
            {name}
          </label>
          {checked && <>
            <button aria-label={t('dashboard.libraries.up') + ' ' + name} disabled={!index} onClick={() => move(-1)}
              className="grid size-11 place-items-center rounded-lg hover:bg-gray-800 disabled:opacity-30"><ArrowUp size={18} /></button>
            <button aria-label={t('dashboard.libraries.down') + ' ' + name} disabled={index === draft.length - 1} onClick={() => move(1)}
              className="grid size-11 place-items-center rounded-lg hover:bg-gray-800 disabled:opacity-30"><ArrowDown size={18} /></button>
          </>}
        </div>;
      })}
      {failed && <p className="mt-3 text-red-400" role="alert">{reason || t('dashboard.saveFailed')}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button className="mr-auto min-h-11 text-komgaPrimary" onClick={() => save({ reset: true })}>{t('dashboard.reset')}</button>
        <button className="min-h-11" onClick={() => setDraft(null)}>{t('common.cancel')}</button>
        <button className="min-h-11 rounded-lg bg-komgaPrimary px-4 font-semibold text-black" onClick={() => save({ modules: draft })}>{t('common.save')}</button>
      </div>
    </fieldset>}
  </>;
}
