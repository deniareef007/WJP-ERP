import { Calendar, ChevronLeft, ChevronRight, Monitor, Smartphone, X } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { ModuleKey } from '../types/erp';
import { MONTH_OPTIONS } from '../utils/formatters';

interface TopBarProps {
  activeModule: ModuleKey;
  onSelectModule?: (mod: ModuleKey) => void;
}

const HEADER_META: Record<ModuleKey, { title: string; subtitle: string }> = {
  dashboard: {
    title: 'Dashboard Ringkasan',
    subtitle: 'Analitik inventaris, produksi real-time, dan arus kas PT Winata Jaya Packindo',
  },
  po: {
    title: 'Buat Penawaran',
    subtitle: 'Kelola Penawaran pelanggan multi-brand, produk variatif, persetujuan DP & ekspor PDF',
  },
  sales_order: {
    title: 'Sales Order',
    subtitle: 'Daftar Sales Order aktif otomatis dari Penawaran yang telah memenuhi syarat DP / persetujuan',
  },
  purchasing: {
    title: 'Input Purchasing',
    subtitle: 'Pengadaan bahan baku dari supplier dan penerimaan otomatis ke gudang',
  },
  inventory: {
    title: 'Inventory Gudang',
    subtitle: 'Saldo stok produk jadi, bahan baku, serta riwayat mutasi gudang real-time',
  },
  production_pracetak: {
    title: 'Produksi — Pra-Cetak (ACC Mockup)',
    subtitle: 'Antrean SO paralel dengan Purchasing: Upload Mockup, ACC Mockup Klien, hingga Print Mockup & Film/Screen Siap',
  },
  production_spk: {
    title: 'Produksi — SPK',
    subtitle: 'Pantau kesiapan Bahan Baku & Pra-Cetak, cetak SPK, dan jalankan antrean produksi real-time',
  },
  delivery: {
    title: 'Delivery Order (DO)',
    subtitle: 'Surat jalan dan pengiriman produk jadi ke konsumen dengan potong stok otomatis',
  },
  finance_ar: {
    title: 'Monitoring AR — Piutang & Tagihan',
    subtitle: 'Pantau status invoice pelanggan, jatuh tempo, dan pelunasan tagihan',
  },
  finance_cash: {
    title: 'Monitoring AR — Arus Kas & Biaya',
    subtitle: 'Ringkasan kas masuk, pembelian bahan, dan biaya operasional pabrik',
  },
  master_products: {
    title: 'Master Produk',
    subtitle: 'Kelola SKU produk & bahan baku (manual atau Mass Upload Excel) tersinkron ke seluruh menu',
  },
  master_customers: {
    title: 'Master Konsumen',
    subtitle: 'Data pelanggan multi-brand & alamat terpisah tersinkron ke PO, DO, dan Monitoring AR',
  },
  master_suppliers: {
    title: 'Master Supplier',
    subtitle: 'Data pemasok bahan baku kemasan tersinkron ke Input Purchasing',
  },
  master_employees: {
    title: 'Master Karyawan',
    subtitle: 'Data tim CS, Sales, Produksi, Gudang, & Finance PT Winata Jaya Packindo',
  },
  mobile_mode: {
    title: 'Mode HP (Operator & Driver)',
    subtitle: 'Tampilan lapangan ringkas untuk antrean Produksi / SPK & konfirmasi Pengiriman / DO',
  },
  user_management: {
    title: 'User Management',
    subtitle: 'Data member login, pengaturan role, izin modul, dan status akses oleh Superadmin',
  },
};

export function TopBar({ activeModule, onSelectModule }: TopBarProps) {
  const {
    lastSyncedAt,
    allowedModules,
    selectedMonth,
    setSelectedMonth,
    selectedYear,
    setSelectedYear,
    availableYears,
    resetPeriodFilter,
  } = useErp();
  const meta = HEADER_META[activeModule];
  const hasPeriodFilter = selectedMonth !== 'ALL' || selectedYear !== 'ALL';

  const stepMonth = (delta: -1 | 1) => {
    const now = new Date();
    if (selectedMonth === 'ALL') {
      setSelectedMonth(String(now.getMonth() + 1).padStart(2, '0'));
      if (selectedYear === 'ALL') {
        setSelectedYear(String(now.getFullYear()));
      }
      return;
    }

    const currentMonthNum = Number(selectedMonth);
    let nextMonthNum = currentMonthNum + delta;
    let nextYear = selectedYear;

    if (nextMonthNum < 1) {
      nextMonthNum = 12;
      if (nextYear !== 'ALL') {
        nextYear = String(Number(nextYear) - 1);
      }
    } else if (nextMonthNum > 12) {
      nextMonthNum = 1;
      if (nextYear !== 'ALL') {
        nextYear = String(Number(nextYear) + 1);
      }
    }

    setSelectedMonth(String(nextMonthNum).padStart(2, '0'));
    if (nextYear !== selectedYear) {
      setSelectedYear(nextYear);
    }
  };

  return (
    <header className="shrink-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 print:hidden">
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-bold text-slate-900 truncate">
            {meta.title}
          </h1>
          <p className="text-xs text-slate-500 truncate">{meta.subtitle}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
        {/* Global Month Selector Menu */}
        <div
          className={`inline-flex items-center gap-1 rounded-xl border px-1.5 py-1 transition-colors ${
            hasPeriodFilter
              ? 'bg-blue-50/70 border-blue-200'
              : 'bg-slate-50 border-slate-200'
          }`}
          role="group"
          aria-label="Menu Month Selector"
        >
          <span className="hidden md:inline-flex items-center gap-1 pl-1.5 pr-1 text-[11px] font-semibold text-slate-500 whitespace-nowrap">
            <Calendar className="w-3.5 h-3.5 text-slate-500" />
            Bulan:
          </span>

          <button
            type="button"
            onClick={() => stepMonth(-1)}
            className="p-1 rounded-lg text-slate-600 hover:bg-white hover:text-slate-900 transition-colors cursor-pointer"
            title="Bulan Sebelumnya"
            aria-label="Bulan Sebelumnya"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>

          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            aria-label="Pilih Bulan"
            className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
          >
            {MONTH_OPTIONS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>

          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
            aria-label="Pilih Tahun"
            className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
          >
            <option value="ALL">Semua Tahun</option>
            {Array.from(
              new Set([
                ...availableYears,
                ...(selectedYear !== 'ALL' ? [selectedYear] : []),
              ])
            )
              .sort()
              .reverse()
              .map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
          </select>

          <button
            type="button"
            onClick={() => stepMonth(1)}
            className="p-1 rounded-lg text-slate-600 hover:bg-white hover:text-slate-900 transition-colors cursor-pointer"
            title="Bulan Berikutnya"
            aria-label="Bulan Berikutnya"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          {hasPeriodFilter && (
            <button
              type="button"
              onClick={resetPeriodFilter}
              className="p-1 rounded-lg text-blue-600 hover:bg-blue-100 transition-colors cursor-pointer"
              title="Reset ke Semua Bulan"
              aria-label="Reset Filter Bulan"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {onSelectModule &&
          (activeModule === 'mobile_mode' || allowedModules.includes('mobile_mode')) && (
            <button
              type="button"
              onClick={() =>
                onSelectModule(
                  activeModule === 'mobile_mode'
                    ? allowedModules.includes('delivery')
                      ? 'delivery'
                      : allowedModules[0] || 'dashboard'
                    : 'mobile_mode'
                )
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                activeModule === 'mobile_mode'
                  ? 'bg-slate-900 text-white hover:bg-slate-800'
                  : 'bg-cyan-50 border border-cyan-200 text-cyan-800 hover:bg-cyan-100'
              }`}
            >
              {activeModule === 'mobile_mode' ? (
                <>
                  <Monitor className="w-3.5 h-3.5" />
                  <span>Mode Office</span>
                </>
              ) : (
                <>
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Mode HP</span>
                </>
              )}
            </button>
          )}

        <div className="hidden xl:inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-700 whitespace-nowrap">
          <span
            className={`w-2 h-2 rounded-full ${
              lastSyncedAt ? 'bg-emerald-500' : 'bg-amber-500'
            }`}
          />
          {lastSyncedAt ? 'Cloud Terhubung' : 'Menghubungkan...'}
        </div>
      </div>
    </header>
  );
}

