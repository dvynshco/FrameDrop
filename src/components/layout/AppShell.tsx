import { useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Scissors,
  Users,
  Film,
  SlidersHorizontal,
  Music,
  Upload,
  Calendar,
  BarChart3,
  TrendingUp,
  Cpu,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
  Plus,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, group: 'Workspace' },
  { to: '/create', label: 'Create Clips', icon: Scissors, group: 'Workspace' },
  { to: '/streamers', label: 'Streamers', icon: Users, group: 'Workspace' },
  { to: '/library', label: 'Video Library', icon: Film, group: 'Workspace' },
  { to: '/editor', label: 'Editor', icon: SlidersHorizontal, group: 'Production' },
  { to: '/audio', label: 'Audio Library', icon: Music, group: 'Production' },
  { to: '/publishing', label: 'Publishing', icon: Upload, group: 'Distribution' },
  { to: '/calendar', label: 'Content Calendar', icon: Calendar, group: 'Distribution' },
  { to: '/analytics', label: 'Analytics', icon: BarChart3, group: 'Distribution' },
  { to: '/research', label: 'Niche Research', icon: TrendingUp, group: 'Intelligence' },
  { to: '/ai-settings', label: 'AI Settings', icon: Cpu, group: 'Configuration' },
  { to: '/settings', label: 'Settings', icon: Settings, group: 'Configuration' },
];

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Dashboard',
  '/create': 'Create Clips',
  '/streamers': 'Streamers',
  '/library': 'Video Library',
  '/editor': 'Editor',
  '/audio': 'Audio Library',
  '/publishing': 'Publishing',
  '/calendar': 'Content Calendar',
  '/analytics': 'Analytics',
  '/research': 'Niche Research',
  '/ai-settings': 'AI Settings',
  '/settings': 'Settings',
};

export function AppShell({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const currentBasePath = '/' + (location.pathname.split('/')[1] || '');
  const pageTitle = ROUTE_TITLES[currentBasePath] || 'FrameDrop';

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#0B0B0F] text-[#F4F4F7]">
      {/* Collapsible Sidebar */}
      <aside
        className={`${
          collapsed ? 'w-[68px]' : 'w-[244px]'
        } flex shrink-0 flex-col border-r border-[#252532] bg-[#121218] transition-[width] duration-200 ease-out`}
      >
        <div className="flex h-14 items-center justify-between border-b border-[#252532] px-4">
          {!collapsed && (
            <button
              onClick={() => navigate('/')}
              className="font-display text-lg font-bold tracking-tight text-[#F4F4F7] whitespace-nowrap shrink-0 cursor-pointer"
            >
              FrameDrop
            </button>
          )}
          <button
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#A1A1B2] hover:bg-[#191922] hover:text-[#F4F4F7] transition-colors cursor-pointer"
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#8B5CF6]/15 text-[#DDD6FE]'
                      : 'text-[#A1A1B2] hover:bg-[#191922] hover:text-[#F4F4F7]'
                  } ${collapsed ? 'justify-center px-0' : ''}`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-[#252532] p-3">
          {!collapsed && user && (
            <div className="mb-2 px-2">
              <div className="truncate text-sm font-medium text-[#F4F4F7]">{user.displayName}</div>
              <div className="truncate text-xs text-[#717182]">{user.email}</div>
            </div>
          )}
          <button
            onClick={() => void logout()}
            title="Sign out"
            className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-[#A1A1B2] hover:bg-[#191922] hover:text-[#F4F4F7] transition-colors cursor-pointer ${
              collapsed ? 'justify-center px-0' : ''
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!collapsed && <span className="whitespace-nowrap">Sign out</span>}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-14 shrink-0 items-center justify-between gap-8 border-b border-[#252532] bg-[#0B0B0F] px-6">
          <div className="flex min-w-0 items-center gap-2 text-sm">
            <span className="text-[#717182] whitespace-nowrap">FrameDrop</span>
            <span className="text-[#3A3A4D]">/</span>
            <h1 className="truncate font-display text-sm font-semibold text-[#F4F4F7]">{pageTitle}</h1>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={() => navigate('/create')}
              className="flex items-center gap-1.5 rounded-md bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              New Clip Job
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto bg-[#0B0B0F] px-6 py-6">
          <div className="mx-auto max-w-[1380px]">{children}</div>
        </main>
      </div>
    </div>
  );
}
