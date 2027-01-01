import { MoreHorizontal } from 'lucide-react';
import { useId } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useI18n } from '../../i18n/LocaleProvider';
import type { LayoutOutletContext, Library } from './types';

export function LibraryActionsButton({ library, sidebar, inside = false }: {
  library: Library;
  sidebar?: LayoutOutletContext;
  inside?: boolean;
}) {
  const outlet = useOutletContext<LayoutOutletContext | null>();
  const layout = sidebar ?? outlet;
  const { t } = useI18n();
  const id = useId();
  if (!layout?.showActions) return null;
  const label = t(inside ? 'organize.more' : 'common.details');
  return <button id={id} type="button" aria-label={library.name + ': ' + label} title={label}
    aria-expanded={layout.actionAnchor === id}
    className="shrink-0 p-3 text-gray-300 rounded-lg hover:text-white hover:bg-gray-700 focus-visible:ring-2 focus-visible:ring-komgaPrimary"
    onClick={event => layout.showActions?.({ library, anchor: event.currentTarget })}>
    <MoreHorizontal className="size-5" />
  </button>;
}
