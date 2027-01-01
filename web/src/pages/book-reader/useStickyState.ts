import { useDevicePreferences } from '../../session/devicePreferences';
import { useEffect, useState } from 'react';

export function useStickyState<T>(
  defaultValue: T,
  key: string,
): [T, React.Dispatch<React.SetStateAction<T>>] {
  const { readPreference, writePreference } = useDevicePreferences();
  const [value, setValue] = useState<T>(() => {
    try {
      const stickyValue = readPreference(key);
      return stickyValue !== null ? JSON.parse(stickyValue) : defaultValue;
    } catch {
      return defaultValue;
    }
  });

  useEffect(() => {
    writePreference(key, JSON.stringify(value));
  }, [key, value, writePreference]);

  return [value, setValue];
}
