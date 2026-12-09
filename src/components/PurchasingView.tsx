import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Lock,
  PackageCheck,
  Plus,
  Search,
  Send,
  ShoppingCart,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { CustomerPo, PurchasingOrder, PurchasingType, SubconStage } from '../types/erp';
import {
  formatDateID,
  formatIDR,
  formatNumber,
  getTodayISO,
  matchesPeriod,
} from '../utils/formatters';
import { computePenawaranStatus } from '../utils/penawaranStatus';
import { isSoLinkedPurchasingType } from '../utils/poStatus';
import { KpiCard } from './KpiCard';

interface PurchasingViewProps {
  createSignal: number;
}

interface SoPurchaseRowState {
  poItemIndex: number;
  selected: boolean;
  soItemLabel: string;
  soCategoryLabel: string;
  soQty: number;
  soUnit: string;
  itemId: string;
  itemName: string;
  supplierId: string;
  qty: number;
  buyPrice: string;
  subconStage: SubconStage;
  notes: string;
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
    createPurchasingOrdersBatch,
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
  const [soChecklistOpen, setSoChecklistOpen] = useState(true);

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

  // Helper: find existing purchasing orders for a given (poId, poItemIndex, itemId)
  const findExistingPurchasesForSoItem = (
    poId: string,
    itemIndex: number,
    itemId: string
  ): PurchasingOrder[] => {
    return purchasingOrders.filter((p) => {
      if (!isSoLinkedPurchasingType(p.purchaseType) || p.poId !== poId) return false;
      if (p.poItemIndex !== undefined) {
        return p.poItemIndex === itemIndex;
      }
      return Boolean(itemId) && p.itemId === itemId;
    });
  };

  const buildSoItemRows = (
    po: CustomerPo | undefined,
    defaultSupplierId = '',
    onlyUnpurchasedDefault = true
  ): SoPurchaseRowState[] => {
    if (!po) return [];
    return po.items.map((entry, idx) => {
      const master = entry.itemId ? itemsById[entry.itemId] : undefined;
      const existing = findExistingPurchasesForSoItem(po.id, idx, entry.itemId);
      const soItemLabel = master
        ? `${master.sku} — ${master.name}`
        : entry.customItemName || `Item Manual #${idx + 1}`;
      const soCategoryLabel = master
        ? `${(master.kategori || master.packagingCategory || '-').toUpperCase()} · ${(master.jenisProduk || '-').toUpperCase()}`
        : `${entry.poCategory || po.poCategory || 'Umum'}`;
      return {
        poItemIndex: idx,
        selected: onlyUnpurchasedDefault ? existing.length === 0 : true,
        soItemLabel,
        soCategoryLabel,
        soQty: Number(entry.qty) || 1,
        soUnit: master?.unit || 'Pcs',
        itemId: master ? master.id : '',
        itemName: master ? master.name : entry.customItemName || `Item SO #${idx + 1}`,
        supplierId: defaultSupplierId,
        qty: Number(entry.qty) || 1,
        buyPrice: master && master.unitCost > 0 ? String(master.unitCost) : '',
        subconStage: 'pending_dispatch',
        notes: '',
      };
    });
  };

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

  const [soItemRows, setSoItemRows] = useState<SoPurchaseRowState[]>([]);
  const [bulkSupplierId, setBulkSupplierId] = useState('');

  const selectedMasterItem = form.itemId ? itemsById[form.itemId] : undefined;
  const systemPrice = selectedMasterItem ? Number(selectedMasterItem.unitCost) || 0 : 0;
  const hasBuyPriceInput = form.buyPrice.trim() !== '';
  const buyPriceNum = hasBuyPriceInput ? Number(form.buyPrice) || 0 : 0;
  const isOverSystemPrice = hasBuyPriceInput && systemPrice > 0 && buyPriceNum > systemPrice;
  const requiresSoSelection = isSoLinkedPurchasingType(form.purchaseType);
  const selectedLinkedPo = form.poId ? posById[form.poId] : undefined;

  const selectedSoItemRows = useMemo(
    () => soItemRows.filter((row) => row.selected),
    [soItemRows]
  );

  const soBatchValidation = useMemo(() => {
    if (!requiresSoSelection) {
      return { valid: true, hasOverPrice: false, totalAmount: 0 };
    }
    let hasOverPrice = false;
    let missingFields = false;
    let totalAmount = 0;

    if (selectedSoItemRows.length === 0) {
      return { valid: false, hasOverPrice: false, totalAmount: 0 };
    }

    for (const row of selectedSoItemRows) {
      const master = row.itemId ? itemsById[row.itemId] : undefined;
      const rowSystemPrice = master ? Number(master.unitCost) || 0 : 0;
      const hasPrice = row.buyPrice.trim() !== '';
      const priceVal = hasPrice ? Number(row.buyPrice) || 0 : 0;
      if (hasPrice && rowSystemPrice > 0 && priceVal > rowSystemPrice) {
        hasOverPrice = true;
      }
      if (!row.supplierId || (!row.itemId && !row.itemName) || !hasPrice || (Number(row.qty) || 0) <= 0) {
        missingFields = true;
      }
      totalAmount += (Number(row.qty) || 0) * priceVal;
    }

    return {
      valid: !hasOverPrice && !missingFields && Boolean(form.poId),
      hasOverPrice,
      totalAmount,
    };
  }, [requiresSoSelection, selectedSoItemRows, itemsById, form.poId]);

  const openNew = (presetPoId?: string, presetFocusIndex?: number) => {
    const defaultPoId = presetPoId ?? (activeSalesOrders[0]?.id || '');
    const targetPo = defaultPoId ? posById[defaultPoId] : undefined;
    const firstItem = items.find((i) => i.itemType === 'raw_material') || items[0];
    setItemCategoryFilter(firstItem?.kategori ? firstItem.kategori.trim().toUpperCase() : 'ALL');
    setItemJenisFilter(firstItem?.jenisProduk ? firstItem.jenisProduk.trim().toUpperCase() : 'ALL');
    setBulkSupplierId('');
    setForm({
      purchNumber: `PUR-2026-${String(purchasingOrders.length + 25).padStart(3, '0')}`,
      purchaseType: 'job_order',
      poId: defaultPoId,
      subconStage: 'pending_dispatch',
      supplierId: '',
      itemId: firstItem?.id || '',
      qty: 500,
      buyPrice: '',
      orderDate: getTodayISO(),
      notes: '',
    });
    const builtRows = buildSoItemRows(targetPo, '', presetFocusIndex === undefined);
    if (presetFocusIndex !== undefined) {
      setSoItemRows(
        builtRows.map((row) => ({
          ...row,
          selected: row.poItemIndex === presetFocusIndex,
        }))
      );
    } else {
      setSoItemRows(builtRows);
    }
    setModalOpen(true);
  };

  useEffect(() => {
    if (createSignal > 0) openNew();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createSignal]);

  // Active SOs that need purchasing per item
  const activeSosForPurchasingChecklist = useMemo(() => {
    return activeSalesOrders
      .filter((po) => po.orderType !== 'makloon_masuk' && po.requiresPurchasing !== false)
      .map((po) => {
        const itemStatuses = po.items.map((entry, idx) => {
          const master = entry.itemId ? itemsById[entry.itemId] : undefined;
          const matches = findExistingPurchasesForSoItem(po.id, idx, entry.itemId);
          const allReceived = matches.length > 0 && matches.every((m) => m.status === 'received');
          const orderedCount = matches.filter((m) => m.status === 'ordered').length;
          return {
            idx,
            label: master
              ? `${master.sku} — ${master.name}`
              : entry.customItemName || `Item #${idx + 1}`,
            qty: Number(entry.qty) || 0,
            unit: master?.unit || 'Pcs',
            matches,
            status:
              matches.length === 0
                ? ('unpurchased' as const)
                : allReceived
                ? ('received' as const)
                : ('ordered' as const),
            orderedCount,
          };
        });
        const purchasedItemsCount = itemStatuses.filter((s) => s.status !== 'unpurchased').length;
        const receivedItemsCount = itemStatuses.filter((s) => s.status === 'received').length;
        return {
          po,
          itemStatuses,
          purchasedItemsCount,
          receivedItemsCount,
          totalItemsCount: itemStatuses.length,
        };
      });
  }, [activeSalesOrders, itemsById, purchasingOrders]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return purchasingOrders.filter((p) => {
      const supp = partnersById[p.supplierId];
      const item = p.itemId ? itemsById[p.itemId] : undefined;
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
        (item?.name || p.itemName || '').toLowerCase().includes(q) ||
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

  const updateSoRow = (idx: number, patch: Partial<SoPurchaseRowState>) => {
    setSoItemRows((prev) =>
      prev.map((row) => (row.poItemIndex === idx ? { ...row, ...patch } : row))
    );
  };

  return (
    <div className="space-y-4">
      {/* Audit HPP Breakdown by Purchasing Type */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <KpiCard
          label="Belanja Bahan Baku (SO)"
          value={formatIDR(auditSummary.job_order.amount)}
          tone="indigo"
          icon={<ClipboardList className="w-4 h-4" />}
        />
        <KpiCard
          label="Makloon Jasa Subkon"
          value={formatIDR(auditSummary.makloon_jasa_subkon.amount)}
          tone="purple"
          icon={<Wrench className="w-4 h-4" />}
        />
        <KpiCard
          label="Makloon Terima Jadi"
          value={formatIDR(auditSummary.makloon_terima_jadi.amount)}
          tone="amber"
          icon={<PackageCheck className="w-4 h-4" />}
        />
        <KpiCard
          label="Stok Bahan Baku / Umum"
          value={formatIDR(auditSummary.general_stock.amount)}
          tone="cyan"
          icon={<Boxes className="w-4 h-4" />}
        />
      </div>

      {/* Skema Belanja Per Item Sesuai SO */}
      {activeSosForPurchasingChecklist.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => setSoChecklistOpen((v) => !v)}
            className="w-full px-4 py-3 flex items-center justify-between gap-3 bg-slate-50/80 hover:bg-slate-100/70 transition-colors cursor-pointer text-left"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-600 border border-indigo-200 flex items-center justify-center shrink-0">
                <ShoppingCart className="w-3.5 h-3.5" />
              </div>
              <div>
                <div className="text-xs font-bold text-slate-900">
                  Skema Belanja Per Item Barang Sesuai SO ({activeSosForPurchasingChecklist.length} SO Aktif)
                </div>
                <div className="text-[11px] text-slate-500">
                  Pantau &amp; eksekusi pembelian per item barang langsung berdasarkan rincian item di Sales Order
                </div>
              </div>
            </div>
            {soChecklistOpen ? (
              <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
            )}
          </button>

          {soChecklistOpen && (
            <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-3 border-t border-slate-200">
              {activeSosForPurchasingChecklist.map(
                ({ po, itemStatuses, purchasedItemsCount, receivedItemsCount, totalItemsCount }) => {
                  const cust = partnersById[po.customerId];
                  const hasUnpurchased = purchasedItemsCount < totalItemsCount;
                  return (
                    <div
                      key={po.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-bold text-xs text-slate-900">
                              {po.poNumber}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                receivedItemsCount === totalItemsCount && totalItemsCount > 0
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : purchasedItemsCount > 0
                                  ? 'bg-blue-100 text-blue-700'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {receivedItemsCount}/{totalItemsCount} Tiba · {purchasedItemsCount}/{totalItemsCount} Dipesan
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-600 truncate mt-0.5">
                            {po.brandName}
                            {cust ? ` · ${cust.name}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => openNew(po.id)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold shrink-0 cursor-pointer ${
                            hasUnpurchased
                              ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <Plus className="w-3 h-3" />
                          {hasUnpurchased ? 'Belanja Item SO' : 'Tambah Belanja'}
                        </button>
                      </div>

                      <div className="divide-y divide-slate-200/70 bg-white rounded-lg border border-slate-200/80 px-2.5">
                        {itemStatuses.map((st) => (
                          <div
                            key={`${po.id}-so-item-${st.idx}`}
                            className="py-2 flex items-center justify-between gap-2 text-[11px]"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="font-semibold text-slate-900 truncate">
                                #{st.idx + 1} · {st.label}
                              </div>
                              <div className="text-[10px] text-slate-500 font-mono tabular-nums">
                                Qty SO: {formatNumber(st.qty)} {st.unit}
                                {st.matches.length > 0 &&
                                  ` · ${st.matches.map((m) => m.purchNumber).join(', ')}`}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {st.status === 'received' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                                  <CheckCircle2 className="w-3 h-3" />
                                  Sudah Tiba
                                </span>
                              ) : st.status === 'ordered' ? (
                                <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-semibold">
                                  Dipesan ({st.orderedCount})
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => openNew(po.id, st.idx)}
                                  className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-700 hover:bg-indigo-100 text-[10px] font-bold cursor-pointer"
                                >
                                  + Belanja Item
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                }
              )}
            </div>
          )}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari No. Purchasing, No. SO, Supplier, atau Nama Barang..."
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
            <option value="job_order">Belanja Bahan Baku (Per Item SO)</option>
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
            onClick={() => openNew()}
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
                  <th className="px-4 py-3 font-semibold">Item Barang (Sesuai SO)</th>
                  <th className="px-4 py-3 font-semibold text-right">Qty</th>
                  <th className="px-4 py-3 font-semibold text-right">Total Pembelian</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((pur) => {
                  const supp = partnersById[pur.supplierId];
                  const item = pur.itemId ? itemsById[pur.itemId] : undefined;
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
                  const displayItemName = item?.name || pur.itemName || pur.itemId;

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
                              Belanja Bahan Baku (Per Item SO)
                            </span>
                            <div className="text-[10px] font-mono text-indigo-700 font-semibold">
                              SO: {displaySoNo}
                              {pur.poItemIndex !== undefined ? ` · Item #${pur.poItemIndex + 1}` : ''}
                              {' · HPP SO'}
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
                              SO: {displaySoNo}
                              {pur.poItemIndex !== undefined ? ` · Item #${pur.poItemIndex + 1}` : ''}
                              {' · HPP Subkon'}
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
                              SO: {displaySoNo}
                              {pur.poItemIndex !== undefined ? ` · Item #${pur.poItemIndex + 1}` : ''}
                              {' · HPP Subkon'}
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
                          {pur.poItemIndex !== undefined && (
                            <span className="mr-1.5 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px]">
                              #{pur.poItemIndex + 1}
                            </span>
                          )}
                          {displayItemName}
                        </div>
                        <div className="text-slate-500 truncate max-w-xs">
                          {pur.notes || '-'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                        {formatNumber(pur.qty)} {item?.unit || 'Pcs'}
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
          <div className="bg-white border border-slate-200 rounded-2xl max-w-4xl w-full max-h-[92vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Input Purchasing Baru (Skema Belanja Per Item Barang SO)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Pilih Nomor SO untuk mengisi belanja per item barang secara terpisah maupun sekaligus.
                </p>
              </div>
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
                if (requiresSoSelection) {
                  if (!soBatchValidation.valid || !form.poId) return;
                  const baseNumber = form.purchNumber.trim().toUpperCase() || 'PUR-SO';
                  const payloads = selectedSoItemRows.map((row, seqIdx) => {
                    const qtyNum = Math.max(1, Number(row.qty) || 0);
                    const priceNum = Number(row.buyPrice) || 0;
                    const suffix = selectedSoItemRows.length > 1 ? `-${seqIdx + 1}` : '';
                    return {
                      purchNumber: `${baseNumber}${suffix}`,
                      purchaseType: form.purchaseType,
                      poId: form.poId,
                      poNumber: posById[form.poId]?.poNumber || '',
                      poItemIndex: row.poItemIndex,
                      ...(form.purchaseType === 'makloon_jasa_subkon'
                        ? { subconStage: row.subconStage }
                        : {}),
                      supplierId: row.supplierId,
                      itemId: row.itemId,
                      itemName: row.itemName,
                      qty: qtyNum,
                      unitCost: priceNum,
                      totalAmount: qtyNum * priceNum,
                      orderDate: form.orderDate,
                      status: 'ordered' as const,
                      notes: row.notes.trim() || form.notes.trim(),
                    };
                  });
                  await createPurchasingOrdersBatch(payloads);
                  setModalOpen(false);
                  return;
                }

                if (isOverSystemPrice || !form.itemId || !hasBuyPriceInput) return;
                const qtyNum = Number(form.qty) || 0;
                await createPurchasingOrder({
                  purchNumber: form.purchNumber,
                  purchaseType: form.purchaseType,
                  poId: '',
                  poNumber: '',
                  supplierId: form.supplierId,
                  itemId: form.itemId,
                  itemName: selectedMasterItem?.name,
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
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3">
                <div className="md:col-span-2">
                  <label className="block font-bold text-slate-800 mb-1">
                    Tipe Pembelian <span className="text-rose-600">*</span>
                  </label>
                  <select
                    required
                    value={form.purchaseType}
                    onChange={(e) => {
                      const nextType = e.target.value as PurchasingType;
                      const needsSo = isSoLinkedPurchasingType(nextType);
                      const nextPoId = needsSo ? form.poId || activeSalesOrders[0]?.id || '' : '';
                      setForm({
                        ...form,
                        purchaseType: nextType,
                        poId: nextPoId,
                      });
                      if (needsSo && nextPoId) {
                        setSoItemRows(buildSoItemRows(posById[nextPoId], bulkSupplierId, true));
                      }
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs font-semibold text-slate-900"
                  >
                    <option value="job_order">Belanja Bahan Baku (Per Item SO)</option>
                    <option value="makloon_jasa_subkon">
                      Tarif Makloon - Barang Kita yang Beli (Jasa Subkon)
                    </option>
                    <option value="makloon_terima_jadi">
                      Tarif Makloon - Barang Vendor yang Beli (Subkon Terima Jadi)
                    </option>
                    <option value="general_stock">Belanja Stok Bahan Baku / Produksi Umum</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    No. Purchasing {requiresSoSelection && selectedSoItemRows.length > 1 ? '(Prefix)' : ''}
                  </label>
                  <input
                    required
                    value={form.purchNumber}
                    onChange={(e) =>
                      setForm({ ...form, purchNumber: e.target.value.toUpperCase() })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono bg-white"
                  />
                </div>
              </div>

              {requiresSoSelection ? (
                <>
                  {/* Pilih SO + Tanggal + Supplier Massal */}
                  <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-3 space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div className="md:col-span-2">
                        <label className="block font-bold text-indigo-950 mb-1">
                          Nomor SO / PO Konsumen <span className="text-rose-600">*</span>
                        </label>
                        <select
                          required
                          value={form.poId}
                          onChange={(e) => {
                            const nextPoId = e.target.value;
                            setForm({ ...form, poId: nextPoId });
                            setSoItemRows(
                              buildSoItemRows(posById[nextPoId], bulkSupplierId, true)
                            );
                          }}
                          className="w-full px-3 py-2 border border-indigo-200 rounded-lg bg-white text-slate-900 font-medium"
                        >
                          <option value="">-- Pilih Nomor SO / PO Konsumen Aktif --</option>
                          {activeSalesOrders.map((po) => (
                            <option key={po.id} value={po.id}>
                              {po.poNumber} — {po.brandName || partnersById[po.customerId]?.name || ''} (
                              {po.items.length} Item · {formatIDR(po.totalAmount)})
                              {po.orderType === 'makloon_masuk'
                                ? ' [Makloon Masuk]'
                                : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block font-bold text-indigo-950 mb-1">
                          Tanggal Order
                        </label>
                        <input
                          type="date"
                          required
                          value={form.orderDate}
                          onChange={(e) => setForm({ ...form, orderDate: e.target.value })}
                          className="w-full px-3 py-2 border border-indigo-200 rounded-lg font-mono bg-white"
                        />
                      </div>
                    </div>

                    {form.purchaseType === 'job_order' &&
                      selectedLinkedPo?.orderType === 'makloon_masuk' && (
                        <div className="bg-teal-50 border border-teal-300 rounded-lg px-2.5 py-1.5 text-[11px] text-teal-900 font-medium">
                          Catatan: SO {selectedLinkedPo.poNumber} bertipe{' '}
                          <strong>Makloon Masuk (Barang Konsumen)</strong> yang umumnya tidak
                          memerlukan Purchasing bahan baku.
                        </div>
                      )}

                    {/* Terapkan Supplier ke Semua Item Terpilih */}
                    {soItemRows.length > 0 && (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-indigo-200/80">
                        <div className="text-[11px] font-semibold text-indigo-950">
                          Terapkan Supplier ke Semua Item Terpilih (Opsional — bisa berbeda tiap item):
                        </div>
                        <div className="flex items-center gap-2">
                          <select
                            value={bulkSupplierId}
                            onChange={(e) => {
                              const nextSupp = e.target.value;
                              setBulkSupplierId(nextSupp);
                              if (nextSupp) {
                                setSoItemRows((prev) =>
                                  prev.map((row) =>
                                    row.selected || !row.supplierId
                                      ? { ...row, supplierId: nextSupp }
                                      : row
                                  )
                                );
                              }
                            }}
                            className="px-2.5 py-1.5 border border-indigo-200 rounded-lg bg-white text-[11px] font-medium text-slate-800"
                          >
                            <option value="">-- Pilih Supplier Sekaligus --</option>
                            {suppliers.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.code} — {s.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Daftar Item Barang Sesuai SO (Input Per Item) */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="font-bold text-slate-800">
                        Daftar Item Barang Sesuai SO ({selectedSoItemRows.length}/{soItemRows.length} Item Dipilih)
                      </div>
                      {soItemRows.length > 1 && (
                        <div className="flex items-center gap-2 text-[11px]">
                          <button
                            type="button"
                            onClick={() =>
                              setSoItemRows((prev) => prev.map((r) => ({ ...r, selected: true })))
                            }
                            className="text-indigo-600 font-semibold hover:underline cursor-pointer"
                          >
                            Pilih Semua
                          </button>
                          <span className="text-slate-300">|</span>
                          <button
                            type="button"
                            onClick={() =>
                              setSoItemRows((prev) => prev.map((r) => ({ ...r, selected: false })))
                            }
                            className="text-slate-500 font-semibold hover:underline cursor-pointer"
                          >
                            Kosongkan
                          </button>
                        </div>
                      )}
                    </div>

                    {soItemRows.length === 0 ? (
                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-6 text-center text-slate-500">
                        Pilih Nomor SO aktif di atas untuk menampilkan daftar item barang yang harus dibeli.
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {soItemRows.map((row) => {
                          const existing = selectedLinkedPo
                            ? findExistingPurchasesForSoItem(
                                selectedLinkedPo.id,
                                row.poItemIndex,
                                row.itemId
                              )
                            : [];
                          const master = row.itemId ? itemsById[row.itemId] : undefined;
                          const rowSystemPrice = master ? Number(master.unitCost) || 0 : 0;
                          const hasRowPrice = row.buyPrice.trim() !== '';
                          const rowBuyPrice = hasRowPrice ? Number(row.buyPrice) || 0 : 0;
                          const rowOverPrice =
                            hasRowPrice && rowSystemPrice > 0 && rowBuyPrice > rowSystemPrice;
                          const rowSubtotal = (Number(row.qty) || 0) * rowBuyPrice;

                          return (
                            <div
                              key={`so-buy-row-${row.poItemIndex}`}
                              className={`rounded-xl border p-3.5 space-y-3 transition-colors ${
                                row.selected
                                  ? rowOverPrice
                                    ? 'border-rose-300 bg-rose-50/30'
                                    : 'border-indigo-200 bg-white shadow-xs'
                                  : 'border-slate-200 bg-slate-50/70 opacity-75'
                              }`}
                            >
                              {/* Row Header: Checkbox + SO Item Name + Existing Status */}
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <label className="flex items-center gap-2.5 cursor-pointer min-w-0 flex-1">
                                  <input
                                    type="checkbox"
                                    checked={row.selected}
                                    onChange={(e) =>
                                      updateSoRow(row.poItemIndex, { selected: e.target.checked })
                                    }
                                    className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                                  />
                                  <div className="min-w-0">
                                    <div className="font-bold text-slate-900 truncate">
                                      Item #{row.poItemIndex + 1}: {row.soItemLabel}
                                    </div>
                                    <div className="text-[10px] text-slate-500">
                                      {row.soCategoryLabel} · Qty SO:{' '}
                                      <span className="font-mono font-semibold text-slate-700">
                                        {formatNumber(row.soQty)} {row.soUnit}
                                      </span>
                                    </div>
                                  </div>
                                </label>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  {existing.length > 0 ? (
                                    existing.every((m) => m.status === 'received') ? (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                                        <CheckCircle2 className="w-3 h-3" />
                                        Sudah Tiba ({existing.map((m) => m.purchNumber).join(', ')})
                                      </span>
                                    ) : (
                                      <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-semibold">
                                        Sudah Dipesan ({existing.map((m) => m.purchNumber).join(', ')})
                                      </span>
                                    )
                                  ) : (
                                    <span className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-bold">
                                      Belum Belanja
                                    </span>
                                  )}
                                </div>
                              </div>

                              {row.selected && (
                                <>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100">
                                    {/* Item Master yang Dibeli */}
                                    <div className="sm:col-span-2">
                                      <label className="block font-semibold text-slate-700 mb-1">
                                        Barang / Bahan Dibeli (Master Item)
                                      </label>
                                      <select
                                        value={row.itemId}
                                        onChange={(e) => {
                                          const picked = e.target.value
                                            ? itemsById[e.target.value]
                                            : undefined;
                                          updateSoRow(row.poItemIndex, {
                                            itemId: e.target.value,
                                            itemName: picked ? picked.name : row.soItemLabel,
                                            buyPrice:
                                              picked && picked.unitCost > 0
                                                ? String(picked.unitCost)
                                                : row.buyPrice,
                                          });
                                        }}
                                        className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white text-xs font-medium"
                                      >
                                        {!row.itemId && (
                                          <option value="">
                                            Manual SO: {row.itemName} (Pilih Master Item jika ada)
                                          </option>
                                        )}
                                        {items.map((it) => (
                                          <option key={it.id} value={it.id}>
                                            {it.sku} — {it.name} ({it.unit})
                                          </option>
                                        ))}
                                      </select>
                                    </div>

                                    {/* Supplier Item Ini */}
                                    <div className="sm:col-span-2">
                                      <label className="block font-semibold text-slate-700 mb-1">
                                        Supplier Item Ini <span className="text-rose-600">*</span>
                                      </label>
                                      <select
                                        required={row.selected}
                                        value={row.supplierId}
                                        onChange={(e) =>
                                          updateSoRow(row.poItemIndex, {
                                            supplierId: e.target.value,
                                          })
                                        }
                                        className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white text-xs"
                                      >
                                        <option value="">-- Pilih Supplier --</option>
                                        {suppliers.map((s) => (
                                          <option key={s.id} value={s.id}>
                                            {s.code} — {s.name}
                                          </option>
                                        ))}
                                      </select>
                                    </div>

                                    {/* Qty Beli */}
                                    <div>
                                      <label className="block font-semibold text-slate-700 mb-1">
                                        Qty Beli <span className="text-rose-600">*</span>
                                      </label>
                                      <input
                                        type="number"
                                        min={1}
                                        required={row.selected}
                                        value={row.qty}
                                        onChange={(e) =>
                                          updateSoRow(row.poItemIndex, {
                                            qty: Number(e.target.value),
                                          })
                                        }
                                        className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono"
                                      />
                                    </div>

                                    {/* Harga Sistem */}
                                    <div>
                                      <label className="flex items-center gap-1 font-semibold text-slate-700 mb-1">
                                        <Lock className="w-3 h-3 text-slate-400" />
                                        Harga Sistem (Rp)
                                      </label>
                                      <input
                                        type="text"
                                        readOnly
                                        disabled
                                        value={formatNumber(rowSystemPrice)}
                                        className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono font-semibold bg-slate-100 text-slate-600 cursor-not-allowed"
                                      />
                                    </div>

                                    {/* Harga Beli */}
                                    <div>
                                      <label className="block font-semibold text-slate-700 mb-1">
                                        Harga Beli (Rp) <span className="text-rose-600">*</span>
                                      </label>
                                      <input
                                        type="number"
                                        min={0}
                                        step="any"
                                        required={row.selected}
                                        value={row.buyPrice}
                                        onChange={(e) =>
                                          updateSoRow(row.poItemIndex, {
                                            buyPrice: e.target.value,
                                          })
                                        }
                                        placeholder="Isi harga..."
                                        className={`w-full px-2.5 py-1.5 border rounded-lg font-mono ${
                                          rowOverPrice
                                            ? 'border-rose-400 bg-rose-50 text-rose-900'
                                            : 'border-slate-200 bg-white'
                                        }`}
                                      />
                                    </div>

                                    {/* Subtotal Item */}
                                    <div>
                                      <label className="block font-semibold text-slate-700 mb-1">
                                        Subtotal Item
                                      </label>
                                      <div className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-slate-50 font-mono font-bold text-slate-900">
                                        {formatIDR(rowSubtotal)}
                                      </div>
                                    </div>
                                  </div>

                                  {form.purchaseType === 'makloon_jasa_subkon' && (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                      <div>
                                        <label className="block font-semibold text-purple-900 mb-1">
                                          Tahap Kirim Bahan ke Vendor
                                        </label>
                                        <select
                                          value={row.subconStage}
                                          onChange={(e) =>
                                            updateSoRow(row.poItemIndex, {
                                              subconStage: e.target.value as SubconStage,
                                            })
                                          }
                                          className="w-full px-2.5 py-1.5 border border-purple-200 rounded-lg bg-purple-50/40 text-purple-950 font-semibold"
                                        >
                                          <option value="pending_dispatch">
                                            Menunggu Kirim Bahan ke Vendor
                                          </option>
                                          <option value="sent_to_vendor">
                                            Bahan Dikirim ke Vendor
                                          </option>
                                        </select>
                                      </div>
                                      <div>
                                        <label className="block font-semibold text-slate-700 mb-1">
                                          Catatan Item (Opsional)
                                        </label>
                                        <input
                                          value={row.notes}
                                          onChange={(e) =>
                                            updateSoRow(row.poItemIndex, { notes: e.target.value })
                                          }
                                          placeholder="Keterangan spesifik item ini"
                                          className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg"
                                        />
                                      </div>
                                    </div>
                                  )}

                                  {form.purchaseType !== 'makloon_jasa_subkon' && (
                                    <div>
                                      <input
                                        value={row.notes}
                                        onChange={(e) =>
                                          updateSoRow(row.poItemIndex, { notes: e.target.value })
                                        }
                                        placeholder="Catatan item (jadwal datang / spesifikasi bahan)"
                                        className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-[11px]"
                                      />
                                    </div>
                                  )}

                                  {rowOverPrice && (
                                    <div
                                      role="alert"
                                      className="bg-rose-50 border border-rose-300 text-rose-800 rounded-lg px-3 py-2 flex items-center gap-2 text-[11px]"
                                    >
                                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                                      <span>
                                        <strong>Harga Beli melebihi Harga Sistem</strong> (
                                        {formatIDR(rowSystemPrice)}). Update harga di Master Produk
                                        terlebih dahulu.
                                      </span>
                                    </div>
                                  )}
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Catatan Umum (Berlaku jika catatan item dikosongkan)
                    </label>
                    <input
                      value={form.notes}
                      onChange={(e) => setForm({ ...form, notes: e.target.value })}
                      placeholder="Jadwal kedatangan truk / keterangan gudang"
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </div>

                  <div className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between">
                    <span className="font-semibold text-slate-700">
                      Total Belanja ({selectedSoItemRows.length} Item Terpilih)
                    </span>
                    <span className="font-mono font-bold text-sm text-slate-900">
                      {formatIDR(soBatchValidation.totalAmount)}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  {/* Mode Stok Umum (Non-SO) */}
                  <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl px-3 py-2.5 text-[11px] text-emerald-900 flex items-start gap-2">
                    <Boxes className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-bold">Ditandai sebagai: Stok Gudang / Produksi Umum</div>
                      <div className="text-[10px] text-emerald-700 mt-0.5">
                        Saat pembelian dikonfirmasi diterima, kuantitas barang otomatis ditambahkan
                        ke saldo stok umum di modul Inventory.
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                  </div>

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
                            setForm({ ...form, itemId: candidates[0].id });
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
                            setForm({ ...form, itemId: candidates[0].id });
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
                        setForm({ ...form, itemId: e.target.value });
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
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono font-semibold bg-slate-100 text-slate-600 cursor-not-allowed"
                      />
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
                            ? 'border-rose-400 bg-rose-50/50 text-rose-900'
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
                </>
              )}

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
                  disabled={
                    requiresSoSelection
                      ? !soBatchValidation.valid
                      : isOverSystemPrice || !form.itemId || !hasBuyPriceInput
                  }
                  className="px-4 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-blue-600"
                >
                  {requiresSoSelection
                    ? `Simpan Purchasing (${selectedSoItemRows.length} Item)`
                    : 'Simpan Purchasing'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
