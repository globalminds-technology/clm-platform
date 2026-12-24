import * as React from 'react';
import { Search, Bell, ChevronDown } from 'lucide-react';
import { cn } from '../utils/cn';

export interface TopHeaderProps {
  icon?: React.ReactNode;
  title: string;
  subtitle?: string;
  infoIcon?: React.ReactNode;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  unreadNotifications?: boolean;
  /** Replaces the plain bell with your own (for example a bell that lists notifications). */
  notificationSlot?: React.ReactNode;
  userInitials?: string;
  showProfileMenu?: boolean;
  actionButton?: React.ReactNode;
  className?: string;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  icon,
  title,
  subtitle,
  infoIcon,
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Search...',
  unreadNotifications = false,
  notificationSlot,
  userInitials = 'AD',
  showProfileMenu = false,
  actionButton,
  className,
}) => {
  return (
    <header className={cn('min-h-16 py-1 flex flex-wrap items-center justify-between gap-3 mb-4 pr-3 shrink-0', className)}>
      <div className="flex items-center gap-3 min-w-0">
        {icon && (
          <div className="h-10 w-10 rounded-2xl bg-white border border-slate-100 flex items-center justify-center text-blue-600 shadow-xs shrink-0">
            {icon}
          </div>
        )}
        <div className="min-w-0 flex items-center gap-2">
          <h2 className="text-xl font-extrabold tracking-tight text-[#0F172A] leading-tight">{title}</h2>
          {infoIcon}
          {subtitle && <p className="text-xs text-slate-500 font-medium leading-snug">{subtitle}</p>}
        </div>
      </div>

      <div className="flex items-center gap-3">
        {onSearchChange && (
          <div className="relative">
            <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder={searchPlaceholder}
              value={searchValue}
              onChange={e => onSearchChange(e.target.value)}
              className="w-56 xl:w-72 pl-9 pr-4 py-2 bg-white rounded-full text-xs border border-slate-200 placeholder-slate-400 focus:outline-none focus:border-blue-600 shadow-xs"
            />
          </div>
        )}

        {notificationSlot ?? (
          <button
            className="h-9 w-9 rounded-full bg-white border border-slate-100 flex items-center justify-center text-slate-600 hover:text-slate-900 relative shadow-xs"
            title="Notifications"
          >
            <Bell className="h-4 w-4" />
            {unreadNotifications && (
              <span className="absolute top-2 right-2 h-2 w-2 rounded-full bg-blue-600" />
            )}
          </button>
        )}

        {showProfileMenu && (
          <div className="flex items-center gap-2 pl-1 pr-2 py-1 bg-white rounded-full border border-slate-100 shadow-xs cursor-pointer">
            <div className="h-7 w-7 rounded-full bg-blue-600 text-white font-bold text-xs flex items-center justify-center">
              {userInitials}
            </div>
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          </div>
        )}

        {actionButton}
      </div>
    </header>
  );
};

