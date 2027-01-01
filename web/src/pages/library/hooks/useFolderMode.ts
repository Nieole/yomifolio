import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../../auth/AuthProvider';
import { useBrowseEntry } from '../../../session/BrowseHistoryProvider';
import { readPreference, libraryModeKey } from '../../../utils/browserPreferences';

export function useModeKey(id: string) {
  const { user } = useAuth();
  return libraryModeKey(user?.id, id);
}

export function useFolderMode(id: string) {
  const key = useModeKey(id);
  const [params] = useSearchParams();
  const entry = useBrowseEntry();
  const folders = params.toString() ? params.get('view') === 'folders'
    : entry?.folderMode ?? readPreference(key) === 'folders';
  useEffect(() => {
    if (entry) entry.folderMode = folders;
  }, [entry, folders]);
  return folders;
}

export function folderURL(id: string, folder = '', page = 1) {
  const query = new URLSearchParams({ view: 'folders' });
  if (folder) query.set('folder', folder);
  if (page > 1) query.set('page', String(page));
  return `/library/${id}?${query}`;
}
