import { useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle,
  CheckCircle2,
  Eye,
  Factory,
  FileDown,
  Monitor,
  Package,
  Play,
  RotateCcw,
  Search,
  Smartphone,
  Truck,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import {
  DeliveryOrder,
  DeliveryStatus,
  PrintType,
  ProductionStatus,
} from '../types/erp';
import { CATEGORY_COLOR_MAP, formatDateID, formatNumber } from '../utils/formatters';
import { computeAutoPoStatus } from '../utils/poStatus';
import { downloadSuratJalanPdf } from '../utils/suratJalanPdf';
import { ConfirmDeliveryModal } from './ConfirmDeliveryModal';

interface MobileShopFloorViewProps {
  onExitMobileMode?: () => void;
}

const SPK_STATUS_META: Record<ProductionStatus, { label: string; colorClass: string }> = {
  queued: { label: 'Antrean', colorClass: 'bg-slate-100 text-slate-700' },
  in_progress: { label: 'Sedang Proses', colorClass: 'bg-indigo-50 text-indigo-700' },
  qc: { label: 'Quality Control', colorClass: 'bg-cyan-50 text-cyan-700' },
  completed: { label: 'Selesai', colorClass: 'bg-emerald-50 text-emerald-700' },
};

export function MobileShopFloorView({ onExitMobileMode }: MobileShopFloorViewProps) {
  const {
    deliveryOrders,
    customerPos,
    purchasingOrders,
    transactions,
    orders,
    partnersById,
    itemsById,
    posById,
    designImagesByPoId,
    updateDeliveryStatus,
    updateProductionProgress,
    completeProductionOrder,
    pushToast,
  } = useErp();

  const [activeTab, setActiveTab] = useState<'delivery' | 'spk'>('delivery');

  // Delivery / Driver states
  const [doSearch, setDoSearch] = useState('');
  const [doStatusFilter, setDoStatusFilter] = useState<'ALL' | DeliveryStatus>('ALL');
  const [confirmTarget, setConfirmTarget] = useState<DeliveryOrder | null>(null);
  const [proofLightboxTarget, setProofLightboxTarget] = useState<DeliveryOrder | null>(null);

  // SPK / Operator states
  const [spkSearch, setSpkSearch] = useState('');
  const [spkPrintFilter, setSpkPrintFilter] = useState<'ALL' | PrintType>('ALL');
  const [spkStatusFilter, setSpkStatusFilter] = useState<'ACTIVE' | 'ALL' | ProductionStatus>(
    'ACTIVE'
  );
  const [mockupLightbox, setMockupLightbox] = useState<{
    title: string;
    dataUrl: string;
  } | null>(null);

  const deliveryCounts = useMemo(() => {
    const ready = deliveryOrders.filter((d) => d.status === 'ready').length;
    const shipped = deliveryOrders.filter((d) => d.status === 'shipped').length;
    const delivered = deliveryOrders.filter((d) => d.status === 'delivered').length;
    return { ready, shipped, delivered, total: deliveryOrders.length };
  }, [deliveryOrders]);

  const activeSpkCount = useMemo(
    () => orders.filter((o) => o.status !== 'completed').length,
    [orders]
  );

  const filteredDeliveries = useMemo(() => {
    const q = doSearch.trim().toLowerCase();
    return deliveryOrders.filter((d) => {
      if (doStatusFilter !== 'ALL' && d.status !== doStatusFilter) return false;
      if (!q) return true;
      const cust = partnersById[d.customerId];
      const item = itemsById[d.itemId];
      const po = d.poId ? posById[d.poId] : undefined;
      return (
        d.doNumber.toLowerCase().includes(q) ||
        (cust?.name || '').toLowerCase().includes(q) ||
        (item?.name || '').toLowerCase().includes(q) ||
        (po?.poNumber || '').toLowerCase().includes(q) ||
        (d.driverName || '').toLowerCase().includes(q) ||
        (d.notes || '').toLowerCase().includes(q)
      );
    });
  }, [deliveryOrders, doSearch, doStatusFilter, partnersById, itemsById, posById]);

  const filteredSpks = useMemo(() => {
    const q = spkSearch.trim().toLowerCase();
    return orders.filter((order) => {
      if (spkStatusFilter === 'ACTIVE' && order.status === 'completed') return false;
      if (
        spkStatusFilter !== 'ACTIVE' &&
        spkStatusFilter !== 'ALL' &&
        order.status !== spkStatusFilter
      ) {
        return false;
      }
      if (spkPrintFilter !== 'ALL' && (order.printType || 'Lainnya') !== spkPrintFilter) {
        return false;
      }
      if (!q) return true;
      const prod = order.productId ? itemsById[order.productId] : undefined;
      return (
        order.spkNumber.toLowerCase().includes(q) ||
        (order.poNumber || '').toLowerCase().includes(q) ||
        (prod?.name || order.productName || '').toLowerCase().includes(q) ||
        (order.printType || '').toLowerCase().includes(q)
      );
    });
  }, [orders, spkSearch, spkStatusFilter, spkPrintFilter, itemsById]);

  return (
    <div className="max-w-2xl mx-auto space-y-4 pb-8">
      {/* Top Mode HP Header Card */}
      <div className="bg-slate-950 text-white rounded-2xl p-4 shadow-md space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/20 text-cyan-300 flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold tracking-tight truncate">
                Mode HP — Operator &amp; Driver
              </h2>
              <p className="text-[11px] text-slate-300 truncate">
                Shop Floor Produksi SPK &amp; Konfirmasi Pengiriman DO Lapangan
              </p>
            </div>
          </div>

          {onExitMobileMode && (
            <button
              type="button"
              onClick={onExitMobileMode}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold cursor-pointer shrink-0"
            >
              <Monitor className="w-3.5 h-3.5" />
              Mode Office
            </button>
          )}
        </div>

        {/* 2 Primary Mobile Tabs */}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={() => setActiveTab('delivery')}
            className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              activeTab === 'delivery'
                ? 'bg-emerald-500 text-slate-950 shadow-sm'
                : 'bg-white/10 text-slate-200 hover:bg-white/15'
            }`}
          >
            <Truck className="w-4 h-4 shrink-0" />
            <span>Pengiriman / DO</span>
            {deliveryCounts.shipped + deliveryCounts.ready > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full font-mono text-[10px] ${
                  activeTab === 'delivery'
                    ? 'bg-slate-950 text-emerald-300'
                    : 'bg-amber-400 text-slate-950'
                }`}
              >
                {deliveryCounts.shipped + deliveryCounts.ready}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('spk')}
            className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              activeTab === 'spk'
                ? 'bg-cyan-400 text-slate-950 shadow-sm'
                : 'bg-white/10 text-slate-200 hover:bg-white/15'
            }`}
          >
            <Factory className="w-4 h-4 shrink-0" />
            <span>Produksi / SPK</span>
            {activeSpkCount > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full font-mono text-[10px] ${
                  activeTab === 'spk'
                    ? 'bg-slate-950 text-cyan-300'
                    : 'bg-cyan-500/30 text-cyan-200'
                }`}
              >
                {activeSpkCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* =================================================================== */}
      {/* TAB 1: PENGIRIMAN / DO (DRIVER LAPANGAN)                            */}
      {/* =================================================================== */}
      {activeTab === 'delivery' && (
        <div className="space-y-3">
          {/* Search & Status Quick Chips */}
          <div className="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={doSearch}
                onChange={(e) => setDoSearch(e.target.value)}
                placeholder="Cari No. DO, Konsumen, Supir, atau No. SO..."
                className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'ALL', label: `Semua (${deliveryCounts.total})` },
                  { id: 'shipped', label: `Dalam Pengiriman (${deliveryCounts.shipped})` },
                  { id: 'ready', label: `Siap Muat (${deliveryCounts.ready})` },
                  { id: 'delivered', label: `Terkirim (${deliveryCounts.delivered})` },
                ] as const
              ).map((chip) => {
                const active = doStatusFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setDoStatusFilter(chip.id)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                      active
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </div>

          {filteredDeliveries.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
              Tidak ada Delivery Order yang sesuai filter.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredDeliveries.map((d) => {
                const cust = partnersById[d.customerId];
                const item = itemsById[d.itemId];
                const po = d.poId
                  ? posById[d.poId] || customerPos.find((p) => p.id === d.poId)
                  : undefined;
                const autoPo = po
                  ? computeAutoPoStatus(po, deliveryOrders, transactions, purchasingOrders)
                  : null;

                return (
                  <div
                    key={d.id}
                    className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-xs"
                  >
                    {/* Top Row: DO# + Status */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-extrabold text-sm text-slate-900">
                            {d.doNumber}
                          </span>
                          {po && (
                            <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-mono text-[10px] font-bold">
                              {po.poNumber}
                            </span>
                          )}
                          {autoPo && (
                            <span
                              className={`px-2 py-0.5 rounded border text-[10px] font-bold ${autoPo.badgeClass}`}
                            >
                              PO: {autoPo.label}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Tgl Kirim: {formatDateID(d.shipDate)} · Supir: {d.driverName || '-'} (
                          {d.vehicleNo || '-'})
                        </div>
                      </div>

                      {d.status === 'ready' && (
                        <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold shrink-0">
                          Siap Muat
                        </span>
                      )}
                      {d.status === 'shipped' && (
                        <span className="px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 text-[11px] font-bold shrink-0">
                          Dalam Pengiriman
                        </span>
                      )}
                      {d.status === 'delivered' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Terkirim
                        </span>
                      )}
                    </div>

                    {/* Customer & Item Detail */}
                    <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 space-y-1 text-xs">
                      <div className="font-bold text-slate-900">
                        {cust ? cust.name : d.customerId}
                      </div>
                      {d.notes && (
                        <div className="text-[11px] text-slate-600 leading-snug">{d.notes}</div>
                      )}
                      <div className="pt-1 flex items-center justify-between gap-2 border-t border-slate-200/70">
                        <span className="font-semibold text-slate-800 truncate">
                          {item ? item.name : d.itemId}
                        </span>
                        <span className="font-mono font-extrabold text-slate-900 shrink-0">
                          {formatNumber(d.qty)} {item?.unit || 'Pcs'}
                        </span>
                      </div>
                      {d.keepRemainingInClientStorage && (d.titipGudangQty ?? 0) > 0 && (
                        <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-100 text-purple-800 text-[10px] font-bold">
                          <Package className="w-3 h-3" />
                          Sisa {formatNumber(d.titipGudangQty ?? 0)} Titip Gudang Klien
                        </div>
                      )}
                    </div>

                    {/* Delivered Proof Summary */}
                    {d.status === 'delivered' && (
                      <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0 space-y-0.5">
                          <div className="font-bold text-emerald-900 truncate">
                            Penerima: {d.recipientName || '-'}
                          </div>
                          {d.trackingNumber && (
                            <div className="font-mono text-[11px] text-emerald-800">
                              Resi: {d.trackingNumber}
                            </div>
                          )}
                          {d.deliveredAt && (
                            <div className="text-[10px] font-mono text-emerald-700">
                              {new Date(d.deliveredAt).toLocaleString('id-ID', {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })}
                            </div>
                          )}
                        </div>
                        {d.proofImageDataUrl && (
                          <button
                            type="button"
                            onClick={() => setProofLightboxTarget(d)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-emerald-300 text-emerald-800 font-bold text-[11px] hover:bg-emerald-100 cursor-pointer shrink-0"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Foto Bukti
                          </button>
                        )}
                      </div>
                    )}

                    {/* Mobile Touch Action Buttons */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {d.status === 'ready' && (
                        <button
                          type="button"
                          onClick={() => updateDeliveryStatus(d.id, 'shipped')}
                          className="flex-1 inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 cursor-pointer shadow-sm"
                        >
                          <Truck className="w-4 h-4" />
                          Mulai Kirim &amp; Potong Stok
                        </button>
                      )}

                      {d.status === 'shipped' && (
                        <button
                          type="button"
                          onClick={() => setConfirmTarget(d)}
                          className="flex-1 inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 cursor-pointer shadow-sm"
                        >
                          <Camera className="w-4 h-4" />
                          📸 Konfirmasi Terkirim
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={async () => {
                          await downloadSuratJalanPdf({
                            delivery: d,
                            customer: cust,
                            item,
                            po,
                          });
                          pushToast({
                            title: 'Surat Jalan 2 Rangkap PDF Diunduh',
                            description: d.doNumber,
                            variant: 'success',
                          });
                        }}
                        className="inline-flex items-center justify-center gap-1.5 py-3 px-3.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
                      >
                        <FileDown className="w-4 h-4" />
                        <span>SJ PDF</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: PRODUKSI / SPK (OPERATOR SHOP FLOOR)                         */}
      {/* =================================================================== */}
      {activeTab === 'spk' && (
        <div className="space-y-3">
          {/* Filters */}
          <div className="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={spkSearch}
                onChange={(e) => setSpkSearch(e.target.value)}
                placeholder="Cari No. SPK, No. SO, produk, atau jenis cetak..."
                className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-cyan-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={spkPrintFilter}
                onChange={(e) => setSpkPrintFilter(e.target.value as 'ALL' | PrintType)}
                className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700"
              >
                <option value="ALL">Semua Jenis Cetak</option>
                <option value="Sablon Cup">Sablon Cup</option>
                <option value="Sablon Datar">Sablon Datar</option>
                <option value="Digital">Digital</option>
                <option value="Cetak Silinder">Cetak Silinder</option>
                <option value="Offset & Printing">Offset &amp; Printing</option>
              </select>

              <select
                value={spkStatusFilter}
                onChange={(e) =>
                  setSpkStatusFilter(e.target.value as 'ACTIVE' | 'ALL' | ProductionStatus)
                }
                className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700"
              >
                <option value="ACTIVE">SPK Aktif ({activeSpkCount})</option>
                <option value="ALL">Semua SPK ({orders.length})</option>
                <option value="queued">Antrean</option>
                <option value="in_progress">Sedang Proses</option>
                <option value="qc">Quality Control</option>
                <option value="completed">Selesai</option>
              </select>
            </div>
          </div>

          {filteredSpks.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
              Tidak ada SPK yang sesuai filter.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredSpks.map((order) => {
                const product = order.productId ? itemsById[order.productId] : undefined;
                const pct = Math.min(
                  100,
                  Math.round((order.completedQty / Math.max(1, order.targetQty)) * 100)
                );
                const meta = SPK_STATUS_META[order.status];
                const catTheme = product
                  ? CATEGORY_COLOR_MAP[product.packagingCategory]
                  : CATEGORY_COLOR_MAP.Umum;
                const poMockup =
                  order.poId && designImagesByPoId[order.poId]
                    ? designImagesByPoId[order.poId].find(
                        (img) => img.imageKind === 'mockup_final'
                      ) || designImagesByPoId[order.poId][0]
                    : undefined;

                return (
                  <div
                    key={order.id}
                    className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {poMockup && (
                          <button
                            type="button"
                            onClick={() =>
                              setMockupLightbox({
                                title: `Mockup ${order.spkNumber}`,
                                dataUrl: poMockup.dataUrl,
                              })
                            }
                            className="w-12 h-12 rounded-xl border border-slate-200 overflow-hidden shrink-0 cursor-pointer"
                            title="Lihat Mockup Disetujui"
                          >
                            <img
                              src={poMockup.dataUrl}
                              alt={poMockup.fileName}
                              className="w-full h-full object-cover"
                            />
                          </button>
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="font-mono font-extrabold text-slate-900">
                              {order.spkNumber}
                            </span>
                            {order.poNumber && (
                              <span className="font-mono font-semibold text-indigo-700">
                                · SO: {order.poNumber}
                              </span>
                            )}
                          </div>
                          <div className="font-bold text-sm text-slate-900 truncate mt-0.5">
                            {product ? product.name : order.productName || order.productId}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {order.printType || 'Produksi'} · Target{' '}
                            {formatDateID(order.deadline)}
                          </div>
                        </div>
                      </div>

                      <span
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 ${meta.colorClass}`}
                      >
                        {meta.label}
                      </span>
                    </div>

                    {/* Progress Bar */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-600">Output Produksi</span>
                        <span className="font-mono font-bold text-slate-900">
                          {formatNumber(order.completedQty)} / {formatNumber(order.targetQty)}{' '}
                          {product?.unit || 'Pcs'} ({pct}%)
                        </span>
                      </div>
                      <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-200"
                          style={{
                            width: `${pct}%`,
                            backgroundColor:
                              order.status === 'completed' ? '#059669' : catTheme.hex,
                          }}
                        />
                      </div>
                    </div>

                    {order.status !== 'completed' ? (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {order.status === 'queued' && (
                          <button
                            type="button"
                            onClick={() =>
                              updateProductionProgress(
                                order.id,
                                'in_progress',
                                Math.max(order.completedQty, Math.round(order.targetQty * 0.25))
                              )
                            }
                            className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                            Mulai
                          </button>
                        )}
                        {order.status === 'in_progress' && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                updateProductionProgress(
                                  order.id,
                                  'in_progress',
                                  Math.min(
                                    order.targetQty,
                                    order.completedQty +
                                      Math.max(1, Math.round(order.targetQty * 0.25))
                                  )
                                )
                              }
                              className="py-2.5 px-3 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
                            >
                              +25% Output
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateProductionProgress(order.id, 'qc', order.targetQty)
                              }
                              className="py-2.5 px-3 rounded-xl bg-cyan-600 text-white text-xs font-bold hover:bg-cyan-700 cursor-pointer"
                            >
                              Masuk QC
                            </button>
                          </>
                        )}
                        {order.status === 'qc' && (
                          <button
                            type="button"
                            onClick={() =>
                              updateProductionProgress(
                                order.id,
                                'in_progress',
                                order.completedQty
                              )
                            }
                            className="inline-flex items-center gap-1 py-2.5 px-3 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Revisi
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => completeProductionOrder(order.id)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 cursor-pointer"
                        >
                          <CheckCircle className="w-3.5 h-3.5" />
                          Selesai &amp; Potong BOM
                        </button>
                      </div>
                    ) : (
                      <div className="pt-2 border-t border-slate-100 text-[11px] font-semibold text-emerald-700 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Produksi selesai &amp; stok produk jadi telah masuk gudang.
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Modal Konfirmasi Terkirim + Foto Bukti (Driver Mode HP) */}
      {confirmTarget && (
        <ConfirmDeliveryModal
          delivery={confirmTarget}
          onClose={() => setConfirmTarget(null)}
        />
      )}

      {/* Lightbox Foto Bukti Terkirim */}
      {proofLightboxTarget && proofLightboxTarget.proofImageDataUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4"
          onClick={() => setProofLightboxTarget(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Foto Bukti — {proofLightboxTarget.doNumber}
                </h4>
                <p className="text-[11px] text-slate-600">
                  Penerima: <strong>{proofLightboxTarget.recipientName || '-'}</strong>
                  {proofLightboxTarget.trackingNumber
                    ? ` · Resi: ${proofLightboxTarget.trackingNumber}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProofLightboxTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
                aria-label="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 bg-slate-50 flex items-center justify-center">
              <img
                src={proofLightboxTarget.proofImageDataUrl}
                alt={`Bukti ${proofLightboxTarget.doNumber}`}
                className="max-h-[70vh] w-auto object-contain rounded-xl border border-slate-200 bg-white"
              />
            </div>
          </div>
        </div>
      )}

      {/* Lightbox Mockup SPK */}
      {mockupLightbox && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4"
          onClick={() => setMockupLightbox(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900">{mockupLightbox.title}</h4>
              <button
                type="button"
                onClick={() => setMockupLightbox(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
                aria-label="Tutup mockup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 bg-slate-50 flex items-center justify-center">
              <img
                src={mockupLightbox.dataUrl}
                alt={mockupLightbox.title}
                className="max-h-[70vh] w-auto object-contain rounded-xl border border-slate-200 bg-white"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
