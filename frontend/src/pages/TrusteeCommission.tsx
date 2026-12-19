import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from '../lib/api';
import { useTranslation } from 'react-i18next';
import { formatCurrency } from '../lib/currency';
import { BRANCH_ID_BY_CODE, getSalesBranches } from '../lib/inventoryCodes';
import { useShopBranches } from '../lib/useShopBranches';
import { useShopLive } from '../lib/shopLive';
import {
  createTrusteeRule,
  deleteTrusteeRule,
  fetchTrusteeRules,
  updateTrusteeRule,
  type TrusteeRule,
} from '../lib/trusteesApi';

type BranchCode = string;

type SaleItem = {
  inventoryItemId?: string | null;
  plainClothName?: string | null;
  isPlainCloth?: boolean;
  color?: { name: string };
  soldAsUnit?: string;
  quantitySold?: string | number;
  soldPrice?: string | number;
};

type Sale = {
  id: string;
  total?: number | string;
  totalPrice?: string;
  createdAt: string;
  paymentMethod?: string;
  notes?: string;
  customerName?: string;
  employee?: { name: string };
  employeeName?: string;
  items?: SaleItem[];
};

type TrusteeRuleView = TrusteeRule & {
  branches: BranchCode[];
};

type TrusteeResult = TrusteeRuleView & {
  salesCount: number;
  branchRevenue: number;
  commissionAmount: number;
};

type BranchBreakdown = {
  branch: BranchCode;
  salesCount: number;
  revenue: number;
};

type DailyBreakdown = {
  date: string;
  hadSale: boolean;
  salesCount: number;
  revenue: number;
  sales: Sale[];
};

const salesBranchCodes = () => getSalesBranches().map((entry) => entry.code);

const emptySalesByBranch = (): Record<string, Sale[]> =>
  Object.fromEntries(salesBranchCodes().map((code) => [code, []]));

const toBranchCodes = (values: string[]) =>
  values.filter((value) => salesBranchCodes().includes(value));

const toMoneyNumber = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const formatDate = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const formatTime = (dateString: string) =>
  new Date(dateString).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

const saleItemLabel = (item: SaleItem) => {
  if (item.isPlainCloth && item.plainClothName) return item.plainClothName;
  if (item.inventoryItemId) return item.inventoryItemId;
  return '';
};

const saleItemLineTotal = (item: SaleItem) => {
  const qty = Number(item.quantitySold ?? 0);
  const price = Number(item.soldPrice ?? 0);
  return qty * price;
};

const saleCashAmount = (sale: Sale) => {
  const notes = sale.notes || '';
  const refundMatch = /Refunded\s+([0-9]+(?:\.[0-9]+)?)/i.exec(notes);
  const paidMatch = /Paid\s+(-?[0-9]+(?:\.[0-9]+)?)/i.exec(notes);

  if (refundMatch) return -toMoneyNumber(refundMatch[1]);
  if (paidMatch) return toMoneyNumber(paidMatch[1]);
  return toMoneyNumber(sale.total ?? sale.totalPrice ?? 0);
};

const extractSales = (data: unknown): Sale[] => {
  if (Array.isArray(data)) return data as Sale[];
  if (data && typeof data === 'object' && Array.isArray((data as { sales?: unknown }).sales)) {
    return (data as { sales: Sale[] }).sales;
  }
  if (data && typeof data === 'object' && Array.isArray((data as { items?: unknown }).items)) {
    return (data as { items: Sale[] }).items;
  }
  return [];
};

const uniqueBranches = (values: BranchCode[]) =>
  [...new Set(values.filter((value) => salesBranchCodes().includes(value)))];

const branchBreakdownForRule = (
  ruleBranches: BranchCode[],
  salesByBranch: Record<BranchCode, Sale[]>
): BranchBreakdown[] =>
  ruleBranches.map((branch) => {
    const sales = salesByBranch[branch] || [];
    return {
      branch,
      salesCount: sales.length,
      revenue: sales.reduce((sum, sale) => sum + saleCashAmount(sale), 0),
    };
  });

const dailyBreakdownForBranch = (
  branch: BranchCode,
  salesByBranch: Record<BranchCode, Sale[]>,
  fromDate: string,
  toDate: string
): DailyBreakdown[] => {
  const sales = salesByBranch[branch] || [];
  const start = new Date(fromDate);
  start.setHours(0, 0, 0, 0);
  const end = new Date(toDate);
  end.setHours(0, 0, 0, 0);

  const days: DailyBreakdown[] = [];
  const cursor = new Date(start);

  while (cursor <= end) {
    const dayStart = new Date(cursor);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(cursor);
    dayEnd.setHours(23, 59, 59, 999);

    const daySales = sales.filter((sale) => {
      const created = new Date(sale.createdAt);
      return created >= dayStart && created <= dayEnd;
    });

    const revenue = daySales.reduce((sum, sale) => sum + saleCashAmount(sale), 0);
    days.push({
      date: formatDate(cursor),
      hadSale: daySales.length > 0,
      salesCount: daySales.length,
      revenue,
      sales: daySales,
    });

    cursor.setDate(cursor.getDate() + 1);
  }

  return days;
};

const branchExpansionKey = (resultId: string, branch: BranchCode) => `${resultId}:${branch}`;

const dayExpansionKey = (resultId: string, branch: BranchCode, date: string) =>
  `${resultId}:${branch}:${date}`;

const isBranchCode = (value: unknown): value is BranchCode =>
  typeof value === 'string' && salesBranchCodes().includes(value);

const normalizeRule = (rule: TrusteeRule): TrusteeRuleView => {
  const assignedBranches = toBranchCodes(rule.branches.filter(isBranchCode));

  return {
    ...rule,
    branches: assignedBranches.length ? assignedBranches : ['A'],
  };
};

const TrusteeCommission: React.FC = () => {
  const { t } = useTranslation();
  const branches = useShopBranches();
  const today = new Date();
  const weekAgo = new Date();
  weekAgo.setDate(today.getDate() - 7);

  const [fromDate, setFromDate] = useState(formatDate(weekAgo));
  const [toDate, setToDate] = useState(formatDate(today));
  const [rules, setRules] = useState<TrusteeRuleView[]>([]);
  const [rulesLoading, setRulesLoading] = useState(true);
  const [trusteeName, setTrusteeName] = useState('');
  const [contactInfo, setContactInfo] = useState('');
  const [assignedBranches, setAssignedBranches] = useState<BranchCode[]>([]);
  const [percentage, setPercentage] = useState('0');
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [salesByBranch, setSalesByBranch] = useState<Record<string, Sale[]>>(emptySalesByBranch);
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadSeq = useRef(0);
  const [message, setMessage] = useState<string | null>(null);
  const [expandedResultId, setExpandedResultId] = useState<string | null>(null);
  const [expandedBranchKey, setExpandedBranchKey] = useState<string | null>(null);
  const [expandedDayKey, setExpandedDayKey] = useState<string | null>(null);

  const activeRules = rules.filter((rule) => rule.isActive);

  useEffect(() => {
    let active = true;
    setRulesLoading(true);
    void fetchTrusteeRules(true)
      .then((loaded) => {
        if (!active) return;
        setRules(loaded.map(normalizeRule));
      })
      .catch((err: any) => {
        if (!active) return;
        const status = err?.response?.status;
        const body = err?.response?.data;
        setError(
          `Request failed${status ? ` (status ${status})` : ''}: ${
            body?.error ?? body?.message ?? err?.message ?? t('trusteeCommission.failedToLoad')
          }`
        );
      })
      .finally(() => {
        if (active) setRulesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [t]);

  const revenueForBranches = (ruleBranches: BranchCode[]) =>
    ruleBranches.reduce(
      (sum, branch) =>
        sum + (salesByBranch[branch] || []).reduce((branchSum, sale) => branchSum + saleCashAmount(sale), 0),
      0
    );

  const salesCountForBranches = (ruleBranches: BranchCode[]) =>
    ruleBranches.reduce((sum, branch) => sum + (salesByBranch[branch] || []).length, 0);

  const trusteeResults = useMemo<TrusteeResult[]>(
    () =>
      activeRules.map((rule) => {
        const branchRevenue = revenueForBranches(rule.branches);
        return {
          ...rule,
          salesCount: salesCountForBranches(rule.branches),
          branchRevenue,
          commissionAmount: branchRevenue * (rule.percentage / 100),
        };
      }),
    [activeRules, salesByBranch]
  );

  const totalBranchRevenue = trusteeResults.reduce((sum, result) => sum + result.branchRevenue, 0);
  const totalTrusteeCommission = trusteeResults.reduce(
    (sum, result) => sum + result.commissionAmount,
    0
  );

  const saveRules = (nextRules: TrusteeRuleView[]) => {
    setRules(nextRules);
  };

  const toggleAssignedBranch = (branch: BranchCode) => {
    setAssignedBranches((current) =>
      current.includes(branch)
        ? current.filter((item) => item !== branch)
        : uniqueBranches([...current, branch])
    );
  };

  const resetRuleForm = () => {
    setTrusteeName('');
    setContactInfo('');
    setAssignedBranches([]);
    setPercentage('0');
    setEditingRuleId(null);
  };

  const startEditRule = (rule: TrusteeRuleView) => {
    setTrusteeName(rule.trusteeName);
    setContactInfo(rule.contactInfo);
    setAssignedBranches([...rule.branches]);
    setPercentage(String(rule.percentage));
    setEditingRuleId(rule.id);
    setMessage(null);
  };

  const deleteRule = async (rule: TrusteeRuleView) => {
    const confirmed = window.confirm(t('trusteeCommission.confirmDeleteRule', { name: rule.trusteeName }));
    if (!confirmed) return;

    try {
      await deleteTrusteeRule(rule.id);
      saveRules(rules.filter((existing) => existing.id !== rule.id));
      if (editingRuleId === rule.id) {
        resetRuleForm();
      }
      setMessage(t('trusteeCommission.deletedRule', { name: rule.trusteeName }));
    } catch (err: any) {
      const body = err?.response?.data;
      setError(body?.error ?? body?.message ?? err?.message ?? t('trusteeCommission.failedToLoad'));
    }
  };

  const saveRule = async () => {
    const parsedPercentage = Number(percentage);
    if (!trusteeName.trim()) return alert(t('trusteeCommission.enterTrusteeName'));
    if (assignedBranches.length === 0) return alert(t('trusteeCommission.chooseBranch'));
    if (!Number.isFinite(parsedPercentage) || parsedPercentage < 0) {
      return alert(t('trusteeCommission.enterValidPercent'));
    }

    const normalizedBranches = uniqueBranches(assignedBranches);
    const input = {
      trusteeName: trusteeName.trim(),
      contactInfo: contactInfo.trim(),
      branches: normalizedBranches,
      percentage: parsedPercentage,
      isActive: true,
    };

    try {
      const saved = editingRuleId
        ? normalizeRule(await updateTrusteeRule(editingRuleId, input))
        : normalizeRule(await createTrusteeRule(input));

      const nextRules = editingRuleId
        ? rules.map((existing) => (existing.id === editingRuleId ? saved : existing))
        : [...rules.filter((existing) => existing.id !== saved.id), saved];

      saveRules(nextRules);
      setMessage(
        t('trusteeCommission.savedRule', {
          rate: saved.percentage,
          name: saved.trusteeName,
          branches: saved.branches.join(', '),
        })
      );
      resetRuleForm();
    } catch (err: any) {
      const body = err?.response?.data;
      setError(body?.error ?? body?.message ?? err?.message ?? t('trusteeCommission.failedToLoad'));
    }
  };

  const loadCommissions = useCallback(async (quiet = false) => {
    const seq = ++loadSeq.current;
    if (!quiet) {
      setLoading(true);
      setMessage(null);
      setExpandedResultId(null);
      setExpandedBranchKey(null);
      setExpandedDayKey(null);
    }
    setError(null);

    try {
      const start = new Date(fromDate);
      start.setHours(0, 0, 0, 0);
      const end = new Date(toDate);
      end.setHours(23, 59, 59, 999);

      if (start > end) {
        if (seq !== loadSeq.current) return;
        setSalesByBranch(emptySalesByBranch());
        setError(t('trusteeCommission.invalidDateRange'));
        setHasLoaded(true);
        return;
      }

      const branchesToLoad = uniqueBranches(
        rules.filter((rule) => rule.isActive).flatMap((rule) => rule.branches)
      );

      const loadedEntries = await Promise.all(
        branchesToLoad.map(async (branch) => {
          const sales: Sale[] = [];
          let page = 1;
          let totalPages = 1;
          while (page <= totalPages) {
            const response = await api.get('/sales', {
              params: {
                branchId: BRANCH_ID_BY_CODE[branch],
                fromDate: start.toISOString(),
                toDate: end.toISOString(),
                includeVoided: false,
                page,
                pageSize: 200,
              },
            });
            sales.push(...extractSales(response.data));
            const reportedPages = Number(response.data?.pagination?.totalPages ?? 1);
            totalPages = Number.isFinite(reportedPages) && reportedPages > 0 ? reportedPages : 1;
            page += 1;
          }
          return [branch, sales] as const;
        })
      );

      if (seq !== loadSeq.current) return;
      setSalesByBranch({
        ...emptySalesByBranch(),
        ...Object.fromEntries(loadedEntries),
      });
      setHasLoaded(true);
    } catch (err: any) {
      if (seq !== loadSeq.current) return;
      const status = err?.response?.status;
      const body = err?.response?.data;
      setSalesByBranch(emptySalesByBranch());
      setHasLoaded(true);
      setError(
        `Request failed${status ? ` (status ${status})` : ''}: ${
          body?.error ?? body?.message ?? err?.message ?? t('trusteeCommission.failedToLoad')
        }`
      );
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [fromDate, rules, t, toDate]);

  useEffect(() => {
    if (rulesLoading) return;
    void loadCommissions(false);
  }, [loadCommissions, rulesLoading]);

  useShopLive(() => {
    if (rulesLoading) return;
    void loadCommissions(true);
  });

  return (
    <div className="max-w-full overflow-x-hidden p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold text-black">{t('trusteeCommission.title')}</h2>
          <p className="mt-1 max-w-xl text-sm text-gray-600">
            {t('trusteeCommission.subtitle')}
          </p>
        </div>
        <button type="button" onClick={() => void loadCommissions(false)} className="btn-primary">
          {t('trusteeCommission.loadCommission')}
        </button>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
        <section className="rounded-3xl border border-gray-200 bg-white p-6 shadow-sm">
          <h3 className="text-xl font-semibold text-black">{t('trusteeCommission.ruleTitle')}</h3>
          <p className="mt-1 text-sm text-gray-600">
            {t('trusteeCommission.ruleDescription')}
          </p>

          <label className="mt-4 block text-sm font-medium text-gray-700">{t('trusteeCommission.trusteeEmployee')}</label>
          <input
            value={trusteeName}
            onChange={(event) => setTrusteeName(event.target.value)}
            className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
            placeholder={t('trusteeCommission.trusteeNamePlaceholder')}
          />

          <label className="mt-4 block text-sm font-medium text-gray-700">{t('trusteeCommission.contactEmail')}</label>
          <input
            value={contactInfo}
            onChange={(event) => setContactInfo(event.target.value)}
            className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
            placeholder={t('trusteeCommission.contactPlaceholder')}
          />

          <div className="mt-4">
            <div className="text-sm font-medium text-gray-700">{t('trusteeCommission.linkedBranches')}</div>
            <div className="mt-2 grid grid-cols-5 gap-2">
              {branches.map((branch) => (
                <button
                  key={branch.id}
                  type="button"
                  onClick={() => toggleAssignedBranch(branch.code)}
                  className={`rounded-xl border px-3 py-2 text-sm font-semibold ${
                    assignedBranches.includes(branch.code)
                      ? 'border-magenta-500 bg-magenta-500 text-white'
                      : 'border-gray-200 bg-white text-gray-700 hover:border-magenta-300'
                  }`}
                >
                  {branch.name}
                </button>
              ))}
            </div>
          </div>

          <label className="mt-4 block text-sm font-medium text-gray-700">{t('trusteeCommission.commissionPercent')}</label>
          <input
            type="number"
            min="0"
            step="0.1"
            value={percentage}
            onChange={(event) => setPercentage(event.target.value)}
            className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
          />

          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={saveRule} className="btn-primary flex-1 min-w-[10rem]">
              {editingRuleId ? t('trusteeCommission.updateRule') : t('trusteeCommission.saveRule')}
            </button>
            {editingRuleId && (
              <button type="button" onClick={resetRuleForm} className="btn-secondary">
                {t('common.cancel')}
              </button>
            )}
          </div>
          {message && <p className="mt-3 text-sm text-magenta-600">{message}</p>}

          <div className="mt-5 space-y-3">
            {rulesLoading ? (
              <div className="rounded-2xl bg-gray-50 p-4 text-sm text-gray-600">
                {t('trusteeCommission.loading')}
              </div>
            ) : rules.length === 0 ? (
              <div className="rounded-2xl bg-gray-50 p-4 text-sm text-gray-600">
                {t('trusteeCommission.noRules')}
              </div>
            ) : (
              rules.map((rule) => (
                <div
                  key={rule.id}
                  className={`rounded-2xl border p-4 ${
                    editingRuleId === rule.id
                      ? 'border-magenta-500 bg-magenta-50'
                      : 'border-green-300 bg-green-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-black">{rule.trusteeName}</div>
                      <div className="text-sm text-gray-600">{rule.contactInfo || t('common.noContact')}</div>
                      <div className="mt-1 text-sm font-semibold text-magenta-600">
                        {t('trusteeCommission.trusteeRate', { rate: rule.percentage, branches: rule.branches.join(', ') })}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-2">
                      <span className="rounded-xl bg-black px-3 py-2 text-xs font-semibold text-white">
                        {t('trusteeCommission.active')}
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => startEditRule(rule)}
                          className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                        >
                          {t('common.edit')}
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteRule(rule)}
                          className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                        >
                          {t('common.delete')}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="space-y-6">
          <div className="rounded-3xl border border-gray-200 bg-white p-6 shadow-sm">
            <div className="grid gap-4 md:grid-cols-4">
              <div>
                <label className="block text-sm font-medium text-gray-700">{t('trusteeCommission.from')}</label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(event) => setFromDate(event.target.value)}
                  className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">{t('trusteeCommission.to')}</label>
                <input
                  type="date"
                  value={toDate}
                  onChange={(event) => setToDate(event.target.value)}
                  className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="rounded-2xl bg-magenta-500 p-4 text-white">
                <div className="text-sm opacity-80">{t('trusteeCommission.linkedBranchRevenue')}</div>
                <div className="mt-1 text-2xl font-bold">
                  {hasLoaded ? formatCurrency(totalBranchRevenue) : t('trusteeCommission.loading')}
                </div>
              </div>
              <div className="rounded-2xl bg-black p-4 text-white">
                <div className="text-sm opacity-80">{t('trusteeCommission.trusteeCommission')}</div>
                <div className="mt-1 text-2xl font-bold">
                  {hasLoaded ? formatCurrency(totalTrusteeCommission) : t('trusteeCommission.loading')}
                </div>
              </div>
            </div>
          </div>

          {loading || (!hasLoaded && !error) ? (
            <div className="rounded-3xl border border-gray-200 bg-white p-6 text-gray-600 shadow-sm">
              {t('trusteeCommission.loading')}
            </div>
          ) : error ? (
            <div className="rounded-3xl border border-red-200 bg-red-50 p-6 text-red-700 shadow-sm">
              {error}
            </div>
          ) : (
            <div className="rounded-3xl border border-gray-200 bg-white p-6 shadow-sm">
              <h3 className="text-xl font-semibold text-black">{t('trusteeCommission.resultsTitle')}</h3>
              {trusteeResults.length === 0 ? (
                <div className="mt-4 rounded-2xl bg-gray-50 p-4 text-sm text-gray-600">
                  {t('trusteeCommission.addRuleThenLoad')}
                </div>
              ) : (
                <div className="mt-4 space-y-3">
                  {trusteeResults.map((result) => {
                    const isExpanded = expandedResultId === result.id;
                    const branchBreakdown = branchBreakdownForRule(result.branches, salesByBranch);

                    return (
                      <div key={result.id} className="rounded-2xl border border-magenta-200 bg-magenta-50">
                        <button
                          type="button"
                          onClick={() => {
                            setExpandedResultId((current) =>
                              current === result.id ? null : result.id
                            );
                            setExpandedBranchKey(null);
                            setExpandedDayKey(null);
                          }}
                          aria-expanded={isExpanded}
                          className="w-full rounded-2xl p-4 text-left transition-colors hover:bg-magenta-100/60"
                        >
                          <div className="space-y-3">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="font-semibold text-black">{result.trusteeName}</div>
                                <div className="text-sm text-gray-600">
                                  {t('trusteeCommission.resultSummary', {
                                    branches: result.branches.join(', '),
                                    count: result.salesCount,
                                    rate: result.percentage,
                                  })}
                                </div>
                              </div>
                              <span
                                className={`shrink-0 text-sm text-gray-500 transition-transform ${
                                  isExpanded ? 'rotate-180' : ''
                                }`}
                                aria-hidden="true"
                              >
                                ▾
                              </span>
                            </div>
                            <div className="grid gap-2 sm:grid-cols-2">
                              <div className="rounded-xl bg-white px-3 py-2">
                                <div className="text-xs text-gray-500">
                                  {t('trusteeCommission.linkedBranchSales')}
                                </div>
                                <div className="text-lg font-bold text-black">
                                  {formatCurrency(result.branchRevenue)}
                                </div>
                              </div>
                              <div className="rounded-xl bg-white px-3 py-2">
                                <div className="text-xs text-gray-500">
                                  {t('trusteeCommission.trusteeCommission')}
                                </div>
                                <div className="text-lg font-bold text-magenta-600">
                                  {formatCurrency(result.commissionAmount)}
                                </div>
                              </div>
                            </div>
                            <p className="text-xs text-gray-500">
                              {isExpanded
                                ? t('trusteeCommission.branchBreakdownHint')
                                : t('trusteeCommission.tapForBranchBreakdown')}
                            </p>
                          </div>
                        </button>

                        {isExpanded && (
                          <div className="border-t border-magenta-200 px-4 pb-4 pt-3">
                            <div className="text-sm font-semibold text-black">
                              {t('trusteeCommission.branchBreakdownTitle', {
                                from: fromDate,
                                to: toDate,
                              })}
                            </div>
                            <div className="mt-3 space-y-2">
                              {branchBreakdown.map((entry) => {
                                const branchKey = branchExpansionKey(result.id, entry.branch);
                                const isBranchExpanded = expandedBranchKey === branchKey;
                                const dailyBreakdown = dailyBreakdownForBranch(
                                  entry.branch,
                                  salesByBranch,
                                  fromDate,
                                  toDate
                                );

                                return (
                                  <div key={entry.branch} className="overflow-hidden rounded-xl bg-white">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setExpandedBranchKey((current) =>
                                          current === branchKey ? null : branchKey
                                        );
                                        setExpandedDayKey(null);
                                      }}
                                      aria-expanded={isBranchExpanded}
                                      className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-gray-50"
                                    >
                                      <div className="min-w-0">
                                        <div className="font-semibold text-black">
                                          {t('trusteeCommission.branchLabel', { branch: entry.branch })}
                                        </div>
                                        <div className="text-xs text-gray-500">
                                          {t('trusteeCommission.branchSalesCount', {
                                            count: entry.salesCount,
                                          })}
                                        </div>
                                      </div>
                                      <div className="flex shrink-0 items-center gap-2">
                                        <div className="whitespace-nowrap font-bold text-magenta-600">
                                          {formatCurrency(entry.revenue)}
                                        </div>
                                        <span
                                          className={`text-xs text-gray-500 transition-transform ${
                                            isBranchExpanded ? 'rotate-180' : ''
                                          }`}
                                          aria-hidden="true"
                                        >
                                          ▾
                                        </span>
                                      </div>
                                    </button>

                                    {isBranchExpanded && (
                                      <div className="border-t border-gray-100 px-3 pb-3 pt-2">
                                        <div className="mb-2 text-xs font-medium text-gray-600">
                                          {t('trusteeCommission.dailyBreakdownTitle')}
                                        </div>
                                        <p className="mb-2 text-xs text-gray-500">
                                          {t('trusteeCommission.tapDayForSales')}
                                        </p>
                                        <div className="max-h-64 space-y-1 overflow-y-auto">
                                          {dailyBreakdown.map((day) => {
                                            const dayKey = dayExpansionKey(
                                              result.id,
                                              entry.branch,
                                              day.date
                                            );
                                            const isDayExpanded = expandedDayKey === dayKey;

                                            const dayContent = (
                                              <>
                                                <div className="flex min-w-0 items-center gap-2">
                                                  <span
                                                    className={`inline-block h-2 w-2 shrink-0 rounded-full ${
                                                      day.hadSale ? 'bg-green-600' : 'bg-gray-300'
                                                    }`}
                                                    aria-hidden="true"
                                                  />
                                                  <span className="font-medium text-black">
                                                    {new Date(`${day.date}T12:00:00`).toLocaleDateString()}
                                                  </span>
                                                </div>
                                                <div className="flex shrink-0 items-center gap-2 text-right">
                                                  {day.hadSale ? (
                                                    <>
                                                      <div>
                                                        <div className="font-semibold text-green-700">
                                                          {t('trusteeCommission.dayHadSale')}
                                                        </div>
                                                        <div className="text-gray-600">
                                                          {t('trusteeCommission.daySalesSummary', {
                                                            count: day.salesCount,
                                                            amount: formatCurrency(day.revenue),
                                                          })}
                                                        </div>
                                                      </div>
                                                      <span
                                                        className={`text-xs text-gray-500 transition-transform ${
                                                          isDayExpanded ? 'rotate-180' : ''
                                                        }`}
                                                        aria-hidden="true"
                                                      >
                                                        ▾
                                                      </span>
                                                    </>
                                                  ) : (
                                                    <span className="text-gray-500">
                                                      {t('trusteeCommission.dayNoSale')}
                                                    </span>
                                                  )}
                                                </div>
                                              </>
                                            );

                                            return (
                                              <div key={day.date} className="space-y-1">
                                                {day.hadSale ? (
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      setExpandedDayKey((current) =>
                                                        current === dayKey ? null : dayKey
                                                      )
                                                    }
                                                    aria-expanded={isDayExpanded}
                                                    className="flex w-full items-center justify-between gap-3 rounded-lg bg-green-50 px-2 py-1.5 text-left text-xs hover:bg-green-100/80"
                                                  >
                                                    {dayContent}
                                                  </button>
                                                ) : (
                                                  <div className="flex items-center justify-between gap-3 rounded-lg bg-gray-50 px-2 py-1.5 text-xs">
                                                    {dayContent}
                                                  </div>
                                                )}

                                                {day.hadSale && isDayExpanded && (
                                                  <div className="ml-4 space-y-2 border-l-2 border-green-200 pl-3 pb-1">
                                                    {day.sales.map((sale) => {
                                                      const employeeName =
                                                        sale.employee?.name ||
                                                        sale.employeeName ||
                                                        t('common.unknownEmployee');
                                                      const saleItems = sale.items ?? [];

                                                      return (
                                                        <div
                                                          key={sale.id}
                                                          className="rounded-lg border border-gray-200 bg-white p-2 text-xs"
                                                        >
                                                          <div className="flex flex-wrap items-start justify-between gap-2">
                                                            <div>
                                                              <div className="font-semibold text-black">
                                                                {formatTime(sale.createdAt)}
                                                              </div>
                                                              <div className="text-gray-500">
                                                                {t('trusteeCommission.saleByEmployee', {
                                                                  name: employeeName,
                                                                })}
                                                              </div>
                                                            </div>
                                                            <div className="font-bold text-magenta-600">
                                                              {formatCurrency(saleCashAmount(sale))}
                                                            </div>
                                                          </div>

                                                          {saleItems.length === 0 ? (
                                                            <p className="mt-2 text-gray-500">
                                                              {t('trusteeCommission.noSaleItems')}
                                                            </p>
                                                          ) : (
                                                            <ul className="mt-2 space-y-1">
                                                              {saleItems.map((item, index) => {
                                                                const label =
                                                                  saleItemLabel(item) ||
                                                                  t('common.unknownItem');
                                                                const unit =
                                                                  item.soldAsUnit === 'PIECE'
                                                                    ? t('common.pieceSingular')
                                                                    : t('common.meterSingular');
                                                                const qty = Number(
                                                                  item.quantitySold ?? 0
                                                                ).toFixed(2);

                                                                return (
                                                                  <li
                                                                    key={`${sale.id}-${index}`}
                                                                    className="flex items-start justify-between gap-2 rounded-md bg-gray-50 px-2 py-1"
                                                                  >
                                                                    <div className="min-w-0">
                                                                      <div className="break-all font-medium text-black">
                                                                        {label}
                                                                      </div>
                                                                      {item.color?.name && (
                                                                        <div className="text-gray-500">
                                                                          {t('saleDetail.colorLabel', {
                                                                            name: item.color.name,
                                                                          })}
                                                                        </div>
                                                                      )}
                                                                      <div className="text-gray-500">
                                                                        {t('trusteeCommission.soldItemDetail', {
                                                                          qty,
                                                                          unit,
                                                                          price: formatCurrency(
                                                                            item.soldPrice ?? 0
                                                                          ),
                                                                        })}
                                                                      </div>
                                                                    </div>
                                                                    <div className="shrink-0 font-semibold text-black">
                                                                      {formatCurrency(
                                                                        saleItemLineTotal(item)
                                                                      )}
                                                                    </div>
                                                                  </li>
                                                                );
                                                              })}
                                                            </ul>
                                                          )}
                                                        </div>
                                                      );
                                                    })}
                                                  </div>
                                                )}
                                              </div>
                                            );
                                          })}
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export default TrusteeCommission;
