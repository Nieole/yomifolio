import { useState } from 'react';
import type { LibraryPreview, LibraryPreviewInput } from '../../api/generated';
import { getApiErrorMessage, sendJSON } from '../../api/http';
import { modalGhostButtonClass } from '../../components/ui/modalStyles';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useI18n } from '../../i18n/LocaleProvider';

export function LibraryPlacementPreview(input: LibraryPreviewInput) {
  const { t } = useI18n();
  const request = useLatestRequest();
  const [reason, setReason] = useState('');
  const [result, setResult] = useState<LibraryPreview | 'loading' | 'error' | null>(null);

  function preview() {
    if (result === 'loading') {
      request.invalidate();
      setResult(null);
      return;
    }
    setResult('loading');
    void request.run(signal => sendJSON<LibraryPreview>('POST', '/api/libraries/preview', { body: input, signal }), {
      onSuccess: setResult,
      onError: err => { setReason(getApiErrorMessage(err, '')); setResult('error'); },
    });
  }

  return (
    <div className="space-y-2 text-sm text-gray-300">
      <p>{t('libraryForm.rules')}</p>
      <button type="button" className={modalGhostButtonClass} disabled={!input.path.trim()} onClick={preview}>
        {t(result === 'loading' ? 'libraryForm.cancelPreview' : 'libraryForm.preview')}
      </button>
      {result === 'error' && <p role="alert" className="text-amber-300">{reason || t('libraryForm.previewError')}</p>}
      {result && typeof result === 'object' && (
        <>
          <p role="status">{t(result.sampled ? 'libraryForm.sample' : 'libraryForm.matches', { count: result.items.length, checked: result.checked })}</p>
          {result.items.some(item => item.conflict) && <p className="text-amber-300">{t('libraryForm.warning')}</p>}
          <ul className="max-h-60 divide-y divide-gray-700 overflow-y-auto overscroll-contain">
            {result.items.map(item => (
              <li key={item.path} className="break-all py-2">
                <p className="text-xs text-gray-400">{item.path}</p>
                {t('libraryForm.placement', { series: item.series, volume: item.volume || '—' })}
                {item.conflict && <strong className="ml-2 text-amber-300">{t('libraryForm.conflict')}</strong>}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
