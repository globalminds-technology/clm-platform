import * as React from 'react';
import { ChevronLeft, ChevronRight, MoreVertical, LogOut, User as UserIcon, Shield, Mail } from 'lucide-react';
import { cn } from '../utils/cn';

export interface SidebarNavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  badge?: string | number;
  active?: boolean;
  onClick: () => void;
}

export interface SidebarUser {
  name: string;
  role: string;
  initials: string;
  email?: string;
}

export interface SidebarProps {
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  brandName: string;
  brandIcon: React.ReactNode;
  items: SidebarNavItem[];
  user?: SidebarUser;
  onLogout?: () => void;
  onOpenProfile?: () => void;
  className?: string;
}

export const Sidebar: React.FC<SidebarProps> = ({
  isCollapsed,
  onToggleCollapse,
  brandName,
  brandIcon,
  items,
  user,
  onLogout,
  onOpenProfile,
  className,
}) => {
  const [isMenuOpen, setIsMenuOpen] = React.useState(false);
  const menuRef = React.useRef<HTMLDivElement>(null);

  // Close dropdown menu when clicking outside
  React.useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    if (isMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isMenuOpen]);
  return (
    <aside
      className={cn(
        'h-[calc(100vh-24px)] sticky top-3 flex flex-col justify-between bg-white rounded-[28px] border border-slate-100 shadow-[0_10px_30px_-4px_rgba(15,23,42,0.04)] transition-all duration-300 ease-in-out shrink-0 z-30 select-none',
        isCollapsed ? 'w-[72px] p-2.5' : 'w-64 p-3.5',
        className,
      )}
    >
      <div>
        {/* =================================================================== */}
        {/* Top Header & Collapse Toggle                                        */}
        {/* =================================================================== */}
        {isCollapsed ? (
          <div className="flex flex-col items-center pb-3.5 mb-3 border-b border-slate-100 gap-2">
            {/* Centered Brand Icon */}
            <div className="h-11 w-11 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-blue-500/20 shrink-0">
              {brandIcon}
            </div>

            {/* Centered Expand Button */}
            <button
              onClick={onToggleCollapse}
              className="h-6 w-6 rounded-full bg-slate-50 hover:bg-slate-100 text-slate-500 hover:text-slate-900 flex items-center justify-center border border-slate-200 transition-colors shadow-xs"
              title="Expand sidebar"
              aria-label="Expand sidebar"
            >
              <ChevronRight className="h-3 w-3" />
            </button>
          </div>
        ) : (
                <div className="flex items-center justify-between gap-2 pb-4 mb-3 border-b border-slate-100 px-1 min-h-[48px]">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div className="h-10 w-10 shrink-0 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-blue-500/20 overflow-hidden">
                      {brandIcon}
                    </div>
                    <div className="min-w-0 flex-1 flex flex-col justify-center">
                      <h1
                        className="font-extrabold text-[15px] leading-snug tracking-tight text-[#0F172A] line-clamp-2 break-words"
                        title={brandName}
                      >
                        {brandName}
                      </h1>
                    </div>
                  </div>

                {/* Collapse Button */}
                <button
                  onClick={onToggleCollapse}
                  className="h-8 w-8 rounded-full bg-slate-50 hover:bg-slate-100 text-slate-500 hover:text-slate-900 flex items-center justify-center border border-slate-200 transition-colors shadow-xs shrink-0"
                  title="Collapse sidebar"
                  aria-label="Collapse sidebar"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
              </div>
        )}

              {/* =================================================================== */}
              {/* Navigation Items (Perfect Center Alignment & Squircles)              */}
              {/* =================================================================== */}
              <nav className="space-y-1">
                {items.map(item => {
                  return (
                    <button
                      key={item.id}
                      onClick={item.onClick}
                      title={isCollapsed ? item.label : undefined}
                      className={cn(
                        'transition-all duration-200 relative group flex items-center',
                        isCollapsed
                          ? 'w-11 h-11 mx-auto justify-center rounded-2xl p-0'
                          : 'w-full py-2.5 px-3.5 justify-between rounded-2xl text-sm font-semibold',
                        item.active
                          ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-500/25'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50',
                      )}
                    >
                      {/* Icon wrapper with optional absolute pip badge */}
                      <div className="relative flex items-center justify-center shrink-0">
                        <span className="h-5 w-5 flex items-center justify-center">{item.icon}</span>

                        {/* Collapsed Absolute Badge Pip */}
                        {isCollapsed && item.badge !== undefined && (
                          <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center shadow-xs border border-white">
                            {item.badge}
                          </span>
                        )}
                      </div>

                      {/* Expanded Label and Pill Badge */}
                      {!isCollapsed && (
                        <div className="flex items-center justify-between flex-1 min-w-0 ml-3">
                          <span className="truncate">{item.label}</span>
                          {item.badge !== undefined && (
                            <span
                              className={cn(
                                'px-2 py-0.5 rounded-full text-[11px] font-bold shrink-0 ml-2',
                                item.active ? 'bg-white/20 text-white' : 'bg-blue-600 text-white',
                              )}
                            >
                              {item.badge}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Collapsed Hover Tooltip */}
                      {isCollapsed && (
                        <div className="absolute left-full ml-3 px-3 py-1.5 bg-[#0F172A] text-white text-xs font-medium rounded-xl shadow-lg whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity z-50">
                          {item.label} {item.badge !== undefined && `(${item.badge})`}
                        </div>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>

            {/* =================================================================== */}
            {/* User Capsule at Bottom with More Button & Dropdown Menu              */}
            {/* =================================================================== */}
            {user && (
              <div className="pt-3 border-t border-slate-100 relative" ref={menuRef}>
                {/* Popover Profile & Actions Card */}
                {isMenuOpen && (
                  <div
                    className={cn(
                      'absolute bottom-full mb-2 bg-white rounded-2xl border border-slate-100 shadow-[0_12px_36px_-6px_rgba(15,23,42,0.12)] p-3 z-50 animate-in fade-in zoom-in-95 duration-150',
                      isCollapsed ? 'left-0 w-64' : 'left-0 right-0',
                    )}
                  >
                    {/* User Profile Header */}
                    <div className="flex items-start gap-2.5 pb-2.5 mb-2 border-b border-slate-100">
                      <div className="h-10 w-10 rounded-full bg-blue-600 text-white font-bold text-sm flex items-center justify-center shrink-0 shadow-xs">
                        {user.initials}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-extrabold text-[#0F172A] truncate leading-tight">
                          {user.name}
                        </div>
                        {user.email && (
                          <div className="text-[11px] text-slate-500 truncate mt-0.5 flex items-center gap-1">
                            <Mail className="h-3 w-3 shrink-0 text-slate-400" />
                            <span className="truncate">{user.email}</span>
                          </div>
                        )}
                        <div className="text-[10px] font-bold text-blue-600 uppercase tracking-wider mt-1 flex items-center gap-1">
                          <Shield className="h-3 w-3 shrink-0" />
                          <span>{user.role}</span>
                        </div>
                      </div>
                    </div>

                    {/* Action Items */}
                    <div className="space-y-1">
                      {onOpenProfile && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsMenuOpen(false);
                            onOpenProfile();
                          }}
                          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors text-left cursor-pointer"
                        >
                          <UserIcon className="h-3.5 w-3.5 text-slate-500" />
                          <span>Profile & Account</span>
                        </button>
                      )}

                      {onLogout && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsMenuOpen(false);
                            onLogout();
                          }}
                          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 hover:text-rose-700 transition-colors text-left cursor-pointer"
                        >
                          <LogOut className="h-3.5 w-3.5 text-rose-500" />
                          <span>Log Out</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Bottom User Bar */}
                <div
                  className={cn(
                    'flex items-center rounded-2xl transition-colors',
                    isCollapsed ? 'justify-center p-0' : 'p-1.5 justify-between hover:bg-slate-50',
                  )}
                >
                  <div
                    onClick={() => setIsMenuOpen(!isMenuOpen)}
                    className={cn(
                      'flex items-center gap-2.5 min-w-0 cursor-pointer flex-1',
                      isCollapsed && 'justify-center',
                    )}
                    title={isCollapsed ? `${user.name} (${user.role})` : undefined}
                  >
                    <div className="h-9 w-9 rounded-full bg-blue-600 text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-xs">
                      {user.initials}
                    </div>
                    {!isCollapsed && (
                      <div className="min-w-0 flex-1 text-left">
                        <div className="text-xs font-bold text-[#0F172A] truncate leading-tight">
                          {user.name}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate mt-0.5">{user.role}</div>
                      </div>
                    )}
                  </div>

                  {/* More Options Button */}
                  {!isCollapsed && (
                    <button
                      type="button"
                      onClick={() => setIsMenuOpen(!isMenuOpen)}
                      className={cn(
                        'h-7 w-7 rounded-xl flex items-center justify-center transition-colors shrink-0 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 cursor-pointer',
                        isMenuOpen && 'bg-slate-200/80 text-slate-900',
                      )}
                      title="User settings and logout"
                      aria-label="User settings and logout"
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </aside>
        );
};
