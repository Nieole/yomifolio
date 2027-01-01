import { useMemo, type ReactNode } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { offlineOwner } from '../features/offline/offlineReader';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { ThemeProvider } from '../theme/ThemeProvider';
import { DevicePreferences, devicePreferences } from './devicePreferences';

export function PreferenceScope({ children }: { children: ReactNode }) {
  const { user, backendUnreachable } = useAuth();
  const owner = user ? String(user.id) : backendUnreachable ? offlineOwner() : null;
  const preferences = useMemo(() => devicePreferences(owner), [owner]);

  return (
    <DevicePreferences.Provider key={owner} value={preferences}>
      <LocaleProvider>
        <ThemeProvider>{children}</ThemeProvider>
      </LocaleProvider>
    </DevicePreferences.Provider>
  );
}
