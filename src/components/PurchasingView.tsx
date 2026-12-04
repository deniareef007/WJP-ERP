import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Lock,
  PackageCheck,
  Plus,
  Search,
  Send,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { PurchasingType, SubconStage } from '../types/erp';
import {
  formatDateID,
  formatIDR,
  formatNumber,
  getTodayISO,
  matchesPeriod,
} from '../utils/formatters';
import { computePenawaranStatus } from '../utils/penawaranStatus';
import { isSoLinkedPurchasingType } from '../utils/poStatus';

interface PurchasingViewProps {
  createSignal: number;
}

export function PurchasingView({ createSignal }: PurchasingViewProps) {
  const {
    purchasingOrders,
    customerPos,
    partners,
    items,
    partnersById,
    itemsById,
    posById,
    createPurchasingOrder,
    updatePurchasingSubconStage,
    receivePurchasingOrder,
    deletePurchasingOrder,
    selectedMonth,
    selectedYear,
  } = useErp();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ordered' | 'received'>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | PurchasingType>('ALL');
  const [modalOpen, setModalOpen] = useState(false);

  const suppliers = useMemo(
    () => partners.filter((p) => p.partnerType === 'supplier'),
    [partners]
  );

  // Active SO / PO Konsumen list (prioritizing regular Sales Orders first, then Makloon Masuk)
  const activeSalesOrders = useMemo(() => {
    const active = customerPos.filter((po) => !po.returnedToPenawaran && po.status !== 'completed');
    const regularSo = active.filter(
      (po) => po.orderType !== 'makloon_masuk' && computePenawaranStatus(po).eligibleForSalesOrder
    );
    const makloonSo = active.filter(
      (po) => po.orderType === 'makloon_masuk' && computePenawaranStatus(po).eligibleForSalesOrder
    );
    const otherActive = active.filter((po) => !computePenawaranStatus(po).eligibleForSalesOrder);
    return [...regularSo, ...makloonSo, ...otherActive];
  }, [customerPos]);

  const [itemCategoryFilter, setItemCategoryFilter] = useState<string>('ALL');
  const [itemJenisFilter, setItemJenisFilter] = useState<string>('ALL');

  const availableItemCategories = useMemo(() => {
    const set = new Set<string>();
    items.forEach((i) => {
      const kat = (i.kategori || i.packagingCategory || '').trim().toUpperCase();
      if (kat) set.add(kat);
    });
    return Array.from(set).sort();
  }, [items]);

  const availableItemJenis = useMemo(() => {
    const set = new Set<string>();
    items.forEach((i) => {
      const kat = (i.kategori || i.packagingCategory || '').trim().toUpperCase();
      const jenis = (i.jenisProduk || '').trim().toUpperCase();
      if (itemCategoryFilter === 'ALL' || kat === itemCategoryFilter) {
        if (jenis && jenis !== '-') set.add(jenis);
      }
    });
    return Array.from(set).sort();
  }, [items, itemCategoryFilter]);

  const filteredPurchasingItems = useMemo(() => {
    return items.filter((i) => {
      const kat = (i.kategori || i.packagingCategory || '').trim().toUpperCase();
      const jenis = (i.jenisProduk || '').trim().toUpperCase();
      const matchKat = itemCategoryFilter === 'ALL' || kat === itemCategoryFilter;
      const matchJenis = itemJenisFilter === 'ALL' || jenis === itemJenisFilter;
      return matchKat && matchJenis;
    });
  }, [items, itemCategoryFilter, itemJenisFilter]);

  const [form, setForm] = useState<{
    purchNumber: string;
    purchaseType: PurchasingType;
    poId: string;
    subconStage: SubconStage;
    supplierId: string;
    itemId: string;
    qty: number;
    buyPrice: string;
    orderDate: string;
    notes: string;
  }>({
    purchNumber: '',
    purchaseType: 'job_order',
    poId: '',
    subconStage: 'pending_dispatch',
    supplierId: '',
    itemId: '',
    qty: 500,
    buyPrice: '',
    orderDate: getTodayISO(),
    notes: '',
  });

  const selectedMasterItem = form.itemId ? itemsById[form.itemId] : undefined;
  const systemPrice = selectedMasterItem ? Number(selectedMasterItem.unitCost) || 0 : 0;
  const hasBuyPriceInput = form.buyPrice.trim() !== '';
  const buyPriceNum = hasBuyPriceInput ? Number(form.buyPrice) || 0 : 0;
  const isOverSystemPrice = hasBuyPriceInput && buyPriceNum > systemPrice;
  const requiresSoSelection = isSoLinkedPurchasingType(form.purchaseType);
  const selectedLinkedPo = form.poId ? posById[form.poId] : undefined;

  const selectedSoMappedItems = useMemo(() => {
    if (!selectedLinkedPo) return [];
    return selectedLinkedPo.items
      .map((entry, idx) => {
        const master = entry.itemId ? itemsById[entry.itemId] : undefined;
        if (!master) return null;
        return {
          idx,
          itemId: entry.itemId,
          qty: Number(entry.qty) || 1,
          master,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  }, [selectedLinkedPo, itemsById]);

  const soAutoKategori = selectedMasterItem
    ? (selectedMasterItem.kategori || selectedMasterItem.packagingCategory || '-').toUpperCase()
    : '-';
  const soAutoJenis = selectedMasterItem
    ? (selectedMasterItem.jenisProduk || '-').toUpperCase()
    : '-';

  const resolveSoFirstItem = (poId: string) => {
    const po = poId ? posById[poId] : undefined;
    if (!po) return null;
    for (const entry of po.items) {
      if (entry.itemId && itemsById[entry.itemId]) {
        return {
          itemId: entry.itemId,
          qty: Number(entry.qty) || 1,
          master: itemsById[entry.itemId],
        };
      }
    }
    return null;
  };

  const openNew = () => {
    const defaultPoId = activeSalesOrders[0]?.id || '';
    const soFirst = resolveSoFirstItem(defaultPoId);
    const firstItem = soFirst?.master || items.find((i) => i.itemType === 'raw_material') || items[0];
    setItemCategoryFilter(firstItem?.kategori ? firstItem.kategori.trim().toUpperCase() : 'ALL');
    setItemJenisFilter(firstItem?.jenisProduk ? firstItem.jenisProduk.trim().toUpperCase() : 'ALL');
    setForm({
      purchNumber: `PUR-2026-${String(purchasingOrders.length + 25).padStart(3, '0')}`,
      purchaseType: 'job_order',
      poId: defaultPoId,
      subconStage: 'pending_dispatch',
      supplierId: '',
      itemId: soFirst ? soFirst.itemId : firstItem?.id || '',
      qty: soFirst ? soFirst.qty : 500,
      buyPrice: '',
      orderDate: getTodayISO(),
      notes: '',
    });
    setModalOpen(true);
  };

  useEffect(() => {
    if (createSignal > 0) openNew();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createSignal]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return purchasingOrders.filter((p) => {
      const supp = partnersById[p.supplierId];
      const item = itemsById[p.itemId];
      const linkedPo = p.poId ? posById[p.poId] : undefined;
      const pType: PurchasingType = p.purchaseType || 'general_stock';
      const matchPeriod = matchesPeriod(p.orderDate || p.createdAt, selectedMonth, selectedYear);
      const matchStatus = statusFilter === 'ALL' || p.status === statusFilter;
      const matchType = typeFilter === 'ALL' || pType === typeFilter;
      const matchQ =
        !q ||
        p.purchNumber.toLowerCase().includes(q) ||
        (p.poNumber || linkedPo?.poNumber || '').toLowerCase().includes(q) ||
        supp?.name.toLowerCase().includes(q) ||
        item?.name.toLowerCase().includes(q) ||
        pType.toLowerCase().includes(q);
      return matchPeriod && matchStatus && matchType && matchQ;
    });
  }, [
    purchasingOrders,
    search,
    statusFilter,
    typeFilter,
    partnersById,
    itemsById,
    posById,
    selectedMonth,
    selectedYear,
  ]);

  const auditSummary = useMemo(() => {
    const totals: Record<PurchasingType, { count: number; amount: number }> = {
      job_order: { count: 0, amount: 0 },
      makloon_jasa_subkon: { count: 0, amount: 0 },
      makloon_terima_jadi: { count: 0, amount: 0 },
      general_stock: { count: 0, amount: 0 },
    };
    filtered.forEach((p) => {
      const pType: PurchasingType = p.purchaseType || 'general_stock';
      totals[pType].count += 1;
      totals[pType].amount += Number(p.totalAmount) || 0;
    });
    return totals;
  }, [filtered]);

  return (
    <div className="space-y-4">
      {/* Audit HPP Breakdown by Purchasing Type */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="bg-white border border-indigo-200 rounded-2xl p-3.5">
          <div className="text-[11px] font-bold text-indigo-700 uppercase tracking-wide">
            Belanja Bahan Baku (Per SO)
          </div>
          <div className="text-lg font-extrabold font-mono text-slate-900 mt-1">
            {formatIDR(auditSummary.job_order.amount)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {auditSummary.job_order.count} Transaksi · HPP SO
          </div>
        </div>
        <div className="bg-white border border-purple-200 rounded-2xl p-3.5">
          <div className="text-[11px] font-bold text-purple-700 uppercase tracking-wide">
            Tarif Makloon · Jasa Subkon
          </div>
          <div className="text-lg font-extrabold font-mono text-slate-900 mt-1">
            {formatIDR(auditSummary.makloon_jasa_subkon.amount)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {auditSummary.makloon_jasa_subkon.count} Transaksi · Barang Kita (HPP SO)
          </div>
        </div>
        <div className="bg-white border border-amber-200 rounded-2xl p-3.5">
          <div className="text-[11px] font-bold text-amber-800 uppercase tracking-wide">
            Tarif Makloon · Terima Jadi
          </div>
          <div className="text-lg font-extrabold font-mono text-slate-900 mt-1">
            {formatIDR(auditSummary.makloon_terima_jadi.amount)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {auditSummary.makloon_terima_jadi.count} Transaksi · Barang Vendor (HPP SO)
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5">
          <div className="text-[11px] font-bold text-slate-600 uppercase tracking-wide">
            Stok Bahan Baku / Umum
          </div>
          <div className="text-lg font-extrabold font-mono text-slate-900 mt-1">
            {formatIDR(auditSummary.general_stock.amount)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {auditSummary.general_stock.count} Transaksi · Stok Gudang Umum
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari No. Purchasing, No. SO, Supplier, atau Bahan Baku..."
            className="w-full pl-10 pr-4 py-2 bg-white border border-slate-200 rounded-full text-xs"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'ALL' | PurchasingType)}
            className="px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-700"
          >
            <option value="ALL">Semua Tipe Pembelian</option>
            <option value="job_order">Belanja Bahan Baku (Per SO)</option>
            <option value="makloon_jasa_subkon">
              Tarif Makloon - Barang Kita yang Beli (Jasa Subkon)
            </option>
            <option value="makloon_terima_jadi">
              Tarif Makloon - Barang Vendor yang Beli (Subkon Terima Jadi)
            </option>
            <option value="general_stock">Belanja Stok Bahan Baku / Produksi Umum</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'ALL' | 'ordered' | 'received')
            }
            className="px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-700"
          >
            <option value="ALL">Semua Status</option>
            <option value="ordered">Dalam Pemesanan</option>
            <option value="received">Sudah Diterima</option>
          </select>
          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-950 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Buat Purchasing
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-xs text-slate-500">
          Belum ada data Purchasing bahan baku.
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">No. Purchasing &amp; Tanggal</th>
                  <th className="px-4 py-3 font-semibold">Tipe Pembelian &amp; Ref SO</th>
                  <th className="px-4 py-3 font-semibold">Supplier (Live Master)</th>
                  <th className="px-4 py-3 font-semibold">Bahan / Item (Live Master)</th>
                  <th className="px-4 py-3 font-semibold text-right">Qty</th>
                  <th className="px-4 py-3 font-semibold text-right">Total Pembelian</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((pur) => {
                  const supp = partnersById[pur.supplierId];
                  const item = itemsById[pur.itemId];
                  const pType: PurchasingType = pur.purchaseType || 'general_stock';
                  const linkedPo = pur.poId ? posById[pur.poId] : undefined;
                  const displaySoNo = pur.poNumber || linkedPo?.poNumber || '-';
                  const isJasaSubkon = pType === 'makloon_jasa_subkon';
                  const isTerimaJadi = pType === 'makloon_terima_jadi';
                  const isJobOrder = pType === 'job_order';
                  const stage: SubconStage =
                    pur.status === 'received'
                      ? 'received_from_vendor'
                      : pur.subconStage || 'pending_dispatch';

                  return (
                    <tr key={pur.id} className="hover:bg-slate-50/80 align-top">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono font-bold text-slate-900">
                          {pur.purchNumber}
                        </div>
                        <div className="text-slate-500">{formatDateID(pur.orderDate)}</div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {isJobOrder && (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-[11px] font-bold">
                              <ClipboardList className="w-3 h-3" />
                              Belanja Bahan Baku (Per SO)
                            </span>
                            <div className="text-[10px] font-mono text-indigo-700 font-semibold">
                              SO: {displaySoNo} · HPP SO
                            </div>
                          </div>
                        )}

                        {isJasaSubkon && (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-50 border border-purple-200 text-purple-800 text-[11px] font-bold">
                              <Wrench className="w-3 h-3" />
                              Makloon · Jasa Subkon (Barang Kita)
                            </span>
                            <div className="text-[10px] font-mono text-purple-700 font-semibold">
                              SO: {displaySoNo} · HPP Subkon
                            </div>
                          </div>
                        )}

                        {isTerimaJadi && (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-bold">
                              <PackageCheck className="w-3 h-3" />
                              Makloon · Subkon Terima Jadi (Vendor)
                            </span>
                            <div className="text-[10px] font-mono text-amber-800 font-semibold">
                              SO: {displaySoNo} · HPP Subkon
                            </div>
                          </div>
                        )}

                        {pType === 'general_stock' && (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-semibold">
                              <Boxes className="w-3 h-3" />
                              Stok Umum / Produksi
                            </span>
                            <div className="text-[10px] text-slate-500">
                              {pur.status === 'received'
                                ? 'Saldo Stok Umum Inventory (+)'
                                : 'Alokasi Stok Gudang Umum'}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        {supp ? supp.name : pur.supplierId}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">
                          {item ? item.name : pur.itemId}
                        </div>
                        <div className="text-slate-500 truncate max-w-xs">
                          {pur.notes || '-'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                        {formatNumber(pur.qty)} {item?.unit || ''}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-slate-900">
                        {formatIDR(pur.totalAmount)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {isJasaSubkon ? (
                          <div className="space-y-1">
                            {stage === 'received_from_vendor' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Barang Jadi Diterima dari Vendor
                              </span>
                            ) : stage === 'sent_to_vendor' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-800 text-[11px] font-bold">
                                <Send className="w-3 h-3" />
                                Bahan Dikirim ke Vendor
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold">
                                Menunggu Kirim Bahan ke Vendor
                              </span>
                            )}
                            <div className="flex items-center gap-1 text-[10px] text-slate-500">
                              <span>Bahan Dikirim ke Vendor</span>
                              <ArrowRight className="w-2.5 h-2.5" />
                              <span>Barang Jadi Diterima dari Vendor</span>
                            </div>
                          </div>
                        ) : pur.status === 'received' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {isTerimaJadi
                              ? 'Barang Jadi Diterima dari Vendor'
                              : isJobOrder
                              ? 'Bahan Baku Siap / Tiba'
                              : 'Diterima Stok Umum'}
                          </span>
                        ) : (
                          <span className="text-amber-700 font-semibold">Dalam Pemesanan</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {isJasaSubkon && pur.status === 'ordered' && stage === 'pending_dispatch' && (
                          <button
                            type="button"
                            onClick={() => updatePurchasingSubconStage(pur.id, 'sent_to_vendor')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 mr-1.5 cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5" />
                            Bahan Dikirim ke Vendor
                          </button>
                        )}
                        {isJasaSubkon && pur.status === 'ordered' && stage === 'sent_to_vendor' && (
                          <button
                            type="button"
                            onClick={() =>
                              updatePurchasingSubconStage(pur.id, 'received_from_vendor')
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700 mr-1.5 cursor-pointer"
                          >
                            <PackageCheck className="w-3.5 h-3.5" />
                            Barang Jadi Diterima dari Vendor
                          </button>
                        )}
                        {!isJasaSubkon && pur.status === 'ordered' && (
                          <button
                            type="button"
                            onClick={() => receivePurchasingOrder(pur.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700 mr-1.5 cursor-pointer"
                          >
                            <PackageCheck className="w-3.5 h-3.5" />
                            {isTerimaJadi
                              ? 'Konfirmasi Barang Jadi Diterima'
                              : isJobOrder
                              ? 'Konfirmasi Bahan Tiba'
                              : 'Terima ke Stok Umum'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => deletePurchasingOrder(pur.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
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
          <div className="bg-white border border-slate-200 rounded-2xl max-w-xl w-full max-h-[92vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">Input Purchasing Baru</h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form
              className="space-y-3.5 text-xs"
              onSubmit={async (e) => {
                e.preventDefault();
                if (isOverSystemPrice || !form.itemId || !hasBuyPriceInput) return;
                if (requiresSoSelection && !form.poId) return;
                const qtyNum = Number(form.qty) || 0;
                await createPurchasingOrder({
                  purchNumber: form.purchNumber,
                  purchaseType: form.purchaseType,
                  poId: requiresSoSelection ? form.poId : '',
                  poNumber:
                    requiresSoSelection && form.poId
                      ? posById[form.poId]?.poNumber || ''
                      : '',
                  ...(form.purchaseType === 'makloon_jasa_subkon'
                    ? { subconStage: form.subconStage }
                    : {}),
                  supplierId: form.supplierId,
                  itemId: form.itemId,
                  qty: qtyNum,
                  unitCost: buyPriceNum,
                  totalAmount: qtyNum * buyPriceNum,
                  orderDate: form.orderDate,
                  status: 'ordered',
                  notes: form.notes,
                });
                setModalOpen(false);
              }}
            >
              {/* Dropdown Tipe Pembelian (4 Opsi) di Bagian Paling Atas Form */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                <label className="block font-bold text-slate-800">
                  Tipe Pembelian <span className="text-rose-600">*</span>
                </label>
                <select
                  required
                  value={form.purchaseType}
                  onChange={(e) => {
                    const nextType = e.target.value as PurchasingType;
                    const needsSo = isSoLinkedPurchasingType(nextType);
                    const nextPoId = needsSo ? form.poId || activeSalesOrders[0]?.id || '' : '';
                    const soFirst = needsSo ? resolveSoFirstItem(nextPoId) : null;
                    if (soFirst) {
                      setItemCategoryFilter(
                        (soFirst.master.kategori || soFirst.master.packagingCategory || '')
                          .trim()
                          .toUpperCase() || 'ALL'
                      );
                      setItemJenisFilter(
                        (soFirst.master.jenisProduk || '').trim().toUpperCase() || 'ALL'
                      );
                    }
                    setForm({
                      ...form,
                      purchaseType: nextType,
                      poId: nextPoId,
                      ...(soFirst ? { itemId: soFirst.itemId, qty: soFirst.qty } : {}),
                    });
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs font-semibold text-slate-900"
                >
                  <option value="job_order">Belanja Bahan Baku (Per SO)</option>
                  <option value="makloon_jasa_subkon">
                    Tarif Makloon - Barang Kita yang Beli (Jasa Subkon)
                  </option>
                  <option value="makloon_terima_jadi">
                    Tarif Makloon - Barang Vendor yang Beli (Subkon Terima Jadi)
                  </option>
                  <option value="general_stock">Belanja Stok Bahan Baku / Produksi Umum</option>
                </select>
              </div>

              {requiresSoSelection ? (
                <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-3 space-y-2">
                  <div>
                    <label className="block font-bold text-indigo-950 mb-1">
                      Nomor SO / PO Konsumen <span className="text-rose-600">*</span>
                    </label>
                    <select
                      required
                      value={form.poId}
                      onChange={(e) => {
                        const nextPoId = e.target.value;
                        const soFirst = resolveSoFirstItem(nextPoId);
                        if (soFirst) {
                          setItemCategoryFilter(
                            (soFirst.master.kategori || soFirst.master.packagingCategory || '')
                              .trim()
                              .toUpperCase() || 'ALL'
                          );
                          setItemJenisFilter(
                            (soFirst.master.jenisProduk || '').trim().toUpperCase() || 'ALL'
                          );
                        }
                        setForm({
                          ...form,
                          poId: nextPoId,
                          itemId: soFirst ? soFirst.itemId : '',
                          ...(soFirst ? { qty: soFirst.qty } : {}),
                        });
                      }}
                      className="w-full px-3 py-2 border border-indigo-200 rounded-lg bg-white text-slate-900 font-medium"
                    >
                      <option value="">-- Pilih Nomor SO / PO Konsumen Aktif --</option>
                      {activeSalesOrders.map((po) => (
                        <option key={po.id} value={po.id}>
                          {po.poNumber} — {po.brandName || partnersById[po.customerId]?.name || ''} (
                          {formatIDR(po.totalAmount)})
                          {po.orderType === 'makloon_masuk'
                            ? ' [Makloon Masuk · Tanpa Purchasing Bahan]'
                            : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  {form.purchaseType === 'job_order' &&
                    selectedLinkedPo?.orderType === 'makloon_masuk' && (
                      <div className="bg-teal-50 border border-teal-300 rounded-lg px-2.5 py-1.5 text-[11px] text-teal-900 font-medium">
                        Catatan: SO {selectedLinkedPo.poNumber} bertipe{' '}
                        <strong>Makloon Masuk (Barang Konsumen)</strong> yang umumnya tidak
                        memerlukan Purchasing bahan baku.
                      </div>
                    )}

                  {form.purchaseType === 'makloon_jasa_subkon' && (
                    <div className="bg-purple-50 border border-purple-200 rounded-lg p-2.5 space-y-1.5">
                      <label className="block font-bold text-purple-950">
                        Status Pengiriman Bahan ke Vendor (Jasa Subkon)
                      </label>
                      <select
                        value={form.subconStage}
                        onChange={(e) =>
                          setForm({ ...form, subconStage: e.target.value as SubconStage })
                        }
                        className="w-full px-3 py-1.5 border border-purple-200 rounded-lg bg-white text-purple-950 font-semibold"
                      >
                        <option value="pending_dispatch">
                          Menunggu Kirim Bahan ke Vendor (Siapkan Bahan)
                        </option>
                        <option value="sent_to_vendor">Bahan Dikirim ke Vendor</option>
                      </select>
                      <div className="flex items-center gap-1.5 text-[10px] text-purple-800 font-medium">
                        <span>Alur Subkon:</span>
                        <span className="font-bold">Bahan Dikirim ke Vendor</span>
                        <ArrowRight className="w-3 h-3" />
                        <span className="font-bold">Barang Jadi Diterima dari Vendor</span>
                      </div>
                    </div>
                  )}

                  <div className="text-[10px] text-indigo-800 leading-snug">
                    {form.purchaseType === 'makloon_jasa_subkon'
                      ? 'Tarif jasa subkon langsung tercatat ke HPP SO di atas. Lacak pengiriman bahan ke vendor hingga barang jadi diterima kembali.'
                      : form.purchaseType === 'makloon_terima_jadi'
                      ? 'Biaya subkon terima jadi (bahan dari vendor) langsung tercatat ke HPP SO di atas.'
                      : 'Biaya pembelian bahan baku langsung tercatat ke HPP SO di atas, dan status pengadaan bahan baku SO otomatis Siap / Tiba saat diterima.'}
                  </div>
                </div>
              ) : (
                <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl px-3 py-2.5 text-[11px] text-emerald-900 flex items-start gap-2">
                  <Boxes className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">Ditandai sebagai: Stok Gudang / Produksi Umum</div>
                    <div className="text-[10px] text-emerald-700 mt-0.5">
                      Saat pembelian dikonfirmasi diterima, kuantitas barang otomatis ditambahkan ke
                      saldo stok umum di modul Inventory.
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    No. Purchasing
                  </label>
                  <input
                    required
                    value={form.purchNumber}
                    onChange={(e) =>
                      setForm({ ...form, purchNumber: e.target.value.toUpperCase() })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Tanggal</label>
                  <input
                    type="date"
                    required
                    value={form.orderDate}
                    onChange={(e) => setForm({ ...form, orderDate: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Supplier (Master Supplier)
                </label>
                <select
                  required
                  value={form.supplierId}
                  onChange={(e) => setForm({ ...form, supplierId: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">-- Pilih Supplier --</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} — {s.name}
                    </option>
                  ))}
                </select>
              </div>

              {requiresSoSelection && selectedSoMappedItems.length > 0 ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="flex items-center gap-1 font-semibold text-slate-700 mb-1">
                        <Lock className="w-3 h-3 text-slate-500" />
                        Kategori Barang (Sesuai SO)
                      </label>
                      <input
                        type="text"
                        readOnly
                        disabled
                        value={soAutoKategori}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-slate-100 text-slate-700 font-semibold cursor-not-allowed"
                      />
                    </div>
                    <div>
                      <label className="flex items-center gap-1 font-semibold text-slate-700 mb-1">
                        <Lock className="w-3 h-3 text-slate-500" />
                        Jenis Barang (Sesuai SO)
                      </label>
                      <input
                        type="text"
                        readOnly
                        disabled
                        value={soAutoJenis}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-slate-100 text-slate-700 font-semibold cursor-not-allowed"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="flex items-center gap-1 font-semibold text-slate-700 mb-1">
                      <Lock className="w-3 h-3 text-slate-500" />
                      Nama Barang (Otomatis Sesuai SO)
                    </label>
                    {selectedSoMappedItems.length === 1 ? (
                      <input
                        type="text"
                        readOnly
                        disabled
                        value={
                          selectedMasterItem
                            ? `${selectedMasterItem.sku} — ${selectedMasterItem.name} (${selectedMasterItem.unit})`
                            : '-'
                        }
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-slate-100 text-slate-800 font-semibold cursor-not-allowed"
                      />
                    ) : (
                      <select
                        required
                        value={form.itemId}
                        onChange={(e) => {
                          const entry = selectedSoMappedItems.find(
                            (m) => m.itemId === e.target.value
                          );
                          setForm({
                            ...form,
                            itemId: e.target.value,
                            ...(entry ? { qty: entry.qty } : {}),
                          });
                        }}
                        className="w-full px-3 py-2 border border-indigo-200 rounded-lg bg-indigo-50/40 text-slate-900 font-semibold"
                      >
                        {selectedSoMappedItems.map((entry) => (
                          <option key={`${entry.itemId}-${entry.idx}`} value={entry.itemId}>
                            {entry.master.sku} — {entry.master.name} (Qty SO:{' '}
                            {formatNumber(entry.qty)} {entry.master.unit})
                          </option>
                        ))}
                      </select>
                    )}
                    <div className="text-[10px] text-slate-500 mt-0.5">
                      Kategori, Jenis, dan Nama Barang terkunci otomatis mengikuti Nomor SO terpilih.
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {requiresSoSelection && selectedLinkedPo && (
                    <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-[11px] text-amber-800">
                      SO {selectedLinkedPo.poNumber} menggunakan item input manual (Offset &amp;
                      Printing). Pilih item padanan dari Master Barang di bawah ini.
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Kategori Barang
                      </label>
                      <select
                        value={itemCategoryFilter}
                        onChange={(e) => {
                          setItemCategoryFilter(e.target.value);
                          setItemJenisFilter('ALL');
                          const candidates = items.filter(
                            (i) =>
                              e.target.value === 'ALL' ||
                              (i.kategori || i.packagingCategory || '').trim().toUpperCase() ===
                                e.target.value
                          );
                          const currentValid =
                            !form.itemId || candidates.some((i) => i.id === form.itemId);
                          if (!currentValid && candidates.length > 0) {
                            setForm({
                              ...form,
                              itemId: candidates[0].id,
                            });
                          }
                        }}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                      >
                        <option value="ALL">
                          Semua Kategori ({availableItemCategories.length})
                        </option>
                        {availableItemCategories.map((kat) => (
                          <option key={kat} value={kat}>
                            {kat}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Jenis Barang
                      </label>
                      <select
                        value={itemJenisFilter}
                        onChange={(e) => {
                          setItemJenisFilter(e.target.value);
                          const candidates = items.filter((i) => {
                            const kat = (i.kategori || i.packagingCategory || '')
                              .trim()
                              .toUpperCase();
                            const jenis = (i.jenisProduk || '').trim().toUpperCase();
                            return (
                              (itemCategoryFilter === 'ALL' || kat === itemCategoryFilter) &&
                              (e.target.value === 'ALL' || jenis === e.target.value)
                            );
                          });
                          const currentValid =
                            !form.itemId || candidates.some((i) => i.id === form.itemId);
                          if (!currentValid && candidates.length > 0) {
                            setForm({
                              ...form,
                              itemId: candidates[0].id,
                            });
                          }
                        }}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                      >
                        <option value="ALL">Semua Jenis ({availableItemJenis.length})</option>
                        {availableItemJenis.map((jenis) => (
                          <option key={jenis} value={jenis}>
                            {jenis}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Nama Barang ({filteredPurchasingItems.length} Tersedia)
                    </label>
                    <select
                      required
                      value={form.itemId}
                      onChange={(e) => {
                        const it = itemsById[e.target.value];
                        setForm({
                          ...form,
                          itemId: e.target.value,
                        });
                        if (it) {
                          setItemCategoryFilter(
                            (it.kategori || it.packagingCategory || '').trim().toUpperCase() ||
                              'ALL'
                          );
                          setItemJenisFilter(
                            (it.jenisProduk || '').trim().toUpperCase() || 'ALL'
                          );
                        }
                      }}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white font-medium"
                    >
                      <option value="">-- Pilih Nama Barang --</option>
                      {filteredPurchasingItems.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.sku} — {it.name} (
                          {it.itemType === 'finished_good' ? 'Produk Jadi' : 'Bahan Baku'} ·{' '}
                          {it.unit} · Stok: {it.currentStock})
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Quantity <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={form.qty}
                    onChange={(e) => setForm({ ...form, qty: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="flex items-center gap-1 font-semibold text-slate-700 mb-1">
                    <Lock className="w-3 h-3 text-slate-500" />
                    Harga Sistem (Rp)
                  </label>
                  <input
                    type="text"
                    readOnly
                    disabled
                    value={formatNumber(systemPrice)}
                    title="Harga Sistem terkunci mengikuti Master Produk"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono font-semibold bg-slate-100 text-slate-600 cursor-not-allowed"
                  />
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    Terkunci dari Master Produk
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Harga Beli (Rp) <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    required
                    value={form.buyPrice}
                    onChange={(e) => setForm({ ...form, buyPrice: e.target.value })}
                    placeholder="Isi manual..."
                    className={`w-full px-3 py-2 border rounded-lg font-mono ${
                      isOverSystemPrice
                        ? 'border-rose-400 bg-rose-50/50 text-rose-900 focus:outline-none focus:ring-2 focus:ring-rose-500'
                        : 'border-slate-200 bg-white'
                    }`}
                  />
                </div>
              </div>

              {isOverSystemPrice && (
                <div
                  role="alert"
                  className="bg-rose-50 border border-rose-300 text-rose-800 rounded-xl px-3.5 py-2.5 flex items-start gap-2.5"
                >
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-bold text-xs tracking-wide text-rose-900">
                      SEGERA UPDATE HARGA TERLEBIH DAHULU DI MASTER PRODUK
                    </div>
                    <div className="text-[11px] text-rose-700">
                      Harga Beli ({formatIDR(buyPriceNum)}) melebihi Harga Sistem (
                      {formatIDR(systemPrice)}).
                    </div>
                  </div>
                </div>
              )}

              <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 flex items-center justify-between">
                <span className="font-semibold text-slate-600">Total Biaya Pembelian</span>
                <span className="font-mono font-bold text-slate-900">
                  {formatIDR((Number(form.qty) || 0) * buyPriceNum)}
                </span>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Catatan</label>
                <input
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Jadwal kedatangan truk / keterangan gudang"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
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
                  disabled={isOverSystemPrice || !form.itemId || (requiresSoSelection && !form.poId)}
                  className="px-4 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-blue-600"
                >
                  Simpan Purchasing
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

