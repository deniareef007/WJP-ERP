import { useMemo, useState } from 'react';
import {
  Download,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { PrintType, ProductionQcOutcome } from '../types/erp';
import { formatDateID, formatNumber, getTodayISO, matchesPeriod } from '../utils/formatters';

const PRINT_TYPE_OPTIONS: PrintType[] = [
  'Sablon Cup',
  'Sablon Datar',
  'Digital',
  'Cetak Silinder',
  'Offset & Printing',
  'Lainnya',
];

const QC_LABEL: Record<ProductionQcOutcome, { label: string; cls: string }> = {
  lulus: {
    label: 'Lulus QC',
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  proses: {
    label: 'Dalam Proses',
    cls: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  gagal_qc: {
    label: 'Gagal QC (Tetap Dibayar)',
    cls: 'bg-rose-50 text-rose-700 border-rose-200',
  },
};

function escapeCsvCell(value: string | number): string {
  const s = String(value ?? '');
  if (/[",\n;]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function ProductionRecapView() {
  const {
    productionLogs,
    employees,
    items,
    orders,
    recordManualProductionLog,
    deleteProductionLog,
    selectedMonth,
    selectedYear,
  } = useErp();

  const [search, setSearch] = useState('');
  const [operatorFilter, setOperatorFilter] = useState<string>('ALL');
  const [printTypeFilter, setPrintTypeFilter] = useState<string>('ALL');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [manualOpen, setManualOpen] = useState(false);

  const productionOperators = useMemo(() => {
    const active = employees.filter((e) => e.status === 'active');
    const prodOnly = active.filter((e) => e.department === 'Produksi');
    return prodOnly.length > 0 ? prodOnly : active;
  }, [employees]);

  const [manualForm, setManualForm] = useState({
    workDate: getTodayISO(),
    operatorId: '',
    spkNumber: '',
    printType: 'Sablon Cup' as PrintType,
    productName: '',
    qtyProduced: 100,
    qcOutcome: 'lulus' as ProductionQcOutcome,
    notes: '',
  });

  const operatorOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of employees) {
      map.set(e.id, e.name);
    }
    for (const l of productionLogs) {
      if (l.operatorId && !map.has(l.operatorId)) {
        map.set(l.operatorId, l.operatorName);
      }
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [employees, productionLogs]);

  const printTypeOptions = useMemo(() => {
    const set = new Set<string>(PRINT_TYPE_OPTIONS);
    for (const l of productionLogs) {
      if (l.printType) set.add(l.printType);
    }
    return Array.from(set);
  }, [productionLogs]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return productionLogs.filter((log) => {
      if (!matchesPeriod(log.workDate || log.createdAt, selectedMonth, selectedYear)) {
        return false;
      }
      if (operatorFilter !== 'ALL' && log.operatorId !== operatorFilter) {
        return false;
      }
      if (
        printTypeFilter !== 'ALL' &&
        (log.printType || '').toLowerCase() !== printTypeFilter.toLowerCase()
      ) {
        return false;
      }
      if (dateFrom && log.workDate && log.workDate < dateFrom) return false;
      if (dateTo && log.workDate && log.workDate > dateTo) return false;
      if (!q) return true;
      return (
        (log.operatorName || '').toLowerCase().includes(q) ||
        (log.printType || '').toLowerCase().includes(q) ||
        (log.productName || '').toLowerCase().includes(q) ||
        (log.spkNumber || '').toLowerCase().includes(q)
      );
    });
  }, [
    productionLogs,
    selectedMonth,
    selectedYear,
    operatorFilter,
    printTypeFilter,
    dateFrom,
    dateTo,
    search,
  ]);

  // Ringkasan sederhana per Operator & Jenis Cetak untuk dasar Upah Operator
  const operatorSummaryRows = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        operatorId: string;
        operatorName: string;
        printType: string;
        totalQty: number;
        lulusQty: number;
        prosesQty: number;
        gagalQcQty: number;
        entryCount: number;
      }
    >();

    for (const log of filteredLogs) {
      const opKey = `${log.operatorId || log.operatorName}__${log.printType || 'Lainnya'}`;
      const existing = map.get(opKey);
      const qty = Number(log.qtyProduced) || 0;
      if (!existing) {
        map.set(opKey, {
          key: opKey,
          operatorId: log.operatorId,
          operatorName: log.operatorName,
          printType: log.printType || 'Lainnya',
          totalQty: qty,
          lulusQty: log.qcOutcome === 'lulus' ? qty : 0,
          prosesQty: log.qcOutcome === 'proses' ? qty : 0,
          gagalQcQty: log.qcOutcome === 'gagal_qc' ? qty : 0,
          entryCount: 1,
        });
      } else {
        existing.totalQty += qty;
        if (log.qcOutcome === 'lulus') existing.lulusQty += qty;
        else if (log.qcOutcome === 'gagal_qc') existing.gagalQcQty += qty;
        else existing.prosesQty += qty;
        existing.entryCount += 1;
      }
    }

    return Array.from(map.values()).sort((a, b) => {
      const nameCmp = a.operatorName.localeCompare(b.operatorName);
      if (nameCmp !== 0) return nameCmp;
      return a.printType.localeCompare(b.printType);
    });
  }, [filteredLogs]);

  const totalPrintedQty = useMemo(
    () => filteredLogs.reduce((sum, l) => sum + (Number(l.qtyProduced) || 0), 0),
    [filteredLogs]
  );

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadCsv = () => {
    const lines: string[] = [];
    lines.push('REKAP PRODUKSI & DASAR UPAH OPERATOR - PT WINATA JAYA PACKINDO');
    lines.push(`Tanggal Ekspor,${getTodayISO()}`);
    lines.push('');
    lines.push('RINGKASAN PER OPERATOR & JENIS CETAK');
    lines.push(
      ['No', 'Operator', 'Jenis Cetak', 'Total Qty (Pcs)', 'Lulus QC', 'Dalam Proses', 'Gagal QC (Tetap Dibayar)', 'Status Upah']
        .map(escapeCsvCell)
        .join(',')
    );
    operatorSummaryRows.forEach((row, idx) => {
      lines.push(
        [
          idx + 1,
          row.operatorName,
          row.printType,
          row.totalQty,
          row.lulusQty,
          row.prosesQty,
          row.gagalQcQty,
          'Tetap Dibayar',
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    });
    lines.push(['', 'TOTAL KESELURUHAN', '', totalPrintedQty, '', '', '', ''].map(escapeCsvCell).join(','));
    lines.push('');
    lines.push('RINCIAN RIWAYAT PRODUKSI');
    lines.push(
      ['Tanggal', 'No. SPK', 'Operator', 'Jenis Cetak', 'Produk', 'Qty (Pcs)', 'Status QC', 'Keterangan Upah', 'Catatan']
        .map(escapeCsvCell)
        .join(',')
    );
    filteredLogs.forEach((log) => {
      lines.push(
        [
          log.workDate,
          log.spkNumber,
          log.operatorName,
          log.printType,
          log.productName,
          log.qtyProduced,
          QC_LABEL[log.qcOutcome].label,
          'Tetap Dibayar',
          log.notes || '',
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    });

    const csvContent = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Rekap-Produksi-Upah-Operator-${getTodayISO()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const resetFilters = () => {
    setSearch('');
    setOperatorFilter('ALL');
    setPrintTypeFilter('ALL');
    setDateFrom('');
    setDateTo('');
  };

  const hasFilters =
    search !== '' ||
    operatorFilter !== 'ALL' ||
    printTypeFilter !== 'ALL' ||
    dateFrom !== '' ||
    dateTo !== '';

  return (
    <div className="space-y-4">
      {/* Header khusus Print */}
      <div className="hidden print:block border-b border-slate-300 pb-3 mb-4">
        <h1 className="text-lg font-bold text-slate-900">
          PT WINATA JAYA PACKINDO — REKAP PRODUKSI &amp; UPAH OPERATOR
        </h1>
        <p className="text-xs text-slate-600 mt-0.5">
          Dicetak: {formatDateID(getTodayISO())} · Total Hasil Cetak: {formatNumber(totalPrintedQty)} Pcs
          (Catatan Gagal QC tetap dihitung sebagai upah operator)
        </p>
      </div>

      {/* Filter & Action Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama operator, jenis cetak, produk, atau No. SPK..."
              className="w-full pl-10 pr-4 py-2 bg-white border border-slate-200 rounded-full text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setManualForm({
                  workDate: getTodayISO(),
                  operatorId: productionOperators[0]?.id || '',
                  spkNumber: orders[0]?.spkNumber || '',
                  printType: 'Sablon Cup',
                  productName: items[0]?.name || '',
                  qtyProduced: 100,
                  qcOutcome: 'lulus',
                  notes: '',
                });
                setManualOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Catat Output
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Download Excel (CSV)
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <select
            value={operatorFilter}
            onChange={(e) => setOperatorFilter(e.target.value)}
            className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl font-medium text-slate-700"
          >
            <option value="ALL">Semua Operator</option>
            {operatorOptions.map((op) => (
              <option key={op.id} value={op.id}>
                {op.name}
              </option>
            ))}
          </select>

          <select
            value={printTypeFilter}
            onChange={(e) => setPrintTypeFilter(e.target.value)}
            className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl font-medium text-slate-700"
          >
            <option value="ALL">Semua Jenis Cetak</option>
            {printTypeOptions.map((pt) => (
              <option key={pt} value={pt}>
                {pt}
              </option>
            ))}
          </select>

          <div className="inline-flex items-center gap-1.5">
            <span className="text-slate-500 font-medium">Dari:</span>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-mono text-slate-700"
            />
          </div>

          <div className="inline-flex items-center gap-1.5">
            <span className="text-slate-500 font-medium">Sampai:</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-mono text-slate-700"
            />
          </div>

          {hasFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="px-2.5 py-1.5 rounded-xl text-rose-600 hover:bg-rose-50 font-semibold cursor-pointer"
            >
              Reset Filter
            </button>
          )}
        </div>
      </div>

      {/* Tabel 1: Ringkasan Upah per Operator & Jenis Cetak */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Rekap Produksi per Operator (Dasar Upah)
            </h2>
            <p className="text-[11px] text-slate-500">
              Hasil cetak tetap tercatat untuk upah operator walaupun terjadi Gagal QC.
            </p>
          </div>
          <div className="text-xs font-bold text-slate-800 font-mono tabular-nums">
            Total Output: {formatNumber(totalPrintedQty)} Pcs
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-max text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">No</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Operator</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Jenis Cetak</th>
                <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap">
                  Total Cetak (Pcs)
                </th>
                <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap">
                  Lulus QC
                </th>
                <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap">
                  Gagal QC (Tetap Dibayar)
                </th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Status Upah</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {operatorSummaryRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Belum ada catatan output operator sesuai filter.
                  </td>
                </tr>
              ) : (
                operatorSummaryRows.map((row, idx) => (
                  <tr key={row.key} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-mono text-slate-500 whitespace-nowrap">
                      {idx + 1}
                    </td>
                    <td className="px-4 py-2.5 font-bold text-slate-900 whitespace-nowrap">
                      {row.operatorName}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700 whitespace-nowrap">
                      {row.printType}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatNumber(row.totalQty)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-emerald-700 tabular-nums whitespace-nowrap">
                      {formatNumber(row.lulusQty)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-rose-600 tabular-nums whitespace-nowrap">
                      {formatNumber(row.gagalQcQty)}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span className="inline-block px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold">
                        Tetap Dibayar
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {operatorSummaryRows.length > 0 && (
              <tfoot className="bg-slate-50 border-t border-slate-200 font-bold text-slate-900">
                <tr>
                  <td colSpan={3} className="px-4 py-2.5 text-right whitespace-nowrap">
                    TOTAL KESELURUHAN
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatNumber(totalPrintedQty)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-emerald-700 tabular-nums whitespace-nowrap">
                    {formatNumber(
                      operatorSummaryRows.reduce((sum, r) => sum + r.lulusQty, 0)
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-rose-600 tabular-nums whitespace-nowrap">
                    {formatNumber(
                      operatorSummaryRows.reduce((sum, r) => sum + r.gagalQcQty, 0)
                    )}
                  </td>
                  <td className="px-4 py-2.5" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Tabel 2: Rincian Riwayat Produksi */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
            Riwayat Output Cetak ({filteredLogs.length} Catatan)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-max text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Tanggal</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">No. SPK</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Operator</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Jenis Cetak</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Produk</th>
                <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap">
                  Qty (Pcs)
                </th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Status QC</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Catatan</th>
                <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap print:hidden">
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                    Belum ada riwayat produksi tercatat.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => {
                  const qcMeta = QC_LABEL[log.qcOutcome] || QC_LABEL.proses;
                  return (
                    <tr key={log.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                        {log.workDate ? formatDateID(log.workDate) : '-'}
                      </td>
                      <td className="px-4 py-2.5 font-mono font-semibold text-slate-800 whitespace-nowrap">
                        {log.spkNumber || '-'}
                      </td>
                      <td className="px-4 py-2.5 font-bold text-slate-900 whitespace-nowrap">
                        {log.operatorName}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700 whitespace-nowrap">
                        {log.printType}
                      </td>
                      <td className="px-4 py-2.5 text-slate-800 whitespace-nowrap">
                        {log.productName}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatNumber(log.qtyProduced)}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded border text-[11px] font-semibold ${qcMeta.cls}`}
                        >
                          {qcMeta.label}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap max-w-[240px] truncate">
                        {log.notes || '-'}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap print:hidden">
                        <button
                          type="button"
                          onClick={() => deleteProductionLog(log.id)}
                          title="Hapus catatan"
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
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

      {/* Modal Tambah Catatan Output Manual */}
      {manualOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4 print:hidden">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">Catat Output Operator</h3>
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form
              className="space-y-3 text-xs"
              onSubmit={async (e) => {
                e.preventDefault();
                await recordManualProductionLog({
                  workDate: manualForm.workDate,
                  operatorId: manualForm.operatorId,
                  spkNumber: manualForm.spkNumber,
                  printType: manualForm.printType,
                  productName: manualForm.productName,
                  qtyProduced: manualForm.qtyProduced,
                  qcOutcome: manualForm.qcOutcome,
                  notes: manualForm.notes,
                });
                setManualOpen(false);
              }}
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Tanggal</label>
                  <input
                    type="date"
                    required
                    value={manualForm.workDate}
                    onChange={(e) => setManualForm({ ...manualForm, workDate: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">No. SPK</label>
                  <input
                    value={manualForm.spkNumber}
                    onChange={(e) =>
                      setManualForm({ ...manualForm, spkNumber: e.target.value.toUpperCase() })
                    }
                    placeholder="SPK-..."
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Operator</label>
                <select
                  required
                  value={manualForm.operatorId}
                  onChange={(e) => setManualForm({ ...manualForm, operatorId: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white font-semibold"
                >
                  <option value="">-- Pilih Operator --</option>
                  {productionOperators.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({emp.department})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Jenis Cetak</label>
                  <select
                    value={manualForm.printType}
                    onChange={(e) =>
                      setManualForm({ ...manualForm, printType: e.target.value as PrintType })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    {PRINT_TYPE_OPTIONS.map((pt) => (
                      <option key={pt} value={pt}>
                        {pt}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Qty Cetak (Pcs)</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={manualForm.qtyProduced}
                    onChange={(e) =>
                      setManualForm({ ...manualForm, qtyProduced: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nama Produk</label>
                <input
                  required
                  value={manualForm.productName}
                  onChange={(e) => setManualForm({ ...manualForm, productName: e.target.value })}
                  placeholder="Nama produk / item yang dicetak"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Status QC</label>
                <select
                  value={manualForm.qcOutcome}
                  onChange={(e) =>
                    setManualForm({
                      ...manualForm,
                      qcOutcome: e.target.value as ProductionQcOutcome,
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                >
                  <option value="lulus">Lulus QC</option>
                  <option value="proses">Dalam Proses</option>
                  <option value="gagal_qc">Gagal QC (Tetap Dibayar)</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Catatan</label>
                <input
                  value={manualForm.notes}
                  onChange={(e) => setManualForm({ ...manualForm, notes: e.target.value })}
                  placeholder="Keterangan tambahan (opsional)"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setManualOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 cursor-pointer"
                >
                  Simpan Rekap
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
