import { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Eye,
  FileDown,
  Package,
  Plus,
  Printer,
  Search,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { DeliveryOrder, DeliveryStatus } from '../types/erp';
import { formatDateID, formatNumber, getTodayISO, matchesPeriod } from '../utils/formatters';
import { computePenawaranStatus } from '../utils/penawaranStatus';
import { downloadSuratJalanPdf } from '../utils/suratJalanPdf';
import { CompanyLogo } from './CompanyLogo';
import { ConfirmDeliveryModal } from './ConfirmDeliveryModal';

interface DeliveryOrderViewProps {
  createSignal: number;
}

export function DeliveryOrderView({ createSignal }: DeliveryOrderViewProps) {
  const {
    deliveryOrders,
    customerPos,
    partners,
    items,
    partnersById,
    itemsById,
    posById,
    createDeliveryOrder,
    updateDeliveryStatus,
    deleteDeliveryOrder,
    pushToast,
    selectedMonth,
    selectedYear,
  } = useErp();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | DeliveryStatus>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [printPreviewTarget, setPrintPreviewTarget] = useState<DeliveryOrder | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<DeliveryOrder | null>(null);
  const [proofLightboxTarget, setProofLightboxTarget] = useState<DeliveryOrder | null>(null);

  const customers = useMemo(
    () => partners.filter((p) => p.partnerType === 'customer'),
    [partners]
  );
  const finishedGoods = useMemo(
    () => items.filter((i) => i.itemType === 'finished_good'),
    [items]
  );

  const { salesOrdersList, otherPosList } = useMemo(() => {
    const so = customerPos.filter((p) => computePenawaranStatus(p).eligibleForSalesOrder);
    const others = customerPos.filter((p) => !computePenawaranStatus(p).eligibleForSalesOrder);
    return { salesOrdersList: so, otherPosList: others };
  }, [customerPos]);

  const [form, setForm] = useState({
    doNumber: '',
    poId: '',
    poItemIndex: 0,
    customerId: '',
    itemId: '',
    qty: 200,
    keepRemainingInClientStorage: false,
    shipDate: getTodayISO(),
    driverName: '',
    vehicleNo: '',
    notes: '',
  });

  const getPoProgress = (poId: string, itemIdx = 0) => {
    const po = poId ? posById[poId] : undefined;
    if (!po) {
      return {
        orderedQty: 0,
        shippedQty: 0,
        queuedReadyQty: 0,
        remainingUnshipped: 0,
      };
    }
    const targetItem = po.items[itemIdx] || po.items[0];
    const hasMulti = po.items.length > 1 && Boolean(targetItem);
    const orderedQty = hasMulti
      ? Number(targetItem?.qty) || 0
      : po.items.reduce((sum, row) => sum + (Number(row.qty) || 0), 0);

    const matchingDos = deliveryOrders.filter((d) => {
      if (d.poId !== po.id) return false;
      if (!hasMulti) return true;
      if (typeof d.poItemIndex === 'number') return d.poItemIndex === itemIdx;
      return d.itemId === targetItem?.itemId;
    });

    const shippedQty = matchingDos
      .filter((d) => d.status === 'shipped' || d.status === 'delivered')
      .reduce((sum, d) => sum + (Number(d.qty) || 0), 0);
    const queuedReadyQty = matchingDos
      .filter((d) => d.status === 'ready')
      .reduce((sum, d) => sum + (Number(d.qty) || 0), 0);
    const remainingUnshipped = Math.max(0, orderedQty - shippedQty);
    return { orderedQty, shippedQty, queuedReadyQty, remainingUnshipped };
  };

  const openNew = () => {
    const firstPo = salesOrdersList[0] || customerPos[0];
    const cust = firstPo ? partnersById[firstPo.customerId] : customers[0];
    const firstOutlet = cust?.brandOutlets?.find(
      (b) => b.brandName.toLowerCase() === (firstPo?.brandName || '').toLowerCase()
    ) || cust?.brandOutlets?.[0];
    const prog = firstPo ? getPoProgress(firstPo.id, 0) : null;
    const defaultQty =
      prog && prog.remainingUnshipped > 0
        ? prog.remainingUnshipped
        : firstPo?.items[0]?.qty || 200;

    setForm({
      doNumber: `DO-2026-${String(deliveryOrders.length + 75).padStart(3, '0')}`,
      poId: firstPo?.id || '',
      poItemIndex: 0,
      customerId: cust?.id || '',
      itemId: firstPo?.items[0]?.itemId || finishedGoods[0]?.id || '',
      qty: defaultQty,
      keepRemainingInClientStorage: false,
      shipDate: getTodayISO(),
      driverName: '',
      vehicleNo: '',
      notes: firstOutlet
        ? `${firstOutlet.brandName}${firstOutlet.address ? ` — ${firstOutlet.address}` : ''}`
        : cust?.city || '',
    });
    setModalOpen(true);
  };

  useEffect(() => {
    if (createSignal > 0) openNew();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createSignal]);

  const selectedPo = form.poId ? posById[form.poId] : undefined;
  const selectedPoProgress = useMemo(() => {
    if (!selectedPo) {
      return {
        orderedQty: 0,
        shippedQty: 0,
        queuedReadyQty: 0,
        remainingUnshipped: 0,
      };
    }
    return getPoProgress(selectedPo.id, form.poItemIndex);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPo, form.poItemIndex, deliveryOrders]);

  const isPartialDelivery =
    Boolean(selectedPo) &&
    selectedPoProgress.remainingUnshipped > 0 &&
    form.qty > 0 &&
    form.qty < selectedPoProgress.remainingUnshipped;

  const remainingAfterCurrentSend = isPartialDelivery
    ? Math.max(0, selectedPoProgress.remainingUnshipped - form.qty)
    : 0;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return deliveryOrders.filter((d) => {
      const cust = partnersById[d.customerId];
      const item = itemsById[d.itemId];
      const po = d.poId ? posById[d.poId] : null;
      const matchPeriod = matchesPeriod(d.shipDate || d.createdAt, selectedMonth, selectedYear);
      const matchStatus = statusFilter === 'ALL' || d.status === statusFilter;
      const matchQ =
        !q ||
        d.doNumber.toLowerCase().includes(q) ||
        cust?.name.toLowerCase().includes(q) ||
        item?.name.toLowerCase().includes(q) ||
        po?.poNumber.toLowerCase().includes(q);
      return matchPeriod && matchStatus && matchQ;
    });
  }, [deliveryOrders, search, statusFilter, partnersById, itemsById, posById, selectedMonth, selectedYear]);

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari No. DO, No. SO / PO, Konsumen, atau Produk..."
            className="w-full pl-10 pr-4 py-2 bg-white border border-slate-200 rounded-full text-xs"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | DeliveryStatus)}
            className="px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-700"
          >
            <option value="ALL">Semua Status</option>
            <option value="ready">Siap Muat</option>
            <option value="shipped">Dalam Pengiriman</option>
            <option value="delivered">Terkirim</option>
          </select>
          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-950 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Buat Delivery Order
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-xs text-slate-500">
          Belum ada Delivery Order (Surat Jalan).
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-max text-left text-[11px] border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5 font-semibold whitespace-nowrap">No. DO</th>
                  <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Tanggal Kirim</th>
                  <th className="px-3 py-2.5 font-semibold whitespace-nowrap">No. SO / PO</th>
                  <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Konsumen</th>
                  <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Produk &amp; Qty</th>
                  <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Supir &amp; Armada</th>
                  <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Status</th>
                  <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((d) => {
                  const cust = partnersById[d.customerId];
                  const item = itemsById[d.itemId];
                  const po = d.poId ? posById[d.poId] : null;
                  return (
                    <tr key={d.id} className="hover:bg-slate-50/80">
                      <td className="px-3 py-2.5 whitespace-nowrap font-mono font-bold text-slate-900">
                        {d.doNumber}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap font-mono text-slate-600">
                        {formatDateID(d.shipDate)}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap font-mono font-semibold text-slate-700">
                        {po ? po.poNumber : '-'}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="font-semibold text-slate-900">
                          {cust ? cust.name : d.customerId}
                        </div>
                        {d.notes && (
                          <div className="text-[10px] text-slate-500 whitespace-nowrap">
                            {d.notes}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">
                          {item ? item.name : d.itemId}
                        </div>
                        <div className="font-mono tabular-nums text-slate-600">
                          Kirim: {formatNumber(d.qty)} {item?.unit || 'unit'}
                        </div>
                        {d.keepRemainingInClientStorage && (d.titipGudangQty ?? 0) > 0 && (
                          <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-50 border border-purple-200 text-[10px] font-semibold text-purple-700">
                            <Package className="w-3 h-3" />
                            Titip Gudang Klien: {formatNumber(d.titipGudangQty ?? 0)}{' '}
                            {item?.unit || 'unit'}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                        <div>
                          {d.driverName || '-'} · <span className="font-mono">{d.vehicleNo || '-'}</span>
                        </div>
                        {d.trackingNumber && (
                          <div className="text-[11px] font-mono text-indigo-700 mt-0.5">
                            Resi: {d.trackingNumber}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {d.status === 'ready' && (
                          <span className="text-amber-700 font-semibold whitespace-nowrap">
                            Siap Muat
                          </span>
                        )}
                        {d.status === 'shipped' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 font-semibold whitespace-nowrap">
                            <Truck className="w-3 h-3" />
                            Dalam Pengiriman
                          </span>
                        )}
                        {d.status === 'delivered' && (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold whitespace-nowrap">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Terkirim
                            </span>
                            {d.recipientName && (
                              <div className="text-[11px] text-slate-700 font-medium">
                                Penerima: <strong>{d.recipientName}</strong>
                              </div>
                            )}
                            {d.deliveredAt && (
                              <div className="text-[10px] font-mono text-slate-400">
                                {new Date(d.deliveredAt).toLocaleString('id-ID', {
                                  dateStyle: 'medium',
                                  timeStyle: 'short',
                                })}
                              </div>
                            )}
                            {d.proofImageDataUrl && (
                              <button
                                type="button"
                                onClick={() => setProofLightboxTarget(d)}
                                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold hover:bg-emerald-100 cursor-pointer"
                              >
                                <Eye className="w-3 h-3" />
                                Lihat Foto Bukti
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPrintPreviewTarget(d)}
                            title="Cetak Surat Jalan (2 Rangkap)"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5 text-slate-600" />
                            Cetak Surat Jalan
                          </button>
                          {d.status === 'ready' && (
                            <button
                              type="button"
                              onClick={() => updateDeliveryStatus(d.id, 'shipped')}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 cursor-pointer"
                            >
                              <Truck className="w-3.5 h-3.5" />
                              Kirim &amp; Potong Stok
                            </button>
                          )}
                          {d.status === 'shipped' && (
                            <button
                              type="button"
                              onClick={() => setConfirmTarget(d)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700 cursor-pointer shadow-sm"
                            >
                              <Camera className="w-3.5 h-3.5" />
                              📸 Konfirmasi Terkirim
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => deleteDeliveryOrder(d.id)}
                            title="Hapus DO"
                            className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full max-h-[92vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">
                Buat Surat Jalan (Delivery Order)
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form
              className="space-y-3 text-xs"
              onSubmit={async (e) => {
                e.preventDefault();
                await createDeliveryOrder({
                  doNumber: form.doNumber,
                  poId: form.poId,
                  poItemIndex: selectedPo ? form.poItemIndex : undefined,
                  customerId: form.customerId,
                  itemId: form.itemId,
                  qty: form.qty,
                  keepRemainingInClientStorage:
                    isPartialDelivery && form.keepRemainingInClientStorage,
                  titipGudangQty:
                    isPartialDelivery && form.keepRemainingInClientStorage
                      ? remainingAfterCurrentSend
                      : 0,
                  shipDate: form.shipDate,
                  driverName: form.driverName,
                  vehicleNo: form.vehicleNo,
                  notes: form.notes,
                  status: 'ready',
                });
                setModalOpen(false);
              }}
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    No. Delivery Order
                  </label>
                  <input
                    required
                    value={form.doNumber}
                    onChange={(e) =>
                      setForm({ ...form, doNumber: e.target.value.toUpperCase() })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Tanggal Kirim</label>
                  <input
                    type="date"
                    required
                    value={form.shipDate}
                    onChange={(e) => setForm({ ...form, shipDate: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Referensi Nomor SO / PO (Opsional)
                </label>
                <select
                  value={form.poId}
                  onChange={(e) => {
                    const po = posById[e.target.value];
                    const nextCust = po ? partnersById[po.customerId] : partnersById[form.customerId];
                    const matchedOutlet =
                      nextCust?.brandOutlets?.find(
                        (b) => b.brandName.toLowerCase() === (po?.brandName || '').toLowerCase()
                      ) || nextCust?.brandOutlets?.[0];
                    const prog = po ? getPoProgress(po.id, 0) : null;
                    const defaultQty =
                      prog && prog.remainingUnshipped > 0
                        ? prog.remainingUnshipped
                        : po?.items[0]?.qty || form.qty;

                    setForm({
                      ...form,
                      poId: e.target.value,
                      poItemIndex: 0,
                      customerId: po ? po.customerId : form.customerId,
                      itemId: po?.items[0]?.itemId || form.itemId,
                      qty: defaultQty,
                      keepRemainingInClientStorage: false,
                      notes: matchedOutlet
                        ? `${matchedOutlet.brandName}${matchedOutlet.address ? ` — ${matchedOutlet.address}` : ''}`
                        : nextCust?.city || form.notes,
                    });
                  }}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">-- Tanpa Referensi SO / PO --</option>
                  {salesOrdersList.length > 0 && (
                    <optgroup label="Sales Order Aktif">
                      {salesOrdersList.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.poNumber} — {p.brandName || partnersById[p.customerId]?.name || ''}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {otherPosList.length > 0 && (
                    <optgroup label="Penawaran / PO Lainnya">
                      {otherPosList.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.poNumber} — {p.brandName || partnersById[p.customerId]?.name || ''}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>

              {selectedPo && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
                    <span>Ringkasan Kuantitas SO: {selectedPo.poNumber}</span>
                    {selectedPo.items.length > 1 && (
                      <span className="text-blue-700">
                        Item #{form.poItemIndex + 1} dari {selectedPo.items.length}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="bg-white border border-slate-200 rounded-lg p-2">
                      <div className="text-[10px] font-semibold text-slate-500">Qty Pesanan</div>
                      <div className="text-sm font-extrabold font-mono text-slate-900 mt-0.5">
                        {formatNumber(selectedPoProgress.orderedQty)}
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-lg p-2">
                      <div className="text-[10px] font-semibold text-slate-500">Sudah Dikirim</div>
                      <div className="text-sm font-extrabold font-mono text-emerald-700 mt-0.5">
                        {formatNumber(selectedPoProgress.shippedQty)}
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-lg p-2">
                      <div className="text-[10px] font-semibold text-slate-500">
                        Sisa Belum Dikirim
                      </div>
                      <div className="text-sm font-extrabold font-mono text-amber-700 mt-0.5">
                        {formatNumber(selectedPoProgress.remainingUnshipped)}
                      </div>
                    </div>
                  </div>
                  {selectedPoProgress.queuedReadyQty > 0 && (
                    <div className="text-[11px] text-amber-700 font-medium">
                      Catatan: Terdapat {formatNumber(selectedPoProgress.queuedReadyQty)} unit
                      dalam antrean DO berstatus Siap Muat.
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Konsumen (Master)</label>
                <select
                  required
                  value={form.customerId}
                  onChange={(e) => {
                    const nextCust = partnersById[e.target.value];
                    const firstOutlet = nextCust?.brandOutlets?.[0];
                    setForm({
                      ...form,
                      customerId: e.target.value,
                      notes: firstOutlet
                        ? `${firstOutlet.brandName}${firstOutlet.address ? ` — ${firstOutlet.address}` : ''}`
                        : nextCust?.city || '',
                    });
                  }}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">-- Pilih Konsumen --</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name}
                    </option>
                  ))}
                </select>
              </div>

              {(() => {
                const outlets = partnersById[form.customerId]?.brandOutlets || [];
                return (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Tujuan Brand &amp; Alamat Kirim
                    </label>
                    {outlets.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mb-2">
                        {outlets.map((outlet, oIdx) => {
                          const label = `${outlet.brandName}${outlet.address ? ` — ${outlet.address}` : ''}`;
                          const active = form.notes === label;
                          return (
                            <button
                              key={oIdx}
                              type="button"
                              onClick={() => setForm({ ...form, notes: label })}
                              className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                                active
                                  ? 'bg-blue-50 border-blue-400 text-blue-700'
                                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              {outlet.brandName}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <input
                      value={form.notes}
                      onChange={(e) => setForm({ ...form, notes: e.target.value })}
                      placeholder="Pilih brand di atas atau isi alamat pengiriman..."
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </div>
                );
              })()}

              {selectedPo && selectedPo.items.length > 1 && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Pilih Baris Produk dari SO
                  </label>
                  <select
                    value={form.poItemIndex}
                    onChange={(e) => {
                      const idx = Number(e.target.value);
                      const row = selectedPo.items[idx];
                      const prog = getPoProgress(selectedPo.id, idx);
                      setForm({
                        ...form,
                        poItemIndex: idx,
                        itemId: row?.itemId || form.itemId,
                        qty: prog.remainingUnshipped > 0 ? prog.remainingUnshipped : row?.qty || 1,
                        keepRemainingInClientStorage: false,
                      });
                    }}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    {selectedPo.items.map((row, idx) => {
                      const prod = itemsById[row.itemId];
                      return (
                        <option key={idx} value={idx}>
                          #{idx + 1} · {prod?.name || row.customItemName || row.itemId} (Pesanan:{' '}
                          {formatNumber(row.qty)})
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Produk Jadi</label>
                  <select
                    required
                    value={form.itemId}
                    onChange={(e) => setForm({ ...form, itemId: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    {finishedGoods.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku} — {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Qty Kirim Sekarang
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={form.qty}
                    onChange={(e) => {
                      const nextQty = Number(e.target.value);
                      const stillPartial =
                        Boolean(selectedPo) &&
                        selectedPoProgress.remainingUnshipped > 0 &&
                        nextQty > 0 &&
                        nextQty < selectedPoProgress.remainingUnshipped;
                      setForm({
                        ...form,
                        qty: nextQty,
                        keepRemainingInClientStorage: stillPartial
                          ? form.keepRemainingInClientStorage
                          : false,
                      });
                    }}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>

              {isPartialDelivery && (
                <div className="bg-purple-50 border border-purple-200 rounded-xl p-3 space-y-1.5">
                  <label className="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={form.keepRemainingInClientStorage}
                      onChange={(e) =>
                        setForm({ ...form, keepRemainingInClientStorage: e.target.checked })
                      }
                      className="mt-0.5 rounded border-purple-400 text-purple-600 focus:ring-purple-500"
                    />
                    <div>
                      <div className="font-bold text-purple-900">
                        Sisa Barang Masuk Stok Gudang Titipan Klien
                      </div>
                      <div className="text-[11px] text-purple-700 mt-0.5 leading-snug">
                        Pengiriman parsial terdeteksi. Sisa{' '}
                        <strong className="font-mono">
                          {formatNumber(remainingAfterCurrentSend)}{' '}
                          {itemsById[form.itemId]?.unit || 'Pcs'}
                        </strong>{' '}
                        akan tercatat di Stok Gudang Titipan Klien hingga Surat Jalan berikutnya
                        menggenapkan 100% pengiriman.
                      </div>
                    </div>
                  </label>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Nama Supir</label>
                  <input
                    value={form.driverName}
                    onChange={(e) => setForm({ ...form, driverName: e.target.value })}
                    placeholder="Contoh: Hendra Wijaya"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">No. Polisi</label>
                  <input
                    value={form.vehicleNo}
                    onChange={(e) => setForm({ ...form, vehicleNo: e.target.value.toUpperCase() })}
                    placeholder="B 9412 KXT"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 cursor-pointer"
                >
                  Terbitkan DO
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Print Preview Surat Jalan 2 Rangkap */}
      {printPreviewTarget && (() => {
        const cust = partnersById[printPreviewTarget.customerId];
        const item = itemsById[printPreviewTarget.itemId];
        const po = printPreviewTarget.poId ? posById[printPreviewTarget.poId] : undefined;
        const copies = [
          {
            label: 'RANGKAP 1: KONSUMEN',
            badgeBg: 'bg-[#123b5d] text-white',
          },
          {
            label: 'RANGKAP 2: ARSIP PT WINATA JAYA PACKINDO',
            badgeBg: 'bg-slate-700 text-white',
          },
        ];

        return (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-2 sm:p-4 print:static print:bg-white print:p-0">
            <div className="bg-slate-100 border border-slate-200 rounded-2xl max-w-4xl w-full max-h-[94vh] flex flex-col overflow-hidden print:max-h-none print:border-0 print:bg-white">
              {/* Modal Toolbar */}
              <div className="bg-white border-b border-slate-200 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 shrink-0 print:hidden">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Cetak Surat Jalan (DO) — Format 2 Rangkap
                  </h3>
                  <p className="text-[11px] text-slate-500 font-mono">
                    {printPreviewTarget.doNumber} · Rangkap 1: Konsumen | Rangkap 2: Arsip PT Winata
                    Jaya Packindo
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await downloadSuratJalanPdf({
                        delivery: printPreviewTarget,
                        customer: cust,
                        item,
                        po,
                      });
                      pushToast({
                        title: 'Surat Jalan 2 Rangkap PDF Diunduh',
                        description: printPreviewTarget.doNumber,
                        variant: 'success',
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 cursor-pointer"
                  >
                    <FileDown className="w-4 h-4" />
                    Download PDF (2 Rangkap)
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    Cetak Sekarang
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintPreviewTarget(null)}
                    className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                    aria-label="Tutup preview surat jalan"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* 2-Copy Printable Sheets */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6 print:overflow-visible print:p-0 print:space-y-0">
                {copies.map((copy, copyIdx) => (
                  <div
                    key={copy.label}
                    className={`bg-white border border-slate-200 rounded-xl shadow-sm p-6 text-xs text-slate-800 print:border-0 print:shadow-none print:rounded-none ${
                      copyIdx === 0 ? 'print:break-after-page' : ''
                    }`}
                  >
                    {/* Letterhead */}
                    <div className="flex items-start justify-between gap-4 pb-3 border-b-2 border-[#123b5d]">
                      <div className="flex items-center gap-3">
                        <CompanyLogo variant="light" crop="emblem" className="h-11 w-auto" />
                        <div>
                          <div className="text-sm font-extrabold text-[#123b5d] tracking-wide">
                            PT WINATA JAYA PACKINDO
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Kemasan &amp; Percetakan · erp.wjp.co.id
                          </div>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-sm font-extrabold text-slate-900">
                          SURAT JALAN (DELIVERY ORDER)
                        </div>
                        <div className="font-mono font-bold text-[#123b5d] text-xs mt-0.5">
                          {printPreviewTarget.doNumber}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Tgl Kirim: {formatDateID(printPreviewTarget.shipDate)}
                        </div>
                      </div>
                    </div>

                    {/* Rangkap Banner */}
                    <div
                      className={`mt-3 py-1.5 px-3 rounded-lg text-center font-bold tracking-wider text-[11px] ${copy.badgeBg}`}
                    >
                      {copy.label}
                    </div>

                    {/* Info Grid */}
                    <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                      <div className="space-y-1">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          Informasi Pengiriman
                        </div>
                        <div>
                          No. Surat Jalan:{' '}
                          <strong className="font-mono">{printPreviewTarget.doNumber}</strong>
                        </div>
                        <div>
                          Referensi SO / PO: <strong className="font-mono">{po ? po.poNumber : '-'}</strong>
                        </div>
                        <div>
                          Supir / Armada:{' '}
                          <strong>
                            {printPreviewTarget.driverName || '-'} ({printPreviewTarget.vehicleNo || '-'})
                          </strong>
                        </div>
                        {printPreviewTarget.trackingNumber && (
                          <div>
                            No. Resi Ekspedisi:{' '}
                            <strong className="font-mono">{printPreviewTarget.trackingNumber}</strong>
                          </div>
                        )}
                      </div>
                      <div className="space-y-1">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          Tujuan Konsumen
                        </div>
                        <div>
                          Konsumen:{' '}
                          <strong>{cust ? cust.name : printPreviewTarget.customerId}</strong>
                        </div>
                        <div>
                          Brand / Outlet: <strong>{po?.brandName || '-'}</strong>
                        </div>
                        <div>
                          Kontak / Kota:{' '}
                          <strong>
                            {cust?.phone || '-'} · {cust?.city || '-'}
                          </strong>
                        </div>
                        {printPreviewTarget.notes && (
                          <div className="text-[11px] text-slate-600">
                            Alamat: {printPreviewTarget.notes}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Items Table */}
                    <table className="w-full mt-3 border border-slate-200 text-left">
                      <thead className="bg-[#123b5d] text-white">
                        <tr>
                          <th className="px-3 py-2 font-semibold w-10">No</th>
                          <th className="px-3 py-2 font-semibold">SKU</th>
                          <th className="px-3 py-2 font-semibold">Nama Produk / Kemasan</th>
                          <th className="px-3 py-2 font-semibold text-right">Qty Kirim</th>
                          <th className="px-3 py-2 font-semibold">Satuan</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="border-t border-slate-200">
                          <td className="px-3 py-2.5">1</td>
                          <td className="px-3 py-2.5 font-mono">{item?.sku || '-'}</td>
                          <td className="px-3 py-2.5 font-semibold text-slate-900">
                            {item
                              ? `${item.name}${item.ukuran && item.ukuran !== '-' ? ` (${item.ukuran})` : ''}`
                              : printPreviewTarget.itemId}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900">
                            {formatNumber(printPreviewTarget.qty)}
                          </td>
                          <td className="px-3 py-2.5">{item?.unit || 'Pcs'}</td>
                        </tr>
                      </tbody>
                    </table>

                    {printPreviewTarget.keepRemainingInClientStorage &&
                      (printPreviewTarget.titipGudangQty ?? 0) > 0 && (
                        <div className="mt-2.5 px-3 py-2 rounded-lg bg-purple-50 border border-purple-200 text-[11px] font-semibold text-purple-800">
                          Alokasi Gudang Titipan Klien: Sisa{' '}
                          {formatNumber(printPreviewTarget.titipGudangQty ?? 0)}{' '}
                          {item?.unit || 'Pcs'} tercatat sebagai Titip Gudang Klien.
                        </div>
                      )}

                    {printPreviewTarget.recipientName && (
                      <div className="mt-2.5 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800">
                        Konfirmasi Terkirim: Diterima oleh {printPreviewTarget.recipientName}
                        {printPreviewTarget.deliveredAt
                          ? ` (${new Date(printPreviewTarget.deliveredAt).toLocaleString('id-ID', {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            })})`
                          : ''}
                      </div>
                    )}

                    {/* 3 Required Signature Columns */}
                    <div className="mt-6 grid grid-cols-3 gap-6 text-center pt-2">
                      <div className="space-y-14">
                        <div className="font-bold text-slate-800">Pengirim / Driver</div>
                        <div className="border-t border-slate-400 pt-1 text-[11px] text-slate-600">
                          {printPreviewTarget.driverName || '( ............................ )'}
                        </div>
                      </div>
                      <div className="space-y-14">
                        <div className="font-bold text-slate-800">Gudang / Admin</div>
                        <div className="border-t border-slate-400 pt-1 text-[11px] text-slate-600">
                          ( ............................ )
                        </div>
                      </div>
                      <div className="space-y-14">
                        <div className="font-bold text-slate-800">
                          Penerima (Nama Terang &amp; Stempel)
                        </div>
                        <div className="border-t border-slate-400 pt-1 text-[11px] text-slate-600">
                          {printPreviewTarget.recipientName || '( ............................ )'}
                        </div>
                      </div>
                    </div>

                    {/* Footer Legend */}
                    <div className="mt-5 pt-2.5 border-t border-slate-200 flex items-center justify-between text-[11px] font-bold text-slate-600">
                      <span>Rangkap 1: Konsumen | Rangkap 2: Arsip PT Winata Jaya Packindo</span>
                      <span className="font-normal">Halaman {copyIdx + 1} / 2</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal Konfirmasi Terkirim + Foto Bukti */}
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
            className="bg-white rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Foto Bukti Terima — {proofLightboxTarget.doNumber}
                </h4>
                <p className="text-[11px] text-slate-600">
                  Penerima: <strong>{proofLightboxTarget.recipientName || '-'}</strong>
                  {proofLightboxTarget.trackingNumber
                    ? ` · No. Resi: ${proofLightboxTarget.trackingNumber}`
                    : ''}
                  {proofLightboxTarget.deliveredAt
                    ? ` · ${new Date(proofLightboxTarget.deliveredAt).toLocaleString('id-ID', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProofLightboxTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                aria-label="Tutup foto bukti"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 bg-slate-50 flex items-center justify-center">
              <img
                src={proofLightboxTarget.proofImageDataUrl}
                alt={`Bukti terima ${proofLightboxTarget.doNumber}`}
                className="max-h-[70vh] w-auto object-contain rounded-xl border border-slate-200 bg-white"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

