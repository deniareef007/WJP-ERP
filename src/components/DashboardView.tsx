import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  Clock,
  Factory,
  FileSpreadsheet,
  Film,
  Layers,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { ModuleKey, PackagingCategory } from '../types/erp';
import {
  CATEGORY_COLOR_MAP,
  formatCompactIDR,
  formatDateID,
  formatIDR,
  formatNumber,
  formatPeriodLabel,
  matchesPeriod,
} from '../utils/formatters';
import { computePenawaranStatus } from '../utils/penawaranStatus';
import {
  FILM_AFDUK_STATUS_META,
  getDesignSpecsList,
  isRepeatOrPlainOrder,
  resolveFilmAfdukStatus,
  resolvePrimaryMockupImage,
} from '../utils/praCetak';
import { KpiCard } from './KpiCard';

interface DashboardViewProps {
  onNavigate: (module: ModuleKey) => void;
}

const CATEGORIES: PackagingCategory[] = ['Karton', 'Plastik', 'Label', 'Umum'];

export function DashboardView({ onNavigate }: DashboardViewProps) {
  const {
    items,
    machines,
    orders,
    customerPos,
    transactions,
    itemsById,
    partnersById,
    designImagesByPoId,
    dataLoading,
    selectedMonth,
    selectedYear,
    allowedModules,
  } = useErp();

  const canGo = (mod: ModuleKey) => allowedModules.includes(mod);

  const [chartMode, setChartMode] = useState<'valuation' | 'production'>('valuation');
  const [hoveredCategory, setHoveredCategory] = useState<PackagingCategory | null>(null);

  const periodOrders = useMemo(
    () => orders.filter((o) => matchesPeriod(o.deadline || o.createdAt, selectedMonth, selectedYear)),
    [orders, selectedMonth, selectedYear]
  );

  const periodTransactions = useMemo(
    () =>
      transactions.filter((t) =>
        matchesPeriod(t.txDate || t.createdAt, selectedMonth, selectedYear)
      ),
    [transactions, selectedMonth, selectedYear]
  );

  const periodLabel = formatPeriodLabel(selectedMonth, selectedYear);

  const analytics = useMemo(() => {
    const totalInventoryCost = items.reduce(
      (sum, item) => sum + item.currentStock * item.unitCost,
      0
    );
    const totalPotentialRevenue = items
      .filter((i) => i.itemType === 'finished_good')
      .reduce((sum, item) => sum + item.currentStock * item.sellingPrice, 0);

    const lowStockItems = items.filter((item) => item.currentStock <= item.minStock);

    const activeOrders = periodOrders.filter((o) => o.status !== 'completed');
    const totalTarget = activeOrders.reduce((s, o) => s + o.targetQty, 0);
    const totalCompleted = activeOrders.reduce((s, o) => s + o.completedQty, 0);
    const avgProgress = totalTarget > 0 ? Math.round((totalCompleted / totalTarget) * 100) : 0;

    const totalIncome = periodTransactions
      .filter((t) => t.txType === 'income')
      .reduce((s, t) => s + t.amount, 0);
    const totalExpense = periodTransactions
      .filter((t) => t.txType === 'expense')
      .reduce((s, t) => s + t.amount, 0);
    const netCashflow = totalIncome - totalExpense;
    const pendingCount = periodTransactions.filter((t) => t.status === 'pending').length;

    const categoryBreakdown = CATEGORIES.map((cat) => {
      const catItems = items.filter((i) => i.packagingCategory === cat);
      const stockCost = catItems.reduce((s, i) => s + i.currentStock * i.unitCost, 0);
      const salesPotential = catItems
        .filter((i) => i.itemType === 'finished_good')
        .reduce((s, i) => s + i.currentStock * i.sellingPrice, 0);

      const catOrders = periodOrders.filter(
        (o) => itemsById[o.productId]?.packagingCategory === cat
      );
      const prodTarget = catOrders.reduce((s, o) => s + o.targetQty, 0);
      const prodDone = catOrders.reduce((s, o) => s + o.completedQty, 0);

      return {
        category: cat,
        skuCount: catItems.length,
        stockCost,
        salesPotential,
        prodTarget,
        prodDone,
        sharePct: totalInventoryCost > 0 ? (stockCost / totalInventoryCost) * 100 : 0,
      };
    });

    return {
      totalInventoryCost,
      totalPotentialRevenue,
      lowStockItems,
      activeOrders,
      avgProgress,
      totalIncome,
      totalExpense,
      netCashflow,
      pendingCount,
      categoryBreakdown,
    };
  }, [items, periodOrders, periodTransactions, itemsById]);

  const filmAfdukMonitor = useMemo(() => {
    const activeSos = customerPos
      .filter((po) => {
        if (po.returnedToPenawaran || po.status === 'completed') return false;
        return computePenawaranStatus(po).eligibleForSalesOrder;
      })
      .map((po) => {
        const status = resolveFilmAfdukStatus(po);
        const poImages = designImagesByPoId[po.id] || [];
        const mockup = resolvePrimaryMockupImage(po, poImages);
        const specs = getDesignSpecsList(po);
        const repeatPlain = isRepeatOrPlainOrder(po);
        const linkedSpks = orders.filter((o) => o.poId === po.id);
        const createdStr = typeof po.createdAt === 'string' ? po.createdAt : '';
        const sortStamp =
          po.filmAfdukUpdatedAt || po.convertedToSoAt || po.poDate || createdStr;
        return {
          po,
          status,
          mockup,
          specs,
          repeatPlain,
          linkedSpks,
          sortStamp,
        };
      })
      .sort((a, b) => b.sortStamp.localeCompare(a.sortStamp));

    const waiting = activeSos.filter((s) => s.status === 'waiting_film').length;
    const processing = activeSos.filter((s) => s.status === 'processing_film').length;
    const ready = activeSos.filter((s) => s.status === 'film_ready').length;

    return {
      rows: activeSos.slice(0, 6),
      total: activeSos.length,
      waiting,
      processing,
      ready,
    };
  }, [customerPos, designImagesByPoId, orders]);

  if (dataLoading) {
    return (
      <div className="space-y-6 font-penawaran">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="bg-slate-100 border border-slate-200 rounded-xl h-[58px] animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 h-80 animate-pulse" />
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 h-80 animate-pulse" />
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="font-penawaran bg-white border border-slate-200 rounded-2xl p-8 sm:p-12 text-center max-w-2xl mx-auto mt-8">
        <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto mb-5">
          <FileSpreadsheet className="w-7 h-7" />
        </div>
        <h2 className="text-2xl font-bold text-slate-900 mb-3">
          Database Siap untuk Data Master Baru
        </h2>
        <p className="text-sm text-slate-600 leading-relaxed mb-6">
          Seluruh data lama telah dibersihkan. Silakan unggah data Master Produk dan Master Konsumen langsung dari file Excel Anda, atau tambahkan data satu per satu untuk mulai bertransaksi.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          {canGo('master_products') && (
            <button
              type="button"
              onClick={() => onNavigate('master_products')}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Upload / Input Master Produk
            </button>
          )}
          {canGo('master_customers') && (
            <button
              type="button"
              onClick={() => onNavigate('master_customers')}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <Users className="w-4 h-4" />
              Upload / Input Master Konsumen
            </button>
          )}
        </div>
      </div>
    );
  }

  const maxBarValue = Math.max(
    1,
    ...analytics.categoryBreakdown.map((c) =>
      chartMode === 'valuation'
        ? Math.max(c.stockCost, c.salesPotential)
        : Math.max(c.prodTarget, c.prodDone)
    )
  );

  // Donut SVG math
  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  let accumulatedOffset = 0;

  return (
    <div className="space-y-6 font-penawaran">
      {/* KPI Row */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <KpiCard
          label="Nilai Aset Inventaris"
          value={formatCompactIDR(analytics.totalInventoryCost)}
          tone="amber"
          icon={<Boxes className="w-4 h-4" />}
        />
        <KpiCard
          label="SPK Produksi Aktif"
          value={`${analytics.activeOrders.length} SPK · ${analytics.avgProgress}%`}
          tone="indigo"
          icon={<Factory className="w-4 h-4" />}
        />
        <KpiCard
          label="Total Pemasukan"
          value={formatCompactIDR(analytics.totalIncome)}
          tone="emerald"
          icon={<TrendingUp className="w-4 h-4" />}
        />
        <KpiCard
          label="Arus Kas Bersih"
          value={formatCompactIDR(analytics.netCashflow)}
          tone={analytics.netCashflow >= 0 ? 'cyan' : 'rose'}
          icon={<Wallet className="w-4 h-4" />}
        />
      </section>

      {/* Main Analytical Charts Row */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Multi-Category Colorful Bar Chart */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Analitik Kemasan Multi-Produk
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Perbandingan otomatis berdasarkan data Master Produk &amp; Produksi Real-Time
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
              <button
                type="button"
                onClick={() => setChartMode('valuation')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  chartMode === 'valuation'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Valuasi &amp; Potensi Jual
              </button>
              <button
                type="button"
                onClick={() => setChartMode('production')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  chartMode === 'production'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Target vs Output SPK
              </button>
            </div>
          </div>

          {/* Interactive SVG Chart */}
          <div className="grid grid-cols-4 gap-4 items-end h-56 pt-4 pb-2 border-b border-slate-100">
            {analytics.categoryBreakdown.map((cat) => {
              const color = CATEGORY_COLOR_MAP[cat.category];
              const primaryVal =
                chartMode === 'valuation' ? cat.stockCost : cat.prodTarget;
              const secondaryVal =
                chartMode === 'valuation' ? cat.salesPotential : cat.prodDone;

              const h1 = Math.max(8, Math.round((primaryVal / maxBarValue) * 168));
              const h2 = Math.max(
                secondaryVal > 0 ? 8 : 2,
                Math.round((secondaryVal / maxBarValue) * 168)
              );

              return (
                <div
                  key={cat.category}
                  onMouseEnter={() => setHoveredCategory(cat.category)}
                  onMouseLeave={() => setHoveredCategory(null)}
                  className="flex flex-col items-center justify-end h-full group cursor-pointer"
                >
                  <div className="text-xs font-mono tabular-nums text-slate-600 mb-2 text-center truncate w-full">
                    {chartMode === 'valuation'
                      ? formatCompactIDR(Math.max(primaryVal, secondaryVal))
                      : `${formatNumber(secondaryVal)}/${formatNumber(primaryVal)}`}
                  </div>
                  <div className="flex items-end gap-2 h-44">
                    <div
                      className="w-7 sm:w-9 rounded-t-lg transition-all duration-200 opacity-85 group-hover:opacity-100"
                      style={{ height: `${h1}px`, backgroundColor: color.hex }}
                      title={
                        chartMode === 'valuation'
                          ? `Nilai HPP: ${formatIDR(primaryVal)}`
                          : `Target SPK: ${formatNumber(primaryVal)}`
                      }
                    />
                    <div
                      className="w-7 sm:w-9 rounded-t-lg transition-all duration-200 bg-slate-800/80 group-hover:bg-slate-900"
                      style={{ height: `${h2}px` }}
                      title={
                        chartMode === 'valuation'
                          ? `Potensi Jual: ${formatIDR(secondaryVal)}`
                          : `Terealisasi: ${formatNumber(secondaryVal)}`
                      }
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-4 gap-4 pt-3">
            {analytics.categoryBreakdown.map((cat) => {
              const color = CATEGORY_COLOR_MAP[cat.category];
              const isHighlighted = hoveredCategory === cat.category;
              return (
                <div
                  key={cat.category}
                  className={`text-center rounded-lg py-1.5 transition-colors ${
                    isHighlighted ? color.bgSoft : ''
                  }`}
                >
                  <div className="text-xs font-bold text-slate-900">{cat.category}</div>
                  <div className="text-xs text-slate-500 font-mono tabular-nums">
                    {cat.skuCount} SKU
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-amber-500 inline-block" />
                {chartMode === 'valuation' ? 'Nilai Modal (HPP)' : 'Target Produksi'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-slate-800 inline-block" />
                {chartMode === 'valuation' ? 'Potensi Nilai Jual' : 'Output Tercapai'}
              </span>
            </div>
            <span className="text-slate-400">Otomatis terhitung dari Menu Master</span>
          </div>
        </div>

        {/* Donut Chart Komposisi Aset */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">Komposisi Nilai Gudang</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Distribusi modal stok berdasarkan kategori kemasan
            </p>
          </div>

          <div className="my-4 flex items-center justify-center">
            <div className="relative w-40 h-40">
              <svg viewBox="0 0 160 160" className="w-full h-full -rotate-90">
                <circle
                  cx="80"
                  cy="80"
                  r={radius}
                  fill="none"
                  stroke="#f1f5f9"
                  strokeWidth="22"
                />
                {analytics.categoryBreakdown.map((cat) => {
                  const segLength = (cat.sharePct / 100) * circumference;
                  const dashArray = `${segLength} ${circumference}`;
                  const dashOffset = -accumulatedOffset;
                  accumulatedOffset += segLength;
                  if (segLength <= 0) return null;
                  return (
                    <circle
                      key={cat.category}
                      cx="80"
                      cy="80"
                      r={radius}
                      fill="none"
                      stroke={CATEGORY_COLOR_MAP[cat.category].hex}
                      strokeWidth="22"
                      strokeDasharray={dashArray}
                      strokeDashoffset={dashOffset}
                    />
                  );
                })}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                <span className="text-xs text-slate-500">Total Aset</span>
                <span className="text-sm font-bold text-slate-900 font-mono tabular-nums">
                  {formatCompactIDR(analytics.totalInventoryCost)}
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            {analytics.categoryBreakdown.map((cat) => (
              <div key={cat.category} className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0"
                    style={{ backgroundColor: CATEGORY_COLOR_MAP[cat.category].hex }}
                  />
                  <span className="font-semibold text-slate-700">{cat.category}</span>
                </div>
                <div className="font-mono tabular-nums text-slate-600">
                  {cat.sharePct.toFixed(1)}% · {formatCompactIDR(cat.stockCost)}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Real-Time Monitoring Cetak Film / Afduk */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 border border-indigo-200 flex items-center justify-center shrink-0">
              <Film className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Monitoring Cetak Film / Afduk
              </h2>
              <p className="text-xs text-slate-500">
                Status real-time dari tim Produksi / Afduk untuk Sales Order aktif
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-amber-200 bg-amber-50 text-amber-800 text-[11px] font-semibold font-mono tabular-nums">
              <Clock className="w-3 h-3" />
              {filmAfdukMonitor.waiting} Menunggu
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-blue-200 bg-blue-50 text-blue-700 text-[11px] font-semibold font-mono tabular-nums">
              <Film className="w-3 h-3" />
              {filmAfdukMonitor.processing} Proses
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 text-[11px] font-semibold font-mono tabular-nums">
              <CheckCircle2 className="w-3 h-3" />
              {filmAfdukMonitor.ready} Siap Cetak
            </span>
            {canGo('production_spk') && (
              <button
                type="button"
                onClick={() => onNavigate('production_spk')}
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 inline-flex items-center gap-1 ml-1 cursor-pointer"
              >
                Buka SPK
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {filmAfdukMonitor.rows.length === 0 ? (
          <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200/80 rounded-lg px-4 py-3">
            Belum ada Sales Order aktif yang membutuhkan pemantauan cetak film / afduk.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-semibold">Mockup &amp; No. SO</th>
                  <th className="py-2 pr-3 font-semibold">Brand &amp; Konsumen</th>
                  <th className="py-2 pr-3 font-semibold">Spesifikasi Desain</th>
                  <th className="py-2 pr-3 font-semibold">SPK</th>
                  <th className="py-2 pr-3 font-semibold">Status Film / Afduk</th>
                  <th className="py-2 font-semibold text-right">Update Terakhir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filmAfdukMonitor.rows.map(
                  ({ po, status, mockup, specs, repeatPlain, linkedSpks }) => {
                    const cust = partnersById[po.customerId];
                    const statusMeta = FILM_AFDUK_STATUS_META[status];
                    return (
                      <tr key={po.id} className="hover:bg-slate-50/80 align-middle">
                        <td className="py-2.5 pr-3">
                          <div className="flex items-center gap-2.5">
                            {mockup ? (
                              <img
                                src={mockup.dataUrl}
                                alt={mockup.fileName}
                                className="w-9 h-9 rounded-lg border border-slate-200 object-cover shrink-0 bg-white"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-lg border border-dashed border-slate-200 bg-slate-50 flex items-center justify-center text-[9px] text-slate-400 font-semibold shrink-0">
                                {repeatPlain ? 'POLOS' : '-'}
                              </div>
                            )}
                            <span className="font-mono font-bold text-slate-900 whitespace-nowrap">
                              {po.poNumber}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="font-semibold text-slate-900 truncate max-w-[180px]">
                            {po.brandName}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[180px]">
                            {cust ? cust.name : '-'}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3">
                          {specs.length > 0 ? (
                            <div className="text-[11px] text-slate-700 truncate max-w-[260px]">
                              {specs.map((s) => `${s.label}: ${s.value}`).join(' · ')}
                            </div>
                          ) : repeatPlain ? (
                            <span className="text-[11px] text-slate-500">
                              Repeat Order / Produk Polos
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-400">-</span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums text-[11px] text-slate-700 whitespace-nowrap">
                          {linkedSpks.length > 0 ? `${linkedSpks.length} SPK` : 'Belum'}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold whitespace-nowrap ${statusMeta.badgeClass}`}
                          >
                            {statusMeta.label}
                          </span>
                        </td>
                        <td className="py-2.5 text-right text-[11px] text-slate-500 whitespace-nowrap">
                          {po.filmAfdukUpdatedAt ? (
                            <div>
                              <div className="font-mono tabular-nums text-slate-700">
                                {formatDateID(po.filmAfdukUpdatedAt)}
                              </div>
                              {po.filmAfdukUpdatedBy && (
                                <div className="text-[10px] text-slate-400 truncate max-w-[130px] ml-auto">
                                  {po.filmAfdukUpdatedBy}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span>-</span>
                          )}
                        </td>
                      </tr>
                    );
                  }
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Bottom Analytical Grids: Machines, Low Stock Alerts & Finance */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Live Machines & Active SPK */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">Monitor Produksi &amp; Mesin</h2>
              <p className="text-xs text-slate-500">Terhubung langsung dengan SPK Produksi</p>
            </div>
            {canGo('production_spk') && (
              <button
                type="button"
                onClick={() => onNavigate('production_spk')}
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 inline-flex items-center gap-1 cursor-pointer"
              >
                Kelola SPK
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-100">
            {machines.map((m) => {
              const activeOrder = periodOrders.find(
                (o) => o.machineId === m.id && o.status !== 'completed'
              );
              const activeProduct = activeOrder ? itemsById[activeOrder.productId] : null;
              const statusLabel =
                m.status === 'running'
                  ? 'Berjalan'
                  : m.status === 'idle'
                  ? 'Standby'
                  : 'Perawatan';
              const statusColor =
                m.status === 'running'
                  ? 'text-emerald-700 bg-emerald-50'
                  : m.status === 'idle'
                  ? 'text-cyan-700 bg-cyan-50'
                  : 'text-amber-700 bg-amber-50';

              return (
                <div key={m.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono text-slate-500">{m.code}</span>
                      <span className="text-sm font-semibold text-slate-900 truncate">
                        {m.name}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 truncate mt-0.5">
                      {activeOrder && activeProduct
                        ? `${activeOrder.spkNumber} · ${activeProduct.name}`
                        : `Kapasitas ${formatNumber(m.capacityPerHour)} unit/jam · Kategori ${m.lineCategory}`}
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 ${statusColor}`}
                  >
                    {statusLabel}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Low Stock Alert & Recent Finance */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                <h2 className="text-base font-bold text-slate-900">
                  Peringatan Stok Minimum
                </h2>
              </div>
              {canGo('inventory') && (
                <button
                  type="button"
                  onClick={() => onNavigate('inventory')}
                  className="text-xs font-semibold text-amber-700 hover:text-amber-800 inline-flex items-center gap-1 cursor-pointer"
                >
                  Buka Gudang
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {analytics.lowStockItems.length === 0 ? (
              <div className="text-xs text-emerald-700 bg-emerald-50 rounded-lg px-4 py-3 font-medium">
                Semua produk dan bahan baku berada di atas batas stok minimum.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 font-semibold">SKU &amp; Nama Item</th>
                      <th className="py-2 font-semibold">Kategori</th>
                      <th className="py-2 font-semibold text-right">Stok Saat Ini</th>
                      <th className="py-2 font-semibold text-right">Batas Min</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {analytics.lowStockItems.slice(0, 4).map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50">
                        <td className="py-2.5 pr-3">
                          <span className="font-mono text-slate-500 mr-2">{item.sku}</span>
                          <span className="font-semibold text-slate-900">{item.name}</span>
                        </td>
                        <td className="py-2.5 text-slate-600">{item.packagingCategory}</td>
                        <td className="py-2.5 text-right font-mono tabular-nums font-bold text-rose-600">
                          {formatNumber(item.currentStock)} {item.unit}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-slate-600">
                          {formatNumber(item.minStock)} {item.unit}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-200">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-emerald-600" />
                <h2 className="text-base font-bold text-slate-900">
                  Transaksi Keuangan Terbaru
                </h2>
              </div>
              {canGo('finance_ar') && (
                <button
                  type="button"
                  onClick={() => onNavigate('finance_ar')}
                  className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1 cursor-pointer"
                >
                  Buku Kas
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="divide-y divide-slate-100">
              {periodTransactions.length === 0 ? (
                <div className="py-4 text-xs text-slate-500">
                  Belum ada transaksi keuangan pada periode {periodLabel}.
                </div>
              ) : (
                periodTransactions.slice(0, 3).map((tx) => {
                  const partner = tx.partnerId ? partnersById[tx.partnerId] : null;
                  return (
                    <div key={tx.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">
                          {tx.docNumber} · {partner ? partner.name : tx.category}
                        </div>
                        <div className="text-slate-500 truncate">
                          {formatDateID(tx.txDate)} · {tx.description}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div
                          className={`font-mono tabular-nums font-bold ${
                            tx.txType === 'income' ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          {tx.txType === 'income' ? '+' : '-'}
                          {formatIDR(tx.amount)}
                        </div>
                        <div className="text-slate-500">
                          {tx.status === 'paid' ? 'Lunas' : 'Tertunda'}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
