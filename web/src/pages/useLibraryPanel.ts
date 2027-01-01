import { useOutletContext } from 'react-router-dom';
import type { LayoutOutletContext } from '../components/layout/types';
import type { LibraryView } from '../api/generated';
import { STATS_REFRESH } from '../session/refreshScopes';
import { useInsightPanel } from './insights/useInsightPanel';

export function useLibraryPanel() {
  const layout = useOutletContext<LayoutOutletContext | null>();
  // Standalone dashboards have no layout owner.
  const local = useInsightPanel<LibraryView[]>('/api/libraries', { refresh: STATS_REFRESH, enabled: !layout });
  if (!layout) return local;
  const { libraries, libraryPanel } = layout;
  const ready = libraries.length || (!libraryPanel.pending && !libraryPanel.failed);
  return { ...libraryPanel, enabled: true, data: ready ? libraries : undefined };
}
