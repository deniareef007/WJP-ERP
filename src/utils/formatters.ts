import { Timestamp } from '../lib/supabaseStore';
import { PackagingCategory } from '../types/erp';

export function formatIDR(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatCompactIDR(amount: number): string {
  if (Math.abs(amount) >= 1_000_000_000) {
    return `Rp ${(amount / 1_000_000_000).toFixed(1)} M`;
  }
  if (Math.abs(amount) >= 1_000_000) {
    return `Rp ${(amount / 1_000_000).toFixed(1)} Jt`;
  }
  if (Math.abs(amount) >= 1_000) {
    return `Rp ${(amount / 1_000).toFixed(0)} Rb`;
  }
  return formatIDR(amount);
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatDateID(dateInput?: string | Timestamp | null): string {
  if (!dateInput) return '-';
  const ts = dateInput instanceof Timestamp ? dateInput : typeof dateInput === 'object' ? Timestamp.fromAny(dateInput) : null;
  const date = ts ? ts.toDate() : new Date(dateInput as string);
  if (Number.isNaN(date.getTime())) return String(dateInput);
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatDateTimeID(ts?: Timestamp | string | null): string {
  if (!ts) return 'Baru saja';
  const resolved = Timestamp.fromAny(ts);
  if (!resolved) return 'Baru saja';
  const date = resolved.toDate();
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function getTodayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export const CATEGORY_COLOR_MAP: Record<
  PackagingCategory,
  { hex: string; bgSoft: string; text: string; bar: string }
> = {
  Karton: {
    hex: '#D97706',
    bgSoft: 'bg-amber-50',
    text: 'text-amber-700',
    bar: 'bg-amber-500',
  },
  Plastik: {
    hex: '#0891B2',
    bgSoft: 'bg-cyan-50',
    text: 'text-cyan-700',
    bar: 'bg-cyan-500',
  },
  Label: {
    hex: '#E11D48',
    bgSoft: 'bg-rose-50',
    text: 'text-rose-700',
    bar: 'bg-rose-500',
  },
  Umum: {
    hex: '#4F46E5',
    bgSoft: 'bg-indigo-50',
    text: 'text-indigo-700',
    bar: 'bg-indigo-500',
  },
};

export const MONTH_OPTIONS = [
  { value: 'ALL', label: 'Semua Bulan' },
  { value: '01', label: 'Januari' },
  { value: '02', label: 'Februari' },
  { value: '03', label: 'Maret' },
  { value: '04', label: 'April' },
  { value: '05', label: 'Mei' },
  { value: '06', label: 'Juni' },
  { value: '07', label: 'Juli' },
  { value: '08', label: 'Agustus' },
  { value: '09', label: 'September' },
  { value: '10', label: 'Oktober' },
  { value: '11', label: 'November' },
  { value: '12', label: 'Desember' },
] as const;

export function formatPeriodLabel(selectedMonth: string, selectedYear: string): string {
  const monthLabel =
    MONTH_OPTIONS.find((m) => m.value === selectedMonth)?.label || 'Semua Bulan';
  if (selectedMonth === 'ALL' && selectedYear === 'ALL') return 'Semua Periode';
  if (selectedMonth === 'ALL') return `Tahun ${selectedYear}`;
  if (selectedYear === 'ALL') return `${monthLabel} (Semua Tahun)`;
  return `${monthLabel} ${selectedYear}`;
}

export function matchesPeriod(
  dateInput: string | Timestamp | null | undefined,
  selectedMonth: string,
  selectedYear: string
): boolean {
  if (selectedMonth === 'ALL' && selectedYear === 'ALL') return true;
  if (!dateInput) return false;

  let year = '';
  let month = '';

  const resolvedTs =
    dateInput instanceof Timestamp
      ? dateInput
      : typeof dateInput === 'object'
      ? Timestamp.fromAny(dateInput)
      : null;

  if (resolvedTs) {
    const d = resolvedTs.toDate();
    year = String(d.getFullYear());
    month = String(d.getMonth() + 1).padStart(2, '0');
  } else {
    const trimmed = String(dateInput).trim();
    if (/^\d{4}-\d{2}/.test(trimmed)) {
      year = trimmed.slice(0, 4);
      month = trimmed.slice(5, 7);
    } else if (trimmed) {
      const parsed = new Date(trimmed);
      if (Number.isNaN(parsed.getTime())) return false;
      year = String(parsed.getFullYear());
      month = String(parsed.getMonth() + 1).padStart(2, '0');
    } else {
      return false;
    }
  }

  const matchYear = selectedYear === 'ALL' || year === selectedYear;
  const matchMonth = selectedMonth === 'ALL' || month === selectedMonth;
  return matchYear && matchMonth;
}

