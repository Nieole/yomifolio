import { createContext, useContext } from 'react';
import { PREFERENCE_KEYS, userPrefix, readPreference, writePreference } from '../utils/browserPreferences';

export const DevicePreferences = createContext({ readPreference, writePreference });

export function useDevicePreferences() {
  return useContext(DevicePreferences);
}

// localStorage 按站点隔离。未登录时只用内存，避免登录页读写上一个账号的选择。
export function devicePreferences(owner: string | null) {
  const pending = new Map<string, string>();
  const prefix = userPrefix(owner);
  const legacyOwner = PREFERENCE_KEYS.deviceOwner;

  function save(key: string, value: string) {
    if (owner) {
      try {
        localStorage.setItem(prefix + key, value);
        pending.delete(key);
        return;
      } catch {
        // 禁用存储或空间不足时，页面切换仍保留当前会话的选择。
      }
    }
    pending.set(key, value);
  }

  function load(key: string) {
    if (pending.has(key)) return pending.get(key)!;
    if (!owner) return null;
    try {
      const current = localStorage.getItem(prefix + key);
      if (current !== null) return current;
      // 整组旧键只归首次登录者，避免另一个人先打开阅读器就继承了阅读设置。
      if (localStorage.getItem(legacyOwner) === null) localStorage.setItem(legacyOwner, owner);
      if (localStorage.getItem(legacyOwner) !== owner) return null;
      const inherited = readPreference(key);
      if (inherited !== null) save(key, inherited);
      return inherited;
    } catch {
      return null;
    }
  }

  return { readPreference: load, writePreference: save };
}
