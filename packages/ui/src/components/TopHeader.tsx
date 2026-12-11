import * as React from 'react';
import { Search, Bell, ChevronDown, LogOut, User as UserIcon, Shield } from 'lucide-react';
import { cn } from '../utils/cn';
import { usePhoneLayout, useShortLandscape } from '../hooks/usePhoneLayout';
import { OriginAwarePopover } from './OriginAwarePopover';

export interface HeaderProfile {
  name: string;
  role: string;
  initials: string;
  email?: string;
}

export interface TopHeaderProps {
  icon?: React.ReactNode;
  title: string;
  /** Compact label used below `sm`, where the full title would wrap. */
  mobileTitle?: string;
  subtitle?: string;
  infoIcon?: React.ReactNode;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  unreadNotifications?: boolean;
  userInitials?: string;
  showProfileMenu?: boolean;
  actionButton?: React.ReactNode;
  /** Mobile account menu (the sidebar is hidden below `lg`). */
  profile?: HeaderProfile;
  onOpenProfile?: () => void;
  onLogout?: () => void;
  className?: string;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  icon,
  title,
  mobileTitle,
  subtitle,
  infoIcon,
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Search...',
  unreadNotifications = false,
  userInitials = 'AD',
  showProfileMenu = false,
  actionButton,
  profile,
  onOpenProfile,
  onLogout,
  className,
}) => {
  const isPhone = usePhoneLayout();
  const isShort = useShortLandscape();
  const profileMenu = profile ? (
    <div className="py-1 space-y-0.5 min-w-[180px]">
      <div className="px-3 py-2 border-b border-slate-100">
        <div className="text-xs font-bold text-slate-900 truncate">{profile.name}</div>
        {profile.email && (
          <div className="text-[11px] text-slate-500 truncate mt-0.5">{profile.email}</div>
        )}
        <div className="text-[10px] font-bold text-blue-600 uppercase tracking-wider mt-1 flex items-center gap-1">
          <Shield className="h-3 w-3" />
          {profile.role}
        </div>
      </div>
      {onOpenProfile && (
        <button
          type="button"
          onClick={() => onOpenProfile()}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors text-left"
        >
          <UserIcon className="h-3.5 w-3.5 text-slate-500" />
          <span>Profile &amp; Account</span>
        </button>
      )}
      {onLogout && (
        <button
          type="button"
          onClick={() => onLogout()}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 hover:text-rose-700 transition-colors text-left"
        >
          <LogOut className="h-3.5 w-3.5 text-rose-500" />
          <span>Log Out</span>
        </button>
      )}
    </div>
  ) : null;

  return (
    <header
      className={cn(
        'py-1 flex items-center justify-between pr-3 shrink-0',
        isShort
          ? 'min-h-12 flex-nowrap gap-2 mb-2'
          : 'min-h-16 flex-wrap gap-3 mb-4',
        className,
      )}
    >
      <div className="flex items-center gap-3 min-w-0 flex-1">
        {icon && (
          <div className="hidden sm:flex h-10 w-10 rounded-2xl bg-white border border-slate-100 items-center justify-center text-blue-600 shadow-xs shrink-0">
            {icon}
          </div>
        )}
        <div className="min-w-0 flex items-center gap-2">
          <h2 className="text-base sm:text-xl font-extrabold tracking-tight text-[#0F172A] leading-tight truncate">
            {mobileTitle ? (
              <>
                <span className="lg:hidden">{mobileTitle}</span>
                <span className="hidden lg:inline">{title}</span>
              </>
            ) : (
              title
            )}
          </h2>
          {infoIcon}
          {subtitle && !isShort && (
            <p className="text-xs text-slate-500 font-medium leading-snug">{subtitle}</p>
          )}
        </div>
      </div>

      {onSearchChange && (
        <div
          className={cn(
            'relative',
            isShort ? 'order-2 w-40 shrink-0' : 'order-3 basis-full lg:order-2 lg:basis-auto',
          )}
        >
          <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder={searchPlaceholder}
            value={searchValue}
            onChange={e => onSearchChange(e.target.value)}
            className={cn(
              'pl-9 pr-4 py-2 bg-white rounded-full text-xs border border-slate-200 placeholder-slate-400 focus:outline-none focus:border-blue-600 shadow-xs',
              isShort ? 'w-full' : 'w-full lg:w-56 xl:w-72',
            )}
          />
        </div>
      )}

      <div
        className={cn(
          'flex items-center gap-2 sm:gap-3',
          isShort ? 'order-3' : 'order-2 lg:order-3',
        )}
      >
        <button
          className="h-9 w-9 rounded-full bg-white border border-slate-100 flex items-center justify-center text-slate-600 hover:text-slate-900 relative shadow-xs"
          title="Notifications"
          aria-label="Notifications"
        >
          <Bell className="h-4 w-4" />
          {unreadNotifications && (
            <span className="absolute top-2 right-2 h-2 w-2 rounded-full bg-blue-600" />
          )}
        </button>

        {profile && profileMenu && isPhone && (
          <div>
            <OriginAwarePopover placement="bottom" offset={8} width={230} content={profileMenu}>
              {({ ref, toggle }) => (
                <button
                  ref={ref as React.RefObject<HTMLButtonElement>}
                  type="button"
                  onClick={toggle}
                  aria-label="Account menu"
                  className="h-9 w-9 rounded-full bg-blue-600 text-white font-bold text-xs flex items-center justify-center shadow-xs"
                >
                  {profile.initials}
                </button>
              )}
            </OriginAwarePopover>
          </div>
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
