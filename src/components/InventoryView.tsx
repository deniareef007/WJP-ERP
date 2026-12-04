import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  CheckCircle2,
  History,
  Inbox,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { ItemType, MovementType, PackagingCategory } from '../types/erp';
import {
  CATEGORY_COLOR_MAP,
  formatCompactIDR,
  formatDateID,
  formatDateTimeID,
  formatIDR,
  formatNumber,
  getTodayISO,
  matchesPeriod,
} from '../utils/formatters';
import { computeAutoPoStatus } from '../utils/poStatus';

interface InventoryViewProps {
  createSignal: number;
}

export function InventoryView({ createSignal }: InventoryViewProps) {
  const {
    items,
    movements,
    customerPos,
    deliveryOrders,
    transactions,
    purchasingOrders,
    itemsById,
    partnersById,
    recordStockMovement,
    receiveCustomerMakloonMaterial,
    selectedMonth,
    selectedYear,
  } = useErp();

  const [tab, setTab] = useState<'stock' | 'history' | 'client_storage' | 'makloon_consignment'>(
    'stock'
  );
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'ALL' | PackagingCategory>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | ItemType>('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [movForm, setMovForm] = useState({
    itemId: '',
    movementType: 'in' as MovementType,
    quantity: 100,
    referenceNo: '',
    notes: '',
  });

  const [makloonModalOpen, setMakloonModalOpen] = useState(false);
  const [makloonForm, setMakloonForm] = useState({
    poId: '',
    itemId: '',
    itemName: '',
    qty: 0,
    receivedDate: getTodayISO(),
    notes: '',
  });

  const stats = useMemo(() => {
    const totalValue = items.reduce((s, i) => s + i.currentStock * i.unitCost, 0);
    const lowStock = items.filter((i) => i.currentStock <= i.minStock).length;
    const finishedCount = items.filter((i) => i.itemType === 'finished_good').length;
    const rawCount = items.filter((i) => i.itemType === 'raw_material').length;
    return { totalValue, lowStock, finishedCount, rawCount };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      const matchCat = catFilter === 'ALL' || item.packagingCategory === catFilter;
      const matchType = typeFilter === 'ALL' || item.itemType === typeFilter;
      const matchQ =
        !q ||
        item.sku.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q);
      return matchCat && matchType && matchQ;
    });
  }, [items, search, catFilter, typeFilter]);

  const periodMovements = useMemo(
    () => movements.filter((m) => matchesPeriod(m.createdAt, selectedMonth, selectedYear)),
    [movements, selectedMonth, selectedYear]
  );

  const filteredMovements = useMemo(() => {
    const q = search.trim().toLowerCase();
    return periodMovements.filter((m) => {
      const item = itemsById[m.itemId];
      if (!q) return true;
      return (
        m.referenceNo.toLowerCase().includes(q) ||
        m.notes.toLowerCase().includes(q) ||
        item?.name.toLowerCase().includes(q) ||
        item?.sku.toLowerCase().includes(q)
      );
    });
  }, [periodMovements, itemsById, search]);

  const clientStorageAllocations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customerPos
      .map((po) => {
        const autoStatus = computeAutoPoStatus(
          po,
          deliveryOrders,
          transactions,
          purchasingOrders
        );
        const poDos = deliveryOrders.filter(
          (d) => d.poId === po.id && d.keepRemainingInClientStorage
        );
        const hasTitipFlag = poDos.length > 0;
        const remainingQty = autoStatus.remainingQty;
        if (!hasTitipFlag || remainingQty <= 0) return null;

        const cust = partnersById[po.customerId];
        const productNames = po.items
          .map((row) => {
            const it = row.itemId ? itemsById[row.itemId] : null;
            return it ? it.name : row.customItemName || '-';
          })
          .join(', ');

        if (q) {
          const hay = `${po.poNumber} ${po.brandName} ${cust?.name || ''} ${productNames}`.toLowerCase();
          if (!hay.includes(q)) return null;
        }

        return {
          po,
          cust,
          productNames,
          autoStatus,
          poDos,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  }, [customerPos, deliveryOrders, transactions, purchasingOrders, partnersById, itemsById, search]);

  const makloonMasukOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customerPos
      .filter((po) => po.orderType === 'makloon_masuk' && !po.returnedToPenawaran)
      .map((po) => {
        const cust = partnersById[po.customerId];
        const orderedQty = po.items.reduce((sum, r) => sum + (Number(r.qty) || 0), 0);
        const firstMappedItemId = po.items.find((r) => r.itemId && itemsById[r.itemId])?.itemId || '';
        const productNames = po.items
          .map((row) => {
            const it = row.itemId ? itemsById[row.itemId] : null;
            return it ? it.name : row.customItemName || '-';
          })
          .join(', ');
        return {
          po,
          cust,
          orderedQty,
          firstMappedItemId,
          productNames,
        };
      })
      .filter(({ po, cust, productNames }) => {
        if (!q) return true;
        const hay = `${po.poNumber} ${po.brandName} ${cust?.name || ''} ${productNames} ${
          po.customerMaterialItemName || ''
        }`.toLowerCase();
        return hay.includes(q);
      });
  }, [customerPos, partnersById, itemsById, search]);

  const pendingMakloonCount = useMemo(
    () => makloonMasukOrders.filter((entry) => !entry.po.customerMaterialReceived).length,
    [makloonMasukOrders]
  );

  const openMakloonReceiveModal = (preselectPoId?: string) => {
    const pendingList = makloonMasukOrders.filter((m) => !m.po.customerMaterialReceived);
    const chosen =
      (preselectPoId
        ? makloonMasukOrders.find((m) => m.po.id === preselectPoId)
        : pendingList[0] || makloonMasukOrders[0]) || null;
    setMakloonForm({
      poId: chosen?.po.id || '',
      itemId: chosen?.firstMappedItemId || '',
      itemName: chosen?.productNames || '',
      qty: chosen?.orderedQty || 100,
      receivedDate: getTodayISO(),
      notes: '',
    });
    setMakloonModalOpen(true);
  };

  const openMovementModal = (preselectedItemId?: string) => {
    setMovForm({
      itemId: preselectedItemId || items[0]?.id || '',
      movementType: 'in',
      quantity: 100,
      referenceNo: `MUT-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}`,
      notes: '',
    });
    setModalOpen(true);
  };

  useEffect(() => {
    if (createSignal > 0 && items.length > 0) {
      openMovementModal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createSignal]);

  return (
    <div className="space-y-6">
      {/* KPI Summary */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-semibold text-slate-500">Total Item Terdaftar</div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-2">
            {items.length} SKU
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {stats.finishedCount} Produk Jadi · {stats.rawCount} Bahan Baku
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-semibold text-slate-500">Total Valuasi Stok (HPP)</div>
          <div className="text-2xl font-bold text-amber-700 font-mono tabular-nums mt-2">
            {formatCompactIDR(stats.totalValue)}
          </div>
          <div className="text-xs text-slate-500 mt-1">Dihitung otomatis dari HPP Master</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-semibold text-slate-500">Item di Bawah Minimum</div>
          <div
            className={`text-2xl font-bold font-mono tabular-nums mt-2 ${
              stats.lowStock > 0 ? 'text-rose-600' : 'text-emerald-600'
            }`}
          >
            {stats.lowStock} Item
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {stats.lowStock > 0 ? 'Perlu pengadaan atau produksi segera' : 'Semua stok aman'}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-semibold text-slate-500">Riwayat Mutasi Tercatat</div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-2">
            {periodMovements.length} Log
          </div>
          <div className="text-xs text-slate-500 mt-1">Masuk, keluar, &amp; otomatis produksi</div>
        </div>
      </section>

      {/* Banner Antrean Bahan Konsumen Makloon Masuk */}
      {pendingMakloonCount > 0 && (
        <div
          role="region"
          className="bg-teal-50 border border-teal-300 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 text-xs">
            <Inbox className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold text-teal-950">
                {pendingMakloonCount} Order Makloon Masuk Menunggu Bahan Konsumen ke Gudang
              </div>
              <div className="text-teal-800 mt-0.5">
                SO Makloon Masuk tidak melalui Purchasing bahan baku. Catat penerimaan bahan
                titipan konsumen (bernilai <strong>HPP Rp0</strong>) sebelum proses Mockup &amp; SPK.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => openMakloonReceiveModal()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Inbox className="w-3.5 h-3.5" />
            Terima Bahan Konsumen ke Gudang
          </button>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-xl">
            <button
              type="button"
              onClick={() => setTab('stock')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                tab === 'stock' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <Boxes className="w-3.5 h-3.5" />
              Stok Gudang
            </button>
            <button
              type="button"
              onClick={() => setTab('makloon_consignment')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                tab === 'makloon_consignment'
                  ? 'bg-white text-teal-800 shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              <Inbox className="w-3.5 h-3.5" />
              Titipan Makloon ({makloonMasukOrders.length})
              {pendingMakloonCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-mono text-[10px] font-bold">
                  {pendingMakloonCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                tab === 'history' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              Riwayat Mutasi ({periodMovements.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('client_storage')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                tab === 'client_storage'
                  ? 'bg-white text-purple-800 shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              <PackageCheck className="w-3.5 h-3.5" />
              Gudang Titipan Klien ({clientStorageAllocations.length})
            </button>
          </div>

          {tab === 'stock' && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value as 'ALL' | PackagingCategory)}
                className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700"
              >
                <option value="ALL">Semua Kategori</option>
                <option value="Karton">Karton</option>
                <option value="Plastik">Plastik</option>
                <option value="Label">Label</option>
                <option value="Umum">Umum</option>
              </select>
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as 'ALL' | ItemType)}
                className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700"
              >
                <option value="ALL">Produk &amp; Bahan</option>
                <option value="finished_good">Produk Jadi</option>
                <option value="raw_material">Bahan Baku</option>
              </select>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:w-56">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari SKU, nama barang, no ref..."
              className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-lg text-xs"
            />
          </div>
          <button
            type="button"
            disabled={makloonMasukOrders.length === 0}
            onClick={() => openMakloonReceiveModal()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Inbox className="w-4 h-4" />
            Terima Bahan Konsumen ke Gudang
          </button>
          <button
            type="button"
            disabled={items.length === 0}
            onClick={() => openMovementModal()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Catat Mutasi Stok
          </button>
        </div>
      </div>

      {/* Stock Table */}
      {tab === 'stock' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">SKU &amp; Nama (Live Master)</th>
                  <th className="px-4 py-3 font-semibold">Kategori</th>
                  <th className="px-4 py-3 font-semibold text-right">Stok Aktual</th>
                  <th className="px-4 py-3 font-semibold text-right">Stok Min</th>
                  <th className="px-4 py-3 font-semibold text-right">Nilai Aset</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Mutasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                      Tidak ada stok inventaris yang cocok dengan filter.
                    </td>
                  </tr>
                ) : (
                  filteredItems.map((item) => {
                    const isCritical = item.currentStock <= item.minStock;
                    const catColor = CATEGORY_COLOR_MAP[item.packagingCategory];
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3">
                          <div className="font-mono text-slate-500">{item.sku}</div>
                          <div className="font-semibold text-slate-900">{item.name}</div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className={`font-semibold ${catColor.text}`}>
                            {item.packagingCategory}
                          </span>
                          <span className="text-slate-400 mx-1.5">·</span>
                          <span className="text-slate-600">
                            {item.itemType === 'finished_good' ? 'Produk Jadi' : 'Bahan Baku'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                          {formatNumber(item.currentStock)} {item.unit}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          {formatNumber(item.minStock)} {item.unit}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                          {formatIDR(item.currentStock * item.unitCost)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {isCritical ? (
                            <span className="inline-flex items-center gap-1 text-rose-700 font-semibold">
                              <AlertCircle className="w-3.5 h-3.5" />
                              Kritis / Restock
                            </span>
                          ) : (
                            <span className="text-emerald-700 font-semibold">Aman</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openMovementModal(item.id)}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-amber-50 hover:text-amber-700 hover:border-amber-200 transition-colors cursor-pointer"
                          >
                            Update Stok
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Movement History Table */}
      {tab === 'history' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Waktu</th>
                  <th className="px-4 py-3 font-semibold">No. Referensi</th>
                  <th className="px-4 py-3 font-semibold">Item (Live Master)</th>
                  <th className="px-4 py-3 font-semibold">Jenis Mutasi</th>
                  <th className="px-4 py-3 font-semibold text-right">Jumlah</th>
                  <th className="px-4 py-3 font-semibold">Catatan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMovements.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                      Belum ada riwayat mutasi stok.
                    </td>
                  </tr>
                ) : (
                  filteredMovements.map((mov) => {
                    const item = itemsById[mov.itemId];
                    return (
                      <tr key={mov.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3 text-slate-500 whitespace-nowrap">
                          {formatDateTimeID(mov.createdAt)}
                        </td>
                        <td className="px-4 py-3 font-mono font-semibold text-slate-700 whitespace-nowrap">
                          {mov.referenceNo}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">
                            {item ? item.name : mov.itemId}
                          </div>
                          {item && (
                            <div className="font-mono text-slate-400">{item.sku}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {mov.isConsignment ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-50 border border-teal-200 text-teal-800 font-semibold text-[11px]">
                              <Inbox className="w-3 h-3" />
                              Titipan Konsumen (HPP Rp0)
                            </span>
                          ) : mov.movementType === 'in' ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                              <ArrowDownLeft className="w-3.5 h-3.5" />
                              Stok Masuk
                            </span>
                          ) : mov.movementType === 'out' ? (
                            <span className="inline-flex items-center gap-1 text-rose-700 font-semibold">
                              <ArrowUpRight className="w-3.5 h-3.5" />
                              Stok Keluar
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-indigo-700 font-semibold">
                              <RefreshCw className="w-3.5 h-3.5" />
                              Penyesuaian Opname
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                          {mov.movementType === 'in' ? '+' : mov.movementType === 'out' ? '-' : '='}
                          {formatNumber(mov.quantity)} {item?.unit || ''}
                        </td>
                        <td className="px-4 py-3 text-slate-600 max-w-xs truncate">
                          {mov.notes || '-'}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Makloon Consignment Stock (Titipan Bahan Konsumen HPP Rp0) */}
      {tab === 'makloon_consignment' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 bg-teal-50/80 border-b border-teal-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="font-semibold text-teal-950">
              Stok Titipan Bahan Konsumen — Order Makloon Masuk (Barang Konsumen Dicetak di WJP)
            </div>
            <div className="text-[11px] text-teal-800">
              Dicatat dengan nilai <strong>HPP Rp0</strong> tanpa Purchasing bahan baku, sebelum
              lanjut ke proses Mockup &amp; SPK.
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">No. SO / PO &amp; Tanggal</th>
                  <th className="px-4 py-3 font-semibold">Konsumen &amp; Brand</th>
                  <th className="px-4 py-3 font-semibold">Produk / Bahan Titipan</th>
                  <th className="px-4 py-3 font-semibold text-right">Qty Order</th>
                  <th className="px-4 py-3 font-semibold text-right">Qty Diterima</th>
                  <th className="px-4 py-3 font-semibold text-right">Nilai HPP</th>
                  <th className="px-4 py-3 font-semibold">Status &amp; Tgl Terima</th>
                  <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {makloonMasukOrders.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                      Belum ada Sales Order bertipe &quot;Makloon Masuk (Barang Konsumen Dicetak di
                      WJP)&quot;. Pilih opsi tersebut pada form Input PO / Penawaran.
                    </td>
                  </tr>
                ) : (
                  makloonMasukOrders.map(({ po, cust, orderedQty, productNames }) => (
                    <tr key={po.id} className="hover:bg-teal-50/20">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono font-bold text-slate-900">{po.poNumber}</div>
                        <div className="text-[11px] text-slate-500">{formatDateID(po.poDate)}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{cust?.name || '-'}</div>
                        <div className="text-[11px] font-semibold text-blue-700">
                          {po.brandName || '-'}
                        </div>
                      </td>
                      <td className="px-4 py-3 max-w-xs">
                        <div className="font-semibold text-slate-900">
                          {po.customerMaterialItemName || productNames}
                        </div>
                        {po.customerMaterialNotes && (
                          <div className="text-[11px] text-slate-500 truncate">
                            {po.customerMaterialNotes}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                        {formatNumber(orderedQty)} Pcs
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-teal-800 whitespace-nowrap">
                        {po.customerMaterialReceived
                          ? `${formatNumber(po.customerMaterialQty || orderedQty)} Pcs`
                          : '-'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-slate-700 whitespace-nowrap">
                        <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-800 text-[11px]">
                          Rp 0
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {po.customerMaterialReceived ? (
                          <div>
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Siap Mockup &amp; SPK
                            </span>
                            {po.customerMaterialReceivedAt && (
                              <div className="text-[10px] text-slate-500 font-mono">
                                Diterima: {formatDateID(po.customerMaterialReceivedAt)}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                            <AlertCircle className="w-3.5 h-3.5" />
                            Menunggu Bahan Konsumen
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openMakloonReceiveModal(po.id)}
                          className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                            po.customerMaterialReceived
                              ? 'border border-slate-200 text-slate-700 hover:bg-teal-50 hover:text-teal-800'
                              : 'bg-teal-700 text-white hover:bg-teal-800'
                          }`}
                        >
                          <Inbox className="w-3.5 h-3.5" />
                          {po.customerMaterialReceived
                            ? 'Perbarui Penerimaan'
                            : 'Terima Bahan Konsumen ke Gudang'}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Client Storage (Gudang Titipan Klien) Table */}
      {tab === 'client_storage' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 bg-purple-50/70 border-b border-purple-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="font-semibold text-purple-900">
              Alokasi Stok Gudang Titipan Klien (Pengiriman Parsial)
            </div>
            <div className="text-[11px] text-purple-700">
              Otomatis berkurang &amp; berpindah ke status CLOSE ketika Surat Jalan berikutnya
              menggenapkan 100% Qty PO.
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">No. SO / PO</th>
                  <th className="px-4 py-3 font-semibold">Konsumen &amp; Brand</th>
                  <th className="px-4 py-3 font-semibold">Produk Kemasan</th>
                  <th className="px-4 py-3 font-semibold text-right">Qty Pesanan</th>
                  <th className="px-4 py-3 font-semibold text-right">Sudah Dikirim</th>
                  <th className="px-4 py-3 font-semibold text-right">Sisa Titip Gudang</th>
                  <th className="px-4 py-3 font-semibold">Status PO &amp; Pembayaran</th>
                  <th className="px-4 py-3 font-semibold">Referensi DO</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {clientStorageAllocations.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                      Belum ada alokasi stok di Gudang Titipan Klien. Centang opsi &quot;Sisa Barang
                      Masuk Stok Gudang Titipan Klien&quot; saat membuat Delivery Order parsial.
                    </td>
                  </tr>
                ) : (
                  clientStorageAllocations.map(({ po, cust, productNames, autoStatus, poDos }) => (
                    <tr key={po.id} className="hover:bg-purple-50/20">
                      <td className="px-4 py-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                        {po.poNumber}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{cust?.name || '-'}</div>
                        <div className="text-[11px] font-semibold text-blue-700">
                          {po.brandName || '-'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-800 max-w-xs">{productNames}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                        {formatNumber(autoStatus.orderedQty)} Pcs
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                        {formatNumber(autoStatus.deliveredQty)} Pcs
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-purple-700 whitespace-nowrap">
                        {formatNumber(autoStatus.remainingQty)} Pcs
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-bold ${autoStatus.badgeClass}`}
                        >
                          {autoStatus.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-600">
                        {poDos.map((d) => d.doNumber).join(', ')}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Record Movement */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">Catat Mutasi Stok</h3>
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
                await recordStockMovement(movForm);
                setModalOpen(false);
              }}
            >
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Pilih Item</label>
                <select
                  required
                  value={movForm.itemId}
                  onChange={(e) => setMovForm({ ...movForm, itemId: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                >
                  {items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.sku} — {item.name} (Saat ini: {item.currentStock} {item.unit})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Jenis Mutasi</label>
                  <select
                    value={movForm.movementType}
                    onChange={(e) =>
                      setMovForm({ ...movForm, movementType: e.target.value as MovementType })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="in">Stok Masuk (+)</option>
                    <option value="out">Stok Keluar (-)</option>
                    <option value="adjustment">Opname / Set (=)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Jumlah</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    value={movForm.quantity}
                    onChange={(e) =>
                      setMovForm({ ...movForm, quantity: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">No. Dokumen / SJ / PO</label>
                <input
                  required
                  value={movForm.referenceNo}
                  onChange={(e) => setMovForm({ ...movForm, referenceNo: e.target.value })}
                  placeholder="PO-2026-089"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Keterangan</label>
                <input
                  value={movForm.notes}
                  onChange={(e) => setMovForm({ ...movForm, notes: e.target.value })}
                  placeholder="Contoh: Penerimaan supplier / pengiriman pelanggan"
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
                  className="px-4 py-2 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700 cursor-pointer"
                >
                  Simpan Mutasi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Modal: Terima Bahan Konsumen ke Gudang (Makloon Masuk HPP Rp0) */}
      {makloonModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Terima Bahan Konsumen ke Gudang
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Catat stok titipan konsumen Makloon Masuk (bernilai HPP Rp0) sebelum Mockup &amp; SPK.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMakloonModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form
              className="space-y-3 text-xs"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!makloonForm.poId) return;
                await receiveCustomerMakloonMaterial(makloonForm.poId, {
                  itemId: makloonForm.itemId || undefined,
                  itemName: makloonForm.itemName,
                  qty: makloonForm.qty,
                  receivedDate: makloonForm.receivedDate,
                  notes: makloonForm.notes,
                });
                setMakloonModalOpen(false);
                setTab('makloon_consignment');
              }}
            >
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Pilih Nomor SO Makloon Masuk <span className="text-rose-600">*</span>
                </label>
                <select
                  required
                  value={makloonForm.poId}
                  onChange={(e) => {
                    const chosen = makloonMasukOrders.find((m) => m.po.id === e.target.value);
                    setMakloonForm({
                      ...makloonForm,
                      poId: e.target.value,
                      itemId: chosen?.firstMappedItemId || '',
                      itemName: chosen?.productNames || '',
                      qty: chosen?.orderedQty || 100,
                    });
                  }}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white font-medium"
                >
                  <option value="">-- Pilih SO Makloon Masuk --</option>
                  {makloonMasukOrders.map(({ po, cust, orderedQty }) => (
                    <option key={po.id} value={po.id}>
                      {po.poNumber} — {po.brandName || cust?.name || ''} ({formatNumber(orderedQty)}{' '}
                      Pcs){po.customerMaterialReceived ? ' ✓ Sudah Diterima' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Nama / Deskripsi Bahan Titipan Konsumen <span className="text-rose-600">*</span>
                </label>
                <input
                  required
                  value={makloonForm.itemName}
                  onChange={(e) => setMakloonForm({ ...makloonForm, itemName: e.target.value })}
                  placeholder="Contoh: Cup Plastik Polos 16oz titipan konsumen"
                  maxLength={180}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Qty Diterima (Pcs) <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={makloonForm.qty}
                    onChange={(e) =>
                      setMakloonForm({ ...makloonForm, qty: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Tanggal Diterima <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={makloonForm.receivedDate}
                    onChange={(e) =>
                      setMakloonForm({ ...makloonForm, receivedDate: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Link SKU Master (Opsional untuk Log Mutasi)
                </label>
                <select
                  value={makloonForm.itemId}
                  onChange={(e) => setMakloonForm({ ...makloonForm, itemId: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">-- Tidak Perlu Tautan SKU Master --</option>
                  {items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.sku} — {item.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="bg-teal-50 border border-teal-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between">
                <span className="font-semibold text-teal-900">Nilai HPP Stok Titipan</span>
                <span className="font-mono font-bold text-teal-900">Rp 0 (Titipan Konsumen)</span>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Catatan Penerimaan Gudang
                </label>
                <input
                  value={makloonForm.notes}
                  onChange={(e) => setMakloonForm({ ...makloonForm, notes: e.target.value })}
                  placeholder="Contoh: 10 dus bahan diterima baik, siap antre Mockup & SPK"
                  maxLength={240}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setMakloonModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-teal-700 text-white font-semibold hover:bg-teal-800 cursor-pointer"
                >
                  Simpan Titipan (HPP Rp0)
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
