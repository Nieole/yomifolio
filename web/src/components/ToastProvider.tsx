import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type Ref,
} from 'react';
import { createPortal } from 'react-dom';

interface ToastItem {
  id: number;
  text: string;
  type: 'success' | 'error';
  // 第一次渲染进一个挂在页面上的出口时，那一刻的层。层一换，这条就只显示、不播报。
  announcedIn?: OutletLayer;
}

interface ToastContextValue {
  showToast: (text: string, type?: 'success' | 'error') => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

// 弹窗出口登记表的快照：最上层的弹窗出口，没有弹窗时为 null。最上层每换一次就换一个新对象，
// 所以快照本身就是「这一段层」的身份：同一个出口离开后再回到最上层，也是另一段。
interface OutletLayer {
  outlet: HTMLElement | null;
}

// 打开中的弹窗各自登记一个出口，后登记的在上面：后打开的弹窗压在先打开的上面。
// 层叠先后只看登记顺序，不看 z-index。
function createOutletRegistry() {
  let outlets: HTMLElement[] = [];
  let snapshot: OutletLayer = { outlet: null };
  const listeners = new Set<() => void>();

  const publish = () => {
    const top = outlets.at(-1) ?? null;
    if (top === snapshot.outlet) return;
    snapshot = { outlet: top };
    listeners.forEach((listener) => listener());
  };

  return {
    register(outlet: HTMLElement): () => void {
      outlets = [...outlets, outlet];
      publish();
      return () => {
        outlets = outlets.filter((item) => item !== outlet);
        publish();
      };
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: (): OutletLayer => snapshot,
  };
}

type OutletRegistry = ReturnType<typeof createOutletRegistry>;

const OutletRegistryContext = createContext<OutletRegistry | null>(null);

/*
  aria-live="polite" + role="status"：Toast 是全站唯一的操作反馈通道（保存成功、
  刮削失败、批量结果都走它）。不声明活动区域的话，读屏用户点完按钮什么也听不到
  ——对他们而言操作是否生效完全没有反馈。用 polite 而非 assertive：
  这些提示不该打断用户正在读的内容。

  出口**恒定渲染**（哪怕一条 toast 都没有）：活动区域必须先存在于 DOM 里，
  读屏软件才会去监听它的变化。容器和内容一起出现时，不少读屏软件会漏读第一条。
*/
function LiveRegion({ ref }: { ref: Ref<HTMLDivElement> }) {
  return (
    <div
      ref={ref}
      role="status"
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed bottom-[calc(var(--mobile-nav,0px)+1.5rem)] right-6 z-[9999] flex flex-col gap-2"
    />
  );
}

let nextId = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [registry] = useState(createOutletRegistry);
  const layer = useSyncExternalStore(registry.subscribe, registry.getSnapshot);
  const [pageOutlet, setPageOutlet] = useState<HTMLDivElement | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const target = layer.outlet ?? pageOutlet;

  // 每条提示到点自己消失。卸载时清掉还没到点的定时器，不让它在页面（或测试环境）拆掉之后才触发；
  // 清掉的记成 null：StrictMode 先拆再装，装回来时给这些提示补排上。
  const [expiries] = useState(() => new Map<number, number | null>());
  const mounted = useRef(true);
  const expire = useCallback((id: number) => {
    expiries.set(id, mounted.current ? window.setTimeout(() => {
      expiries.delete(id);
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3200) : null);
  }, [expiries]);
  useEffect(() => {
    mounted.current = true;
    expiries.forEach((timer, id) => { if (timer === null) expire(id); });
    return () => {
      mounted.current = false;
      expiries.forEach((timer, id) => {
        if (timer !== null) window.clearTimeout(timer);
        expiries.set(id, null);
      });
    };
  }, [expiries, expire]);

  const showToast = useCallback((text: string, type: 'success' | 'error' = 'success') => {
    const id = ++nextId;
    setToasts((prev) => [...prev, { id, text, type }]);
    expire(id);
  }, [expire]);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  // 记下尚未播报的提示这次出现在哪一层。两种情况这次不算出现过，等落进下一个出口再算：
  // 渲染进的出口已随弹窗卸下（保存后同一批更新里关掉弹窗），或渲染之后最上层又换了（同一批里打开弹窗）。
  useLayoutEffect(() => {
    const pending = toasts.filter((toast) => !toast.announcedIn).map((toast) => toast.id);
    if (pending.length === 0 || !target?.isConnected || registry.getSnapshot() !== layer) return;
    setToasts((prev) => prev.map((toast) => (pending.includes(toast.id) ? { ...toast, announcedIn: layer } : toast)));
  }, [layer, registry, target, toasts]);

  const value = useMemo(() => ({ showToast }), [showToast]);
  // 已在别的层播报过的提示放进 aria-hidden 容器：照样显示，但读屏软件不会再读一遍。
  const live = toasts.filter((toast) => !toast.announcedIn || toast.announcedIn === layer);
  const moved = toasts.filter((toast) => toast.announcedIn && toast.announcedIn !== layer);

  return (
    <OutletRegistryContext.Provider value={registry}>
      <ToastContext.Provider value={value}>
        {children}
        <LiveRegion ref={setPageOutlet} />
        {target && toasts.length > 0
          ? createPortal(
            <div className="pointer-events-auto flex flex-col gap-2">
              {moved.length > 0 ? (
                <div aria-hidden="true" className="flex flex-col gap-2">
                  {moved.map((toast) => <ToastCard key={toast.id} toast={toast} moved onDismiss={dismiss} />)}
                </div>
              ) : null}
              {live.map((toast) => <ToastCard key={toast.id} toast={toast} moved={false} onDismiss={dismiss} />)}
            </div>,
            target,
          )
          : null}
      </ToastContext.Provider>
    </OutletRegistryContext.Provider>
  );
}

// moved：已换过出口的提示不再播放进场动画，关闭按钮也退出 Tab 顺序（aria-hidden 里的内容不能可聚焦）。
function ToastCard({ toast, moved, onDismiss }: { toast: ToastItem; moved: boolean; onDismiss: (id: number) => void }) {
  return (
    <div className={moved ? undefined : 'animate-in slide-in-from-bottom-5 fade-in duration-300'}>
      <div
        className={`flex items-center gap-3 rounded-lg border px-4 py-3 shadow-lg ${
          toast.type === 'success'
            ? 'border-green-700 bg-green-900 text-green-100'
            : 'border-red-700 bg-red-900 text-red-100'
        }`}
      >
        <span className="text-sm font-medium">{toast.text}</span>
        <button
          onClick={() => onDismiss(toast.id)}
          tabIndex={moved ? -1 : undefined}
          className="ml-2 text-white/50 hover:text-white"
        >
          ✕
        </button>
      </div>
    </div>
  );
}

/** 弹窗自己的提示出口：挂载期间它就是最上层出口，提示改渲染到这里。没有 ToastProvider 时不渲染。 */
export function ToastOutlet() {
  const registry = useContext(OutletRegistryContext);
  const ref = useRef<HTMLDivElement>(null);

  // 用 layout effect 登记：弹窗画到屏幕上之前提示就已挪进来，关掉时也在同一次提交里交还。
  useLayoutEffect(() => {
    const outlet = ref.current;
    if (!registry || !outlet) return;
    return registry.register(outlet);
  }, [registry]);

  return registry ? <LiveRegion ref={ref} /> : null;
}

// 没包在 ToastProvider 里时的替身。它必须是同一个对象：showToast 常被放进 effect 依赖，每次渲染换一个就会让 effect 反复重跑。
const FALLBACK_TOAST: ToastContextValue = {
  showToast: (text, type) => {
    console.warn('[Toast fallback]', type, text);
  },
};

export function useToast(): ToastContextValue {
  return useContext(ToastContext) ?? FALLBACK_TOAST;
}
