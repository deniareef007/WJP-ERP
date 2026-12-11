import { ModuleKey, UserProfile, UserRole } from '../types/erp';

export const SUPERADMIN_EMAIL = 'deniareef@gmail.com';

export interface ModuleDefinition {
  key: ModuleKey;
  label: string;
  group: 'Utama' | 'Operasional' | 'Keuangan' | 'Master Data' | 'Sistem';
}

export const ALL_MODULE_DEFS: ModuleDefinition[] = [
  { key: 'dashboard', label: 'Dashboard Ringkasan', group: 'Utama' },
  { key: 'mobile_mode', label: 'Mode HP (Operator & Driver)', group: 'Utama' },
  { key: 'po', label: 'Buat Penawaran', group: 'Operasional' },
  { key: 'sales_order', label: 'Sales Order', group: 'Operasional' },
  { key: 'purchasing', label: 'Input Purchasing', group: 'Operasional' },
  { key: 'inventory', label: 'Inventory Gudang', group: 'Operasional' },
  { key: 'production_spk', label: 'Produksi — SPK', group: 'Operasional' },
  { key: 'production_recap', label: 'Produksi — Rekap Produksi', group: 'Operasional' },
  { key: 'delivery', label: 'Delivery Order', group: 'Operasional' },
  { key: 'finance_ar', label: 'Pembayaran Konsumen', group: 'Keuangan' },
  { key: 'finance_cash', label: 'Monitoring AR — Arus Kas & Biaya', group: 'Keuangan' },
  { key: 'master_products', label: 'Master Produk', group: 'Master Data' },
  { key: 'master_customers', label: 'Master Konsumen', group: 'Master Data' },
  { key: 'master_suppliers', label: 'Master Supplier', group: 'Master Data' },
  { key: 'master_employees', label: 'Master Karyawan', group: 'Master Data' },
  { key: 'user_management', label: 'User Management (Superadmin)', group: 'Sistem' },
];

export const ALL_MODULE_KEYS: ModuleKey[] = ALL_MODULE_DEFS.map((m) => m.key);

export const NON_SUPERADMIN_MODULE_KEYS: ModuleKey[] = ALL_MODULE_DEFS.filter(
  (m) => m.key !== 'user_management'
).map((m) => m.key);

export interface RolePreset {
  role: UserRole;
  label: string;
  description: string;
  badgeClass: string;
  defaultModules: ModuleKey[];
  defaultCanApprove: boolean;
  defaultCanDelete: boolean;
}

export const ROLE_PRESETS: Record<UserRole, RolePreset> = {
  superadmin: {
    role: 'superadmin',
    label: 'Superadmin',
    description: 'Akses penuh seluruh modul, User Management, Approval Owner, dan Hapus Data.',
    badgeClass: 'bg-purple-50 text-purple-800 border-purple-300',
    defaultModules: ALL_MODULE_KEYS,
    defaultCanApprove: true,
    defaultCanDelete: true,
  },
  admin: {
    role: 'admin',
    label: 'Owner / Admin',
    description: 'Akses penuh operasional & master data serta wewenang approval.',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    defaultModules: NON_SUPERADMIN_MODULE_KEYS,
    defaultCanApprove: true,
    defaultCanDelete: true,
  },
  sales: {
    role: 'sales',
    label: 'Sales & CS',
    description: 'Penawaran, Sales Order, Repeat Order, dan Master Konsumen.',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
    defaultModules: [
      'dashboard',
      'po',
      'sales_order',
      'master_customers',
      'master_products',
    ],
    defaultCanApprove: false,
    defaultCanDelete: false,
  },
  designer: {
    role: 'designer',
    label: 'Designer',
    description: 'Upload mockup, spesifikasi desain, ACC Mockup Final di Penawaran, dan pantau SPK.',
    badgeClass: 'bg-violet-50 text-violet-800 border-violet-200',
    defaultModules: [
      'dashboard',
      'po',
      'sales_order',
      'production_spk',
    ],
    defaultCanApprove: false,
    defaultCanDelete: false,
  },
  purchasing: {
    role: 'purchasing',
    label: 'Purchasing',
    description: 'Input Purchasing bahan baku, Makloon subkon, Inventory, dan Master Supplier.',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    defaultModules: [
      'dashboard',
      'purchasing',
      'inventory',
      'master_products',
      'master_suppliers',
    ],
    defaultCanApprove: false,
    defaultCanDelete: false,
  },
  produksi: {
    role: 'produksi',
    label: 'Produksi & Afduk',
    description: 'Kontrol film/afduk, SPK Produksi, Mode HP Operator, dan cek stok bahan.',
    badgeClass: 'bg-cyan-50 text-cyan-800 border-cyan-200',
    defaultModules: [
      'dashboard',
      'po',
      'sales_order',
      'production_spk',
      'production_recap',
      'mobile_mode',
      'inventory',
    ],
    defaultCanApprove: false,
    defaultCanDelete: false,
  },
  gudang: {
    role: 'gudang',
    label: 'Gudang & Logistik',
    description: 'Inventory Gudang, Delivery Order, dan Mode HP.',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
    defaultModules: ['dashboard', 'inventory', 'delivery', 'mobile_mode', 'master_products'],
    defaultCanApprove: false,
    defaultCanDelete: false,
  },
  finance: {
    role: 'finance',
    label: 'Finance & AR',
    description: 'Pembayaran Konsumen, Arus Kas & Biaya, verifikasi pembayaran & approval DP.',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    defaultModules: ['dashboard', 'sales_order', 'production_recap', 'finance_ar', 'finance_cash', 'delivery'],
    defaultCanApprove: true,
    defaultCanDelete: false,
  },
  driver: {
    role: 'driver',
    label: 'Driver / Kurir HP',
    description: 'Mode HP Pengiriman / DO, Surat Jalan, dan konfirmasi foto bukti terkirim.',
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
    defaultModules: ['mobile_mode', 'delivery'],
    defaultCanApprove: false,
    defaultCanDelete: false,
  },
  staff: {
    role: 'staff',
    label: 'Staf Operasional',
    description: 'Akses standar operasional harian tanpa wewenang hapus atau approval owner.',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    defaultModules: [
      'dashboard',
      'po',
      'sales_order',
      'inventory',
      'delivery',
      'mobile_mode',
    ],
    defaultCanApprove: false,
    defaultCanDelete: false,
  },
};

export const ROLE_ORDER: UserRole[] = [
  'superadmin',
  'admin',
  'sales',
  'designer',
  'purchasing',
  'produksi',
  'gudang',
  'finance',
  'driver',
  'staff',
];

export function isBootstrappedSuperAdminEmail(email?: string | null): boolean {
  const e = (email || '').trim().toLowerCase();
  return (
    e === SUPERADMIN_EMAIL ||
    e === 'topan@winata.com' ||
    e === 'topan@winatajaya.com' ||
    e.includes('topan')
  );
}

export function isSuperAdminUser(
  profile?: UserProfile | null,
  email?: string | null
): boolean {
  if (isBootstrappedSuperAdminEmail(email || profile?.email)) return true;
  return profile?.role === 'superadmin' && profile?.status !== 'suspended';
}

export function resolveEffectiveModules(
  profile?: UserProfile | null,
  email?: string | null
): ModuleKey[] {
  if (isSuperAdminUser(profile, email)) {
    return ALL_MODULE_KEYS;
  }
  if (!profile || profile.status === 'suspended') {
    return [];
  }
  const validSet = new Set<ModuleKey>(NON_SUPERADMIN_MODULE_KEYS);
  if (Array.isArray(profile.allowedModules)) {
    const filtered = profile.allowedModules.filter((m): m is ModuleKey =>
      validSet.has(m as ModuleKey)
    );
    return Array.from(new Set(filtered));
  }
  const preset = ROLE_PRESETS[profile.role] || ROLE_PRESETS.staff;
  return preset.defaultModules;
}

export function canUserAccessModule(
  profile: UserProfile | null | undefined,
  email: string | null | undefined,
  mod: ModuleKey
): boolean {
  const allowed = resolveEffectiveModules(profile, email);
  return allowed.includes(mod);
}
