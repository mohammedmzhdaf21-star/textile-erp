import React, { useEffect, useMemo, useState } from 'react';
import { useShopLive } from '../lib/shopLive';
import { Link, useNavigate } from 'react-router-dom';
import api from '../lib/api';
import { useTranslation } from 'react-i18next';
import { formatCurrency, formatSignedCurrency } from '../lib/currency';
import { resolveSalePaymentLabel } from '../lib/paymentMethod';
import { resolveBranchId } from '../lib/inventoryCodes';
import { useShopBranches } from '../lib/useShopBranches';
import SaleManageActions from '../components/SaleManageActions';
import TailorCallBar from '../components/TailorCallBar';

type Sale = {
  id: string;
  sourceSaleId?: string;
  total: number;
  totalPrice?: number | string;
  createdAt: string;
  notes?: string;
  employee?: {
    id: string;
    name: string;
  };
  employeeName?: string;
  paymentStatus?: 'PAID' | 'PARTIAL' | 'UNPAID';
  paidAmount?: number;
  paymentMethod?: string;
  items?: Array<{
    inventoryItemId?: string | null;
    qrCodeDataUrl?: string | null;
  }>;
};

type SalePaymentRecord = {
  id: string;
  amount: number | string;
  paidAt: string;
  sale: {
    id: string;
    customerName: string;
    createdAt: string;
    employee?: { name: string };
  };
  recordedBy?: { name: string };
};

type EmployeeGroup = {
  employeeName: string;
  total: number;
  sales: Sale[];
};

const formatDate = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const formatTime = (dateString: string) => {
  const date = new Date(dateString);
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

const toMoneyNumber = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const saleCashAmount = (sale: Sale) =>
  typeof sale.paidAmount === 'number' && Number.isFinite(sale.paidAmount)
    ? sale.paidAmount
    : toMoneyNumber(sale.total ?? sale.totalPrice ?? 0);

const paymentDateKey = (dateString: string) => formatDate(new Date(dateString));

const owedPaymentRowsFromApi = (payments: SalePaymentRecord[], dateKey: string): Sale[] =>
  payments
    .filter((payment) => paymentDateKey(payment.paidAt) === dateKey)
    .filter((payment) => paymentDateKey(payment.sale.createdAt) !== dateKey)
    .map((payment) => {
      const amount = toMoneyNumber(payment.amount);
      return {
        id: `owed-payment-${payment.sale.id}-${payment.paidAt}`,
        sourceSaleId: payment.sale.id,
        total: amount,
        totalPrice: amount,
        createdAt: payment.paidAt,
        employeeName: payment.recordedBy?.name || payment.sale.employee?.name || 'Owed Payment',
        customerName: payment.sale.customerName,
        notes: `OWED PAYMENT | Paid ${amount.toFixed(2)} now, due 0.00.`,
        paymentStatus: 'PAID' as const,
        paidAmount: amount,
      };
    });

const DailySales: React.FC = () => {
  const { t } = useTranslation();
  const [selectedBranch, setSelectedBranch] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const branches = useShopBranches();
  const [sales, setSales] = useState<Sale[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  const today = new Date();
const tomorrow = new Date(today);
tomorrow.setDate(tomorrow.getDate() + 1);
const fromDate = formatDate(today);
const toDate = formatDate(tomorrow);
  useEffect(() => {
    if (!selectedBranch) {
      setSales([]);
      setError(null);
      return;
    }
    if (reloadKey === 0) setLoading(true);
    setError(null);

    Promise.all([
      api.get('/sales', {
        params: {
          branchId: resolveBranchId(selectedBranch as string),
          fromDate,
          toDate,
        },
      }),
      api.get('/sales/payments', {
        params: {
          branchId: resolveBranchId(selectedBranch as string),
          fromDate,
          toDate,
        },
      }),
    ])
      .then(([salesResponse, paymentsResponse]) => {
        const data = salesResponse.data;
        let raw: Sale[] = [];
        if (Array.isArray(data)) raw = data as Sale[];
        else if (data && Array.isArray(data.sales)) raw = data.sales as Sale[];
        else if (data && Array.isArray(data.items)) raw = data.items as Sale[];
        else raw = [];

        const payments = (paymentsResponse.data?.payments ?? []) as SalePaymentRecord[];
        const salesWithOwedPayments = [
          ...raw.map((sale) => ({
            ...sale,
            total: toMoneyNumber(sale.total ?? sale.totalPrice ?? 0),
            paidAmount: toMoneyNumber(sale.paidAmount),
          })),
          ...owedPaymentRowsFromApi(payments, fromDate),
        ];

        salesWithOwedPayments.sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );

        setSales(salesWithOwedPayments);
      })
      .catch((err) => {
        const status = err?.response?.status;
        const body = err?.response?.data;
        setError(
          `Request failed${status ? ` (status ${status})` : ''}: ${
            body?.error ?? body?.message ?? err?.message ?? t('dailySales.failedToLoad')
          }`
        );
        console.error('Daily sales load error:', err);
      })
      .finally(() => setLoading(false));
  }, [selectedBranch, fromDate, toDate, reloadKey]);

  useShopLive(() => setReloadKey((current) => current + 1));

  const groupedByEmployee = useMemo(() => {
    const groups: Record<string, EmployeeGroup> = {};

    sales.forEach((sale: any) => {
      const employeeName =
        sale.employee?.name || sale.employeeName || t('common.unknownEmployee');
      // Use paidAmount when available; fallback to totalPrice for fully paid
      const salePaid = saleCashAmount(sale);

      if (!groups[employeeName]) {
        groups[employeeName] = {
          employeeName,
          total: salePaid,
          sales: [sale],
        };
      } else {
        groups[employeeName].total += salePaid;
        groups[employeeName].sales.push(sale);
      }
    });

    return Object.values(groups).sort((a, b) => b.total - a.total);
  }, [sales]);

  const getSaleBorder = (sale: Sale) => {
    if (sale.paymentStatus === 'PARTIAL') return 'border-red-400 bg-red-50';
    if (sale.paymentStatus === 'PAID') return 'border-green-400 bg-green-50';
    return 'border-gray-200 bg-white';
  };

  return (
    <div className="p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold text-black">{t('dailySales.title')}</h2>
          <p className="mt-1 text-sm text-gray-600 max-w-xl">
            Select a branch and explore today&apos;s sales grouped by employee.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {selectedBranch && (
            <Link
              to={`/analytics?branch=${selectedBranch}&focus=daily`}
              className="rounded-xl border border-gray-300 px-4 py-2 text-sm font-semibold text-black"
            >
              {t('dataAnalysis.analyze')}
            </Link>
          )}
          <div className="text-sm text-gray-500">{t('dailySales.todayDate', { date: fromDate })}</div>
        </div>
      </div>
      {selectedBranch ? <TailorCallBar branchId={resolveBranchId(selectedBranch)} /> : null}

      <section className="mt-6 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {branches.map((branch) => {
          const isSelected = selectedBranch === branch.code;
          return (
            <button
              key={branch.id}
              type="button"
              onClick={() => setSelectedBranch(branch.code)}
              className={`rounded-2xl border px-4 py-3 text-sm font-semibold transition-all ${
                isSelected
                  ? 'border-magenta-500 bg-magenta-500 text-white shadow-lg'
                  : 'border-gray-200 bg-white text-gray-800 hover:border-magenta-300 hover:bg-magenta-50'
              }`}
            >
              {branch.name}
            </button>
          );
        })}
      </section>

      {selectedBranch ? (
        <section className="mt-8 space-y-6">
          <div className="rounded-3xl border border-gray-200 bg-white p-6 shadow-sm">
            <div className="flex flex-col gap-4 sm:flex-row sm:justify-between sm:items-center">
              <div>
                <h3 className="text-xl font-semibold text-black">{t('dailySales.branchTitle', { branch: selectedBranch })}</h3>
                <p className="text-sm text-gray-600">
                  Showing daily sales for {selectedBranch} on {fromDate}.
                </p>
              </div>
              <div className="text-sm text-gray-500">
                {sales.length} sale{sales.length === 1 ? '' : 's'}
              </div>
            </div>
          </div>

          {loading ? (
            <div className="rounded-3xl border border-gray-200 bg-white p-6 text-gray-600 shadow-sm">
              Loading daily sales...
            </div>
          ) : error ? (
            <div className="rounded-3xl border border-red-200 bg-red-50 p-6 text-red-700 shadow-sm">
              {error}
            </div>
          ) : sales.length === 0 ? (
            <div className="rounded-3xl border border-gray-200 bg-white p-6 text-gray-600 shadow-sm">
              No sales found for this branch today. Select a different branch or try again later.
            </div>
          ) : (
            <div className="space-y-5">
              {groupedByEmployee.map((group) => (
                <div
                  key={group.employeeName}
                  className="rounded-3xl border border-gray-200 bg-white p-6 shadow-sm"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h4 className="text-lg font-semibold text-black">{group.employeeName}</h4>
                      <p className="text-sm text-gray-500">
                        {group.sales.length} sale{group.sales.length === 1 ? '' : 's'}
                      </p>
                    </div>
                    <div className="rounded-full bg-magenta-500 px-4 py-2 text-sm font-semibold text-white">
                      {formatCurrency(group.total)}
                    </div>
                  </div>
                  <div className="mt-5 space-y-3">
                    {group.sales.map((sale) => {
                      const amount = saleCashAmount(sale);
                      const isExchange = Boolean(sale.notes?.includes('EXCHANGE'));
                      const isOwedPayment = Boolean(sale.notes?.includes('OWED PAYMENT'));

                      return (
                        <div
                          key={sale.id}
                          className={`w-full rounded-2xl border p-4 text-left ${getSaleBorder(sale)}`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              navigate(`/sales/${sale.sourceSaleId || sale.id}`, {
                                state: { returnTo: '/sales/daily' },
                              })
                            }
                            className="w-full text-left"
                          >
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <div className="break-all text-sm font-semibold text-black">
                                {isOwedPayment
                                  ? `${t('dailySales.owedPaymentForSale')} ${sale.sourceSaleId || sale.id}`
                                  : `${t('dailySales.saleIdLabel')}: ${sale.sourceSaleId || sale.id}`}
                              </div>
                              <div className="mt-1 text-xs text-gray-500">{formatTime(sale.createdAt)}</div>
                              <div className={`mt-2 text-sm font-bold ${amount < 0 ? 'text-red-600' : 'text-magenta-600'}`}>
                                {t('common.cashImpact')}: {formatSignedCurrency(amount)}
                              </div>
                              {isExchange && (
                                <span className="mt-2 inline-flex rounded-full bg-blue-50 px-2 py-1 text-xs font-semibold text-blue-700">
                                  {t('common.exchange')}
                                </span>
                              )}
                              {isOwedPayment && (
                                <span className="mt-2 inline-flex rounded-full bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-700">
                                  {t('common.owedPayment')}
                                </span>
                              )}
                              {sale.items?.some((item) => item.qrCodeDataUrl) && (
                                <span className="mt-2 inline-flex rounded-full bg-gray-100 px-2 py-1 text-xs font-semibold text-gray-700">
                                  {t('dailySales.qrSaved')}
                                </span>
                              )}
                              <span className="mt-2 inline-flex rounded-full bg-gray-100 px-2 py-1 text-xs font-semibold text-gray-700">
                                {resolveSalePaymentLabel(t, sale.paymentMethod, sale.notes)}
                              </span>
                            </div>
                            <div className={`text-lg font-bold ${amount < 0 ? 'text-red-600' : 'text-magenta-600'}`}>
                              {formatSignedCurrency(amount)}
                            </div>
                          </div>
                          </button>
                          {!isOwedPayment && (
                            <SaleManageActions saleId={sale.id} onChanged={() => setReloadKey((current) => current + 1)} />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
};

export default DailySales;
