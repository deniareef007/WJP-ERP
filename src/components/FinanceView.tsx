import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { FinanceCategory, FinanceStatus, FinanceTxType } from '../types/erp';
import {
  formatCompactIDR,
  formatDateID,
  formatIDR,
  getTodayISO,
  matchesPeriod,
} from '../utils/formatters';

interface FinanceViewProps {
  subView: 'ar' | 'cash';
  createSignal: number;
}

export function FinanceView({ subView, createSignal }: FinanceViewProps) {
  const {
    partners,
    customerPos,
    transactions,
    partnersById,
    posById,
    createFinanceTransaction,
    toggleTransactionStatus,
    deleteFinanceTransaction,
    selectedMonth,
    selectedYear,
  } = useErp();

  const [typeFilter, setTypeFilter] = useState<'ALL' | FinanceTxType>(
    subView === 'ar' ? 'income' : 'ALL'
  );
  const [statusFilter, setStatusFilter] = useState<'ALL' | FinanceStatus>('ALL');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    setTypeFilter(subView === 'ar' ? 'income' : 'ALL');
  }, [subView]);

  const [txForm, setTxForm] = useState({
    docNumber: '',
    txType: 'income' as FinanceTxType,
    category: 'Penjualan Produk' as FinanceCategory,
    partnerId: '',
    poId: '',
    amount: 0,
    txDate: getTodayISO(),
    description: '',
    status: 'paid' as FinanceStatus,
  });

  const openModal = () => {
    setTxForm({
      docNumber: `INV-2026-${String(transactions.length + 105).padStart(3, '0')}`,
      txType: subView === 'ar' ? 'income' : 'expense',
      category: subView === 'ar' ? 'Penjualan Produk' : 'Operasional Pabrik',
      partnerId: partners.find((p) => p.partnerType === 'customer')?.id || '',
      poId: '',
      amount: 5000000,
      txDate: getTodayISO(),
      description: '',
      status: subView === 'ar' ? 'pending' : 'paid',
    });
    setModalOpen(true);
  };

  useEffect(() => {
    if (createSignal > 0) openModal();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createSignal]);

  const periodTransactions = useMemo(
    () =>
      transactions.filter((t) =>
        matchesPeriod(t.txDate || t.createdAt, selectedMonth, selectedYear)
      ),
    [transactions, selectedMonth, selectedYear]
  );

  const summary = useMemo(() => {
    const income = periodTransactions
      .filter((t) => t.txType === 'income')
      .reduce((s, t) => s + t.amount, 0);
    const expense = periodTransactions
      .filter((t) => t.txType === 'expense')
      .reduce((s, t) => s + t.amount, 0);
    const pendingReceivable = periodTransactions
      .filter((t) => t.txType === 'income' && t.status === 'pending')
      .reduce((s, t) => s + t.amount, 0);
    const pendingPayable = periodTransactions
      .filter((t) => t.txType === 'expense' && t.status === 'pending')
      .reduce((s, t) => s + t.amount, 0);

    return {
      income,
      expense,
      netCashflow: income - expense,
      pendingReceivable,
      pendingPayable,
    };
  }, [periodTransactions]);

  const filteredTx = useMemo(() => {
    const q = search.trim().toLowerCase();
    return periodTransactions.filter((t) => {
      const matchType = typeFilter === 'ALL' || t.txType === typeFilter;
      const matchStatus = statusFilter === 'ALL' || t.status === statusFilter;
      const partner = t.partnerId ? partnersById[t.partnerId] : null;
      const matchQ =
        !q ||
        t.docNumber.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        partner?.name.toLowerCase().includes(q);
      return matchType && matchStatus && matchQ;
    });
  }, [periodTransactions, typeFilter, statusFilter, search, partnersById]);

  return (
    <div className="space-y-4">
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="text-xs font-semibold text-slate-500">Total Pemasukan / AR</div>
          <div className="text-2xl font-bold text-emerald-700 font-mono tabular-nums mt-2">
            {formatCompactIDR(summary.income)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Piutang tertunda: {formatCompactIDR(summary.pendingReceivable)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="text-xs font-semibold text-slate-500">Total Pengeluaran</div>
          <div className="text-2xl font-bold text-rose-600 font-mono tabular-nums mt-2">
            {formatCompactIDR(summary.expense)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Hutang supplier: {formatCompactIDR(summary.pendingPayable)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="text-xs font-semibold text-slate-500">Arus Kas Bersih</div>
          <div
            className={`text-2xl font-bold font-mono tabular-nums mt-2 ${
              summary.netCashflow >= 0 ? 'text-slate-900' : 'text-rose-600'
            }`}
          >
            {formatCompactIDR(summary.netCashflow)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {summary.netCashflow >= 0 ? 'Posisi kas surplus' : 'Posisi kas defisit'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="text-xs font-semibold text-slate-500">Dokumen AR &amp; Kas</div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-2">
            {periodTransactions.length} Transaksi
          </div>
          <div className="text-xs text-slate-500 mt-1">Tersinkron ke Master Mitra</div>
        </div>
      </section>

      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari no dokumen, mitra, atau keterangan..."
            className="w-full pl-10 pr-4 py-2 bg-white border border-slate-200 rounded-full text-xs"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'ALL' | FinanceTxType)}
            className="px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-700"
          >
            <option value="ALL">Semua Arus Kas</option>
            <option value="income">Pemasukan / AR</option>
            <option value="expense">Pengeluaran / Biaya</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | FinanceStatus)}
            className="px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-700"
          >
            <option value="ALL">Semua Status</option>
            <option value="paid">Lunas</option>
            <option value="pending">Tertunda</option>
          </select>
          <button
            type="button"
            onClick={openModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-950 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            {subView === 'ar' ? '+ Catat Tagihan' : '+ Catat Transaksi'}
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Tanggal</th>
                <th className="px-4 py-3 font-semibold">No. Dokumen</th>
                <th className="px-4 py-3 font-semibold">Mitra (Live Master) &amp; Kategori</th>
                <th className="px-4 py-3 font-semibold">Keterangan</th>
                <th className="px-4 py-3 font-semibold text-right">Nominal</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredTx.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    Belum ada transaksi sesuai filter.
                  </td>
                </tr>
              ) : (
                filteredTx.map((tx) => {
                  const partner = tx.partnerId ? partnersById[tx.partnerId] : null;
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                        {formatDateID(tx.txDate)}
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold text-slate-700 whitespace-nowrap">
                        <div>{tx.docNumber}</div>
                        {tx.poId && posById[tx.poId] && (
                          <div className="text-[10px] text-blue-700 font-semibold mt-0.5">
                            SO: {posById[tx.poId].poNumber}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">
                          {partner ? partner.name : 'Internal Operasional'}
                        </div>
                        <div className="text-slate-500">
                          {tx.category}
                          {partner ? ` · ${partner.code}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-700 max-w-xs truncate">
                        {tx.description}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 ${
                            tx.txType === 'income' ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          {tx.txType === 'income' ? (
                            <ArrowDownLeft className="w-3.5 h-3.5" />
                          ) : (
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          )}
                          {formatIDR(tx.amount)}
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => toggleTransactionStatus(tx.id)}
                          className={`inline-flex items-center gap-1 font-semibold cursor-pointer hover:underline ${
                            tx.status === 'paid' ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {tx.status === 'paid' ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Lunas
                            </>
                          ) : (
                            <>
                              <Clock className="w-3.5 h-3.5" />
                              Tertunda
                            </>
                          )}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => deleteFinanceTransaction(tx.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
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

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">Catat Transaksi Keuangan</h3>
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
                await createFinanceTransaction(txForm);
                setModalOpen(false);
              }}
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">No. Dokumen</label>
                  <input
                    required
                    value={txForm.docNumber}
                    onChange={(e) =>
                      setTxForm({ ...txForm, docNumber: e.target.value.toUpperCase() })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Tanggal</label>
                  <input
                    type="date"
                    required
                    value={txForm.txDate}
                    onChange={(e) => setTxForm({ ...txForm, txDate: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Jenis Arus Kas</label>
                  <select
                    value={txForm.txType}
                    onChange={(e) => {
                      const nextType = e.target.value as FinanceTxType;
                      setTxForm({
                        ...txForm,
                        txType: nextType,
                        category:
                          nextType === 'income' ? 'Penjualan Produk' : 'Pembelian Bahan',
                      });
                    }}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="income">Pemasukan / Tagihan AR (+)</option>
                    <option value="expense">Pengeluaran (-)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Kategori</label>
                  <select
                    value={txForm.category}
                    onChange={(e) =>
                      setTxForm({ ...txForm, category: e.target.value as FinanceCategory })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="Penjualan Produk">Penjualan Produk</option>
                    <option value="Pembelian Bahan">Pembelian Bahan</option>
                    <option value="Operasional Pabrik">Operasional Pabrik</option>
                    <option value="Gaji & Utilitas">Gaji &amp; Utilitas</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Konsumen / Supplier (Master Mitra)
                </label>
                <select
                  value={txForm.partnerId}
                  onChange={(e) => setTxForm({ ...txForm, partnerId: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">-- Internal / Tanpa Mitra --</option>
                  {partners.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.name}
                    </option>
                  ))}
                </select>
              </div>
              {txForm.txType === 'income' && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Referensi SO / PO Konsumen (Opsional · Sinkron Status PO)
                  </label>
                  <select
                    value={txForm.poId}
                    onChange={(e) => {
                      const po = e.target.value ? posById[e.target.value] : undefined;
                      const remaining = po
                        ? Math.max(0, (po.totalAmount || 0) - (po.dpAmount || 0))
                        : txForm.amount;
                      setTxForm({
                        ...txForm,
                        poId: e.target.value,
                        partnerId: po ? po.customerId : txForm.partnerId,
                        amount: po && remaining > 0 ? remaining : txForm.amount,
                        description:
                          po && !txForm.description
                            ? `Pelunasan ${po.poNumber}`
                            : txForm.description,
                      });
                    }}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">-- Tanpa Referensi SO / PO --</option>
                    {customerPos.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.poNumber} — {p.brandName || partnersById[p.customerId]?.name || ''} (Sisa:{' '}
                        {formatIDR(Math.max(0, (p.totalAmount || 0) - (p.dpAmount || 0)))})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Nominal (Rp)</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={txForm.amount}
                    onChange={(e) => setTxForm({ ...txForm, amount: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Status</label>
                  <select
                    value={txForm.status}
                    onChange={(e) =>
                      setTxForm({ ...txForm, status: e.target.value as FinanceStatus })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="paid">Lunas</option>
                    <option value="pending">Tertunda</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Deskripsi</label>
                <input
                  required
                  value={txForm.description}
                  onChange={(e) => setTxForm({ ...txForm, description: e.target.value })}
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
                  className="px-4 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 cursor-pointer"
                >
                  Simpan Transaksi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
