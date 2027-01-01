import { useState } from 'react';
import { Heart } from 'lucide-react';
import type { PersonalFavoriteRequest, SeriesView } from '../api/generated';
import { getApiErrorMessage, sendJSON } from '../api/http';
import { useLatestRequest } from '../hooks/useLatestRequest';
import { useI18n } from '../i18n/LocaleProvider';
import { CATALOG_CHANGED } from '../session/refreshHits';
import { useToast } from './ToastProvider';

export function PersonalFavorite({ series, labeled }: { series: SeriesView; labeled?: boolean }) {
  const { t } = useI18n();
  const { showToast } = useToast();
  const action = useLatestRequest({ scope: series.id });
  const [saving, setSaving] = useState(false);
  const saved = !!series.personal_favorite;
  const label = t(saved ? 'favorites.remove' : 'favorites.add');
  const toggle = async () => {
    setSaving(true);
    const result = await action.write(signal => sendJSON('PUT', `/api/series/${series.id}/personal-favorite`, {
      signal, body: { favorite: !saved } satisfies PersonalFavoriteRequest,
    }), {
      invalidates: CATALOG_CHANGED,
      onError: error => showToast(getApiErrorMessage(error, t('favorites.failed')), 'error'),
    });
    if (result.status !== 'void') setSaving(false);
  };

  return (
    <button title={label} aria-label={label} aria-pressed={saved} disabled={saving} onClick={toggle}
      className="inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center gap-2 rounded-full px-2 text-sm text-gray-200 hover:bg-gray-800 aria-pressed:text-rose-400 disabled:opacity-50">
      <Heart className={saved ? 'size-5 fill-current' : 'size-5'} />
      {labeled && label}
    </button>
  );
}
