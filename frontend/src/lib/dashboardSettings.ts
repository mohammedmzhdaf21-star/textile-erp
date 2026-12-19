import { normalizeStoredAmount } from './currency';

export type DashboardSectionKey =
  | 'dashboard'
  | 'itemPricing'
  | 'salesCommission'
  | 'commissionPayouts'
  | 'inventory'
  | 'itemConversion'
  | 'sales'
  | 'dailySales'
  | 'historySales'
  | 'owedMoney'
  | 'tasks'
  | 'taskEmployee'
  | 'dataAnalysis'
  | 'trusteeCommission'
  | 'exchange'
  | 'itemInput'
  | 'employeeAccounts'
  | 'branches'
  | 'activityHistory'
  | 'attendance'
  | 'attendanceCheckIn'
  | 'customerQueue'
  | 'tailors';

export type ItemMinimumPrice = {
  itemId: string;
  unit: 'METER' | 'PIECE';
  minimumPrice: number;
  updatedAt: string;
};

export type EmployeeAccessRule = {
  email: string;
  sections: DashboardSectionKey[];
  assignedWork: string;
  updatedAt: string;
};

export type CommissionSettings = {
  ratePercent: number;
  baseAmountPerUnit: number;
};

const ITEM_PRICES_KEY = 'textile-erp-item-minimum-prices';
const EMPLOYEE_ACCESS_KEY = 'textile-erp-employee-access-rules';
const COMMISSION_SETTINGS_KEY = 'textile-erp-commission-settings';
export const dashboardSections: Array<{ key: DashboardSectionKey; labelKey: string; route: string }> = [
  { key: 'dashboard', labelKey: 'nav.dashboard', route: '/dashboard' },
  { key: 'itemPricing', labelKey: 'nav.itemPricing', route: '/item-pricing' },
  { key: 'salesCommission', labelKey: 'nav.salesCommission', route: '/sales-commission' },
  { key: 'commissionPayouts', labelKey: 'nav.commissionPayouts', route: '/commission-payouts' },
  { key: 'inventory', labelKey: 'nav.inventory', route: '/inventory' },
  { key: 'itemConversion', labelKey: 'nav.itemConversion', route: '/inventory/convert' },
  { key: 'sales', labelKey: 'nav.sales', route: '/sales' },
  { key: 'dailySales', labelKey: 'nav.dailySales', route: '/sales/daily' },
  { key: 'historySales', labelKey: 'nav.historySales', route: '/sales/history' },
  { key: 'owedMoney', labelKey: 'nav.owedMoney', route: '/sales/owed' },
  { key: 'tasks', labelKey: 'nav.tasks', route: '/tasks' },
  { key: 'taskEmployee', labelKey: 'nav.taskEmployee', route: '/task-employee' },
  { key: 'dataAnalysis', labelKey: 'nav.dataAnalysis', route: '/analytics' },
  { key: 'trusteeCommission', labelKey: 'nav.trusteeCommission', route: '/trustee-commission' },
  { key: 'exchange', labelKey: 'nav.exchange', route: '/exchange' },
  { key: 'itemInput', labelKey: 'nav.newItem', route: '/item-input' },
  { key: 'employeeAccounts', labelKey: 'nav.employeeAccounts', route: '/employee-accounts' },
  { key: 'branches', labelKey: 'nav.branches', route: '/branches' },
  { key: 'activityHistory', labelKey: 'nav.activityHistory', route: '/activity-history' },
  { key: 'attendance', labelKey: 'nav.attendanceQr', route: '/attendance' },
  { key: 'attendanceCheckIn', labelKey: 'nav.attendanceCheckIn', route: '/attendance/check-in' },
  { key: 'attendanceCheckIn', labelKey: 'nav.attendancePhotos', route: '/attendance/photos' },
  { key: 'customerQueue', labelKey: 'nav.customerQueue', route: '/customer-queue' },
  { key: 'tailors', labelKey: 'nav.tailors', route: '/tailors' },
];

const readJson = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

const writeJson = <T,>(key: string, value: T) => {
  localStorage.setItem(key, JSON.stringify(value));
};

export const readItemMinimumPrices = () =>
  readJson<Record<string, ItemMinimumPrice>>(ITEM_PRICES_KEY, {});

export const getItemMinimumPrice = (itemId: string) => {
  const entry = readItemMinimumPrices()[itemId.trim()];
  if (!entry) return undefined;
  return {
    ...entry,
    minimumPrice: normalizeStoredAmount(entry.minimumPrice),
  };
};

export const saveItemMinimumPrice = (price: ItemMinimumPrice) => {
  const prices = readItemMinimumPrices();
  prices[price.itemId] = price;
  writeJson(ITEM_PRICES_KEY, prices);
  window.dispatchEvent(new Event('dashboard-settings-updated'));
};

export const readEmployeeAccessRules = () =>
  readJson<Record<string, EmployeeAccessRule>>(EMPLOYEE_ACCESS_KEY, {});

export const saveEmployeeAccessRule = (rule: EmployeeAccessRule) => {
  const rules = readEmployeeAccessRules();
  rules[rule.email.toLowerCase()] = { ...rule, email: rule.email.toLowerCase() };
  writeJson(EMPLOYEE_ACCESS_KEY, rules);
  window.dispatchEvent(new Event('dashboard-settings-updated'));
};

export const getEmployeeAccessRule = (email?: string | null) => {
  if (!email) return undefined;
  return readEmployeeAccessRules()[email.toLowerCase()];
};

const userHasFullAccess = (
  user?: { role?: string; allowedSections?: DashboardSectionKey[] | null } | null
) => {
  if (user?.role === 'ADMIN' || user?.role === 'MANAGER') return true;
  // Older owner accounts stored no section list and still see every page.
  return user?.role === 'OWNER' && user.allowedSections == null;
};

const SALE_COLLECTION_ROUTES = new Set(['/sales/daily', '/sales/history', '/sales/owed']);
const SALE_DETAIL_SECTIONS: DashboardSectionKey[] = [
  'sales',
  'dailySales',
  'historySales',
  'owedMoney',
  'commissionPayouts',
];

const sectionKeyForRoute = (route: string): DashboardSectionKey | null => {
  if (route === '/task-history') return 'taskEmployee';
  return dashboardSections.find((section) => section.route === route)?.key ?? null;
};

const isSaleDetailRoute = (route: string) => {
  if (!route.startsWith('/sales/') || SALE_COLLECTION_ROUTES.has(route)) return false;
  const saleId = route.slice('/sales/'.length);
  return Boolean(saleId) && !saleId.includes('/');
};

const isActivityHistoryDetailRoute = (route: string) => {
  if (!route.startsWith('/activity-history/')) return false;
  const entryId = route.slice('/activity-history/'.length);
  return Boolean(entryId) && !entryId.includes('/');
};

const sectionsAllowRoute = (sections: readonly string[], route: string) => {
  if (isSaleDetailRoute(route)) {
    return SALE_DETAIL_SECTIONS.some((key) => sections.includes(key));
  }
  if (isActivityHistoryDetailRoute(route)) {
    return sections.includes('activityHistory');
  }
  const key = sectionKeyForRoute(route);
  return Boolean(key && sections.includes(key));
};

const canChooseNotificationSound = (
  user: { role?: string } | null | undefined
) => user?.role === 'ADMIN' || user?.role === 'MANAGER' || user?.role === 'OWNER';

export const canAccessRoute = (
  user: { email?: string; role?: string; allowedSections?: DashboardSectionKey[] | null } | null | undefined,
  route: string
) => {
  if (!user) return false;
  if (route === '/notification-sound') return canChooseNotificationSound(user);
  if (userHasFullAccess(user)) return true;

  const serverSections = user.allowedSections;
  if (route === '/tailors') {
    return Boolean(serverSections?.includes('tailors'));
  }
  if (user.role === 'OWNER' && Array.isArray(serverSections)) {
    return sectionsAllowRoute(serverSections, route);
  }
  if (serverSections && serverSections.length > 0) {
    return sectionsAllowRoute(serverSections, route);
  }

  const rule = getEmployeeAccessRule(user.email);
  if (!rule) return true;
  return sectionsAllowRoute(rule.sections, route);
};

export const ADMIN_ONLY_ROUTES = new Set([
  '/employee-accounts',
  '/item-pricing',
  '/plain-cloth',
  '/sales-commission',
  '/branches',
  '/attendance/photos',
  '/notification-sound',
]);

export function firstAccessibleRoute(
  user: { email?: string; role?: string; allowedSections?: DashboardSectionKey[] | null } | null | undefined
) {
  if (!user || userHasFullAccess(user)) return '/dashboard';
  const match = dashboardSections.find((section) => canAccessRoute(user, section.route));
  return match?.route ?? '/dashboard';
}

export const canAccessAdminRoute = (
  user: { role?: string; allowedSections?: DashboardSectionKey[] | null } | null | undefined,
  route: string
) => {
  if (!ADMIN_ONLY_ROUTES.has(route)) return true;
  if (route === '/notification-sound') return canChooseNotificationSound(user);
  if (user?.role === 'ADMIN' || user?.role === 'MANAGER') return true;
  if (user?.role === 'OWNER') return canAccessRoute(user, route);
  return false;
};

export const readCommissionSettings = () => {
  const settings = readJson<CommissionSettings>(COMMISSION_SETTINGS_KEY, {
    ratePercent: 10,
    baseAmountPerUnit: 5000,
  });
  return {
    ...settings,
    baseAmountPerUnit: normalizeStoredAmount(settings.baseAmountPerUnit),
  };
};

export const saveCommissionSettings = (settings: CommissionSettings) => {
  writeJson(COMMISSION_SETTINGS_KEY, settings);
  window.dispatchEvent(new Event('dashboard-settings-updated'));
};
