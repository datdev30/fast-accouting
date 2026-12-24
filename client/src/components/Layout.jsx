import React, { useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { LayoutDashboard, Users, Calculator, FileText, ChevronLeft, ChevronRight, LogOut, BarChart3, Info, BookOpen, DatabaseBackup, History, Settings as SettingsIcon, CalendarRange, Loader2 } from 'lucide-react';
import { clsx } from 'clsx';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import { useWorkingYear } from '../context/WorkingYearContext';
import { getAppInfo } from '../services/api';
import AppBrandLogo from './AppBrandLogo';
import { initialsOf } from '../utils/initials';
import SelectMenu from './SelectMenu';
import { runPendingTour } from '../utils/tours';

/* Bottom tab bar — mọi thiết bị cảm ứng (điện thoại + tablet mọi cỡ) và màn < lg.
   Tab Cài đặt gom mọi trang còn lại (danh sách nằm trong trang /settings). */
const TAB_ITEMS = [
    { to: '/overview', icon: LayoutDashboard, label: 'Tổng quan', end: true },
    { to: '/transactions', icon: FileText, label: 'Giao dịch' },
    { to: '/customers', icon: Users, label: 'Khách hàng' },
    { to: '/reports', icon: BarChart3, label: 'Báo cáo' },
    {
        to: '/settings', icon: SettingsIcon, label: 'Cài đặt',
        also: ['/info', '/guide', '/interest-configs', '/bank-account-config', '/system-notification-config', '/users', '/backup-data', '/audit-log'],
    },
];

const TabBar = () => {
    const location = useLocation();
    const activeIndex = TAB_ITEMS.findIndex(({ to, end, also = [] }) => (end
        ? location.pathname === to
        : [to, ...also].some((p) => location.pathname === p || location.pathname.startsWith(`${p}/`))));

    return (
        <nav
            className="tabbar"
            aria-label="Điều hướng nhanh"
            data-active={activeIndex >= 0}
            style={{ '--tab-count': TAB_ITEMS.length, '--tab-index': Math.max(activeIndex, 0) }}
        >
            {TAB_ITEMS.map(({ to, icon, label }, index) => {
                const Icon = icon;
                const isActive = index === activeIndex;
                return (
                    <Link
                        key={to}
                        to={to}
                        className="tabbar__item"
                        aria-current={isActive ? 'page' : undefined}
                    >
                        <Icon size={22} strokeWidth={isActive ? 2.4 : 2} className="shrink-0" />
                        <span className="sr-only">{label}</span>
                    </Link>
                );
            })}
        </nav>
    );
};

const greeting = () => {
    const h = new Date(Date.now() + 7 * 3600_000).getUTCHours();
    if (h < 11) return 'Chào buổi sáng';
    if (h < 13) return 'Chào buổi trưa';
    if (h < 18) return 'Chào buổi chiều';
    return 'Chào buổi tối';
};

const NavItem = ({ to, icon, label, collapsed, onClick, end }) => {
    const Icon = icon;
    const location = useLocation();
    const isActive = end
        ? location.pathname === to
        : location.pathname === to || location.pathname.startsWith(`${to}/`);

    return (
        <Link
            to={to}
            onClick={onClick}
            className={clsx(
                "group flex items-center gap-2 rounded-full transition-colors duration-200 mx-1 min-h-[var(--tap-min)] lg:min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2",
                isActive
                    ? "bg-ink text-white"
                    : "text-slate-600 hover:bg-slate-50 hover:text-ink",
                collapsed ? "justify-center px-2" : "px-4 py-2"
            )}
            title={collapsed ? label : undefined}
            aria-current={isActive ? "page" : undefined}
        >
            <Icon 
                size={18} 
                strokeWidth={2}
                className={clsx(
                    "flex-shrink-0 transition-transform group-hover:scale-105 w-[18px] h-[18px]", 
                    isActive && "text-white"
                )} 
            />
            {!collapsed && <span className="font-medium flex-1 whitespace-nowrap overflow-hidden transition-all duration-300 text-sm">{label}</span>}
            {!collapsed && isActive && <ChevronRight size={16} className="opacity-50 flex-shrink-0" />}
        </Link>
    );
};

export default function Layout() {
    const { user, logout } = useAuth();
    const { year: workingYear, availableYears, isAdmin: yearAdmin, setYear, isChanging } = useWorkingYear();
    const location = useLocation();

    useEffect(() => {
        runPendingTour(location.pathname);
    }, [location.pathname]);

    const { data: appInfo } = useQuery({
        queryKey: ['app-info'],
        queryFn: getAppInfo,
        staleTime: 5 * 60 * 1000 // cache for 5 minutes
    });

    const navigate = useNavigate();
    const [isSidebarOpen, setIsSidebarOpen] = useState(true);

    const userDisplayName = (user?.displayName || user?.username || 'User').trim();
    const userInitials = initialsOf(userDisplayName);

    const handleLogout = () => {
        logout();
        navigate('/login');
    };

    /* <lg (điện thoại + tablet): chỉ bottom tab
       lg+ (≥1024): sidebar cố định, thu/mở theo isSidebarOpen */
    const navCollapsed = !isSidebarOpen;
    const isExpanded = isSidebarOpen;

    return (
        <div className="accounting-app flex h-dvh bg-canvas font-sans overflow-x-hidden max-w-full"
            // Keep every route and its scroll surface below the Android system bar.
            style={{ paddingTop: 'var(--safe-t)' }}>
            <a href="#main-content" className="skip-link">
                Bỏ qua, tới nội dung chính
            </a>

            {/* Sidebar */}
            <aside
                id="app-sidebar"
                className={clsx(
                    'relative m-4 mr-0 hidden desk:flex flex-col rounded-[2rem] bg-white border border-slate-200 shadow-lift transition-all duration-300 ease-in-out',
                    isSidebarOpen ? 'lg:w-56 xl:w-60' : 'lg:w-[4.5rem]'
                )}
                aria-label="Điều hướng chính"
            >
                {/* Toggle — desktop only */}
                <button
                    type="button"
                    onClick={() => setIsSidebarOpen(!isSidebarOpen)}
                    className="hidden lg:flex absolute -right-2 top-7 bg-white border border-slate-200 p-1 rounded-full text-slate-400 hover:text-ink hover:border-slate-300 shadow-sm z-20 transition-colors w-7 h-7 items-center justify-center"
                    aria-expanded={isSidebarOpen}
                    aria-controls="app-sidebar"
                    aria-label={isSidebarOpen ? 'Thu gọn menu' : 'Mở rộng menu'}
                >
                    {isSidebarOpen ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
                </button>

                <div className={clsx('hidden lg:flex lg:justify-center lg:px-4 xl:px-5 xl:py-5', isExpanded ? '' : 'lg:pb-3')}>
                    {isExpanded ? (
                        <div className="flex w-full justify-center">
                            <AppBrandLogo
                                variant="full"
                                alt={appInfo?.name || 'FastAccounting'}
                                className="h-10 max-h-11 w-auto max-w-[min(100%,11rem)] object-contain"
                            />
                        </div>
                    ) : (
                        <div className="flex w-full justify-center">
                            <AppBrandLogo
                                variant="mark"
                                alt={appInfo?.name || 'FastAccounting'}
                                className="h-9 w-9 rounded-lg"
                                fallbackClassName="h-9 w-9 text-sm shadow-md shadow-blue-200/80"
                            />
                        </div>
                    )}
                </div>

                <div className="px-3 lg:px-4 xl:px-5 mb-3">
                    <div className="h-px bg-slate-100"></div>
                </div>

                {/* Một ô chọn, không phải hộp lồng hộp: trước đây nhãn và select
                    nằm trong một khung viền riêng nên chồng hai lớp viền cho cùng
                    một điều khiển. Select dùng primitive .select để ăn theo token
                    --field-h / --field-fs như mọi ô nhập khác trong app. */}
                {isExpanded && (
                    <div className="mx-2.5 mb-3">
                        <label
                            htmlFor="sidebar-working-year"
                            className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500"
                        >
                            <CalendarRange size={13} />
                            Năm làm việc
                        </label>
                        {yearAdmin ? (
                            <SelectMenu
                                id="sidebar-working-year"
                                value={workingYear}
                                onChange={(y) => setYear(Number(y))}
                                disabled={isChanging}
                                ariaLabel="Chọn năm làm việc"
                                sheetTitle="Năm làm việc"
                                buttonClassName="font-mono text-base font-bold tracking-wide text-slate-900"
                                trailing={isChanging ? <Loader2 size={15} className="animate-spin text-blue-500" /> : null}
                                    options={[
                                        ...availableYears.map((y) => ({ value: y, label: String(y) })),
                                        ...(availableYears.includes(workingYear + 1)
                                            ? []
                                            : [{ value: workingYear + 1, label: String(workingYear + 1), hint: 'mới' }]),
                                    ]}
                            />
                        ) : (
                            /* Không phải admin thì vẫn giữ nguyên hình khối của ô chọn
                               để cột bên trái không bị hụt một khoảng khi đổi vai trò */
                            <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 px-3 font-mono text-base font-bold tracking-wide text-slate-700" style={{ minHeight: 'var(--field-h)' }}>
                                {workingYear}
                            </div>
                        )}
                    </div>
                )}

                {!isExpanded && (
                    <div
                        className="mx-1.5 mb-2 flex justify-center"
                        title={`Năm làm việc ${workingYear}`}
                    >
                        {/* Rail hẹp: hiện đủ bốn chữ số, '25' dễ đọc nhầm thành thứ khác */}
                        <span className="rounded-md bg-slate-100 px-1.5 py-1 font-mono text-[11px] font-bold leading-none tracking-tight text-ink">
                            {workingYear}
                        </span>
                    </div>
                )}

                <nav className="flex-1 space-y-1 px-2 overflow-y-auto" aria-label="Trang">
                    <NavItem to="/overview" icon={LayoutDashboard} label="Tổng quan" collapsed={navCollapsed} end />
                    <NavItem to="/transactions" icon={FileText} label="Giao dịch" collapsed={navCollapsed} />
                    <NavItem to="/customers" icon={Users} label="Khách hàng" collapsed={navCollapsed} />
                    <NavItem to="/interest-configs" icon={Calculator} label="Cấu hình lãi suất" collapsed={navCollapsed} />
                    <NavItem to="/reports" icon={BarChart3} label="Báo cáo" collapsed={navCollapsed} />
                    {user?.role === 'ADMIN' && (
                        <>
                            <NavItem to="/users" icon={Users} label="Người dùng" collapsed={navCollapsed} />
                            <NavItem to="/backup-data" icon={DatabaseBackup} label="Sao lưu dữ liệu" collapsed={navCollapsed} />
                            <NavItem to="/audit-log" icon={History} label="Nhật ký thao tác" collapsed={navCollapsed} />
                        </>
                    )}
                    <NavItem to="/settings" icon={SettingsIcon} label="Cài đặt" collapsed={navCollapsed} />
                    <NavItem to="/info" icon={Info} label="Thông tin" collapsed={navCollapsed} />
                    <NavItem to="/guide" icon={BookOpen} label="Hướng dẫn" collapsed={navCollapsed} />
                </nav>

                <div className="p-3 lg:p-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                    <div className={clsx("bg-slate-50 rounded-2xl border border-slate-100 transition-all duration-300", isExpanded ? "p-3" : "p-2 flex justify-center")}>
                        <div className={clsx("flex items-center gap-2", isExpanded ? "" : "justify-center flex-col")}>
                            <div className="w-7 h-7 min-w-7 rounded-full bg-ink text-white flex items-center justify-center font-bold text-[10px] uppercase">
                                {userInitials}
                            </div>

                            {isExpanded ? (
                                <>
                                    <div className="flex-1 overflow-hidden">
                                        <p className="text-xs font-semibold text-slate-800 truncate leading-tight">{userDisplayName}</p>
                                        <div className="mt-1">
                                            <span className={clsx(
                                                "inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold border",
                                                user?.role === 'ADMIN'
                                                    ? "bg-white text-slate-700 border-slate-200"
                                                    : "bg-slate-100 text-slate-600 border-slate-200"
                                            )}>
                                                {user?.role || 'USER'}
                                            </span>
                                        </div>
                                    </div>
                                    <button
                                        onClick={handleLogout}
                                        className="icon-btn hover:bg-red-50 hover:text-red-600"
                                        title="Đăng xuất"
                                        aria-label="Đăng xuất"
                                    >
                                        <LogOut size={15} />
                                    </button>
                                </>
                            ) : (
                                <button
                                    onClick={handleLogout}
                                    className="mt-1.5 icon-btn hover:bg-red-50 hover:text-red-600"
                                    title="Đăng xuất"
                                    aria-label="Đăng xuất"
                                >
                                    <LogOut size={15} />
                                </button>
                            )}
                        </div>
                        {isExpanded && (
                            <div className="text-[10px] text-slate-400 text-center mt-2 font-mono" title={`Updated: ${appInfo?.updated_at}`}>
                                v{appInfo?.version || '...'}
                            </div>
                        )}
                    </div>
                </div>
            </aside>

            {/* Main column */}
            <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
                {location.pathname === '/overview' && <header
                    className="desk:hidden shrink-0 flex items-center gap-3 px-4 pt-3 pb-1 z-30"
                >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink text-sm font-bold text-white">
                        {userInitials}
                    </div>
                    <div className="min-w-0 flex-1">
                        <p className="text-xs text-slate-500">{greeting()}</p>
                        <p className="truncate font-heading font-bold text-slate-900">{userDisplayName}</p>
                    </div>
                    <Link
                        to="/settings"
                        className="chip tabular-nums text-ink"
                        aria-label={`Năm làm việc ${workingYear} — đổi trong Cài đặt`}
                    >
                        <CalendarRange size={14} />
                        {workingYear}
                    </Link>
                </header>}

                <main id="main-content" className="flex-1 flex flex-col overflow-hidden relative min-h-0" tabIndex={-1}>
                    <div
                        id="app-scroll"
                        className="flex-1 overflow-y-auto overflow-x-clip scroll-smooth overscroll-y-contain"
                    >
                        <div
                            className={clsx('mx-auto min-h-full w-full p-3 transition-[max-width] duration-300 sm:p-4 lg:p-6 xl:p-8', navCollapsed ? 'max-w-full' : 'max-w-[1400px]')}
                            style={{ paddingBottom: 'calc(0.75rem + var(--tabbar-h, 0px))' }}
                        >
                            <Outlet />
                        </div>
                    </div>
                </main>
            </div>

            <TabBar />
        </div>
    );
}
