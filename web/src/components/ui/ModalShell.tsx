import { useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useI18n } from '../../i18n/LocaleProvider';
import { ModalDialog } from './ModalDialog';

type ModalSize = 'compact' | 'standard' | 'wide';
type ModalPlacement = 'center' | 'top';

interface ModalShellProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  wrapTitle?: boolean;
  description?: string;
  icon?: ReactNode;
  headerActions?: ReactNode;
  headerContent?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  size?: ModalSize;
  placement?: ModalPlacement;
  closeOnBackdrop?: boolean;
  showCloseButton?: boolean;
  panelClassName?: string;
  bodyClassName?: string;
  headerClassName?: string;
  footerClassName?: string;
}

// FOCUSABLE_SELECTOR 覆盖浏览器默认可聚焦的元素，外加显式 tabindex 的自定义控件。
// 排除 tabindex="-1"：那是「可以用脚本聚焦、但不进 Tab 顺序」的约定。
const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// 打开时优先把焦点放进第一个可输入控件。头部的关闭按钮在 DOM 里排在正文之前，
// 浏览器默认聚焦「第一个可聚焦元素」会让搜索弹窗、资料库表单一打开就聚在关闭按钮上，
// 用户得先点一下输入框才能打字，按空格还会直接把弹窗关掉。
const FIRST_FOCUS_SELECTOR =
  'input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled])';

const sizeClassMap: Record<ModalSize, string> = {
  compact: 'max-w-lg',
  standard: 'max-w-3xl',
  wide: 'max-w-6xl',
};

// 将全屏模糊拆成有界的小块，降低持续动画叠加时的滤镜绘制开销。
const backdropTiles = Array.from({ length: 32 }, (_, index) => index);

export function ModalShell({
  open,
  onClose,
  title,
  wrapTitle,
  description,
  icon,
  headerActions,
  headerContent,
  footer,
  children,
  size = 'standard',
  placement = 'center',
  closeOnBackdrop = true,
  showCloseButton = true,
  panelClassName = '',
  bodyClassName = '',
  headerClassName = '',
  footerClassName = '',
}: ModalShellProps) {
  const { t } = useI18n();
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);

  const initialFocus = () => {
    const panel = panelRef.current;
    if (!panel) return null;
    return (
      panel.querySelector<HTMLElement>(FIRST_FOCUS_SELECTOR) ??
      panel.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) ??
      panel
    );
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      initialFocus={initialFocus}
      aria-labelledby={title ? titleId : undefined}
      aria-describedby={description ? descriptionId : undefined}
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid grid-cols-8 grid-rows-4">
        {backdropTiles.map((tile) => <div key={tile} className="backdrop-blur-xs" />)}
      </div>
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at top, rgb(var(--theme-glow) / 0.16), transparent 35%), linear-gradient(to bottom, rgb(var(--theme-overlay-top) / 0.78), rgb(var(--theme-overlay-bottom) / 0.88))',
        }}
        onClick={closeOnBackdrop ? onClose : undefined}
      />
      {/* 排版容器铺满整个 dialog、压在遮罩上面：它不接指针事件，面板以外的点击才落到遮罩上。 */}
      <div
        className={`pointer-events-none relative flex min-h-full justify-center px-4 ${placement === 'top' ? 'items-start pt-[8dvh] pb-6' : 'items-center py-4'}`}
      >
        <div
          ref={panelRef}
          tabIndex={-1}
          onClick={(event) => event.stopPropagation()}
          className={`pointer-events-auto relative flex w-full ${sizeClassMap[size]} max-h-[92dvh] flex-col overflow-hidden rounded-[28px] border border-gray-800/90 shadow-[0_32px_110px_-34px_rgb(var(--theme-shadow)/0.92)] ${panelClassName}`}
          style={{
            background: 'linear-gradient(180deg, rgb(var(--theme-modal-top) / 0.98), rgb(var(--theme-modal-bottom) / 0.98))',
          }}
        >
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-28 opacity-80"
            style={{ background: 'radial-gradient(circle at top, rgb(var(--rgb-white) / 0.08), transparent 65%)' }}
          />

          {(title || headerActions || headerContent || showCloseButton) && (
            <div className={`relative border-b border-gray-800/90 bg-gray-950/35 px-5 py-5 sm:px-6 ${headerClassName}`}>
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  {(title || icon) && (
                    <div className="min-w-0">
                      {title && (
                        <div className="flex items-center gap-3">
                          {icon ? (
                            <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-white/10 bg-white/3 text-komgaPrimary shadow-[inset_0_1px_0_rgb(255_255_255/0.08)]">
                              {icon}
                            </div>
                          ) : null}
                          <div className="min-w-0">
                            <h3 id={titleId} className={`text-xl font-semibold tracking-tight text-white ${wrapTitle ? "wrap-anywhere" : "truncate"}`}>
                              {title}
                            </h3>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                  {headerContent ? <div className="mt-4">{headerContent}</div> : null}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {headerActions}
                  {showCloseButton ? (
                    <button
                      type="button"
                      onClick={onClose}
                      className="inline-flex h-10 w-10 items-center justify-center rounded-2xl border border-gray-700/80 bg-gray-900/70 text-gray-400 transition-all hover:border-gray-600 hover:bg-gray-800 hover:text-white"
                      aria-label={t('common.close')}
                    >
                      <X className="h-5 w-5" />
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          )}

          {(description || children) ? (
            <div className={`relative flex-1 overflow-y-auto px-5 py-5 sm:px-6 sm:py-6 ${bodyClassName}`}>
              {description ? (
                <div id={descriptionId} className={`text-sm leading-6 text-gray-400 ${children ? 'mb-4' : ''}`}>
                  {description}
                </div>
              ) : null}
              {children}
            </div>
          ) : null}

          {footer ? (
            <div className={`relative border-t border-gray-800/90 bg-gray-950/45 px-5 py-4 sm:px-6 ${footerClassName}`}>{footer}</div>
          ) : null}
        </div>
      </div>
    </ModalDialog>
  );
}
