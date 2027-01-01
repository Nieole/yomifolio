import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useI18n } from '../i18n/LocaleProvider';
import { PageShell } from '../components/PageShell';

export function ReviewRoute({ children }: { children: ReactNode }) {
  const [params] = useSearchParams();
  const { t } = useI18n();
  if (params.get('tab') !== 'ai-grouping') return children;

  return (
    <PageShell>
      <p>{t('reviewCenter.removed')}</p>
      <Link className="inline-block py-3 text-komgaPrimary underline" to="/collections">
        {t('reviewCenter.collections')}
      </Link>
    </PageShell>
  );
}
