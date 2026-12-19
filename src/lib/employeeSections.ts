export const EMPLOYEE_SECTION_KEYS = [
  'dashboard',
  'itemPricing',
  'salesCommission',
  'commissionPayouts',
  'inventory',
  'itemConversion',
  'sales',
  'dailySales',
  'historySales',
  'owedMoney',
  'tasks',
  'taskEmployee',
  'dataAnalysis',
  'trusteeCommission',
  'exchange',
  'itemInput',
  'employeeAccounts',
  'activityHistory',
  'attendance',
  'attendanceCheckIn',
  'customerQueue',
  'tailors',
] as const;

export type EmployeeSectionKey = (typeof EMPLOYEE_SECTION_KEYS)[number];

export const DEFAULT_EMPLOYEE_SECTIONS: EmployeeSectionKey[] = [
  'sales',
  'dailySales',
  'historySales',
  'taskEmployee',
  'customerQueue',
];

export const DEFAULT_TAILOR_SECTIONS: EmployeeSectionKey[] = ['dashboard', 'tailors'];

export const DEFAULT_OWNER_SECTIONS: EmployeeSectionKey[] = [...EMPLOYEE_SECTION_KEYS];

export const parseAllowedSections = (value: unknown): EmployeeSectionKey[] | null => {
  if (value == null) return null;
  if (!Array.isArray(value)) return null;
  const filtered = value.filter(
    (entry): entry is EmployeeSectionKey =>
      typeof entry === 'string' &&
      (EMPLOYEE_SECTION_KEYS as readonly string[]).includes(entry)
  );
  return filtered;
};

export const roleHasFullAccess = (role: string) =>
  role === 'ADMIN' || role === 'MANAGER' || role === 'OWNER';

/** Admin and manager always see every page. An owner sees the pages chosen on the account. */
export const roleHasFixedFullAccess = (role: string) => role === 'ADMIN' || role === 'MANAGER';

export const roleChoosesSections = (role: string) =>
  role === 'EMPLOYEE' || role === 'TRUSTEE' || role === 'TAILOR' || role === 'OWNER';

export const roleCanManageAccounts = (role: string) => role === 'ADMIN' || role === 'OWNER';

export const roleRequiresSignInApproval = (role: string) =>
  role === 'EMPLOYEE' || role === 'TRUSTEE' || role === 'TAILOR';

export const roleIsStaff = (role: string) =>
  role === 'EMPLOYEE' || role === 'TRUSTEE' || role === 'TAILOR';

/** Owner can do what an admin or manager can. A tailor account can do what an employee can. */
export function roleSatisfies(role: string, allowedRoles: readonly string[]) {
  if (allowedRoles.includes(role)) return true;
  if (role === 'OWNER' && allowedRoles.some((allowed) => allowed === 'ADMIN' || allowed === 'MANAGER')) {
    return true;
  }
  if (role === 'TAILOR' && allowedRoles.includes('EMPLOYEE')) return true;
  return false;
}
