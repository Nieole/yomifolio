import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { useDevicePreferences } from '../session/devicePreferences';
import { APP_THEMES, DARK_THEMES, LIGHT_THEMES, THEME_STORAGE_KEY, applyTheme, getThemeById, type AppTheme, type AppThemeId } from './themes';

interface ThemeContextValue {
  themeId: AppThemeId;
  resolvedTheme: AppTheme;
  availableThemes: readonly AppTheme[];
  lightThemes: readonly AppTheme[];
  darkThemes: readonly AppTheme[];
  setTheme: (themeId: AppThemeId | string) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { readPreference, writePreference } = useDevicePreferences();
  const [themeId, setThemeId] = useState<AppThemeId>(() => getThemeById(readPreference(THEME_STORAGE_KEY)).id);

  useLayoutEffect(() => {
    applyTheme(themeId);
    writePreference(THEME_STORAGE_KEY, themeId);
  }, [themeId, writePreference]);

  const setTheme = useCallback((nextThemeId: AppThemeId | string) => {
    setThemeId(getThemeById(nextThemeId).id);
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      themeId,
      resolvedTheme: getThemeById(themeId),
      availableThemes: APP_THEMES,
      lightThemes: LIGHT_THEMES,
      darkThemes: DARK_THEMES,
      setTheme,
    }),
    [themeId, setTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return context;
}
