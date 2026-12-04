import { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Save,
  TableProperties,
  Upload,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import {
  ParsedMasterCustomerRow,
  ParsedMasterProductRow,
  downloadMasterCustomerTemplate,
  downloadMasterProductTemplate,
  parseMasterCustomersExcel,
  parseMasterProductsExcel,
} from '../utils/excelImport';
import { extractFriendlyFirestoreError } from '../utils/firestoreError';
import { formatIDR } from '../utils/formatters';

interface ExcelMassUploadModalProps {
  mode: 'products' | 'customers';
  open: boolean;
  onClose: () => void;
}

export function ExcelMassUploadModal({ mode, open, onClose }: ExcelMassUploadModalProps) {
  const {
    items,
    partners,
    setStagedProducts,
    setStagedCustomers,
    bulkImportMasterItems,
    bulkImportMasterPartners,
    pushToast,
  } = useErp();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [splitAddressByComma, setSplitAddressByComma] = useState(false);
  const [autoSaveOnSelect, setAutoSaveOnSelect] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [savingDirect, setSavingDirect] = useState(false);
  const [saveProgress, setSaveProgress] = useState<{ done: number; total: number } | null>(null);
  const [productRows, setProductRows] = useState<ParsedMasterProductRow[]>([]);
  const [customerRows, setCustomerRows] = useState<ParsedMasterCustomerRow[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);

  if (!open) return null;

  const saveRowsToDatabase = async (
    nextProducts: ParsedMasterProductRow[],
    nextCustomers: ParsedMasterCustomerRow[]
  ) => {
    const count = mode === 'products' ? nextProducts.length : nextCustomers.length;
    if (count === 0) return;

    setParseError(null);
    setSavingDirect(true);
    setSaveProgress({ done: 0, total: count });
    try {
      if (mode === 'products') {
        await bulkImportMasterItems(nextProducts, (done, total) =>
          setSaveProgress({ done, total })
        );
        setStagedProducts([]);
      } else {
        await bulkImportMasterPartners(
          nextCustomers.map((c) => ({
            ...c,
            partnerType: 'customer' as const,
          })),
          (done, total) => setSaveProgress({ done, total })
        );
        setStagedCustomers([]);
      }
      setSelectedFile(null);
      setProductRows([]);
      setCustomerRows([]);
      setSaveProgress(null);
      onClose();
    } catch (err) {
      setParseError(`Gagal menyimpan ke database: ${extractFriendlyFirestoreError(err)}`);
    } finally {
      setSavingDirect(false);
    }
  };

  const parseFile = async (file: File, splitByComma: boolean, shouldAutoSave: boolean) => {
    setParseError(null);
    setSelectedFile(file);
    setParsing(true);
    try {
      if (mode === 'products') {
        const rows = await parseMasterProductsExcel(file, items.length);
        if (rows.length === 0) {
          setParseError('Tidak ada baris data yang terbaca dari file Excel.');
        }
        setProductRows(rows);
        setParsing(false);
        if (shouldAutoSave && rows.length > 0) {
          await saveRowsToDatabase(rows, []);
        }
      } else {
        const custCount = partners.filter((p) => p.partnerType === 'customer').length;
        const rows = await parseMasterCustomersExcel(
          file,
          { splitAddressByComma: splitByComma },
          custCount
        );
        if (rows.length === 0) {
          setParseError('Tidak ada baris data konsumen yang terbaca dari file Excel.');
        }
        setCustomerRows(rows);
        setParsing(false);
        if (shouldAutoSave && rows.length > 0) {
          await saveRowsToDatabase([], rows);
        }
      }
    } catch (err) {
      setProductRows([]);
      setCustomerRows([]);
      setParseError(
        err instanceof Error ? err.message : 'Gagal membaca file Excel. Periksa format kolom.'
      );
      setParsing(false);
    }
  };

  const handleToggleAddressComma = async (checked: boolean) => {
    setSplitAddressByComma(checked);
    if (selectedFile && mode === 'customers') {
      await parseFile(selectedFile, checked, false);
    }
  };

  const totalRows = mode === 'products' ? productRows.length : customerRows.length;

  const resetAndClose = () => {
    if (savingDirect) return;
    setSelectedFile(null);
    setProductRows([]);
    setCustomerRows([]);
    setParseError(null);
    setSaveProgress(null);
    onClose();
  };

  const handleStageToMasterTable = () => {
    if (totalRows === 0 || parsing || savingDirect) return;
    if (mode === 'products') {
      setStagedProducts(productRows);
      pushToast({
        title: `${productRows.length} Produk Dimuat ke Tabel`,
        description: 'Data tampil sebagai Draft Upload. Klik tombol "Simpan ke Database" untuk menyimpan.',
        variant: 'info',
      });
    } else {
      setStagedCustomers(customerRows);
      pushToast({
        title: `${customerRows.length} Konsumen Dimuat ke Tabel`,
        description: 'Periksa brand & alamat terpisah lalu klik "Simpan ke Database".',
        variant: 'info',
      });
    }
    resetAndClose();
  };

  const handleSaveDirectlyToDatabase = async () => {
    if (totalRows === 0 || parsing || savingDirect) return;
    await saveRowsToDatabase(productRows, customerRows);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white border border-slate-200 rounded-2xl max-w-5xl w-full p-4 sm:p-5 max-h-[90vh] flex flex-col gap-3 shadow-xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                {mode === 'products'
                  ? 'Upload Massal Excel — Master Produk'
                  : 'Upload Massal Excel — Master Konsumen'}
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
                {mode === 'products'
                  ? 'Kolom: Kode Barang, KATEGORI, JENIS PRODUK, Nama Barang, Ukuran, Harga Beli Sistem'
                  : 'Kolom: ID PELANGGAN, Database HP, NAMA PIC, NAMA BRAND, ALAMAT, NOMOR TELEPON, NOMOR KEDUA'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={savingDirect}
            onClick={resetAndClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer disabled:opacity-40"
            aria-label="Tutup jendela upload"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Dropzone & Template Action */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
          <label className="flex-1 border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 cursor-pointer bg-slate-50/70 hover:bg-blue-50/30 transition-colors">
            <div className="flex items-center gap-3 min-w-0">
              {parsing ? (
                <Loader2 className="w-5 h-5 text-blue-600 animate-spin shrink-0" />
              ) : (
                <Upload className="w-5 h-5 text-blue-600 shrink-0" />
              )}
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 truncate">
                  {parsing
                    ? 'Membaca file Excel...'
                    : selectedFile
                    ? selectedFile.name
                    : 'Klik untuk memilih file Excel (.xlsx, .xls, .csv)'}
                </div>
                <div className="text-[11px] text-slate-500">
                  Otomatis disimpan bertahap per 50 baris (aman untuk 500–1.500 baris per upload)
                </div>
              </div>
            </div>
            <span className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 shrink-0">
              Pilih File
            </span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              disabled={savingDirect}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void parseFile(file, splitAddressByComma, autoSaveOnSelect);
              }}
            />
          </label>

          <button
            type="button"
            disabled={savingDirect}
            onClick={() =>
              mode === 'products'
                ? downloadMasterProductTemplate()
                : downloadMasterCustomerTemplate()
            }
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer shrink-0 disabled:opacity-50"
          >
            <Download className="w-4 h-4 text-emerald-600" />
            Template Excel
          </button>
        </div>

        {/* Auto-save toggle + Customer Brand & Address Split Info */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs shrink-0">
          <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={autoSaveOnSelect}
              disabled={savingDirect}
              onChange={(e) => setAutoSaveOnSelect(e.target.checked)}
              className="rounded border-slate-300"
            />
            Otomatis langsung simpan ke database setelah pilih file
          </label>

          {mode === 'customers' && (
            <label className="inline-flex items-center gap-2 font-semibold text-blue-800 cursor-pointer">
              <input
                type="checkbox"
                checked={splitAddressByComma}
                disabled={savingDirect}
                onChange={(e) => void handleToggleAddressComma(e.target.checked)}
                className="rounded border-blue-300"
              />
              Pisahkan alamat dengan tanda koma (,) juga
            </label>
          )}
        </div>

        {/* Top Action Bar — ALWAYS visible above table as soon as Excel is parsed */}
        {totalRows > 0 && !parsing && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-900">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                {totalRows} data {mode === 'products' ? 'produk' : 'konsumen'} terbaca &amp; siap disimpan ke database!
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={savingDirect}
                onClick={handleStageToMasterTable}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-300 bg-white text-emerald-800 text-xs font-semibold hover:bg-emerald-100 disabled:opacity-45 cursor-pointer"
              >
                <TableProperties className="w-3.5 h-3.5" />
                Muat ke Tabel Draft
              </button>
              <button
                type="button"
                disabled={savingDirect}
                onClick={() => void handleSaveDirectlyToDatabase()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 disabled:opacity-45 cursor-pointer shadow-sm"
              >
                <Save className="w-3.5 h-3.5" />
                {savingDirect ? 'Menyimpan...' : `Simpan ke Database (${totalRows})`}
              </button>
            </div>
          </div>
        )}

        {/* Parse / Save Error */}
        {parseError && (
          <div className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-2.5 flex items-center gap-2.5 text-xs text-rose-800 shrink-0">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{parseError}</span>
          </div>
        )}

        {/* Live Save Progress */}
        {savingDirect && saveProgress && (
          <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-2.5 space-y-1.5 text-xs shrink-0">
            <div className="flex items-center justify-between font-semibold text-blue-900">
              <span>Menyimpan batch ke Supabase Cloud...</span>
              <span className="font-mono">
                {saveProgress.done} / {saveProgress.total}
              </span>
            </div>
            <div className="h-2 bg-blue-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-600 transition-all duration-200"
                style={{
                  width: `${Math.round(
                    (saveProgress.done / Math.max(1, saveProgress.total)) * 100
                  )}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* Preview Table (min-h-0 guarantees footer is NEVER pushed off-screen) */}
        <div className="flex-1 min-h-0 overflow-auto border border-slate-200 rounded-xl bg-white">
          {parsing ? (
            <div className="h-36 flex flex-col items-center justify-center text-xs text-slate-500 p-6 gap-2">
              <Loader2 className="w-6 h-6 text-blue-600 animate-spin" />
              <span>Sedang memproses baris Excel...</span>
            </div>
          ) : totalRows === 0 ? (
            <div className="h-36 flex flex-col items-center justify-center text-xs text-slate-400 p-6 text-center">
              <FileSpreadsheet className="w-8 h-8 text-slate-300 mb-2" />
              Pilih file Excel di atas untuk melihat pratinjau lalu klik Simpan ke Database.
            </div>
          ) : mode === 'products' ? (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-800 text-white sticky top-0">
                <tr>
                  <th className="px-3 py-2 font-semibold">#</th>
                  <th className="px-3 py-2 font-semibold">Kode Barang</th>
                  <th className="px-3 py-2 font-semibold">KATEGORI</th>
                  <th className="px-3 py-2 font-semibold">JENIS PRODUK</th>
                  <th className="px-3 py-2 font-semibold">Nama Barang</th>
                  <th className="px-3 py-2 font-semibold">Ukuran</th>
                  <th className="px-3 py-2 font-semibold text-right">Harga Beli Sistem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {productRows.slice(0, 100).map((row, idx) => (
                  <tr key={`${row.sku}-${idx}`} className="hover:bg-slate-50">
                    <td className="px-3 py-1.5 text-slate-400 font-mono">{idx + 1}</td>
                    <td className="px-3 py-1.5 font-mono font-semibold text-slate-800">{row.sku}</td>
                    <td className="px-3 py-1.5 text-slate-700">{row.kategori}</td>
                    <td className="px-3 py-1.5 text-slate-700">{row.jenisProduk}</td>
                    <td className="px-3 py-1.5 font-medium text-slate-900">{row.name}</td>
                    <td className="px-3 py-1.5 font-mono text-slate-700">{row.ukuran}</td>
                    <td className="px-3 py-1.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatIDR(row.unitCost)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-800 text-white sticky top-0">
                <tr>
                  <th className="px-3 py-2 font-semibold">#</th>
                  <th className="px-3 py-2 font-semibold">ID PELANGGAN</th>
                  <th className="px-3 py-2 font-semibold">Database HP</th>
                  <th className="px-3 py-2 font-semibold">NAMA PIC</th>
                  <th className="px-3 py-2 font-semibold">Brand &amp; Alamat Terpisah</th>
                  <th className="px-3 py-2 font-semibold">Telepon</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customerRows.slice(0, 100).map((row, idx) => (
                  <tr key={`${row.code}-${idx}`} className="hover:bg-slate-50 align-top">
                    <td className="px-3 py-2 text-slate-400 font-mono">{idx + 1}</td>
                    <td className="px-3 py-2 font-mono font-semibold text-slate-800 whitespace-nowrap">
                      {row.code}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-600 whitespace-nowrap">
                      {row.databaseHp || '-'}
                    </td>
                    <td className="px-3 py-2 font-semibold text-slate-900 whitespace-nowrap">
                      {row.name}
                    </td>
                    <td className="px-3 py-2 space-y-1">
                      {row.brandOutlets.length === 0 ? (
                        <span className="text-slate-400">-</span>
                      ) : (
                        row.brandOutlets.map((b, bIdx) => (
                          <div
                            key={bIdx}
                            className="flex flex-wrap items-baseline gap-1.5 text-[11px] bg-slate-50 border border-slate-200/70 rounded-md px-2 py-1"
                          >
                            <span className="font-bold text-blue-700">
                              {b.brandName || 'Brand'}
                            </span>
                            <span className="text-slate-400">—</span>
                            <span className="text-slate-600">{b.address || 'Alamat belum diisi'}</span>
                          </div>
                        ))
                      )}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-700 whitespace-nowrap">
                      <div>{row.phone || '-'}</div>
                      {row.secondPhone && (
                        <div className="text-slate-400 text-[11px]">{row.secondPhone}</div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer Actions (Always pinned and visible) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-slate-100 shrink-0">
          <div className="text-xs text-slate-600">
            {totalRows > 0 ? (
              <span className="text-emerald-700 font-semibold">
                {totalRows} data siap disimpan
                {totalRows > 100 ? ' (pratinjau tabel menampilkan 100 baris pertama)' : ''}
              </span>
            ) : (
              <span>Belum ada file dipilih</span>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={savingDirect}
              onClick={resetAndClose}
              className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={totalRows === 0 || parsing || savingDirect}
              onClick={() => void handleSaveDirectlyToDatabase()}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 disabled:opacity-45 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {savingDirect ? 'Menyimpan...' : `Simpan ke Database (${totalRows})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
