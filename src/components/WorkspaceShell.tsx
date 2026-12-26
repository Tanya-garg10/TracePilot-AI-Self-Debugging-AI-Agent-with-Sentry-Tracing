import { useState, type ReactNode } from 'react';
import {
  Activity,
  BarChart3,
  FlaskConical,
  GitBranch,
  Home,
  LayoutDashboard,
  Menu,
  Play,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { ConfigStatus, PageId } from '../types';

interface WorkspaceShellProps {
  activePage: PageId;
  onNavigate: (page: PageId) => void;
  config: ConfigStatus | null;
  children: ReactNode;
}

const NAV_ITEMS: Array<{ id: PageId; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'playground', label: 'Agent Playground', icon: Play },
  { id: 'traces', label: 'Execution Traces', icon: GitBranch },
  { id: 'intelligence', label: 'Failure Intelligence', icon: ShieldAlert },
  { id: 'lab', label: 'Optimization Lab', icon: FlaskConical },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
];

const PAGE_TITLES: Record<PageId, { title: string; subtitle: string }> = {
  landing: { title: 'TracePilot AI', subtitle: 'Observe. Diagnose. Optimize.' },
  overview: {
    title: 'Overview Dashboard',
    subtitle: 'Measured agent telemetry stored in SQLite and exported to Sentry Agent Tracing.',
  },
  playground: {
    title: 'Agent Playground',
    subtitle: 'Run real research tasks, inspect tool execution steps, and compare modes live.',
  },
  traces: {
    title: 'Execution Traces',
    subtitle: 'Inspect hierarchical gen_ai span waterfalls, attributes, latencies, and failures.',
  },
  intelligence: {
    title: 'Failure Intelligence',
    subtitle: 'Automated diagnostics derived strictly from recorded agent executions.',
  },
  lab: {
    title: 'Optimization Lab',
    subtitle: 'Benchmark identical tasks across Baseline and Optimized strategies side by side.',
  },
  analytics: {
    title: 'Analytics',
    subtitle: 'Token trends, latency distributions, tool success rates, and estimated API costs.',
  },
};

export function WorkspaceShell({ activePage, onNavigate, config, children }: WorkspaceShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const meta = PAGE_TITLES[activePage];

  const handleNav = (page: PageId) => {
    onNavigate(page);
    setMobileOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#141624] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 border-r border-[#E7E4DC] bg-[#FFFFFF]">
        <div className="px-6 py-5 border-b border-[#E7E4DC] flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-gradient-brand flex items-center justify-center text-white shrink-0">
            <Activity className="w-4 h-4" />
          </div>
          <button
            type="button"
            onClick={() => handleNav('landing')}
            className="font-display font-bold text-lg tracking-tight text-[#141624] cursor-pointer whitespace-nowrap"
          >
            TracePilot AI
          </button>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1" aria-label="Workspace navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#F2F0FE] text-[#4C38D6]'
                    : 'text-[#4D5366] hover:bg-[#F4F2ED] hover:text-[#141624]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="px-5 py-4 border-t border-[#E7E4DC] space-y-3">
          {config && (
            <div className="text-xs text-[#70768A] space-y-1">
              <div className="font-medium text-[#4D5366] truncate">{config.provider_label}</div>
              <div className="font-mono text-[11px] truncate">{config.active_model}</div>
              <div className="text-[11px]">
                Sentry DSN: {config.sentry_configured ? 'Connected (100%)' : 'Local capture only'}
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => handleNav('landing')}
            className="w-full flex items-center gap-2 text-xs font-medium text-[#4D5366] hover:text-[#141624] transition-colors cursor-pointer pt-1"
          >
            <Home className="w-3.5 h-3.5" />
            <span>Back to Home</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#141624]/30 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-white h-full border-r border-[#E7E4DC] flex flex-col">
            <div className="px-5 py-4 border-b border-[#E7E4DC] flex items-center justify-between">
              <span className="font-display font-bold text-lg text-[#141624]">TracePilot AI</span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="p-2 text-[#4D5366] hover:text-[#141624] cursor-pointer"
                aria-label="Close navigation"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNav(item.id)}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                      active ? 'bg-[#F2F0FE] text-[#4C38D6]' : 'text-[#4D5366] hover:bg-[#F4F2ED]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="px-5 py-4 border-t border-[#E7E4DC]">
              <button
                type="button"
                onClick={() => handleNav('landing')}
                className="flex items-center gap-2 text-xs font-medium text-[#4D5366] cursor-pointer"
              >
                <Home className="w-3.5 h-3.5" />
                <span>Back to Home</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 bg-[#FAF9F6]/90 backdrop-blur-md border-b border-[#E7E4DC] px-5 lg:px-8 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-2 text-[#4D5366] hover:text-[#141624] cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display font-bold text-lg lg:text-xl text-[#141624] truncate">
                {meta.title}
              </h1>
              <p className="text-xs text-[#70768A] truncate hidden sm:block">{meta.subtitle}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleNav(activePage === 'playground' ? 'lab' : 'playground')}
            className="px-4 py-2 text-xs font-semibold text-white bg-gradient-brand rounded-lg hover:opacity-95 transition-opacity cursor-pointer whitespace-nowrap shrink-0"
          >
            {activePage === 'playground' ? 'Open Lab' : 'New Agent Run'}
          </button>
        </header>

        <main className="flex-1 px-5 lg:px-8 py-6 lg:py-8 max-w-[1440px] w-full mx-auto animate-fade-rise">
          {children}
        </main>
      </div>
    </div>
  );
}
