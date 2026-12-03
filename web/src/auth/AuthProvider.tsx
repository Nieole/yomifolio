/**
 * 本文件是前端多用户鉴权的全局状态层：启动时探测站点初始化与登录态（GET /api/auth/status），提供 setup / login /
 * logout / changePassword，探测连不上后端时另报 backendUnreachable。请求都经 sendJSON 发出，不在取数原语的作用域里，用默认超时。
 * 登录成功后把后端下发的 CSRF 令牌交给 apiAuth（供改写类请求携带），会话本身走 HttpOnly Cookie。
 * 经 onUnauthorized 接住 401：会话过期时清空登录态，交由 AuthGate 回到登录页。
 * 维护要点：CSRF 令牌只存内存；密码一律由用户在自己的界面输入，前端从不缓存明文。
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { errorCode, getApiErrorMessage, onUnauthorized, sendJSON } from '../api/http';
import { reconcileOfflineOwner } from '../features/offline/offlineReader';
import { endOfflineSession } from '../features/offline/offlineSession';
import { isBackendUnreachable } from './offlineAccess';
import { setCsrfToken } from '../utils/apiAuth';
import type { Account, AccountRole, AuthStatus, BrowserSession, PasswordChanged, SetupSession } from '../api/generated';

export type UserRole = AccountRole;
export type AuthUser = Account;

interface AuthContextValue {
  passwordLoginRequired?: boolean;
  setupNotice?: 'session' | 'claims' | null;
  loading: boolean;
  setupRequired: boolean;
  user: AuthUser | null;
  isAdmin: boolean;
  // backendUnreachable 表示状态探测根本没走到后端（断网、后端进程不在）。
  // 它不是「已登录」的替代品，只供 AuthGate 判断要不要放行离线可读的那几条路由。
  backendUnreachable: boolean;
  /** refresh 重读登录态；读不到按未登录处理（连不上后端时另报 backendUnreachable），从不抛出。 */
  refresh: () => Promise<void>;
  /**
   * refreshAccount 同样重读登录态，但读不到时抛出、当前登录态不动：给改了自己的账户、要单独提示「已保存但重读失败」
   * 的调用方。后端答「未登录」不算读不到，照 refresh 收下。
   */
  refreshAccount: () => Promise<void>;
  setup: (username: string, password: string, displayName: string) => Promise<void>;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [setupNotice, setSetupNotice] = useState<'session' | 'claims' | null>(null);
  const [setupRequired, setSetupRequired] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [passwordLoginRequired, setPasswordLoginRequired] = useState(false);
  const [backendUnreachable, setBackendUnreachable] = useState(false);

  const applySession = useCallback((data: BrowserSession) => {
    // 换人对账放在最前：此刻旧会话的 CSRF 还没被覆盖，清理动作用的仍是一致的上下文。
    reconcileOfflineOwner(data.user.id);
    setCsrfToken(data.csrf_token);
    setUser(data.user);
    setSetupRequired(false);
    setBackendUnreachable(false);
  }, []);

  // readStatus 读一次登录态并收下它；读不到时抛出，什么都不动。
  const readStatus = useCallback(async () => {
    const data = await sendJSON<AuthStatus>('GET', '/api/auth/status');
    setBackendUnreachable(false);
    setSetupRequired(data.setup_required);
    if (data.authenticated && data.user) {
      reconcileOfflineOwner(data.user.id);
      setCsrfToken(data.csrf_token ?? '');
      setUser(data.user);
    } else {
      // 后端答「未登录」是会话过期或被踢：30 天到期、管理员重置密码、他在别的设备上改了
      // 密码，都从这条路回来。用户还是同一个人，只是要重新登录，本机的离线书目、缓存字节
      // 与还没回传的进度队列一概不动——清了就是删他自己的数据，且没有恢复路径。
      // 换人隔离由 reconcileOfflineOwner 在「谁登进来了」那一刻兜住，不靠「此刻没人登录」。
      setCsrfToken('');
      setUser(null);
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      await readStatus();
    } catch (error) {
      // 状态探测失败：一律按未登录处理，但要分清是谁答的。连不上后端（断网、后端不在）时
      // 登录页同样打不开，AuthGate 据此放行离线可读的那几条路由；后端答了错误码则不放行。
      // 同样不碰本机离线数据：断网不是换人，清了等于把用户自己的离线书目删掉。
      setBackendUnreachable(isBackendUnreachable(error));
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [readStatus]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // 会话过期的全局兜底：任何请求返回 401（登录/状态探测除外）即清空登录态，回到登录页。
  // 通知只由发请求 module 发出，这里只听，自己的请求答 401 也走同一条路。
  useEffect(
    () =>
      onUnauthorized(() => {
        // 与状态探测答「未登录」同一件事：这次会话被拒，不是换了人，本机离线数据不动。
        setCsrfToken('');
        setUser(null);
        // 收到 401 说明后端就在那儿并且拒绝了这次会话，不是断网。
        setBackendUnreachable(false);
      }),
    [],
  );

  const setup = useCallback(async (username: string, password: string, displayName: string) => {
    try {
      const data = await sendJSON<SetupSession>('POST', '/api/auth/setup', {
        body: { username, password, display_name: displayName },
      });
      applySession(data);
      setSetupNotice(data.warnings.length ? 'claims' : null);
    } catch (error) {
      // 管理员已建好、只是没能登录：回登录页，不再给出第二次建站。
      if (errorCode(error) === 'admin_created_without_session') {
        setSetupRequired(false);
        setUser(null);
        setCsrfToken('');
        setSetupNotice('session');
      }
      // 原始错误挂到 cause 上：getApiErrorMessage 只取出给用户看的那句话，
      // 而状态码、响应体这些排查要用的信息都在原始错误里。
      throw new Error(getApiErrorMessage(error, 'setup failed'), { cause: error });
    }
  }, [applySession]);

  const login = useCallback(async (username: string, password: string) => {
    try {
      const data = await sendJSON<BrowserSession>('POST', '/api/auth/login', { body: { username, password } });
      applySession(data);
      setSetupNotice(null);
      setPasswordLoginRequired(false);
    } catch (error) {
      // 原始错误挂到 cause 上：getApiErrorMessage 只取出给用户看的那句话，
      // 而状态码、响应体这些排查要用的信息都在原始错误里。
      throw new Error(getApiErrorMessage(error, 'login failed'), { cause: error });
    }
  }, [applySession]);

  const logout = useCallback(async () => {
    await endOfflineSession(() => sendJSON('POST', '/api/auth/logout'));
    setCsrfToken('');
    setUser(null);
  }, []);

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    try {
      const data = await sendJSON<PasswordChanged>('POST', '/api/auth/change-password', {
        body: { current_password: currentPassword, new_password: newPassword },
      });
      applySession(data);
    } catch (error) {
      // 新密码已生效、旧会话已撤，只是没能重新登录：回登录页用新密码登录。
      if (errorCode(error) === 'password_changed_without_session') {
        setCsrfToken('');
        setUser(null);
        setBackendUnreachable(false);
        setPasswordLoginRequired(true);
      }
      // 原始错误挂到 cause 上：getApiErrorMessage 只取出给用户看的那句话，
      // 而状态码、响应体这些排查要用的信息都在原始错误里。
      throw new Error(getApiErrorMessage(error, 'change password failed'), { cause: error });
    }
  }, [applySession]);

  const value = useMemo<AuthContextValue>(() => ({
    passwordLoginRequired,
    setupNotice,
    loading,
    setupRequired,
    user,
    isAdmin: user?.role === 'admin',
    backendUnreachable,
    refresh,
    refreshAccount: readStatus,
    setup,
    login,
    logout,
    changePassword,
  }), [passwordLoginRequired, setupNotice, loading, setupRequired, user, backendUnreachable, refresh, readStatus, setup, login, logout, changePassword]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}
