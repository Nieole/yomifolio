import { useDevicePreferences } from '../../../session/devicePreferences';
import { useEffect, useState } from 'react';
import { PREFERENCE_KEYS } from '../../../utils/browserPreferences';
import type { ViewMode } from '../types';

export function useLibraryViewMode() {
  const { readPreference, writePreference } = useDevicePreferences();
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const stored = readPreference(PREFERENCE_KEYS.libraryViewMode);
    return stored === 'compact' || stored === 'list' ? stored : 'grid';
  });
  useEffect(() => {
    writePreference(PREFERENCE_KEYS.libraryViewMode, viewMode);
  }, [viewMode, writePreference]);
  return [viewMode, setViewMode] as const;
}
