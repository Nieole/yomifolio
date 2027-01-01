import { Link } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { useIconLabel } from './useSidebar';

interface SidebarGroupProps {
  label: string;
  badge?: ReactNode;
  collapsed: boolean;
  expanded: boolean;
  onToggle: () => void;
  icon?: ReactNode;
  children: ReactNode;
}

export function SidebarGroup({ label, badge, collapsed, expanded, onToggle, icon, children }: SidebarGroupProps) {
  const hint = useIconLabel(label, collapsed && !!icon);
  return (
    <div className="space-y-1">
      {(!collapsed || icon) && (
        <button
          aria-expanded={expanded}
          aria-label={label}
          {...hint.events}
          onClick={onToggle}
          className="w-full flex items-center justify-between px-3 py-2 text-xs font-semibold tracking-wider text-gray-400 rounded-md hover:bg-gray-800/40 hover:text-white"
        >
          {hint.tooltip}
          {collapsed ? icon : <span>{label}</span>}
          {badge}
          <ChevronDown className={`size-3 transition-transform ${expanded ? '' : '-rotate-90'}`} />
        </button>
      )}
      {(expanded || (collapsed && !icon)) && <div className="space-y-0.5">{children}</div>}
    </div>
  );
}

interface SidebarLinkProps {
  to: string;
  icon: ReactNode;
  label: string;
  badge?: ReactNode;
  collapsed: boolean;
  pathname: string;
  matcher?: (pathname: string) => boolean;
  onClick?: () => void;
}

export function SidebarLink({ to, icon, label, badge, collapsed, pathname, matcher, onClick }: SidebarLinkProps) {
  const hint = useIconLabel(label, collapsed);
  const active = matcher ? matcher(pathname) : pathname === to;
  return (
    <Link
      to={to}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      onClick={onClick}
      {...hint.events}
      className={`w-full flex items-center gap-3 px-3 py-2 rounded-md transition-colors text-sm border-l-2 ${
        active
          ? 'bg-komgaPrimary/10 text-komgaPrimary font-medium border-komgaPrimary'
          : 'text-gray-400 border-transparent hover:bg-gray-800/40 hover:text-white'
      } ${collapsed ? 'md:justify-center md:px-0 md:border-l-0' : ''}`}
    >
      {hint.tooltip}
      {icon}
      <span className={collapsed ? 'md:hidden' : 'block'}>{label}</span>
      {badge}
    </Link>
  );
}
