import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Clock,
  Database,
  Edit3,
  FileSpreadsheet,
  MapPin,
  Plus,
  Save,
  Search,
  ShieldCheck,
  Split,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import {
  BrandOutlet,
  EmployeeDepartment,
  EmployeeStatus,
  ItemType,
  MasterEmployee,
  MasterItem,
  MasterItemEditRequest,
  MasterItemSnapshot,
  MasterPartner,
  PackagingCategory,
  PartnerType,
  PaymentTerms,
  UnitType,
} from '../types/erp';
import { splitBrandsAndAddresses } from '../utils/excelImport';
import { formatDateTimeID, formatIDR } from '../utils/formatters';
import { ExcelMassUploadModal } from './ExcelMassUploadModal';

interface MasterDataViewProps {
  mode: 'products' | 'customers' | 'suppliers' | 'employees';
  createSignal: number;
}

function inferPackagingCategory(kategori: string, jenisProduk: string, name: string): PackagingCategory {
  const joined = `${kategori} ${jenisProduk} ${name}`.toUpperCase();
  if (/KARTON|BOX|DUS|KRAFT|FLUTE|CORRUGATED/.test(joined)) return 'Karton';
  if (/LABEL|STIKER|STICKER|BARCODE|THERMAL|BOPP/.test(joined)) return 'Label';
  if (/PLASTIK|KRESEK|POUCH|ZIPPER|PE |PP |OPP|HD |SHRINK|DATAR|CUP/.test(joined)) return 'Plastik';
  return 'Umum';
}

function getMasterItemDiffs(
  prev: MasterItemSnapshot,
  next: MasterItemSnapshot
): Array<{ label: string; before: string; after: string }> {
  const diffs: Array<{ label: string; before: string; after: string }> = [];
  if (prev.sku !== next.sku) diffs.push({ label: 'Kode Barang', before: prev.sku, after: next.sku });
  if (prev.kategori !== next.kategori)
    diffs.push({ label: 'Kategori', before: prev.kategori || '-', after: next.kategori || '-' });
  if (prev.jenisProduk !== next.jenisProduk)
    diffs.push({
      label: 'Jenis Produk',
      before: prev.jenisProduk || '-',
      after: next.jenisProduk || '-',
    });
  if (prev.name !== next.name) diffs.push({ label: 'Nama Barang', before: prev.name, after: next.name });
  if (prev.ukuran !== next.ukuran)
    diffs.push({ label: 'Ukuran', before: prev.ukuran || '-', after: next.ukuran || '-' });
  if (prev.unit !== next.unit) diffs.push({ label: 'Satuan', before: prev.unit, after: next.unit });
  if (prev.unitCost !== next.unitCost)
    diffs.push({
      label: 'Harga Beli Sistem',
      before: formatIDR(prev.unitCost),
      after: formatIDR(next.unitCost),
    });
  if (prev.sellingPrice !== next.sellingPrice)
    diffs.push({
      label: 'Harga Jual',
      before: formatIDR(prev.sellingPrice),
      after: formatIDR(next.sellingPrice),
    });
  if (prev.contentPerPack !== next.contentPerPack)
    diffs.push({
      label: 'Isi Kemasan',
      before: `${prev.contentPerPack} Pcs`,
      after: `${next.contentPerPack} Pcs`,
    });
  if (prev.minStock !== next.minStock)
    diffs.push({
      label: 'Stok Minimum',
      before: String(prev.minStock),
      after: String(next.minStock),
    });
  if (prev.specs !== next.specs)
    diffs.push({ label: 'Spesifikasi', before: prev.specs || '-', after: next.specs || '-' });
  return diffs;
}

export function MasterDataView({ mode, createSignal }: MasterDataViewProps) {
  const {
    user,
    isOwner,
    items,
    masterItemEditRequests,
    partners,
    employees,
    purging,
    purgeAllDatabaseData,
    stagedProducts,
    setStagedProducts,
    stagedCustomers,
    setStagedCustomers,
    savingStagedProducts,
    savingStagedCustomers,
    saveProgressProducts,
    saveProgressCustomers,
    saveErrorProducts,
    saveErrorCustomers,
    commitStagedProducts,
    commitStagedCustomers,
    saveMasterItem,
    approveMasterItemEdit,
    rejectMasterItemEdit,
    cancelMasterItemEditRequest,
    deleteMasterItem,
    saveMasterPartner,
    deleteMasterPartner,
    saveMasterEmployee,
    deleteMasterEmployee,
    pushToast,
  } = useErp();

  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [categoryDropdownOpen, setCategoryDropdownOpen] = useState(false);
  const [categorySearch, setCategorySearch] = useState('');
  const categoryPickerRef = useRef<HTMLDivElement>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [purgeConfirmOpen, setPurgeConfirmOpen] = useState(false);
  const [approvalTab, setApprovalTab] = useState<'pending' | 'history'>('pending');
  const [reviewNotesByReqId, setReviewNotesByReqId] = useState<Record<string, string>>({});

  // Reset search & filters when switching master tabs
  useEffect(() => {
    setSearchTerm('');
    setCategoryFilter('ALL');
    setCategorySearch('');
    setCategoryDropdownOpen(false);
    setCurrentPage(1);
  }, [mode]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, categoryFilter, stagedProducts.length, stagedCustomers.length]);

  useEffect(() => {
    const handleOutsideClick = (ev: MouseEvent) => {
      if (categoryPickerRef.current && !categoryPickerRef.current.contains(ev.target as Node)) {
        setCategoryDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Product Modal (supports both Cloud saved items & staged Excel rows)
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MasterItem | null>(null);
  const [editingStagedProductIdx, setEditingStagedProductIdx] = useState<number | null>(null);
  const [customCategories, setCustomCategories] = useState<string[]>([]);
  const [customJenisProduk, setCustomJenisProduk] = useState<string[]>([]);
  const [addingNewKategori, setAddingNewKategori] = useState(false);
  const [addingNewJenis, setAddingNewJenis] = useState(false);
  const [newKategoriDraft, setNewKategoriDraft] = useState('');
  const [newJenisDraft, setNewJenisDraft] = useState('');
  const [itemEditReason, setItemEditReason] = useState('');
  const [itemForm, setItemForm] = useState({
    sku: '',
    kategori: '',
    jenisProduk: '',
    name: '',
    ukuran: '',
    itemType: 'finished_good' as ItemType,
    packagingCategory: 'Plastik' as PackagingCategory,
    unit: 'Pcs' as UnitType,
    currentStock: 0,
    minStock: 0,
    unitCost: 0,
    sellingPrice: 0,
    contentPerPack: 1,
    specs: '',
  });

  // Partner Modal (Konsumen / Supplier + staged Excel rows)
  const [partnerModalOpen, setPartnerModalOpen] = useState(false);
  const [editingPartner, setEditingPartner] = useState<MasterPartner | null>(null);
  const [editingStagedCustomerIdx, setEditingStagedCustomerIdx] = useState<number | null>(null);
  const [quickBrandInput, setQuickBrandInput] = useState('');
  const [quickAddressInput, setQuickAddressInput] = useState('');
  const [partnerForm, setPartnerForm] = useState({
    code: '',
    databaseHp: '',
    name: '',
    partnerType: 'customer' as PartnerType,
    brandOutlets: [{ brandName: '', address: '' }] as BrandOutlet[],
    phone: '',
    secondPhone: '',
    city: '',
    paymentTerms: 'Tunai' as PaymentTerms,
  });

  // Employee Modal
  const [empModalOpen, setEmpModalOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState<MasterEmployee | null>(null);
  const [empForm, setEmpForm] = useState({
    code: '',
    name: '',
    roleTitle: '',
    department: 'Sales & CS' as EmployeeDepartment,
    phone: '',
    status: 'active' as EmployeeStatus,
  });

  const openNewRecord = () => {
    if (mode === 'products') {
      setEditingItem(null);
      setEditingStagedProductIdx(null);
      setAddingNewKategori(false);
      setAddingNewJenis(false);
      setNewKategoriDraft('');
      setNewJenisDraft('');
      setItemEditReason('');
      setItemForm({
        sku: '',
        kategori: '',
        jenisProduk: '',
        name: '',
        ukuran: '',
        itemType: 'finished_good',
        packagingCategory: 'Plastik',
        unit: 'Pcs',
        currentStock: 0,
        minStock: 0,
        unitCost: 0,
        sellingPrice: 0,
        contentPerPack: 1,
        specs: '',
      });
      setItemModalOpen(true);
    } else if (mode === 'customers') {
      const custCount = partners.filter((p) => p.partnerType === 'customer').length + stagedCustomers.length;
      setEditingPartner(null);
      setEditingStagedCustomerIdx(null);
      setQuickBrandInput('');
      setQuickAddressInput('');
      setPartnerForm({
        code: `CUST-${String(custCount + 1).padStart(4, '0')}`,
        databaseHp: '',
        name: '',
        partnerType: 'customer',
        brandOutlets: [{ brandName: '', address: '' }],
        phone: '',
        secondPhone: '',
        city: '',
        paymentTerms: 'Tunai',
      });
      setPartnerModalOpen(true);
    } else if (mode === 'suppliers') {
      const suppCount = partners.filter((p) => p.partnerType === 'supplier').length;
      setEditingPartner(null);
      setEditingStagedCustomerIdx(null);
      setQuickBrandInput('');
      setQuickAddressInput('');
      setPartnerForm({
        code: `SUPP-${String(suppCount + 1).padStart(4, '0')}`,
        databaseHp: '',
        name: '',
        partnerType: 'supplier',
        brandOutlets: [],
        phone: '',
        secondPhone: '',
        city: '',
        paymentTerms: 'NET 30',
      });
      setPartnerModalOpen(true);
    } else {
      setEditingEmp(null);
      setEmpForm({
        code: `EMP-${String(employees.length + 1).padStart(3, '0')}`,
        name: '',
        roleTitle: '',
        department: 'Sales & CS',
        phone: '',
        status: 'active',
      });
      setEmpModalOpen(true);
    }
  };

  useEffect(() => {
    if (createSignal > 0) openNewRecord();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createSignal]);

  const { availableCategories, categoryCounts } = useMemo(() => {
    const counts: Record<string, number> = {};
    items.forEach((item) => {
      const kat = (item.kategori || '').trim().toUpperCase();
      if (kat) counts[kat] = (counts[kat] || 0) + 1;
    });
    stagedProducts.forEach((item) => {
      const kat = (item.kategori || '').trim().toUpperCase();
      if (kat) counts[kat] = (counts[kat] || 0) + 1;
    });
    return {
      availableCategories: Object.keys(counts).sort(),
      categoryCounts: counts,
    };
  }, [items, stagedProducts]);

  const filteredCategoryOptions = useMemo(() => {
    const q = categorySearch.trim().toLowerCase();
    if (!q) return availableCategories;
    return availableCategories.filter((kat) => kat.toLowerCase().includes(q));
  }, [availableCategories, categorySearch]);

  const modalCategoryOptions = useMemo(() => {
    const set = new Set<string>(availableCategories);
    customCategories.forEach((c) => {
      const clean = c.trim().toUpperCase();
      if (clean) set.add(clean);
    });
    const current = itemForm.kategori.trim().toUpperCase();
    if (current) set.add(current);
    return Array.from(set).sort();
  }, [availableCategories, customCategories, itemForm.kategori]);

  const modalJenisOptions = useMemo(() => {
    const selectedKat = itemForm.kategori.trim().toUpperCase();
    const bySelectedKat = new Set<string>();
    const allJenis = new Set<string>();
    [...items, ...stagedProducts].forEach((it) => {
      const jenis = (it.jenisProduk || '').trim().toUpperCase();
      if (!jenis || jenis === '-') return;
      allJenis.add(jenis);
      if (selectedKat && (it.kategori || '').trim().toUpperCase() === selectedKat) {
        bySelectedKat.add(jenis);
      }
    });
    const base = selectedKat && bySelectedKat.size > 0 ? bySelectedKat : allJenis;
    const merged = new Set<string>(base);
    customJenisProduk.forEach((j) => {
      const clean = j.trim().toUpperCase();
      if (clean) merged.add(clean);
    });
    const current = itemForm.jenisProduk.trim().toUpperCase();
    if (current && current !== '-') merged.add(current);
    return Array.from(merged).sort();
  }, [items, stagedProducts, customJenisProduk, itemForm.kategori, itemForm.jenisProduk]);

  const filteredStagedProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return stagedProducts
      .map((item, idx) => ({ item, stagedIdx: idx }))
      .filter(({ item }) => {
        const itemKat = (item.kategori || '').trim().toUpperCase();
        const matchesCat = categoryFilter === 'ALL' || itemKat === categoryFilter;
        const matchesQ =
          !q ||
          item.sku.toLowerCase().includes(q) ||
          item.kategori.toLowerCase().includes(q) ||
          item.jenisProduk.toLowerCase().includes(q) ||
          item.name.toLowerCase().includes(q) ||
          item.ukuran.toLowerCase().includes(q) ||
          item.specs.toLowerCase().includes(q);
        return matchesCat && matchesQ;
      });
  }, [stagedProducts, searchTerm, categoryFilter]);

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return items.filter((item) => {
      const itemKat = (item.kategori || '').trim().toUpperCase();
      const matchesCat = categoryFilter === 'ALL' || itemKat === categoryFilter;
      const matchesQ =
        !q ||
        item.sku.toLowerCase().includes(q) ||
        item.kategori.toLowerCase().includes(q) ||
        item.jenisProduk.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.ukuran.toLowerCase().includes(q) ||
        item.specs.toLowerCase().includes(q);
      return matchesCat && matchesQ;
    });
  }, [items, searchTerm, categoryFilter]);

  const pendingProductEditRequests = useMemo(
    () => masterItemEditRequests.filter((r) => r.status === 'pending'),
    [masterItemEditRequests]
  );

  const historyProductEditRequests = useMemo(
    () => masterItemEditRequests.filter((r) => r.status !== 'pending'),
    [masterItemEditRequests]
  );

  const pendingEditByItemId = useMemo(() => {
    const map: Record<string, MasterItemEditRequest[]> = {};
    for (const req of pendingProductEditRequests) {
      if (!map[req.itemId]) map[req.itemId] = [];
      map[req.itemId].push(req);
    }
    return map;
  }, [pendingProductEditRequests]);

  const filteredStagedCustomers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return stagedCustomers
      .map((partner, idx) => ({ partner, stagedIdx: idx }))
      .filter(({ partner }) => {
        if (!q) return true;
        const brandMatch = (partner.brandOutlets || []).some(
          (b) =>
            b.brandName.toLowerCase().includes(q) || b.address.toLowerCase().includes(q)
        );
        return (
          partner.code.toLowerCase().includes(q) ||
          partner.databaseHp.toLowerCase().includes(q) ||
          partner.name.toLowerCase().includes(q) ||
          partner.phone.toLowerCase().includes(q) ||
          partner.secondPhone.toLowerCase().includes(q) ||
          partner.city.toLowerCase().includes(q) ||
          brandMatch
        );
      });
  }, [stagedCustomers, searchTerm]);

  const filteredPartners = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const targetType: PartnerType = mode === 'customers' ? 'customer' : 'supplier';
    return partners
      .filter((p) => p.partnerType === targetType)
      .filter((p) => {
        if (!q) return true;
        const brandMatch = (p.brandOutlets || []).some(
          (b) =>
            b.brandName.toLowerCase().includes(q) || b.address.toLowerCase().includes(q)
        );
        return (
          p.code.toLowerCase().includes(q) ||
          p.databaseHp.toLowerCase().includes(q) ||
          p.name.toLowerCase().includes(q) ||
          p.phone.toLowerCase().includes(q) ||
          p.secondPhone.toLowerCase().includes(q) ||
          p.city.toLowerCase().includes(q) ||
          brandMatch
        );
      });
  }, [partners, mode, searchTerm]);

  const filteredEmployees = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return employees.filter(
      (e) =>
        !q ||
        e.code.toLowerCase().includes(q) ||
        e.name.toLowerCase().includes(q) ||
        e.roleTitle.toLowerCase().includes(q) ||
        e.department.toLowerCase().includes(q)
    );
  }, [employees, searchTerm]);

  const addButtonLabel =
    mode === 'products'
      ? '+ Tambah Produk'
      : mode === 'customers'
      ? '+ Tambah Konsumen'
      : mode === 'suppliers'
      ? '+ Tambah Supplier'
      : '+ Tambah Karyawan';

  const stagedCount =
    mode === 'products'
      ? stagedProducts.length
      : mode === 'customers'
      ? stagedCustomers.length
      : 0;
  const isSavingStaged =
    mode === 'products' ? savingStagedProducts : savingStagedCustomers;
  const saveProgress =
    mode === 'products' ? saveProgressProducts : saveProgressCustomers;
  const saveError =
    mode === 'products' ? saveErrorProducts : saveErrorCustomers;

  const handleSaveToDatabase = () => {
    if (stagedCount === 0) {
      pushToast({
        title: 'Belum Ada Data Draft Excel',
        description: 'Silakan pilih file Excel melalui Mass Upload Excel terlebih dahulu.',
        variant: 'info',
      });
      setUploadModalOpen(true);
      return;
    }
    if (mode === 'products') {
      void commitStagedProducts();
    } else if (mode === 'customers') {
      void commitStagedCustomers();
    }
  };

  const handleDiscardStaged = () => {
    if (mode === 'products') setStagedProducts([]);
    else if (mode === 'customers') setStagedCustomers([]);
  };

  return (
    <div className="space-y-4">
      {/* Top Action Bar (Auto-Sync + Mass Upload, Simpan ke Database, Tambah, Kosongkan Database) */}
      <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3 flex flex-col xl:flex-row xl:items-center justify-between gap-3 text-xs text-slate-600">
        <div className="flex items-center gap-2.5 min-w-0">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>
            <strong className="text-slate-900">Auto-Sync Aktif:</strong> Setelah upload Excel, periksa baris pada tabel di bawah lalu klik <strong className="text-blue-700">Simpan ke Database</strong> agar tersinkron ke seluruh menu.
          </span>
        </div>
        {(mode === 'products' || mode === 'customers') && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setUploadModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Mass Upload Excel
            </button>

            <button
              type="button"
              disabled={isSavingStaged}
              onClick={handleSaveToDatabase}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                stagedCount > 0
                  ? 'bg-blue-600 text-white hover:bg-blue-700 shadow-sm'
                  : 'bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100'
              } disabled:opacity-60`}
            >
              <Save className="w-3.5 h-3.5" />
              {isSavingStaged
                ? 'Menyimpan...'
                : stagedCount > 0
                ? `Simpan ke Database (${stagedCount})`
                : 'Simpan ke Database'}
            </button>

            <button
              type="button"
              onClick={openNewRecord}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-950 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {addButtonLabel.replace(/^\+\s*/, '')}
            </button>

            <button
              type="button"
              onClick={() => setPurgeConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100 cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Kosongkan Database
            </button>
          </div>
        )}
      </div>

      {/* Filter & Search Toolbar (Field Search + Pilihan Semua Kategori dengan Search) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={
              mode === 'products'
                ? 'Cari Kode Barang, kategori, jenis produk, nama barang, atau ukuran...'
                : mode === 'customers'
                ? 'Cari ID Pelanggan, Database HP, Nama PIC, Brand, Alamat, atau Telepon...'
                : mode === 'employees'
                ? 'Cari NIK, nama karyawan, jabatan, atau departemen...'
                : 'Cari kode, nama supplier, atau alamat...'
            }
            className="w-full pl-10 pr-9 py-2 bg-white border border-slate-200 rounded-full text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              title="Hapus pencarian"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {mode === 'products' && (
            <div ref={categoryPickerRef} className="relative">
              <button
                type="button"
                onClick={() => setCategoryDropdownOpen((prev) => !prev)}
                className="inline-flex items-center justify-between gap-2 min-w-[200px] px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 hover:border-slate-300 cursor-pointer"
              >
                <span className="truncate">
                  {categoryFilter === 'ALL'
                    ? `Semua Kategori (${items.length + stagedProducts.length})`
                    : `${categoryFilter} (${categoryCounts[categoryFilter] || 0})`}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                    categoryDropdownOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {categoryDropdownOpen && (
                <div className="absolute right-0 mt-1.5 w-64 sm:w-72 bg-white border border-slate-200 rounded-xl shadow-lg z-30 overflow-hidden">
                  <div className="p-2 border-b border-slate-100 bg-slate-50/80">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        autoFocus
                        value={categorySearch}
                        onChange={(e) => setCategorySearch(e.target.value)}
                        placeholder="Cari kategori..."
                        className="w-full pl-8 pr-7 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      {categorySearch && (
                        <button
                          type="button"
                          onClick={() => setCategorySearch('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="max-h-60 overflow-y-auto py-1 text-xs">
                    {(!categorySearch.trim() ||
                      'semua kategori'.includes(categorySearch.trim().toLowerCase())) && (
                      <button
                        type="button"
                        onClick={() => {
                          setCategoryFilter('ALL');
                          setCategoryDropdownOpen(false);
                          setCategorySearch('');
                        }}
                        className={`w-full text-left px-3 py-2 flex items-center justify-between hover:bg-blue-50 cursor-pointer ${
                          categoryFilter === 'ALL'
                            ? 'bg-blue-50 font-bold text-blue-700'
                            : 'text-slate-700 font-medium'
                        }`}
                      >
                        <span>Semua Kategori</span>
                        <span className="font-mono text-[11px] text-slate-400">
                          {items.length + stagedProducts.length}
                        </span>
                      </button>
                    )}

                    {filteredCategoryOptions.length === 0 ? (
                      <div className="px-3 py-3 text-center text-[11px] text-slate-400">
                        Kategori tidak ditemukan.
                      </div>
                    ) : (
                      filteredCategoryOptions.map((kat) => (
                        <button
                          key={kat}
                          type="button"
                          onClick={() => {
                            setCategoryFilter(kat);
                            setCategoryDropdownOpen(false);
                            setCategorySearch('');
                          }}
                          className={`w-full text-left px-3 py-2 flex items-center justify-between hover:bg-blue-50 cursor-pointer ${
                            categoryFilter === kat
                              ? 'bg-blue-50 font-bold text-blue-700'
                              : 'text-slate-700'
                          }`}
                        >
                          <span className="truncate">{kat}</span>
                          <span className="font-mono text-[11px] text-slate-400 shrink-0 ml-2">
                            {categoryCounts[kat] || 0}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {mode !== 'products' && mode !== 'customers' && (
            <button
              type="button"
              onClick={openNewRecord}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-950 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {addButtonLabel.replace(/^\+\s*/, '')}
            </button>
          )}
        </div>
      </div>

      {/* Staged Upload Action Bar & Progress (Visible after Mass Upload Excel) */}
      {(mode === 'products' || mode === 'customers') && (stagedCount > 0 || saveError) && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-amber-950">
              <Database className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">
                  {stagedCount} data hasil upload Excel siap disimpan ke database Firestore
                </div>
                <div className="text-amber-800 mt-0.5">
                  Anda dapat meninjau, mengedit, atau menghapus baris berstatus{' '}
                  <span className="font-semibold">Draft Upload</span> di tabel sebelum menekan tombol simpan.
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={isSavingStaged}
                onClick={handleDiscardStaged}
                className="px-3.5 py-2 rounded-xl border border-amber-300 bg-white text-amber-900 text-xs font-semibold hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
              >
                Kosongkan Draft
              </button>
              <button
                type="button"
                disabled={stagedCount === 0 || isSavingStaged}
                onClick={handleSaveToDatabase}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {isSavingStaged ? 'Menyimpan ke Database...' : `Simpan ${stagedCount} Data ke Database`}
              </button>
            </div>
          </div>

          {saveProgress && (
            <div className="flex items-center gap-3 text-xs">
              <div className="flex-1 h-2 bg-amber-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all duration-200"
                  style={{
                    width: `${Math.round(
                      (saveProgress.done / Math.max(1, saveProgress.total)) * 100
                    )}%`,
                  }}
                />
              </div>
              <span className="font-mono font-bold text-blue-800 shrink-0">
                {saveProgress.done} / {saveProgress.total}
              </span>
            </div>
          )}

          {saveError && (
            <div className="bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5 flex items-center gap-2 text-xs text-rose-800">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{saveError}</span>
            </div>
          )}
        </div>
      )}

      {/* Approval Owner Panel for Edit Master Produk */}
      {mode === 'products' && masterItemEditRequests.length > 0 && (
        <div className="bg-white border border-amber-200 rounded-2xl overflow-hidden shadow-xs">
          <div className="bg-amber-50/90 border-b border-amber-200 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 mt-0.5">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-bold text-slate-900 flex items-center gap-2 flex-wrap">
                  <span>Approval Owner — Perubahan Master Produk</span>
                  {pendingProductEditRequests.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500 text-white font-mono text-[10px] font-bold">
                      {pendingProductEditRequests.length} Menunggu ACC Owner
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Setiap aksi edit Master Produk wajib disetujui Owner sebelum data dan harga di
                  seluruh modul berubah.
                </p>
              </div>
            </div>

            <div className="inline-flex items-center gap-1 bg-white border border-amber-200 rounded-xl p-1 shrink-0 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setApprovalTab('pending')}
                className={`px-3 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                  approvalTab === 'pending'
                    ? 'bg-amber-500 text-white'
                    : 'text-slate-600 hover:bg-amber-50'
                }`}
              >
                Menunggu ({pendingProductEditRequests.length})
              </button>
              <button
                type="button"
                onClick={() => setApprovalTab('history')}
                className={`px-3 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                  approvalTab === 'history'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Riwayat ({historyProductEditRequests.length})
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
            {(approvalTab === 'pending'
              ? pendingProductEditRequests
              : historyProductEditRequests
            ).length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-slate-500">
                {approvalTab === 'pending'
                  ? 'Tidak ada pengajuan edit Master Produk yang menunggu Approval Owner.'
                  : 'Belum ada riwayat keputusan Approval Owner.'}
              </div>
            ) : (
              (approvalTab === 'pending'
                ? pendingProductEditRequests
                : historyProductEditRequests
              ).map((req) => {
                const diffs = getMasterItemDiffs(req.previousData, req.proposedData);
                const createdStr = formatDateTimeID(req.createdAt);
                const reviewedStr = req.reviewedAt ? formatDateTimeID(req.reviewedAt) : '';
                const noteVal = reviewNotesByReqId[req.id] || '';
                const canCancel = isOwner || req.requestedByUid === user?.uid;

                return (
                  <div key={req.id} className="p-4 space-y-2.5 text-xs bg-white">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded">
                            {req.previousData.sku}
                          </span>
                          <span className="font-bold text-slate-900">
                            {req.previousData.name}
                          </span>
                          {req.status === 'pending' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                              <Clock className="w-3 h-3" />
                              Menunggu Approval Owner
                            </span>
                          ) : req.status === 'approved' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                              <CheckCircle2 className="w-3 h-3" />
                              Disetujui Owner
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-bold">
                              <XCircle className="w-3 h-3" />
                              Ditolak Owner
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Diajukan oleh <strong className="text-slate-700">{req.requestedByName}</strong> ({req.requestedByEmail}) · {createdStr}
                        </div>
                        {req.reason && (
                          <div className="text-[11px] text-slate-700">
                            Alasan: <span className="font-medium">{req.reason}</span>
                          </div>
                        )}
                      </div>

                      {req.status === 'pending' ? (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {isOwner ? (
                            <>
                              <input
                                type="text"
                                value={noteVal}
                                onChange={(e) =>
                                  setReviewNotesByReqId((prev) => ({
                                    ...prev,
                                    [req.id]: e.target.value,
                                  }))
                                }
                                placeholder="Catatan Owner (opsional)"
                                maxLength={240}
                                className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-[11px] w-44"
                              />
                              <button
                                type="button"
                                onClick={() => void approveMasterItemEdit(req.id, noteVal)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Setujui (ACC Owner)
                              </button>
                              <button
                                type="button"
                                onClick={() => void rejectMasterItemEdit(req.id, noteVal)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-300 bg-rose-50 text-rose-700 font-semibold hover:bg-rose-100 cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                Tolak
                              </button>
                            </>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-600 text-[11px] font-semibold">
                              <Clock className="w-3.5 h-3.5 text-amber-600" />
                              Hanya Owner yang dapat ACC
                            </span>
                          )}
                          {canCancel && (
                            <button
                              type="button"
                              onClick={() => void cancelMasterItemEditRequest(req.id)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 text-[11px] font-semibold cursor-pointer"
                            >
                              Batalkan
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-500 text-left lg:text-right shrink-0">
                          <div>
                            Oleh: <strong className="text-slate-700">{req.reviewedByName || 'Owner'}</strong>
                            {reviewedStr ? ` · ${reviewedStr}` : ''}
                          </div>
                          {req.reviewNote && (
                            <div className="text-slate-600">Catatan: {req.reviewNote}</div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {diffs.map((d) => (
                        <div
                          key={d.label}
                          className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-[11px]"
                        >
                          <div className="font-semibold text-slate-500">{d.label}</div>
                          <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                            <span className="line-through text-rose-600 font-mono">{d.before}</span>
                            <span className="text-slate-400">→</span>
                            <span className="font-bold text-emerald-700 font-mono">{d.after}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Table 1: Master Produk (Sesuai format Excel Master Barang) */}
      {mode === 'products' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#123b5d] text-white">
                <tr>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Kode Barang</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">KATEGORI</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">JENIS PRODUK</th>
                  <th className="px-4 py-3 font-semibold">Nama Barang</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Ukuran</th>
                  <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Harga Beli Sistem
                  </th>
                  <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70">
                {filteredStagedProducts.length === 0 && filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-12 text-center text-slate-500">
                      <div className="font-medium text-slate-700 mb-1">
                        Belum ada data Master Produk.
                      </div>
                      <div>
                        Klik <strong className="text-emerald-700">Mass Upload Excel</strong> untuk mengimpor daftar barang lalu klik <strong className="text-blue-700">Simpan ke Database</strong>.
                      </div>
                    </td>
                  </tr>
                ) : (
                  <>
                    {filteredStagedProducts.slice(0, currentPage === 1 ? 100 : 0).map(({ item, stagedIdx }) => (
                      <tr
                        key={`staged-${item.sku}-${stagedIdx}`}
                        className="bg-amber-50/60 hover:bg-amber-50"
                      >
                        <td className="px-4 py-2.5 font-mono font-semibold text-slate-800 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span>{item.sku}</span>
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-[10px] font-sans font-bold text-amber-800">
                              Draft Upload
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 font-medium text-slate-700 whitespace-nowrap">
                          {item.kategori || '-'}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700 whitespace-nowrap">
                          {item.jenisProduk || '-'}
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-slate-900">
                          {item.name}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                          {item.ukuran || '-'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                          {formatIDR(item.unitCost)}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingItem(null);
                              setEditingStagedProductIdx(stagedIdx);
                              setAddingNewKategori(false);
                              setAddingNewJenis(false);
                              setNewKategoriDraft('');
                              setNewJenisDraft('');
                              setItemForm({
                                sku: item.sku,
                                kategori: item.kategori || 'UMUM',
                                jenisProduk: item.jenisProduk || '-',
                                name: item.name,
                                ukuran: item.ukuran || '-',
                                itemType: item.itemType,
                                packagingCategory: item.packagingCategory,
                                unit: item.unit,
                                currentStock: item.currentStock,
                                minStock: item.minStock,
                                unitCost: item.unitCost,
                                sellingPrice: item.sellingPrice,
                                contentPerPack: item.contentPerPack ?? 1,
                                specs: item.specs,
                              });
                              setItemModalOpen(true);
                            }}
                            className="p-1.5 rounded-lg text-slate-600 hover:bg-blue-50 hover:text-blue-600 cursor-pointer"
                            title="Edit Draft"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setStagedProducts((prev) => prev.filter((_, i) => i !== stagedIdx))
                            }
                            className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                            title="Hapus Baris Draft"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}

                    {filteredStagedProducts.length > 100 && currentPage === 1 && (
                      <tr className="bg-amber-50/40">
                        <td colSpan={7} className="px-4 py-2 text-center text-[11px] font-medium text-amber-800">
                          Menampilkan 100 dari {filteredStagedProducts.length} baris Draft Upload (seluruh {filteredStagedProducts.length} baris akan ikut tersimpan saat klik Simpan ke Database).
                        </td>
                      </tr>
                    )}

                    {filteredItems
                      .slice((currentPage - 1) * 100, currentPage * 100)
                      .map((item, idx) => (
                      <tr
                        key={item.id}
                        className={
                          idx % 2 === 1 ? 'bg-sky-50/45 hover:bg-sky-50' : 'bg-white hover:bg-slate-50'
                        }
                      >
                        <td className="px-4 py-2.5 font-mono font-semibold text-slate-800 whitespace-nowrap">
                          <div className="flex flex-col items-start gap-1">
                            <span>{item.sku}</span>
                            {pendingEditByItemId[item.id]?.length > 0 && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-[10px] font-sans font-bold text-amber-800">
                                <Clock className="w-2.5 h-2.5" />
                                Menunggu Approval Owner
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 font-medium text-slate-700 whitespace-nowrap">
                          {item.kategori || '-'}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700 whitespace-nowrap">
                          {item.jenisProduk || '-'}
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-slate-900">
                          {item.name}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                          {item.ukuran || '-'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                          {formatIDR(item.unitCost)}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingItem(item);
                              setEditingStagedProductIdx(null);
                              setAddingNewKategori(false);
                              setAddingNewJenis(false);
                              setNewKategoriDraft('');
                              setNewJenisDraft('');
                              setItemEditReason('');
                              setItemForm({
                                sku: item.sku,
                                kategori: item.kategori || 'UMUM',
                                jenisProduk: item.jenisProduk || '-',
                                name: item.name,
                                ukuran: item.ukuran || '-',
                                itemType: item.itemType,
                                packagingCategory: item.packagingCategory,
                                unit: item.unit,
                                currentStock: item.currentStock,
                                minStock: item.minStock,
                                unitCost: item.unitCost,
                                sellingPrice: item.sellingPrice,
                                contentPerPack: item.contentPerPack ?? 1,
                                specs: item.specs,
                              });
                              setItemModalOpen(true);
                            }}
                            className="p-1.5 rounded-lg text-slate-600 hover:bg-blue-50 hover:text-blue-600 cursor-pointer"
                            title="Ajukan Edit Produk (Butuh Approval Owner)"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteMasterItem(item.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                            title="Hapus Produk"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </>
                )}
              </tbody>
            </table>
          </div>
          {filteredItems.length > 100 && (
            <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-600">
              <span>
                Menampilkan {Math.min((currentPage - 1) * 100 + 1, filteredItems.length)}–
                {Math.min(currentPage * 100, filteredItems.length)} dari {filteredItems.length} produk tersimpan
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1 rounded-lg border border-slate-200 bg-white font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Sebelumnya
                </button>
                <span className="font-mono font-semibold">
                  Hal {currentPage} / {Math.ceil(filteredItems.length / 100)}
                </span>
                <button
                  type="button"
                  disabled={currentPage >= Math.ceil(filteredItems.length / 100)}
                  onClick={() =>
                    setCurrentPage((p) => Math.min(Math.ceil(filteredItems.length / 100), p + 1))
                  }
                  className="px-3 py-1 rounded-lg border border-slate-200 bg-white font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Table 2A: Master Konsumen (Multi-Brand & Alamat Terpisah sesuai Excel) */}
      {mode === 'customers' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#123b5d] text-white">
                <tr>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">ID PELANGGAN</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Database HP</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">NAMA PIC</th>
                  <th className="px-4 py-3 font-semibold">NAMA BRAND &amp; ALAMAT TERPISAH</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">NOMOR TELEPON</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">NOMOR KEDUA</th>
                  <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70">
                {filteredStagedCustomers.length === 0 && filteredPartners.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-12 text-center text-slate-500">
                      <div className="font-medium text-slate-700 mb-1">
                        Belum ada data Master Konsumen.
                      </div>
                      <div>
                        Klik <strong className="text-emerald-700">Mass Upload Excel</strong> untuk mengimpor konsumen lalu klik <strong className="text-blue-700">Simpan ke Database</strong>.
                      </div>
                    </td>
                  </tr>
                ) : (
                  <>
                    {filteredStagedCustomers.slice(0, currentPage === 1 ? 100 : 0).map(({ partner, stagedIdx }) => {
                      const outlets = partner.brandOutlets || [];
                      return (
                        <tr
                          key={`staged-cust-${partner.code}-${stagedIdx}`}
                          className="align-top bg-amber-50/60 hover:bg-amber-50"
                        >
                          <td className="px-4 py-3 font-mono font-semibold text-slate-800 whitespace-nowrap">
                            <div className="flex flex-col items-start gap-1">
                              <span>{partner.code}</span>
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-[10px] font-sans font-bold text-amber-800">
                                Draft Upload
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-600 whitespace-nowrap">
                            {partner.databaseHp || '-'}
                          </td>
                          <td className="px-4 py-3 font-semibold text-slate-900 whitespace-nowrap">
                            {partner.name}
                          </td>
                          <td className="px-4 py-2.5 min-w-[280px]">
                            {outlets.length > 0 ? (
                              <div className="space-y-1.5">
                                {outlets.map((outlet, oIdx) => (
                                  <div
                                    key={oIdx}
                                    className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-2 bg-white border border-amber-200/80 rounded-lg px-2.5 py-1.5"
                                  >
                                    <span className="font-bold text-blue-700 shrink-0">
                                      {outlet.brandName || 'Tanpa Nama Brand'}
                                    </span>
                                    <span className="hidden sm:inline text-slate-300">|</span>
                                    <span className="text-slate-600 inline-flex items-start gap-1">
                                      <MapPin className="w-3 h-3 text-slate-400 shrink-0 mt-0.5" />
                                      <span>{outlet.address || '-'}</span>
                                    </span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <span className="text-slate-600">{partner.city || '-'}</span>
                            )}
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-700 whitespace-nowrap">
                            {partner.phone || '-'}
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-500 whitespace-nowrap">
                            {partner.secondPhone || '-'}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPartner(null);
                                setEditingStagedCustomerIdx(stagedIdx);
                                setQuickBrandInput('');
                                setQuickAddressInput('');
                                setPartnerForm({
                                  code: partner.code,
                                  databaseHp: partner.databaseHp || '',
                                  name: partner.name,
                                  partnerType: 'customer',
                                  brandOutlets:
                                    partner.brandOutlets && partner.brandOutlets.length > 0
                                      ? partner.brandOutlets.map((b) => ({ ...b }))
                                      : [{ brandName: '', address: partner.city || '' }],
                                  phone: partner.phone || '',
                                  secondPhone: partner.secondPhone || '',
                                  city: partner.city || '',
                                  paymentTerms: partner.paymentTerms,
                                });
                                setPartnerModalOpen(true);
                              }}
                              className="p-1.5 rounded-lg text-slate-600 hover:bg-blue-50 hover:text-blue-600 cursor-pointer"
                              title="Edit Draft"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setStagedCustomers((prev) => prev.filter((_, i) => i !== stagedIdx))
                              }
                              className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                              title="Hapus Baris Draft"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}

                    {filteredStagedCustomers.length > 100 && currentPage === 1 && (
                      <tr className="bg-amber-50/40">
                        <td colSpan={7} className="px-4 py-2 text-center text-[11px] font-medium text-amber-800">
                          Menampilkan 100 dari {filteredStagedCustomers.length} baris Draft Upload (seluruh {filteredStagedCustomers.length} baris akan ikut tersimpan saat klik Simpan ke Database).
                        </td>
                      </tr>
                    )}

                    {filteredPartners
                      .slice((currentPage - 1) * 100, currentPage * 100)
                      .map((partner, idx) => {
                      const outlets = partner.brandOutlets || [];
                      return (
                        <tr
                          key={partner.id}
                          className={`align-top ${
                            idx % 2 === 1 ? 'bg-sky-50/45 hover:bg-sky-50' : 'bg-white hover:bg-slate-50'
                          }`}
                        >
                          <td className="px-4 py-3 font-mono font-semibold text-slate-800 whitespace-nowrap">
                            {partner.code}
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-600 whitespace-nowrap">
                            {partner.databaseHp || '-'}
                          </td>
                          <td className="px-4 py-3 font-semibold text-slate-900 whitespace-nowrap">
                            {partner.name}
                          </td>
                          <td className="px-4 py-2.5 min-w-[280px]">
                            {outlets.length > 0 ? (
                              <div className="space-y-1.5">
                                {outlets.map((outlet, oIdx) => (
                                  <div
                                    key={oIdx}
                                    className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-2 bg-white/90 border border-slate-200/80 rounded-lg px-2.5 py-1.5"
                                  >
                                    <span className="font-bold text-blue-700 shrink-0">
                                      {outlet.brandName || 'Tanpa Nama Brand'}
                                    </span>
                                    <span className="hidden sm:inline text-slate-300">|</span>
                                    <span className="text-slate-600 inline-flex items-start gap-1">
                                      <MapPin className="w-3 h-3 text-slate-400 shrink-0 mt-0.5" />
                                      <span>{outlet.address || '-'}</span>
                                    </span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <span className="text-slate-600">{partner.city || '-'}</span>
                            )}
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-700 whitespace-nowrap">
                            {partner.phone || '-'}
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-500 whitespace-nowrap">
                            {partner.secondPhone || '-'}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPartner(partner);
                                setEditingStagedCustomerIdx(null);
                                setQuickBrandInput('');
                                setQuickAddressInput('');
                                setPartnerForm({
                                  code: partner.code,
                                  databaseHp: partner.databaseHp || '',
                                  name: partner.name,
                                  partnerType: 'customer',
                                  brandOutlets:
                                    partner.brandOutlets && partner.brandOutlets.length > 0
                                      ? partner.brandOutlets.map((b) => ({ ...b }))
                                      : [{ brandName: '', address: partner.city || '' }],
                                  phone: partner.phone || '',
                                  secondPhone: partner.secondPhone || '',
                                  city: partner.city || '',
                                  paymentTerms: partner.paymentTerms,
                                });
                                setPartnerModalOpen(true);
                              }}
                              className="p-1.5 rounded-lg text-slate-600 hover:bg-blue-50 hover:text-blue-600 cursor-pointer"
                              title="Edit Konsumen"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteMasterPartner(partner.id)}
                              className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                              title="Hapus Konsumen"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </>
                )}
              </tbody>
            </table>
          </div>
          {filteredPartners.length > 100 && (
            <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-600">
              <span>
                Menampilkan {Math.min((currentPage - 1) * 100 + 1, filteredPartners.length)}–
                {Math.min(currentPage * 100, filteredPartners.length)} dari {filteredPartners.length} konsumen tersimpan
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1 rounded-lg border border-slate-200 bg-white font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Sebelumnya
                </button>
                <span className="font-mono font-semibold">
                  Hal {currentPage} / {Math.ceil(filteredPartners.length / 100)}
                </span>
                <button
                  type="button"
                  disabled={currentPage >= Math.ceil(filteredPartners.length / 100)}
                  onClick={() =>
                    setCurrentPage((p) => Math.min(Math.ceil(filteredPartners.length / 100), p + 1))
                  }
                  className="px-3 py-1 rounded-lg border border-slate-200 bg-white font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Table 2B: Master Supplier */}
      {mode === 'suppliers' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Kode</th>
                  <th className="px-4 py-3 font-semibold">Nama Supplier</th>
                  <th className="px-4 py-3 font-semibold">Kota / Alamat</th>
                  <th className="px-4 py-3 font-semibold">Telepon</th>
                  <th className="px-4 py-3 font-semibold">Termin</th>
                  <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPartners.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                      Belum ada data Supplier.
                    </td>
                  </tr>
                ) : (
                  filteredPartners.map((partner) => (
                    <tr key={partner.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-mono font-semibold text-slate-700">
                        {partner.code}
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-900">{partner.name}</td>
                      <td className="px-4 py-3 text-slate-600">{partner.city || '-'}</td>
                      <td className="px-4 py-3 text-slate-600 font-mono">{partner.phone || '-'}</td>
                      <td className="px-4 py-3 font-mono text-slate-700">{partner.paymentTerms}</td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPartner(partner);
                            setEditingStagedCustomerIdx(null);
                            setPartnerForm({
                              code: partner.code,
                              databaseHp: partner.databaseHp || '',
                              name: partner.name,
                              partnerType: 'supplier',
                              brandOutlets: [],
                              phone: partner.phone || '',
                              secondPhone: partner.secondPhone || '',
                              city: partner.city || '',
                              paymentTerms: partner.paymentTerms,
                            });
                            setPartnerModalOpen(true);
                          }}
                          className="p-1.5 rounded-lg text-slate-600 hover:bg-blue-50 hover:text-blue-600 cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteMasterPartner(partner.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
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

      {/* Table 3: Master Karyawan */}
      {mode === 'employees' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Kode / NIK</th>
                  <th className="px-4 py-3 font-semibold">Nama Karyawan</th>
                  <th className="px-4 py-3 font-semibold">Jabatan</th>
                  <th className="px-4 py-3 font-semibold">Departemen</th>
                  <th className="px-4 py-3 font-semibold">Telepon</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEmployees.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                      Belum ada data Karyawan.
                    </td>
                  </tr>
                ) : (
                  filteredEmployees.map((emp) => (
                    <tr key={emp.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-mono font-semibold text-slate-700">
                        {emp.code}
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-900">{emp.name}</td>
                      <td className="px-4 py-3 text-slate-700">{emp.roleTitle}</td>
                      <td className="px-4 py-3 text-slate-600">{emp.department}</td>
                      <td className="px-4 py-3 font-mono text-slate-600">{emp.phone || '-'}</td>
                      <td className="px-4 py-3">
                        <span
                          className={
                            emp.status === 'active'
                              ? 'text-emerald-700 font-semibold'
                              : 'text-slate-400 font-semibold'
                          }
                        >
                          {emp.status === 'active' ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingEmp(emp);
                            setEmpForm({
                              code: emp.code,
                              name: emp.name,
                              roleTitle: emp.roleTitle,
                              department: emp.department,
                              phone: emp.phone,
                              status: emp.status,
                            });
                            setEmpModalOpen(true);
                          }}
                          className="p-1.5 rounded-lg text-slate-600 hover:bg-blue-50 hover:text-blue-600 cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteMasterEmployee(emp.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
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

      {/* Modal: Product */}
      {itemModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">
                {editingStagedProductIdx !== null
                  ? 'Edit Draft Produk (Sebelum Simpan)'
                  : editingItem
                  ? 'Edit Master Produk'
                  : 'Tambah Master Produk'}
              </h3>
              <button
                type="button"
                onClick={() => setItemModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {editingItem && editingStagedProductIdx === null && (
              <div className="mb-4 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-900">
                <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">Memerlukan Approval Owner di Sistem</div>
                  <div className="text-[11px] text-amber-800 mt-0.5">
                    Perubahan yang diajukan tidak langsung mengubah Master Produk sebelum
                    disetujui Owner pada panel Approval Owner.
                  </div>
                </div>
              </div>
            )}
            <form
              className="space-y-4 text-xs"
              onSubmit={async (e) => {
                e.preventDefault();
                const cleanKat = itemForm.kategori.trim().toUpperCase();
                const cleanJenis = itemForm.jenisProduk.trim().toUpperCase();
                if (cleanKat) {
                  setCustomCategories((prev) =>
                    prev.includes(cleanKat) ? prev : [...prev, cleanKat]
                  );
                }
                if (cleanJenis) {
                  setCustomJenisProduk((prev) =>
                    prev.includes(cleanJenis) ? prev : [...prev, cleanJenis]
                  );
                }
                const derivedCategory = inferPackagingCategory(
                  cleanKat,
                  cleanJenis,
                  itemForm.name
                );
                const payload = {
                  ...itemForm,
                  sku: itemForm.sku.trim().toUpperCase(),
                  kategori: cleanKat,
                  jenisProduk: cleanJenis,
                  packagingCategory:
                    editingItem || editingStagedProductIdx !== null
                      ? itemForm.packagingCategory || derivedCategory
                      : derivedCategory,
                  specs:
                    itemForm.specs ||
                    [cleanJenis, itemForm.ukuran ? `Uk. ${itemForm.ukuran}` : '']
                      .filter(Boolean)
                      .join(' · '),
                };
                if (editingStagedProductIdx !== null) {
                  setStagedProducts((prev) =>
                    prev.map((row, i) => (i === editingStagedProductIdx ? payload : row))
                  );
                } else {
                  await saveMasterItem(payload, editingItem?.id, itemEditReason);
                }
                setItemModalOpen(false);
              }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Kode Barang <span className="font-normal text-slate-400">(Isi Manual)</span>
                  </label>
                  <input
                    required
                    value={itemForm.sku}
                    onChange={(e) => setItemForm({ ...itemForm, sku: e.target.value.toUpperCase() })}
                    placeholder="Ketik Kode Barang, mis. KK00142"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono bg-white text-slate-900"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-semibold text-slate-700">KATEGORI</label>
                    {!addingNewKategori ? (
                      <button
                        type="button"
                        onClick={() => {
                          setAddingNewKategori(true);
                          setNewKategoriDraft('');
                        }}
                        className="text-[11px] font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
                      >
                        + Tambah Kategori
                      </button>
                    ) : (
                      modalCategoryOptions.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setAddingNewKategori(false)}
                          className="text-[11px] font-semibold text-slate-500 hover:text-slate-700 cursor-pointer"
                        >
                          Pilih dari Daftar
                        </button>
                      )
                    )}
                  </div>

                  {!addingNewKategori && modalCategoryOptions.length > 0 ? (
                    <select
                      required
                      value={itemForm.kategori}
                      onChange={(e) => {
                        if (e.target.value === '__ADD_NEW__') {
                          setAddingNewKategori(true);
                          setNewKategoriDraft('');
                          return;
                        }
                        const val = e.target.value.toUpperCase();
                        setItemForm({
                          ...itemForm,
                          kategori: val,
                          packagingCategory: inferPackagingCategory(
                            val,
                            itemForm.jenisProduk,
                            itemForm.name
                          ),
                        });
                      }}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-slate-900"
                    >
                      <option value="">-- Pilih Kategori --</option>
                      {modalCategoryOptions.map((kat) => (
                        <option key={kat} value={kat}>
                          {kat}
                        </option>
                      ))}
                      <option value="__ADD_NEW__">+ Tambah Kategori Baru...</option>
                    </select>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <input
                        required
                        autoFocus={addingNewKategori}
                        value={addingNewKategori ? newKategoriDraft : itemForm.kategori}
                        onChange={(e) => {
                          const val = e.target.value.toUpperCase();
                          if (addingNewKategori) setNewKategoriDraft(val);
                          setItemForm({
                            ...itemForm,
                            kategori: val,
                            packagingCategory: inferPackagingCategory(
                              val,
                              itemForm.jenisProduk,
                              itemForm.name
                            ),
                          });
                        }}
                        placeholder="Ketik kategori baru (mis. DATAR)..."
                        className="w-full px-3 py-2 border border-blue-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      {addingNewKategori && (
                        <button
                          type="button"
                          onClick={() => {
                            const val = newKategoriDraft.trim().toUpperCase();
                            if (!val) return;
                            setCustomCategories((prev) =>
                              prev.includes(val) ? prev : [...prev, val]
                            );
                            setItemForm({
                              ...itemForm,
                              kategori: val,
                              packagingCategory: inferPackagingCategory(
                                val,
                                itemForm.jenisProduk,
                                itemForm.name
                              ),
                            });
                            setAddingNewKategori(false);
                          }}
                          className="px-2.5 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 cursor-pointer shrink-0"
                        >
                          Pakai
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-semibold text-slate-700">JENIS PRODUK</label>
                    {!addingNewJenis ? (
                      <button
                        type="button"
                        onClick={() => {
                          setAddingNewJenis(true);
                          setNewJenisDraft('');
                        }}
                        className="text-[11px] font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
                      >
                        + Tambah Jenis Produk
                      </button>
                    ) : (
                      modalJenisOptions.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setAddingNewJenis(false)}
                          className="text-[11px] font-semibold text-slate-500 hover:text-slate-700 cursor-pointer"
                        >
                          Pilih dari Daftar
                        </button>
                      )
                    )}
                  </div>

                  {!addingNewJenis && modalJenisOptions.length > 0 ? (
                    <select
                      required
                      value={itemForm.jenisProduk}
                      onChange={(e) => {
                        if (e.target.value === '__ADD_NEW__') {
                          setAddingNewJenis(true);
                          setNewJenisDraft('');
                          return;
                        }
                        setItemForm({
                          ...itemForm,
                          jenisProduk: e.target.value.toUpperCase(),
                        });
                      }}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-slate-900"
                    >
                      <option value="">-- Pilih Jenis Produk --</option>
                      {modalJenisOptions.map((jenis) => (
                        <option key={jenis} value={jenis}>
                          {jenis}
                        </option>
                      ))}
                      <option value="__ADD_NEW__">+ Tambah Jenis Produk Baru...</option>
                    </select>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <input
                        required
                        autoFocus={addingNewJenis}
                        value={addingNewJenis ? newJenisDraft : itemForm.jenisProduk}
                        onChange={(e) => {
                          const val = e.target.value.toUpperCase();
                          if (addingNewJenis) setNewJenisDraft(val);
                          setItemForm({
                            ...itemForm,
                            jenisProduk: val,
                          });
                        }}
                        placeholder="Ketik jenis produk baru..."
                        className="w-full px-3 py-2 border border-blue-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      {addingNewJenis && (
                        <button
                          type="button"
                          onClick={() => {
                            const val = newJenisDraft.trim().toUpperCase();
                            if (!val) return;
                            setCustomJenisProduk((prev) =>
                              prev.includes(val) ? prev : [...prev, val]
                            );
                            setItemForm({
                              ...itemForm,
                              jenisProduk: val,
                            });
                            setAddingNewJenis(false);
                          }}
                          className="px-2.5 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 cursor-pointer shrink-0"
                        >
                          Pakai
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Ukuran</label>
                  <input
                    value={itemForm.ukuran}
                    onChange={(e) =>
                      setItemForm({ ...itemForm, ukuran: e.target.value.toUpperCase() })
                    }
                    placeholder="10X30"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nama Barang</label>
                <input
                  required
                  value={itemForm.name}
                  onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
                  placeholder="PE BENING BERLIAN UK.24"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Harga Beli Sistem (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={itemForm.unitCost}
                    onChange={(e) => setItemForm({ ...itemForm, unitCost: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Harga Jual (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={itemForm.sellingPrice}
                    onChange={(e) =>
                      setItemForm({ ...itemForm, sellingPrice: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Isi Kemasan (Pcs)
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={itemForm.contentPerPack}
                    onChange={(e) =>
                      setItemForm({ ...itemForm, contentPerPack: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>

              {editingItem && editingStagedProductIdx === null && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Alasan / Catatan Perubahan (untuk Owner)
                  </label>
                  <input
                    value={itemEditReason}
                    onChange={(e) => setItemEditReason(e.target.value)}
                    maxLength={240}
                    placeholder="Contoh: Penyesuaian harga supplier / koreksi isi kemasan"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setItemModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 cursor-pointer"
                >
                  {editingStagedProductIdx !== null
                    ? 'Simpan Perubahan Draft'
                    : editingItem
                    ? 'Ajukan Edit ke Owner'
                    : 'Simpan & Sinkronkan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Partner (Konsumen Multi-Brand vs Supplier) */}
      {partnerModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">
                {editingStagedCustomerIdx !== null
                  ? 'Edit Draft Konsumen (Sebelum Simpan)'
                  : editingPartner
                  ? partnerForm.partnerType === 'customer'
                    ? 'Edit Master Konsumen'
                    : 'Edit Data Supplier'
                  : partnerForm.partnerType === 'customer'
                  ? 'Tambah Konsumen Multi-Brand'
                  : 'Tambah Supplier Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setPartnerModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form
              className="space-y-4 text-xs"
              onSubmit={async (e) => {
                e.preventDefault();
                if (editingStagedCustomerIdx !== null) {
                  setStagedCustomers((prev) =>
                    prev.map((row, i) =>
                      i === editingStagedCustomerIdx
                        ? {
                            code: partnerForm.code,
                            databaseHp: partnerForm.databaseHp,
                            name: partnerForm.name,
                            brandOutlets: partnerForm.brandOutlets,
                            phone: partnerForm.phone,
                            secondPhone: partnerForm.secondPhone,
                            city:
                              partnerForm.city ||
                              partnerForm.brandOutlets
                                .map((b) => b.address)
                                .filter(Boolean)
                                .join(' ; '),
                            paymentTerms: partnerForm.paymentTerms,
                          }
                        : row
                    )
                  );
                } else {
                  await saveMasterPartner(partnerForm, editingPartner?.id);
                }
                setPartnerModalOpen(false);
              }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {partnerForm.partnerType === 'customer' ? 'ID PELANGGAN' : 'Kode Supplier'}
                  </label>
                  <input
                    required
                    value={partnerForm.code}
                    onChange={(e) =>
                      setPartnerForm({ ...partnerForm, code: e.target.value.toUpperCase() })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                {partnerForm.partnerType === 'customer' && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Database HP</label>
                    <input
                      value={partnerForm.databaseHp}
                      onChange={(e) => setPartnerForm({ ...partnerForm, databaseHp: e.target.value })}
                      placeholder="1414"
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                )}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Termin</label>
                  <select
                    value={partnerForm.paymentTerms}
                    onChange={(e) =>
                      setPartnerForm({ ...partnerForm, paymentTerms: e.target.value as PaymentTerms })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="Tunai">Tunai</option>
                    <option value="NET 14">NET 14</option>
                    <option value="NET 30">NET 30</option>
                    <option value="NET 45">NET 45</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {partnerForm.partnerType === 'customer' ? 'NAMA PIC' : 'Nama Supplier'}
                  </label>
                  <input
                    required
                    value={partnerForm.name}
                    onChange={(e) => setPartnerForm({ ...partnerForm, name: e.target.value })}
                    placeholder={partnerForm.partnerType === 'customer' ? 'KAK ANAS' : 'PT Kertas Jaya'}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">NOMOR TELEPON</label>
                  <input
                    value={partnerForm.phone}
                    onChange={(e) => setPartnerForm({ ...partnerForm, phone: e.target.value })}
                    placeholder="+628..."
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                {partnerForm.partnerType === 'customer' ? (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">NOMOR KEDUA</label>
                    <input
                      value={partnerForm.secondPhone}
                      onChange={(e) =>
                        setPartnerForm({ ...partnerForm, secondPhone: e.target.value })
                      }
                      placeholder="-"
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Kota / Alamat</label>
                    <input
                      value={partnerForm.city}
                      onChange={(e) => setPartnerForm({ ...partnerForm, city: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </div>
                )}
              </div>

              {partnerForm.partnerType === 'customer' && (
                <div className="space-y-3 pt-3 border-t border-slate-200">
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                    <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                      <Split className="w-3.5 h-3.5 text-blue-600" />
                      Pemisah Cepat Brand &amp; Alamat (tanda , atau ;)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        value={quickBrandInput}
                        onChange={(e) => setQuickBrandInput(e.target.value)}
                        placeholder="Brand dipisah koma/titik koma (cth: THREECUP, TJIMANOEK)"
                        className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg"
                      />
                      <input
                        value={quickAddressInput}
                        onChange={(e) => setQuickAddressInput(e.target.value)}
                        placeholder="Alamat dipisah ; (cth: JL. A; JL. B)"
                        className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const split = splitBrandsAndAddresses(
                          quickBrandInput,
                          quickAddressInput,
                          false
                        );
                        if (split.length > 0) {
                          setPartnerForm({ ...partnerForm, brandOutlets: split });
                        }
                      }}
                      className="px-3 py-1 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 cursor-pointer"
                    >
                      Pisahkan Menjadi Baris Brand &amp; Alamat
                    </button>
                  </div>

                  <div className="flex items-center justify-between">
                    <label className="font-bold text-slate-800">
                      Daftar Brand &amp; Alamat Terpisah ({partnerForm.brandOutlets.length})
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setPartnerForm({
                          ...partnerForm,
                          brandOutlets: [
                            ...partnerForm.brandOutlets,
                            { brandName: '', address: '' },
                          ],
                        })
                      }
                      className="text-blue-600 font-semibold hover:underline cursor-pointer"
                    >
                      + Tambah Brand &amp; Alamat
                    </button>
                  </div>

                  <div className="space-y-2">
                    {partnerForm.brandOutlets.map((outlet, idx) => (
                      <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                        <input
                          value={outlet.brandName}
                          onChange={(e) => {
                            const next = [...partnerForm.brandOutlets];
                            next[idx] = { ...next[idx], brandName: e.target.value };
                            setPartnerForm({ ...partnerForm, brandOutlets: next });
                          }}
                          placeholder={`Nama Brand ${idx + 1}`}
                          className="col-span-4 px-3 py-2 border border-slate-200 rounded-lg font-semibold"
                        />
                        <input
                          value={outlet.address}
                          onChange={(e) => {
                            const next = [...partnerForm.brandOutlets];
                            next[idx] = { ...next[idx], address: e.target.value };
                            setPartnerForm({ ...partnerForm, brandOutlets: next });
                          }}
                          placeholder={`Alamat Brand ${idx + 1}`}
                          className="col-span-7 px-3 py-2 border border-slate-200 rounded-lg"
                        />
                        {partnerForm.brandOutlets.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setPartnerForm({
                                ...partnerForm,
                                brandOutlets: partnerForm.brandOutlets.filter((_, i) => i !== idx),
                              })
                            }
                            className="col-span-1 p-2 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPartnerModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 cursor-pointer"
                >
                  {editingStagedCustomerIdx !== null ? 'Simpan Perubahan Draft' : 'Simpan & Sinkronkan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Employee */}
      {empModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">
                {editingEmp ? 'Edit Data Karyawan' : 'Tambah Karyawan Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setEmpModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form
              className="space-y-3 text-xs"
              onSubmit={async (e) => {
                e.preventDefault();
                await saveMasterEmployee(empForm, editingEmp?.id);
                setEmpModalOpen(false);
              }}
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Kode / NIK</label>
                  <input
                    required
                    value={empForm.code}
                    onChange={(e) => setEmpForm({ ...empForm, code: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Departemen</label>
                  <select
                    value={empForm.department}
                    onChange={(e) =>
                      setEmpForm({ ...empForm, department: e.target.value as EmployeeDepartment })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="Sales & CS">Sales &amp; CS</option>
                    <option value="Produksi">Produksi</option>
                    <option value="Gudang">Gudang</option>
                    <option value="Purchasing">Purchasing</option>
                    <option value="Keuangan">Keuangan</option>
                    <option value="Manajemen">Manajemen</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nama Lengkap</label>
                <input
                  required
                  value={empForm.name}
                  onChange={(e) => setEmpForm({ ...empForm, name: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Jabatan</label>
                  <input
                    required
                    value={empForm.roleTitle}
                    onChange={(e) => setEmpForm({ ...empForm, roleTitle: e.target.value })}
                    placeholder="Contoh: Customer Service"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">No. HP</label>
                  <input
                    value={empForm.phone}
                    onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Status</label>
                <select
                  value={empForm.status}
                  onChange={(e) => setEmpForm({ ...empForm, status: e.target.value as EmployeeStatus })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                >
                  <option value="active">Aktif</option>
                  <option value="inactive">Nonaktif</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEmpModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 cursor-pointer"
                >
                  Simpan Karyawan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Mass Upload Excel */}
      {(mode === 'products' || mode === 'customers') && (
        <ExcelMassUploadModal
          mode={mode}
          open={uploadModalOpen}
          onClose={() => setUploadModalOpen(false)}
        />
      )}

      {/* Modal: Confirm Purge All Database */}
      {purgeConfirmOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 shadow-xl">
            <div className="flex items-start gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Kosongkan Seluruh Database?
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Tindakan ini akan menghapus seluruh data Master Produk, Master Konsumen, Supplier, Karyawan, PO, Purchasing, Gudang, Produksi, DO, dan Keuangan di Supabase Cloud agar Anda dapat mengunggah data baru yang bersih.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={purging}
                onClick={() => setPurgeConfirmOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={purging}
                onClick={async () => {
                  await purgeAllDatabaseData();
                  setPurgeConfirmOpen(false);
                }}
                className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
              >
                {purging ? 'Menghapus...' : 'Ya, Hapus Semua Data'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
