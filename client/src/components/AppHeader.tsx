import { Activity, ChevronDown, Code2, FileText, GitCompareArrows, HeartPulse, KeyRound, LockKeyhole, LogOut, MessageSquare, Moon, PanelLeftClose, PanelLeftOpen, Play, Rows3, ShieldCheck, Sun, Webhook } from 'lucide-react';
import { useTheme } from '../theme';
import type { PageView } from '../types';
import { IconButton } from './ui';

const PAGE_TABS: Array<{ id: PageView; label: string; icon?: typeof GitCompareArrows }> = [
  { id: 'workbench', label: 'Workbench' },
  { id: 'runner', label: 'Runner', icon: Play },
  { id: 'loadtest', label: 'Load Test', icon: Activity },
  { id: 'monitors', label: 'Monitors', icon: HeartPulse },
  { id: 'soap', label: 'SOAP / XML', icon: Code2 },
  { id: 'mocks', label: 'API Mock', icon: Webhook },
  { id: 'compare', label: 'Compare', icon: GitCompareArrows },
  { id: 'webtoken', label: 'Web Token', icon: KeyRound },
  { id: 'docs', label: 'Docs', icon: FileText },
];

export function AppHeader({
  isWide,
  historyVisible,
  onToggleHistory,
  pageView,
  allowedViews,
  featureOrder,
  onPageViewChange,
  displayName,
  isAdmin,
  accountMenuOpen,
  onAccountMenuOpenChange,
  onOpenUsers,
  onOpenFeatureAccess,
  onOpenAudit,
  onOpenTickets,
  unreadTicketCount,
  onOpenChangePassword,
  onSignOut,
}: {
  isWide: boolean;
  historyVisible: boolean;
  onToggleHistory: () => void;
  pageView: PageView;
  allowedViews: PageView[];
  featureOrder?: PageView[];
  onPageViewChange: (view: PageView) => void;
  displayName: string;
  isAdmin: boolean;
  accountMenuOpen: boolean;
  onAccountMenuOpenChange: (open: boolean) => void;
  onOpenUsers: () => void;
  onOpenFeatureAccess: () => void;
  onOpenAudit: () => void;
  onOpenTickets: () => void;
  unreadTicketCount: number;
  onOpenChangePassword: () => void;
  onSignOut: () => void;
}) {
  const { theme, toggleTheme } = useTheme();
  const initials = displayName.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join('').toUpperCase();
  const visibleTabs = (() => {
    const filtered = PAGE_TABS.filter((tab) => allowedViews.includes(tab.id));
    if (!featureOrder || featureOrder.length === 0) return filtered;
    const rank = new Map(featureOrder.map((key, idx) => [key, idx]));
    return [...filtered].sort((a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999));
  })();
  const hasWorkbench = allowedViews.includes('workbench');

  function menuAction(action: () => void) {
    return () => { action(); onAccountMenuOpenChange(false); };
  }

  return (
    <header className="topbar flex shrink-0 items-center justify-between gap-2 px-3 sm:gap-3 sm:px-4 print:hidden">
      <div className="flex min-w-0 items-center gap-2">
        {hasWorkbench && !isWide && (
          <IconButton label={historyVisible ? 'Hide request sidebar' : 'Show request sidebar'} tooltipAlign="left" aria-expanded={historyVisible} aria-controls="history-drawer" onClick={onToggleHistory}>
            {historyVisible ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
          </IconButton>
        )}
        <img src="/APIman.ico" alt="" className="h-8 w-8 shrink-0 rounded-lg object-cover" aria-hidden="true" />
        <div className="hidden min-w-0 leading-tight sm:block">
          <p className="text-sm font-semibold text-slate-100">APIman</p>
          <p className="hidden text-xs text-slate-400 md:block">Local API workbench</p>
        </div>
        {visibleTabs.length > 0 && (
          <nav aria-label="Workspace view" className="ml-1 inline-flex min-w-0 shrink overflow-x-auto rounded-lg border border-white/10 bg-[var(--surface-inset)] p-0.5 sm:ml-2">
            {visibleTabs.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                aria-pressed={pageView === id}
                onClick={() => onPageViewChange(id)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium sm:px-2.5 ${pageView === id ? 'bg-slate-700/80 text-white' : 'text-slate-400 hover:text-slate-100'}`}
              >
                {Icon && <Icon size={13} aria-hidden="true" className="hidden sm:inline" />} {label}
              </button>
            ))}
          </nav>
        )}
      </div>
      <div className="relative flex shrink-0 items-center gap-1" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onAccountMenuOpenChange(false); }}>
        <IconButton
          label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          tooltipAlign="right"
          onClick={toggleTheme}
        >
          {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
        </IconButton>
        <button type="button" className="account-button relative" aria-label={`Account menu for ${displayName}${unreadTicketCount > 0 ? `, ${unreadTicketCount} unread ticket notification${unreadTicketCount === 1 ? '' : 's'}` : ''}`} aria-haspopup="menu" aria-expanded={accountMenuOpen} onClick={() => onAccountMenuOpenChange(!accountMenuOpen)}>
          <span className="hidden max-w-[160px] truncate text-sm text-slate-200 md:inline">{displayName}</span>
          <span className="avatar relative" aria-hidden="true">
            {initials}
            {unreadTicketCount > 0 && (
              <span
                aria-hidden="true"
                className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-[var(--surface-panel)]"
              />
            )}
          </span>
          <ChevronDown size={14} className="text-slate-400" aria-hidden="true" />
        </button>
        {accountMenuOpen && (
          <div role="menu" aria-label="Account" className="menu absolute right-0 top-[calc(100%+6px)] z-50 w-52 p-1.5">
            <div className="border-b border-white/[0.08] px-3 py-2">
              <p className="text-xs text-slate-400">Signed in as</p>
              <p className="truncate text-sm font-medium text-slate-100">{displayName}</p>
            </div>
            {isAdmin && <button type="button" role="menuitem" className="menu-item mt-1 text-slate-200 hover:bg-white/[0.06]" onClick={menuAction(onOpenUsers)}><Rows3 size={16} aria-hidden="true" /> Users</button>}
            {isAdmin && <button type="button" role="menuitem" className="menu-item mt-1 text-slate-200 hover:bg-white/[0.06]" onClick={menuAction(onOpenFeatureAccess)}><LockKeyhole size={16} aria-hidden="true" /> Feature Access</button>}
            {isAdmin && <button type="button" role="menuitem" className="menu-item mt-1 text-slate-200 hover:bg-white/[0.06]" onClick={menuAction(onOpenAudit)}><ShieldCheck size={16} aria-hidden="true" /> Audit log</button>}
            <button type="button" role="menuitem" className="menu-item mt-1 text-slate-200 hover:bg-white/[0.06]" onClick={menuAction(onOpenTickets)}>
              <MessageSquare size={16} aria-hidden="true" />
              <span className="flex-1 text-left">Tickets</span>
              {unreadTicketCount > 0 && (
                <span className="rounded-full bg-rose-500/90 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white">
                  {unreadTicketCount}
                </span>
              )}
            </button>
            <button type="button" role="menuitem" className="menu-item mt-1 text-slate-200 hover:bg-white/[0.06]" onClick={menuAction(toggleTheme)}>
              {theme === 'dark' ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
              {theme === 'dark' ? 'Light mode' : 'Dark mode'}
            </button>
            <button type="button" role="menuitem" className="menu-item mt-1 text-slate-200 hover:bg-white/[0.06]" onClick={menuAction(onOpenChangePassword)}><LockKeyhole size={16} aria-hidden="true" /> Change password</button>
            <button type="button" role="menuitem" className="menu-item mt-1 text-rose-200 hover:bg-rose-400/10" onClick={onSignOut}><LogOut size={16} aria-hidden="true" /> Log out</button>
          </div>
        )}
      </div>
    </header>
  );
}
