import { BrowseHistory, useBrowseEntry } from './session/BrowseHistoryProvider';
import { Fragment, Suspense, lazy, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { ReviewRoute } from './pages/ReviewRoute';
import { Loader2 } from 'lucide-react';
import { Routes, Route, Link, Outlet, Navigate, useLocation, useParams } from 'react-router-dom';
import Layout from './components/Layout';
import { ApplicationSessionScope } from './session/ApplicationSessionProvider';
import { useAuth } from './auth/AuthProvider';
import ErrorBoundary from './components/ErrorBoundary';
import { AuthGate } from './auth/AuthGate';
import { useToast } from './components/ToastProvider';
import { useI18n } from './i18n/LocaleProvider';

const Home = lazy(() => import('./pages/library'));
const SearchResults = lazy(() => import('./pages/SearchResults'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Libraries = lazy(() => import('./pages/LibraryDirectory'));
const Stats = lazy(() => import('./pages/Stats'));
const Collections = lazy(() => import('./pages/collections'));
const Organize = lazy(() => import('./pages/Organize'));
const Ops = lazy(() => import('./pages/Ops'));
const ReviewCenter = lazy(() => import('./pages/ReviewCenter'));
const ReadingHistory = lazy(() => import('./pages/ReadingHistory'));
const Favorites = lazy(() => import('./pages/collections/FavoriteShelf'));
const ReadingLists = lazy(() => import('./pages/ReadingLists'));
const OfflineShelf = lazy(() => import('./pages/OfflineShelf'));
const SeriesDetail = lazy(() => import('./pages/series-detail'));
const FranchiseGraphPage = lazy(() => import('./pages/franchise-graph').then(m => ({ default: m.FranchiseGraphPage })));
// 离线时即使还没访问过书架，也要能从阅读器返回。
const BookReader = lazy(async () => {
  const [reader] = await Promise.all([import('./pages/BookReader'), import('./pages/OfflineShelf')]);
  return reader;
});
const Preferences = lazy(() => import('./pages/Preferences'));
const Settings = lazy(() => import('./pages/Settings'));
const SettingsOverviewPage = lazy(() => import('./pages/settings/SettingsOverviewPage').then((module) => ({ default: module.SettingsOverviewPage })));
const SettingsAppearancePage = lazy(() => import('./pages/settings/SettingsAppearancePage').then((module) => ({ default: module.SettingsAppearancePage })));
const SettingsLibraryPage = lazy(() => import('./pages/settings/SettingsLibraryPage').then((module) => ({ default: module.SettingsLibraryPage })));
const SettingsMediaPage = lazy(() => import('./pages/settings/SettingsMediaPage').then((module) => ({ default: module.SettingsMediaPage })));
const SettingsAIPage = lazy(() => import('./pages/settings/SettingsAIPage').then((module) => ({ default: module.SettingsAIPage })));
const SettingsKOReaderPage = lazy(() => import('./pages/settings/SettingsKOReaderPage').then((module) => ({ default: module.SettingsKOReaderPage })));
const SettingsConnectionsPage = lazy(() => import('./pages/settings/SettingsConnectionsPage').then((module) => ({ default: module.SettingsConnectionsPage })));
const SettingsTagsPage = lazy(() => import('./pages/settings/SettingsTagsPage').then((module) => ({ default: module.SettingsTagsPage })));
const SettingsMetadataOperationsPage = lazy(() => import('./pages/settings/SettingsMetadataOperationsPage').then((module) => ({ default: module.SettingsMetadataOperationsPage })));
const SettingsMCPPage = lazy(() => import('./pages/settings/SettingsMCPPage').then((module) => ({ default: module.SettingsMCPPage })));
const SettingsUsersPage = lazy(() => import('./pages/settings/SettingsUsersPage').then((module) => ({ default: module.SettingsUsersPage })));
const SettingsMaintenancePage = lazy(() => import('./pages/settings/SettingsMaintenancePage').then((module) => ({ default: module.SettingsMaintenancePage })));

function RouteFallback() {
  const { t } = useI18n();

  return (
    <div className="flex min-h-[40vh] items-center justify-center px-6">
      <div className="flex items-center gap-3 rounded-2xl border border-gray-800 bg-gray-900/70 px-5 py-4 text-sm text-gray-300 shadow-lg shadow-black/20">
        <Loader2 className="h-4 w-4 animate-spin text-komgaPrimary" />
        <span>{t('common.loading')}</span>
      </div>
    </div>
  );
}

// RouteBoundary 给每个路由元素套一层独立的错误边界。
//
// 只有一个顶层 ErrorBoundary 时，任一页面渲染异常会把整棵树连同 Layout 一起卸载——
// 侧边栏、SSE 长连接、任务进度气泡全没了，用户唯一的恢复手段是整页跳转。
// 按 pathname 作 key：路由切换时重置边界状态，否则一次崩溃会让后续导航一直停在错误页。
// 页面实例的边界不由这条 key 决定，见 PageInstance。
function RouteBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <ErrorBoundary key={pathname}>{children}</ErrorBoundary>;
}

function withRouteFallback(element: ReactNode) {
  return (
    <RouteBoundary>
      <Suspense fallback={<RouteFallback />}>{element}</Suspense>
    </RouteBoundary>
  );
}

// PageInstance 让路由参数变化即新的页面实例（mm-adr-0021）：页面按路由参数取 key，参数一变旧实例整个卸载，
// 选择、弹窗、草稿与在飞请求随它一起消失。带参数的页面因此只对应一个对象，不为路由参数写防御。
function PageInstance({ children }: { children: ReactNode }) {
  const params = useParams();
  const entry = useBrowseEntry();
  return <Fragment key={JSON.stringify([params, params.libId && entry?.key])}>{children}</Fragment>;
}

function withPageInstance(element: ReactNode) {
  return <PageInstance>{withRouteFallback(element)}</PageInstance>;
}

// RequireAdmin 是路由级的管理员守卫，套在「整屏都是管理动作」的页面上（设置、任务与日志、审核中心）。
//
// 隐藏入口只挡住了「点得到」的路径，直接输 URL 或用旧书签仍会进去——那里的每个接口在后端
// 都归 isAdminOnlyPath 管，普通用户看到的是一屏加载失败，像系统坏了。这里把他们送回首页，
// 并明说是权限问题：只跳转不吭声，用户只会以为链接坏了。
// 真正的权限判定仍在后端，这层只负责别让界面自相矛盾。
function RequireAdmin({ children }: { children: ReactNode }) {
  const { isAdmin } = useAuth();
  const { showToast } = useToast();
  const { t } = useI18n();
  // StrictMode 下挂载期 effect 会跑两次，不记一笔就会弹出两条一模一样的提示。
  const notified = useRef(false);

  useEffect(() => {
    if (isAdmin || notified.current) return;
    notified.current = true;
    showToast(t('auth.adminOnly.toast'), 'error');
  }, [isAdmin, showToast, t]);

  if (!isAdmin) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function UnknownAddress() {
  const { t } = useI18n();
  return (
    <div className="text-center py-20 space-y-4">
      <p role="alert">{t('navigation.unknown')}</p>
      <Link className="text-komgaPrimary hover:underline" to="/libraries">{t('navigation.browse')}</Link>
    </div>
  );
}

function App() {
  const { user, backendUnreachable } = useAuth();
  // 登录闸门关闭时保留条目归属，换账号后不在旧地址上恢复上一个人的查询。
  const owners = useRef(new Map<string, number>());
  const { key } = useLocation();
  const owner = owners.current.get(key);
  const foreign = user && owner !== undefined && owner !== user.id;
  useLayoutEffect(() => {
    if (user && !foreign) owners.current.set(key, user.id);
  }, [user, foreign, key]);
  return (
    <ErrorBoundary>
      <AuthGate>
      {foreign ? <Navigate to="/" replace /> : <BrowseHistory key={`${user?.id}:${user?.role}`}>
      <Routes>
        <Route path="/" element={backendUnreachable ? <Outlet /> : <ApplicationSessionScope><Layout /></ApplicationSessionScope>}>
          <Route path="*" element={<UnknownAddress />} />
          {/* 默认首页 - 仪表板 */}
          <Route index element={withRouteFallback(<Dashboard />)} />
          <Route path="libraries" element={withRouteFallback(<Libraries />)} />
          <Route path="manga" element={withRouteFallback(<Home allManga />)} />
          <Route path="search" element={withRouteFallback(<SearchResults />)} />
          {/* 选择具体 Library 后的系列浏览 */}
          <Route path="library/:libId" element={withPageInstance(<Home />)} />
          {/* 点击特定系列后展示其中的电子书/卷册 */}
          <Route path="series/:seriesId" element={withPageInstance(<SeriesDetail />)} />
          {/* 深度统计 */}
          <Route path="stats" element={withRouteFallback(<Stats />)} />
          {/* 合集管理 */}
          <Route path="collections" element={withRouteFallback(<Collections />)} />
          {/* 馆藏检查 */}
          <Route path="organize" element={withRouteFallback(<Organize />)} />
          {/* 任务与日志（合并自 BackgroundTasks + Logs）：整屏四个接口全在 /api/system/ 下 */}
          <Route path="ops" element={<RequireAdmin>{withRouteFallback(<Ops />)}</RequireAdmin>} />
          {/* 向后兼容旧路由 */}
          <Route path="organize/tasks" element={<Navigate to="/ops?tab=tasks" replace />} />
          <Route path="logs" element={<Navigate to="/ops?tab=logs" replace />} />
          {/* 审核中心：整屏只有裁决提案这一件事，全要管理员 */}
          <Route path="reviews" element={<ReviewRoute><RequireAdmin>{withRouteFallback(<ReviewCenter />)}</RequireAdmin></ReviewRoute>} />
          {/* 向后兼容旧路由 */}
          <Route path="metadata-reviews" element={<Navigate to="/reviews?tab=metadata" replace />} />
          <Route path="ai-grouping-reviews" element={<Navigate to="/reviews?tab=ai-grouping" replace />} />
          {/* 有序阅读清单 */}
          <Route path="history" element={withRouteFallback(<ReadingHistory />)} />
          <Route path="favorites" element={withRouteFallback(<Favorites />)} />
          <Route path="reading-lists" element={withRouteFallback(<ReadingLists />)} />
          {/* 离线书架 */}
          <Route path="offline" element={withRouteFallback(<OfflineShelf unreachable={backendUnreachable} authenticated={!!user} />)} />
          {/* 系统配置中心 */}
          <Route path="preferences" element={withRouteFallback(<Preferences />)} />
          <Route path="settings/maintenance" element={<Navigate to="/maintenance" replace />} />
          <Route path="maintenance" element={<RequireAdmin>{withRouteFallback(<div className="mx-auto max-w-7xl p-4 sm:p-8"><SettingsMaintenancePage /></div>)}</RequireAdmin>} />
          <Route path="settings" element={<RequireAdmin>{withRouteFallback(<Settings />)}</RequireAdmin>}>
            <Route index element={withRouteFallback(<SettingsOverviewPage />)} />
            <Route path="appearance" element={withRouteFallback(<SettingsAppearancePage />)} />
            <Route path="library" element={withRouteFallback(<SettingsLibraryPage />)} />
            <Route path="media" element={withRouteFallback(<SettingsMediaPage />)} />
            <Route path="ai" element={withRouteFallback(<SettingsAIPage />)} />
            <Route path="koreader" element={withRouteFallback(<SettingsKOReaderPage />)} />
            <Route path="connections" element={withRouteFallback(<SettingsConnectionsPage />)} />
            <Route path="tags" element={withRouteFallback(<SettingsTagsPage />)} />
            <Route path="metadata-operations" element={withRouteFallback(<SettingsMetadataOperationsPage />)} />
            <Route path="mcp" element={withRouteFallback(<SettingsMCPPage />)} />
            <Route path="users" element={withRouteFallback(<SettingsUsersPage />)} />
          </Route>
        </Route>

        {/* 阅读器作为需要接管全屏沉浸体验的独立路由，跳过常规 Layout */}
        <Route path="/reader/:bookId" element={withPageInstance(<BookReader />)} />
        
        {/* 系列/库关系图谱 */}
        <Route path="/series/:id/franchise-graph" element={withPageInstance(<FranchiseGraphPage />)} />
        <Route path="/libraries/:libId/franchise-graph" element={withPageInstance(<FranchiseGraphPage />)} />
      </Routes>
      </BrowseHistory>}
      </AuthGate>
    </ErrorBoundary>
  );
}

export default App;
