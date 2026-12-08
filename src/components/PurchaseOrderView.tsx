import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Copy,
  Edit3,
  Eye,
  FileDown,
  ImagePlus,
  Phone,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import {
  CustomerPo,
  PoCategory,
  PoOrderType,
  PoPaymentStatus,
  PoStatus,
  PrintSidesType,
} from '../types/erp';
import {
  formatDateID,
  formatIDR,
  formatNumber,
  getTodayISO,
  matchesPeriod,
} from '../utils/formatters';
import { compressDesignImage } from '../utils/imageUpload';
import { downloadPenawaranPdf } from '../utils/penawaranPdf';
import { computePenawaranStatus } from '../utils/penawaranStatus';
import { computeAutoPoStatus } from '../utils/poStatus';

interface PurchaseOrderViewProps {
  viewMode?: 'penawaran' | 'sales_order';
  createSignal: number;
}

export const PO_CATEGORIES: PoCategory[] = [
  'Cetak Datar',
  'Cetak Silinder',
  'Retail (Polos)',
  'Makloon Datar',
  'Makloon Silinder',
  'Offset & Printing',
  'Sample',
];

function buildDefaultDocumentNumber(count: number, isPenawaran: boolean): string {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  const prefix = isPenawaran ? 'PNW' : 'PO';
  return `${prefix}/WJP/${String(count + 1).padStart(3, '0')}/${mm}/${yyyy}`;
}

export function PurchaseOrderView({
  viewMode = 'penawaran',
  createSignal,
}: PurchaseOrderViewProps) {
  const isPenawaran = viewMode === 'penawaran';
  const {
    isSuperAdmin,
    isOwner,
    customerPos,
    partners,
    items,
    employees,
    deliveryOrders,
    transactions,
    purchasingOrders,
    partnersById,
    itemsById,
    employeesById,
    designImagesByPoId,
    saveCustomerPo,
    updatePoStatus,
    updatePoQuickField,
    deleteCustomerPo,
    pushToast,
    selectedMonth,
    selectedYear,
  } = useErp();

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPo, setEditingPo] = useState<CustomerPo | null>(null);
  const [productSearchFilter, setProductSearchFilter] = useState('');
  const [brandDropdownOpen, setBrandDropdownOpen] = useState(false);
  const [rowProductFilters, setRowProductFilters] = useState<
    Array<{ kategori: string; jenisProduk: string }>
  >([{ kategori: 'ALL', jenisProduk: 'ALL' }]);
  const [uploadingDesign, setUploadingDesign] = useState(false);
  const [savingPo, setSavingPo] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{ fileName: string; dataUrl: string } | null>(
    null
  );
  const [quickStatusPo, setQuickStatusPo] = useState<CustomerPo | null>(null);
  const [quickDpAmount, setQuickDpAmount] = useState<string>('0');
  const [quickDpDate, setQuickDpDate] = useState<string>('');
  const [quickFinanceApproved, setQuickFinanceApproved] = useState<boolean>(false);
  const [quickOwnerApproved, setQuickOwnerApproved] = useState<boolean>(false);
  const [quickReturned, setQuickReturned] = useState<boolean>(false);
  const [quickPoStatus, setQuickPoStatus] = useState<PoStatus>('draft');
  const [quickPaymentStatus, setQuickPaymentStatus] = useState<PoPaymentStatus>('Belum Bayar');
  const [savingQuickStatus, setSavingQuickStatus] = useState<boolean>(false);
  const rowDesignInputRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const brandPickerRef = useRef<HTMLDivElement | null>(null);

  const openQuickStatusModal = (po: CustomerPo) => {
    setQuickStatusPo(po);
    setQuickDpAmount(String(Number(po.dpAmount) || 0));
    setQuickDpDate(po.dpDate || getTodayISO());
    setQuickFinanceApproved(Boolean(po.financeApproved));
    setQuickOwnerApproved(Boolean(po.ownerApproved));
    setQuickReturned(Boolean(po.returnedToPenawaran));
    setQuickPoStatus(po.status || 'draft');
    setQuickPaymentStatus(po.paymentStatus || 'Belum Bayar');
  };

  const handleSuperAdminPenawaranPreset = async (po: CustomerPo, preset: string) => {
    const total = Math.max(0, Number(po.totalAmount) || 0);
    const today = getTodayISO();

    if (preset === 'custom_dp') {
      openQuickStatusModal(po);
      return;
    }

    if (preset === 'menunggu_dp') {
      await updatePoQuickField(po.id, {
        dpAmount: 0,
        dpDate: '',
        paymentStatus: 'Belum Bayar',
        financeApproved: false,
        ownerApproved: false,
        returnedToPenawaran: false,
        status: 'draft',
      });
      return;
    }

    if (preset === 'acc_tanpa_dp') {
      await updatePoQuickField(po.id, {
        financeApproved: true,
        ownerApproved: true,
        returnedToPenawaran: false,
        status: po.status === 'draft' ? 'confirmed' : po.status,
      });
      pushToast({
        title: 'Masuk Sales Order (ACC Tanpa DP)',
        description: `${po.poNumber} langsung dipindahkan ke menu Sales Order.`,
        variant: 'success',
      });
      return;
    }

    if (preset === 'dp_50') {
      const half = Math.round(total * 0.5);
      await updatePoQuickField(po.id, {
        dpAmount: half,
        dpDate: po.dpDate || today,
        paymentStatus: half >= total && total > 0 ? 'Lunas' : 'DP Masuk',
        financeApproved: true,
        ownerApproved: true,
        returnedToPenawaran: false,
        status: po.status === 'draft' ? 'confirmed' : po.status,
      });
      pushToast({
        title: 'DP 50% — Masuk Sales Order',
        description: `${po.poNumber} (${formatIDR(half)}) sudah aktif di Sales Order.`,
        variant: 'success',
      });
      return;
    }

    if (preset === 'lunas_100') {
      await updatePoQuickField(po.id, {
        dpAmount: total,
        dpDate: po.dpDate || today,
        paymentStatus: 'Lunas',
        financeApproved: true,
        ownerApproved: true,
        returnedToPenawaran: false,
        status: po.status === 'draft' ? 'confirmed' : po.status,
      });
      pushToast({
        title: 'Lunas 100% — Masuk Sales Order',
        description: `${po.poNumber} (${formatIDR(total)}) sudah aktif di Sales Order.`,
        variant: 'success',
      });
      return;
    }

    if (preset === 'return_penawaran') {
      await updatePoQuickField(po.id, {
        returnedToPenawaran: true,
        financeApproved: false,
        ownerApproved: false,
      });
    }
  };

  const handleSaveQuickStatus = async (forceToSalesOrder = false) => {
    if (!quickStatusPo || savingQuickStatus) return;
    setSavingQuickStatus(true);
    try {
      const total = Math.max(0, Number(quickStatusPo.totalAmount) || 0);
      const parsedDp = Math.max(0, Number(String(quickDpAmount).replace(/[^\d.]/g, '')) || 0);
      const derivedPayment: PoPaymentStatus =
        isSuperAdmin && quickPaymentStatus === 'Lunas' && parsedDp === (Number(quickStatusPo.dpAmount) || 0)
          ? 'Lunas'
          : total > 0 && parsedDp >= total
          ? 'Lunas'
          : parsedDp > 0
          ? 'DP Masuk'
          : 'Belum Bayar';

      const finalFinance = forceToSalesOrder ? true : quickFinanceApproved;
      const finalOwner = forceToSalesOrder ? true : quickOwnerApproved;
      const finalReturned = forceToSalesOrder ? false : quickReturned;

      const preview = computePenawaranStatus({
        totalAmount: total,
        dpAmount: parsedDp,
        financeApproved: finalFinance,
        ownerApproved: finalOwner,
        returnedToPenawaran: finalReturned,
      });

      const finalPoStatus: PoStatus =
        forceToSalesOrder && quickPoStatus === 'draft'
          ? 'confirmed'
          : preview.eligibleForSalesOrder && quickPoStatus === 'draft'
          ? 'confirmed'
          : quickPoStatus;

      await updatePoQuickField(quickStatusPo.id, {
        dpAmount: parsedDp,
        dpDate: parsedDp > 0 ? quickDpDate || getTodayISO() : '',
        paymentStatus: derivedPayment,
        financeApproved: finalFinance,
        ownerApproved: finalOwner,
        returnedToPenawaran: finalReturned,
        status: finalPoStatus,
      });

      if (preview.eligibleForSalesOrder) {
        pushToast({
          title: 'Penawaran Masuk Sales Order',
          description: `${quickStatusPo.poNumber} sekarang aktif di menu Sales Order.`,
          variant: 'success',
        });
      }
      setQuickStatusPo(null);
    } finally {
      setSavingQuickStatus(false);
    }
  };

  const customers = useMemo(
    () => partners.filter((p) => p.partnerType === 'customer'),
    [partners]
  );

  // Prioritize active Sales & CS employees first, then other active employees
  const csEmployees = useMemo(() => {
    const active = employees.filter((e) => e.status === 'active');
    const cs = active.filter((e) => e.department === 'Sales & CS');
    const others = active.filter((e) => e.department !== 'Sales & CS');
    return [...cs, ...others];
  }, [employees]);

  // Pull all products from Master Barang (prioritizing finished_good first)
  const masterProducts = useMemo(() => {
    const fg = items.filter((i) => i.itemType === 'finished_good');
    const rm = items.filter((i) => i.itemType !== 'finished_good');
    return [...fg, ...rm];
  }, [items]);

  const availableProductCategories = useMemo(() => {
    const set = new Set<string>();
    masterProducts.forEach((p) => {
      const kat = (p.kategori || '').trim().toUpperCase();
      if (kat) set.add(kat);
    });
    return Array.from(set).sort();
  }, [masterProducts]);

  // Flattened Brand directory across Master Konsumen for Search / Suggestion
  const brandDirectory = useMemo(() => {
    const list: Array<{
      brandName: string;
      address: string;
      customerId: string;
      customerName: string;
      phone: string;
      secondPhone: string;
      databaseHp: string;
    }> = [];
    const seen = new Set<string>();
    customers.forEach((c) => {
      (c.brandOutlets || []).forEach((outlet) => {
        const bName = (outlet.brandName || '').trim();
        if (!bName) return;
        const key = `${c.id}::${bName.toLowerCase()}`;
        if (seen.has(key)) return;
        seen.add(key);
        list.push({
          brandName: bName,
          address: outlet.address || c.city || '',
          customerId: c.id,
          customerName: c.name,
          phone: c.phone || '',
          secondPhone: c.secondPhone || '',
          databaseHp: c.databaseHp || '',
        });
      });
    });
    list.sort((a, b) => a.brandName.localeCompare(b.brandName));
    return list;
  }, [customers]);

  useEffect(() => {
    const handleOutsideClick = (ev: MouseEvent) => {
      if (brandPickerRef.current && !brandPickerRef.current.contains(ev.target as Node)) {
        setBrandDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const filteredModalProducts = useMemo(() => {
    const q = productSearchFilter.trim().toLowerCase();
    if (!q) return masterProducts;
    return masterProducts.filter(
      (p) =>
        p.sku.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.kategori.toLowerCase().includes(q) ||
        p.jenisProduk.toLowerCase().includes(q) ||
        p.ukuran.toLowerCase().includes(q)
    );
  }, [masterProducts, productSearchFilter]);

  interface PoFormDesignDraft {
    id?: string;
    fileName: string;
    dataUrl: string;
  }

  interface PoFormItemDraft {
    itemId: string;
    qty: number | '';
    price: number | '';
    poCategory: PoCategory | '';
    printSides: PrintSidesType | '';
    artikel: string;
    customItemName: string;
    designDrafts: PoFormDesignDraft[];
  }

  const [poForm, setPoForm] = useState<{
    poNumber: string;
    orderType: PoOrderType;
    customerId: string;
    picName: string;
    brandName: string;
    salesId: string;
    items: PoFormItemDraft[];
    dpAmount: number | '';
    dpDate: string;
    paymentStatus: PoPaymentStatus | '';
    poDate: string;
    dueDate: string;
    designNotes: string;
    status: PoStatus;
    financeApproved: boolean;
    ownerApproved: boolean;
  }>({
    poNumber: '',
    orderType: 'regular',
    customerId: '',
    picName: '',
    brandName: '',
    salesId: '',
    items: [
      {
        itemId: '',
        qty: '',
        price: '',
        poCategory: '',
        printSides: '',
        artikel: '',
        customItemName: '',
        designDrafts: [],
      },
    ],
    dpAmount: '',
    dpDate: '',
    paymentStatus: '',
    poDate: '',
    dueDate: '',
    designNotes: '',
    status: 'draft',
    financeApproved: false,
    ownerApproved: false,
  });

  const openNewModal = (prefillCustomerId?: string, prefillBrand?: string) => {
    setEditingPo(null);
    setProductSearchFilter('');
    setBrandDropdownOpen(false);
    setRowProductFilters([{ kategori: 'ALL', jenisProduk: 'ALL' }]);
    setPoForm({
      poNumber: buildDefaultDocumentNumber(customerPos.length, isPenawaran),
      orderType: 'regular',
      customerId: prefillCustomerId || '',
      picName: '',
      brandName: prefillBrand !== undefined ? prefillBrand : '',
      salesId: '',
      items: [
        {
          itemId: '',
          qty: '',
          price: '',
          poCategory: '',
          printSides: '',
          artikel: '',
          customItemName: '',
          designDrafts: [],
        },
      ],
      dpAmount: '',
      dpDate: '',
      paymentStatus: '',
      poDate: '',
      dueDate: '',
      designNotes: '',
      status: 'draft',
      financeApproved: false,
      ownerApproved: false,
    });
    setModalOpen(true);
  };

  useEffect(() => {
    if (createSignal > 0) openNewModal();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createSignal]);

  const openEditModal = (po: CustomerPo) => {
    setEditingPo(po);
    setProductSearchFilter('');
    setBrandDropdownOpen(false);
    setRowProductFilters(
      po.items.map((entry) => {
        if ((entry.poCategory || po.poCategory) === 'Offset & Printing' && !entry.itemId) {
          return { kategori: 'LAINNYA', jenisProduk: 'LAINNYA' };
        }
        const prod = itemsById[entry.itemId];
        return {
          kategori: prod?.kategori ? prod.kategori.trim().toUpperCase() : 'ALL',
          jenisProduk: prod?.jenisProduk ? prod.jenisProduk.trim().toUpperCase() : 'ALL',
        };
      })
    );
    const existingDesigns = designImagesByPoId[po.id] || [];
    const hasPerItemArtikel = po.items.some((x) => Boolean(x.artikel));
    setPoForm({
      poNumber: po.poNumber,
      orderType: po.orderType === 'makloon_masuk' ? 'makloon_masuk' : 'regular',
      customerId: po.customerId,
      picName: po.picName || partnersById[po.customerId]?.name || '',
      brandName: po.brandName,
      salesId: po.salesId,
      items: po.items.map((i, idx) => {
        const rowImages = existingDesigns
          .filter(
            (img) =>
              img.itemIndex === idx || (idx === 0 && typeof img.itemIndex !== 'number')
          )
          .map((img) => ({
            id: img.id,
            fileName: img.fileName,
            dataUrl: img.dataUrl,
          }));
        return {
          itemId: i.itemId,
          qty: i.qty,
          price: i.price,
          poCategory: i.poCategory || po.poCategory || '',
          printSides: i.printSides || '',
          artikel: i.artikel || (idx === 0 && !hasPerItemArtikel ? po.artikel || '' : ''),
          customItemName: i.customItemName || '',
          designDrafts: rowImages,
        };
      }),
      dpAmount: po.dpAmount > 0 ? po.dpAmount : '',
      dpDate: po.dpDate || '',
      paymentStatus: po.paymentStatus || '',
      poDate: po.poDate,
      dueDate: po.dueDate,
      designNotes: po.designNotes,
      status: po.status,
      financeApproved: Boolean(po.financeApproved),
      ownerApproved: Boolean(po.ownerApproved),
    });
    setModalOpen(true);
  };

  const handleDesignFilesChange = async (rowIdx: number, files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingDesign(true);
    try {
      const added: PoFormDesignDraft[] = [];
      for (const file of Array.from(files)) {
        if (!file.type.startsWith('image/')) continue;
        const compressed = await compressDesignImage(file);
        added.push(compressed);
      }
      if (added.length > 0) {
        setPoForm((prev) => {
          const nextItems = [...prev.items];
          if (!nextItems[rowIdx]) return prev;
          nextItems[rowIdx] = {
            ...nextItems[rowIdx],
            designDrafts: [...nextItems[rowIdx].designDrafts, ...added],
          };
          return { ...prev, items: nextItems };
        });
        pushToast({
          title: `${added.length} Gambar Sample Produk #${rowIdx + 1} Ditambahkan`,
          description: isPenawaran
            ? 'Siap disimpan bersama produk pada Penawaran.'
            : 'Siap disimpan bersama produk pada Sales Order.',
          variant: 'success',
        });
      } else {
        pushToast({
          title: 'Format File Tidak Didukung',
          description: 'Pilih file gambar (PNG, JPG, JPEG, atau WEBP).',
          variant: 'warning',
        });
      }
    } catch (error) {
      pushToast({
        title: 'Gagal Memproses Gambar Sample',
        description: error instanceof Error ? error.message : 'Coba pilih gambar lain.',
        variant: 'error',
      });
    } finally {
      setUploadingDesign(false);
      const inputEl = rowDesignInputRefs.current[rowIdx];
      if (inputEl) inputEl.value = '';
    }
  };

  const openDuplicateForOtherBrand = (po: CustomerPo) => {
    const cust = partnersById[po.customerId];
    const otherBrand =
      cust?.brandOutlets?.find(
        (b) => b.brandName.toLowerCase() !== (po.brandName || '').toLowerCase()
      )?.brandName || '';
    openNewModal(po.customerId, otherBrand);
  };

  const scopedRecords = useMemo(() => {
    if (isPenawaran) return customerPos;
    return customerPos.filter((po) => computePenawaranStatus(po).eligibleForSalesOrder);
  }, [customerPos, isPenawaran]);

  const filteredPos = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedRecords.filter((po) => {
      const cust = partnersById[po.customerId];
      const cs = po.salesId ? employeesById[po.salesId] : null;
      const itemNames = po.items
        .map((row) => {
          const p = row.itemId ? itemsById[row.itemId] : null;
          return p ? `${p.sku} ${p.name} ${p.jenisProduk}` : row.customItemName || '';
        })
        .join(' ')
        .toLowerCase();
      const matchPeriod = matchesPeriod(po.poDate || po.createdAt, selectedMonth, selectedYear);
      const matchCat =
        categoryFilter === 'ALL' ||
        po.poCategory === categoryFilter ||
        po.items.some((i) => i.poCategory === categoryFilter);
      const itemCats = po.items.map((i) => i.poCategory || '').join(' ').toLowerCase();
      const itemArtikels = po.items.map((i) => i.artikel || '').join(' ').toLowerCase();
      const penawaranStatusLabel = computePenawaranStatus(po).label.toLowerCase();
      const autoStatusLabel = computeAutoPoStatus(
        po,
        deliveryOrders,
        transactions,
        purchasingOrders
      ).label.toLowerCase();
      const orderTypeLabel =
        po.orderType === 'makloon_masuk'
          ? 'makloon masuk barang konsumen tanpa purchasing'
          : 'order reguler bahan wjp';
      const matchQ =
        !q ||
        po.poNumber.toLowerCase().includes(q) ||
        po.brandName.toLowerCase().includes(q) ||
        (po.artikel || '').toLowerCase().includes(q) ||
        itemArtikels.includes(q) ||
        (po.picName || '').toLowerCase().includes(q) ||
        po.poCategory.toLowerCase().includes(q) ||
        itemCats.includes(q) ||
        orderTypeLabel.includes(q) ||
        penawaranStatusLabel.includes(q) ||
        autoStatusLabel.includes(q) ||
        cust?.name.toLowerCase().includes(q) ||
        cust?.phone.toLowerCase().includes(q) ||
        cs?.name.toLowerCase().includes(q) ||
        itemNames.includes(q);
      return matchPeriod && matchCat && matchQ;
    });
  }, [
    scopedRecords,
    search,
    selectedMonth,
    selectedYear,
    categoryFilter,
    partnersById,
    employeesById,
    itemsById,
    deliveryOrders,
    transactions,
    purchasingOrders,
  ]);

  const pendingApprovalPos = useMemo(
    () =>
      filteredPos.filter((po) => {
        const st = computePenawaranStatus(po);
        return st.needsApproval && !st.isFullyApproved;
      }),
    [filteredPos]
  );

  const kpiSummary = useMemo(() => {
    const totalNilaiPo = filteredPos.reduce((sum, po) => sum + (po.totalAmount || 0), 0);
    const totalDpMasuk = filteredPos.reduce((sum, po) => sum + (po.dpAmount || 0), 0);
    const activePoCount = filteredPos.filter((po) => po.status !== 'completed').length;
    return { totalNilaiPo, totalDpMasuk, activePoCount };
  }, [filteredPos]);

  const formTotal = poForm.items.reduce(
    (s, row) => s + (Number(row.qty) || 0) * (Number(row.price) || 0),
    0
  );
  const formRemaining = Math.max(0, formTotal - (Number(poForm.dpAmount) || 0));
  const formPenawaranStatus = computePenawaranStatus({
    totalAmount: formTotal,
    dpAmount: Number(poForm.dpAmount) || 0,
    financeApproved: poForm.financeApproved,
    ownerApproved: poForm.ownerApproved,
  });
  const selectedCustomer = partnersById[poForm.customerId];
  const selectedCustomerOutlets = selectedCustomer?.brandOutlets || [];
  const selectedBrandOutlet = selectedCustomerOutlets.find(
    (b) => b.brandName.toLowerCase() === poForm.brandName.toLowerCase()
  );

  const filteredBrandSuggestions = useMemo(() => {
    const q = poForm.brandName.trim().toLowerCase();
    if (!q) return brandDirectory.slice(0, 30);
    return brandDirectory
      .filter(
        (b) =>
          b.brandName.toLowerCase().includes(q) ||
          b.address.toLowerCase().includes(q) ||
          b.phone.toLowerCase().includes(q) ||
          b.customerName.toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [brandDirectory, poForm.brandName]);

  return (
    <div className="space-y-4">
      {/* KPI Header Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
          <div className="text-[11px] font-bold tracking-wider uppercase text-slate-500">
            {isPenawaran ? 'TOTAL NILAI PENAWARAN (ALL)' : 'TOTAL NILAI SALES ORDER (ALL)'}
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 mt-1">
            {formatIDR(kpiSummary.totalNilaiPo)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {isPenawaran
              ? 'Akumulasi seluruh nilai penawaran masuk'
              : 'Akumulasi seluruh nilai Sales Order terkonfirmasi'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
          <div className="text-[11px] font-bold tracking-wider uppercase text-slate-500">
            TOTAL DP MASUK
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-emerald-700 mt-1">
            {formatIDR(kpiSummary.totalDpMasuk)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Total uang muka konsumen terverifikasi
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
          <div className="text-[11px] font-bold tracking-wider uppercase text-slate-500">
            {isPenawaran ? 'JUMLAH PENAWARAN AKTIF' : 'JUMLAH SALES ORDER AKTIF'}
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-blue-700 mt-1">
            {kpiSummary.activePoCount} {isPenawaran ? 'Penawaran Aktif' : 'Sales Order Aktif'}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {isPenawaran
              ? 'Penawaran dalam proses & persetujuan'
              : 'Pesanan dalam pengerjaan & pengiriman'}
          </div>
        </div>
      </div>

      {/* Alert Persetujuan Finance & Owner untuk DP < 50% */}
      {isPenawaran && pendingApprovalPos.length > 0 && (
        <div
          role="alert"
          className="bg-amber-50 border border-amber-300 rounded-2xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 mt-0.5">
              <ShieldAlert className="w-4 h-4" />
            </div>
            <div className="text-xs">
              <div className="font-bold text-amber-950">
                Alert Persetujuan Diperlukan: {pendingApprovalPos.length} Penawaran dengan DP &lt; 50%
              </div>
              <div className="text-amber-800 mt-0.5 leading-relaxed">
                Penawaran dengan DP kurang dari 50% (
                <span className="font-mono font-semibold">
                  {pendingApprovalPos.slice(0, 3).map((p) => p.poNumber).join(', ')}
                  {pendingApprovalPos.length > 3 ? ` +${pendingApprovalPos.length - 3} lainnya` : ''}
                </span>
                ) meminta persetujuan dari <strong>Finance</strong> dan <strong>Owner</strong> sebelum otomatis pindah ke menu <strong>Sales Order</strong>.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Filter & Search Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              isPenawaran
                ? 'Cari No. Penawaran, Brand, Artikel, PIC, Kontak, CS, Kategori, Status, atau Produk...'
                : 'Cari No. PO, Brand, Artikel, PIC, Kontak, CS, Kategori, atau Produk...'
            }
            className="w-full pl-10 pr-4 py-2 bg-white border border-slate-200 rounded-full text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-700"
          >
            <option value="ALL">
              {isPenawaran ? 'Semua Kategori Penawaran' : 'Semua Kategori Order'}
            </option>
            {PO_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          {isPenawaran ? (
            <button
              type="button"
              onClick={() => openNewModal()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-950 text-white text-xs font-semibold hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Buat Penawaran Baru
            </button>
          ) : (
            <div className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold whitespace-nowrap">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Sinkron Otomatis dari Penawaran
            </div>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-[#123b5d] text-white">
              <tr>
                <th className="px-3 py-3 font-semibold whitespace-nowrap">
                  {isPenawaran ? 'No. Penawaran' : 'No. PO'}
                </th>
                <th className="px-3 py-3 font-semibold whitespace-nowrap">
                  {isPenawaran ? 'Tanggal Penawaran' : 'Tanggal PO'}
                </th>
                <th className="px-3 py-3 font-semibold whitespace-nowrap">Nama CS</th>
                <th className="px-3 py-3 font-semibold whitespace-nowrap">Nama PIC</th>
                <th className="px-3 py-3 font-semibold whitespace-nowrap">Brand</th>
                <th className="px-3 py-3 font-semibold whitespace-nowrap">Artikel</th>
                <th className="px-3 py-3 font-semibold whitespace-nowrap">No. WhatsApp / Kontak</th>
                <th className="px-3 py-3 font-semibold whitespace-nowrap">Kategori Order</th>
                <th className="px-3 py-3 font-semibold whitespace-nowrap min-w-[230px]">
                  Produk / Jenis Kemasan
                </th>
                <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">Qty (Pcs)</th>
                <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">
                  Harga Satuan (Rp)
                </th>
                <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">
                  {isPenawaran ? 'Total Nilai Penawaran (Rp)' : 'Total Nilai PO (Rp)'}
                </th>
                <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">
                  Nominal DP (Rp)
                </th>
                <th className="px-3 py-3 font-semibold whitespace-nowrap">Tanggal DP Masuk</th>
                <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">
                  Sisa Tagihan (Rp)
                </th>
                <th className="px-3 py-3 font-semibold whitespace-nowrap">Estimasi Kirim</th>
                {isPenawaran && (
                  <th className="px-3 py-3 font-semibold whitespace-nowrap">Status Penawaran</th>
                )}
                <th className="px-3 py-3 font-semibold whitespace-nowrap min-w-[180px]">
                  Keterangan / Catatan Desain
                </th>
                <th className="px-3 py-3 font-semibold whitespace-nowrap">Status PO</th>
                <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80">
              {filteredPos.length === 0 ? (
                <tr>
                  <td colSpan={isPenawaran ? 20 : 19} className="px-6 py-12 text-center text-slate-500">
                    {isPenawaran ? (
                      <>
                        <div className="font-semibold text-slate-700 mb-1">
                          Belum ada data Penawaran.
                        </div>
                        <div>
                          Klik <strong className="text-slate-900">+ Buat Penawaran Baru</strong> untuk mencatat Penawaran produk kemasan dari Master Barang.
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="font-semibold text-slate-700 mb-1">
                          Belum ada data Sales Order.
                        </div>
                        <div>
                          Penawaran dengan status <strong className="text-slate-900">DP 50%</strong>, <strong className="text-slate-900">DP &gt; 50%</strong>, <strong className="text-slate-900">Bayar Lunas (100%)</strong>, atau <strong className="text-slate-900">DP &lt; 50% yang sudah disetujui Finance &amp; Owner</strong> otomatis muncul di sini.
                        </div>
                      </>
                    )}
                  </td>
                </tr>
              ) : (
                filteredPos.map((po, idx) => {
                  const cust = partnersById[po.customerId];
                  const matchedOutlet = cust?.brandOutlets?.find(
                    (b) => b.brandName.toLowerCase() === (po.brandName || '').toLowerCase()
                  );
                  const remaining = Math.max(0, (po.totalAmount || 0) - (po.dpAmount || 0));
                  const penawaranStatus = computePenawaranStatus(po);
                  const autoStatus = computeAutoPoStatus(
                    po,
                    deliveryOrders,
                    transactions,
                    purchasingOrders
                  );
                  const totalQty = po.items.reduce((s, row) => s + (row.qty || 0), 0);

                  return (
                    <tr
                      key={po.id}
                      className={`align-top ${
                        idx % 2 === 1 ? 'bg-sky-50/35 hover:bg-sky-50/70' : 'bg-white hover:bg-slate-50'
                      }`}
                    >
                      {/* No. Penawaran / PO */}
                      <td className="px-3 py-2.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                        <div>{po.poNumber}</div>
                        {po.orderType === 'makloon_masuk' ? (
                          <div className="mt-1 inline-flex items-center px-1.5 py-0.5 rounded bg-teal-50 border border-teal-200 text-teal-800 font-sans text-[10px] font-bold">
                            Makloon Masuk · Tanpa Purchasing
                          </div>
                        ) : null}
                      </td>

                      {/* Tanggal Penawaran / PO */}
                      <td className="px-3 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                        {formatDateID(po.poDate)}
                      </td>

                      {/* Nama CS (Dropdown otomatisasi dari Master Karyawan) */}
                      <td className="px-3 py-2 whitespace-nowrap">
                        <select
                          value={po.salesId}
                          onChange={(e) =>
                            void updatePoQuickField(po.id, { salesId: e.target.value })
                          }
                          className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800 cursor-pointer max-w-[155px]"
                        >
                          <option value="">-- Pilih CS --</option>
                          {csEmployees.map((emp) => (
                            <option key={emp.id} value={emp.id}>
                              {emp.name}
                            </option>
                          ))}
                        </select>
                      </td>

                      {/* Nama PIC */}
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="font-semibold text-slate-900">
                          {po.picName || cust?.name || '-'}
                        </div>
                        {cust?.code && (
                          <div className="text-[10px] font-mono text-slate-400">{cust.code}</div>
                        )}
                      </td>

                      {/* Brand (1 PO = 1 Brand) */}
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="font-bold text-blue-700">{po.brandName || '-'}</div>
                        {matchedOutlet?.address && (
                          <div
                            className="text-[11px] text-slate-400 truncate max-w-[190px]"
                            title={matchedOutlet.address}
                          >
                            {matchedOutlet.address}
                          </div>
                        )}
                      </td>

                      {/* Artikel */}
                      <td className="px-3 py-2.5 whitespace-nowrap text-slate-700">
                        {po.items.some((entry) => entry.artikel) ? (
                          <div className="space-y-1">
                            {po.items.map((entry, itemIdx) => (
                              <div key={itemIdx} className="font-medium text-slate-800">
                                {entry.artikel || <span className="text-slate-400">-</span>}
                              </div>
                            ))}
                          </div>
                        ) : po.artikel ? (
                          <span className="font-medium text-slate-800">{po.artikel}</span>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>

                      {/* No. WhatsApp / Kontak (Live dari Master Konsumen) */}
                      <td className="px-3 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                        {cust?.phone ? (
                          <div>
                            <span className="inline-flex items-center gap-1">
                              <Phone className="w-3 h-3 text-emerald-600" />
                              {cust.phone}
                            </span>
                            {cust.secondPhone && (
                              <div className="text-[10px] text-slate-400">{cust.secondPhone}</div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>

                      {/* Kategori Order (per item atau dropdown tunggal) */}
                      <td className="px-3 py-2 whitespace-nowrap">
                        {po.items.length <= 1 ? (
                          <select
                            value={po.items[0]?.poCategory || po.poCategory}
                            onChange={(e) =>
                              void updatePoQuickField(po.id, {
                                poCategory: e.target.value as PoCategory,
                              })
                            }
                            className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 cursor-pointer"
                          >
                            {PO_CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <div className="space-y-1">
                            {po.items.map((entry, itemIdx) => (
                              <div
                                key={itemIdx}
                                className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 text-[11px] font-semibold"
                              >
                                {entry.poCategory || po.poCategory}
                              </div>
                            ))}
                          </div>
                        )}
                      </td>

                      {/* Produk / Jenis Kemasan (Variatif ditarik dari Master Barang) */}
                      <td className="px-3 py-2.5">
                        <div className="space-y-1">
                          {po.items.map((entry, itemIdx) => {
                            const prod = entry.itemId ? itemsById[entry.itemId] : null;
                            return (
                              <div key={itemIdx} className="text-slate-800 leading-snug">
                                <span className="font-semibold">
                                  {prod ? prod.name : entry.customItemName || entry.itemId || '-'}
                                </span>
                                {prod ? (
                                  <span className="text-[10px] text-slate-500 ml-1">
                                    ({prod.sku}
                                    {prod.ukuran && prod.ukuran !== '-' ? ` · ${prod.ukuran}` : ''})
                                  </span>
                                ) : entry.customItemName ? (
                                  <span className="text-[10px] text-slate-500 ml-1">
                                    (LAINNYA · Input Manual)
                                  </span>
                                ) : null}
                                {entry.printSides && (
                                  <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-semibold">
                                    {entry.printSides}
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </td>

                      {/* Qty (Pcs) per item */}
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="space-y-1">
                          {po.items.map((entry, itemIdx) => (
                            <div key={itemIdx} className="font-semibold text-slate-800">
                              {formatNumber(entry.qty)}
                            </div>
                          ))}
                        </div>
                        {po.items.length > 1 && (
                          <div className="text-[10px] text-blue-700 font-bold border-t border-slate-200 mt-1 pt-0.5">
                            Total: {formatNumber(totalQty)}
                          </div>
                        )}
                      </td>

                      {/* Harga Satuan (Rp) per item */}
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="space-y-1">
                          {po.items.map((entry, itemIdx) => (
                            <div key={itemIdx} className="text-slate-700">
                              {formatIDR(entry.price)}
                            </div>
                          ))}
                        </div>
                      </td>

                      {/* Total Nilai PO (Rp) */}
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                        {formatIDR(po.totalAmount)}
                      </td>

                      {/* Nominal DP (Rp) — klik untuk input cepat DP */}
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-emerald-700 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openQuickStatusModal(po)}
                          className="inline-flex items-center gap-1 hover:underline cursor-pointer text-right"
                          title="Klik untuk input / ubah nominal DP"
                        >
                          {formatIDR(po.dpAmount || 0)}
                        </button>
                      </td>

                      {/* Tanggal DP Masuk */}
                      <td className="px-3 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                        {po.dpDate ? formatDateID(po.dpDate) : '-'}
                      </td>

                      {/* Sisa Tagihan (Rp) */}
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-rose-700 whitespace-nowrap">
                        {formatIDR(remaining)}
                      </td>

                      {/* Estimasi Kirim */}
                      <td className="px-3 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                        {formatDateID(po.dueDate)}
                      </td>

                      {/* Status Penawaran (Klik untuk input DP / ubah status; Superadmin bisa ubah 1 klik) */}
                      {isPenawaran && (
                        <td className="px-3 py-2 whitespace-nowrap">
                          <div className="space-y-1.5 min-w-[190px]">
                            <button
                              type="button"
                              onClick={() => openQuickStatusModal(po)}
                              title="Klik untuk input DP atau ubah status Penawaran"
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-all hover:brightness-95 hover:shadow-xs cursor-pointer ${penawaranStatus.badgeClass}`}
                            >
                              <span>{penawaranStatus.label}</span>
                              {penawaranStatus.dpPercent > 0 &&
                                penawaranStatus.code !== 'lunas_100' &&
                                penawaranStatus.code !== 'dp_50' && (
                                  <span className="font-mono text-[10px] opacity-85">
                                    ({penawaranStatus.dpPercent}%)
                                  </span>
                                )}
                              <Edit3 className="w-3 h-3 opacity-60 shrink-0" />
                            </button>

                            {isSuperAdmin && (
                              <div>
                                <select
                                  value={
                                    penawaranStatus.returnedToPenawaran
                                      ? 'return_penawaran'
                                      : penawaranStatus.code === 'dp_lt_50_pending' ||
                                        penawaranStatus.code === 'dp_lt_50_approved' ||
                                        penawaranStatus.code === 'dp_gt_50'
                                      ? 'custom_dp'
                                      : penawaranStatus.code
                                  }
                                  onChange={(e) =>
                                    void handleSuperAdminPenawaranPreset(po, e.target.value)
                                  }
                                  aria-label={`Ubah status penawaran ${po.poNumber}`}
                                  className="w-full max-w-[195px] px-2 py-1 rounded-md border border-slate-300 bg-white text-[10px] font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                                >
                                  <option value="menunggu_dp">Menunggu Bayar DP (0%)</option>
                                  <option value="custom_dp">Input Nominal DP...</option>
                                  <option value="dp_50">DP 50% → Masuk SO</option>
                                  <option value="lunas_100">Lunas 100% → Masuk SO</option>
                                  <option value="acc_tanpa_dp">ACC Tanpa DP → Masuk SO</option>
                                  <option value="return_penawaran">Kembalikan ke Penawaran</option>
                                </select>
                              </div>
                            )}

                            {!isSuperAdmin &&
                              penawaranStatus.code === 'menunggu_dp' &&
                              !penawaranStatus.returnedToPenawaran && (
                                <div>
                                  <button
                                    type="button"
                                    onClick={() => openQuickStatusModal(po)}
                                    className="px-2 py-0.5 rounded border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 text-[10px] font-semibold cursor-pointer"
                                  >
                                    + Input DP / Masuk SO
                                  </button>
                                </div>
                              )}

                            {penawaranStatus.needsApproval ? (
                              <div className="space-y-1">
                                {!penawaranStatus.isFullyApproved && (
                                  <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">
                                    <AlertTriangle className="w-3 h-3 shrink-0 text-amber-600" />
                                    Butuh ACC Finance &amp; Owner
                                  </div>
                                )}
                                <div className="flex flex-wrap items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextFinance = !penawaranStatus.financeApproved;
                                      const willBeFullyApproved =
                                        nextFinance && penawaranStatus.ownerApproved;
                                      void updatePoQuickField(po.id, {
                                        financeApproved: nextFinance,
                                        ...(willBeFullyApproved && penawaranStatus.returnedToPenawaran
                                          ? { returnedToPenawaran: false }
                                          : {}),
                                      });
                                    }}
                                    className={`px-2 py-0.5 rounded border text-[10px] font-semibold cursor-pointer transition-colors ${
                                      penawaranStatus.financeApproved
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                                        : 'bg-white text-slate-600 border-slate-300 hover:bg-amber-50 hover:text-amber-800'
                                    }`}
                                    title="Klik untuk ubah status persetujuan Finance"
                                  >
                                    {penawaranStatus.financeApproved
                                      ? '✓ ACC Finance'
                                      : 'ACC Finance'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextOwner = !penawaranStatus.ownerApproved;
                                      const willBeFullyApproved =
                                        penawaranStatus.financeApproved && nextOwner;
                                      void updatePoQuickField(po.id, {
                                        ownerApproved: nextOwner,
                                        ...(willBeFullyApproved && penawaranStatus.returnedToPenawaran
                                          ? { returnedToPenawaran: false }
                                          : {}),
                                      });
                                    }}
                                    className={`px-2 py-0.5 rounded border text-[10px] font-semibold cursor-pointer transition-colors ${
                                      penawaranStatus.ownerApproved
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                                        : 'bg-white text-slate-600 border-slate-300 hover:bg-amber-50 hover:text-amber-800'
                                    }`}
                                    title="Klik untuk ubah status persetujuan Owner"
                                  >
                                    {penawaranStatus.ownerApproved ? '✓ ACC Owner' : 'ACC Owner'}
                                  </button>
                                </div>
                              </div>
                            ) : null}

                            {penawaranStatus.returnedToPenawaran && (
                              <div className="space-y-1">
                                <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">
                                  <RotateCcw className="w-3 h-3 shrink-0 text-amber-600" />
                                  Dikembalikan dari Sales Order
                                </div>
                                {(!penawaranStatus.needsApproval || penawaranStatus.isFullyApproved) &&
                                  penawaranStatus.code !== 'belum_persetujuan' &&
                                  penawaranStatus.code !== 'menunggu_dp' && (
                                    <div>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void updatePoQuickField(po.id, {
                                            returnedToPenawaran: false,
                                          })
                                        }
                                        className="px-2 py-0.5 rounded border border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-[10px] font-semibold cursor-pointer"
                                      >
                                        Kirim ke Sales Order
                                      </button>
                                    </div>
                                  )}
                              </div>
                            )}

                            {penawaranStatus.eligibleForSalesOrder && (
                              <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
                                <CheckCircle2 className="w-3 h-3" />
                                Masuk Sales Order
                              </div>
                            )}
                          </div>
                        </td>
                      )}

                      {/* Keterangan / Catatan Desain & Lampiran Gambar Sample per Produk */}
                      <td className="px-3 py-2.5 text-slate-600 max-w-[260px]">
                        {(designImagesByPoId[po.id] || []).length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                            {(designImagesByPoId[po.id] || []).map((img, imgIdx) => {
                              const linkedEntry =
                                typeof img.itemIndex === 'number'
                                  ? po.items[img.itemIndex]
                                  : undefined;
                              const linkedProd = linkedEntry?.itemId
                                ? itemsById[linkedEntry.itemId]
                                : undefined;
                              const prodLabel = linkedProd
                                ? linkedProd.name
                                : linkedEntry?.customItemName ||
                                  (typeof img.itemIndex === 'number'
                                    ? `Produk #${img.itemIndex + 1}`
                                    : 'Desain');
                              return (
                                <button
                                  key={img.id}
                                  type="button"
                                  onClick={() =>
                                    setLightboxImage({
                                      fileName: `${prodLabel} — ${img.fileName}`,
                                      dataUrl: img.dataUrl,
                                    })
                                  }
                                  className="group relative w-9 h-9 rounded-md overflow-hidden border border-slate-200 hover:border-blue-500 cursor-pointer shrink-0 bg-white"
                                  title={`${prodLabel} · Gambar #${imgIdx + 1}: ${img.fileName}`}
                                >
                                  <img
                                    src={img.dataUrl}
                                    alt={img.fileName}
                                    className="w-full h-full object-cover"
                                  />
                                  {typeof img.itemIndex === 'number' && po.items.length > 1 && (
                                    <span className="absolute bottom-0 right-0 px-1 bg-slate-900/75 text-white text-[9px] font-mono leading-tight">
                                      P{img.itemIndex + 1}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                        <div className="line-clamp-2" title={po.designNotes}>
                          {po.designNotes ||
                            ((designImagesByPoId[po.id] || []).length > 0 ? '' : '-')}
                        </div>
                      </td>

                      {/* Status PO Otomatis (+ Override Superadmin) */}
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="space-y-1 min-w-[175px]">
                          <button
                            type="button"
                            onClick={() => openQuickStatusModal(po)}
                            title="Klik untuk ubah status & DP"
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold hover:brightness-95 cursor-pointer ${autoStatus.badgeClass}`}
                          >
                            <span>{autoStatus.label}</span>
                            {isSuperAdmin && <Edit3 className="w-3 h-3 opacity-60 shrink-0" />}
                          </button>
                          {isSuperAdmin && (
                            <div>
                              <select
                                value={po.status || 'draft'}
                                onChange={(e) =>
                                  void updatePoStatus(po.id, e.target.value as PoStatus)
                                }
                                aria-label={`Ubah status PO ${po.poNumber}`}
                                className="w-full max-w-[170px] px-2 py-0.5 rounded-md border border-slate-200 bg-slate-50 text-[10px] font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                              >
                                <option value="draft">Draft (Penawaran)</option>
                                <option value="confirmed">Confirmed (Sales Order)</option>
                                <option value="in_production">In Production (Produksi)</option>
                                <option value="shipped">Shipped (Dikirim)</option>
                                <option value="completed">Completed (Selesai)</option>
                              </select>
                            </div>
                          )}
                          <div className="text-[10px] text-slate-500 font-mono">
                            Kirim: {formatNumber(autoStatus.deliveredQty)} /{' '}
                            {formatNumber(autoStatus.orderedQty)} Pcs
                          </div>
                          {autoStatus.titipGudangQty > 0 && (
                            <div className="text-[10px] font-semibold text-purple-700">
                              Titip Gudang Klien: {formatNumber(autoStatus.titipGudangQty)} Pcs
                            </div>
                          )}
                          {autoStatus.isMakloonMasuk ? (
                            <div className="text-[10px] space-y-0.5 pt-0.5 border-t border-slate-100">
                              <div className="font-semibold text-teal-800">
                                Tidak Perlu Purchasing Bahan
                              </div>
                              {autoStatus.customerMaterialReceived ? (
                                <div className="font-semibold text-emerald-700">
                                  Bahan Konsumen Diterima (HPP Rp0)
                                  {po.customerMaterialQty ? ` · ${formatNumber(po.customerMaterialQty)} Pcs` : ''}
                                </div>
                              ) : (
                                <div className="font-semibold text-amber-700">
                                  Menunggu Terima Bahan Konsumen di Inventory
                                </div>
                              )}
                              {autoStatus.jobOrderHpp > 0 && (
                                <div className="font-mono text-slate-600">
                                  HPP Subkon/SO: {formatIDR(autoStatus.jobOrderHpp)}
                                </div>
                              )}
                            </div>
                          ) : (
                            (autoStatus.procurementReady || autoStatus.jobOrderHpp > 0) && (
                              <div className="text-[10px] space-y-0.5 pt-0.5 border-t border-slate-100">
                                {autoStatus.procurementReady ? (
                                  <div className="font-semibold text-emerald-700">
                                    Bahan Baku Siap / Tiba
                                  </div>
                                ) : (
                                  <div className="font-semibold text-amber-700">
                                    Pengadaan Bahan Job-Order
                                  </div>
                                )}
                                {autoStatus.jobOrderHpp > 0 && (
                                  <div className="font-mono text-slate-600">
                                    HPP SO: {formatIDR(autoStatus.jobOrderHpp)}
                                  </div>
                                )}
                              </div>
                            )
                          )}
                        </div>
                      </td>

                      {/* Aksi */}
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          {isPenawaran && (
                            <button
                              type="button"
                              onClick={async () => {
                                await downloadPenawaranPdf({
                                  po,
                                  customer: cust,
                                  sales: po.salesId ? employeesById[po.salesId] : undefined,
                                  itemsById,
                                  designImages: designImagesByPoId[po.id] || [],
                                });
                                pushToast({
                                  title: 'PDF Penawaran Diunduh',
                                  description: po.poNumber,
                                  variant: 'success',
                                });
                              }}
                              className="p-1.5 rounded-lg text-slate-600 hover:bg-emerald-50 hover:text-emerald-700 cursor-pointer"
                              title="Download PDF Penawaran"
                            >
                              <FileDown className="w-4 h-4" />
                            </button>
                          )}
                          {!isPenawaran && (
                            <button
                              type="button"
                              onClick={() => {
                                void updatePoQuickField(po.id, {
                                  returnedToPenawaran: true,
                                  financeApproved: false,
                                  ownerApproved: false,
                                });
                                pushToast({
                                  title: 'Dikembalikan ke Penawaran',
                                  description: `${po.poNumber} dipindahkan kembali ke menu Buat Penawaran.`,
                                  variant: 'info',
                                });
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 text-[11px] font-semibold cursor-pointer"
                              title="Kembalikan ke Penawaran"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Kembalikan ke Penawaran
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditModal(po)}
                            className="p-1.5 rounded-lg text-slate-600 hover:bg-blue-50 hover:text-blue-600 cursor-pointer"
                            title={isPenawaran ? 'Edit Penawaran' : 'Edit Sales Order'}
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          {!isPenawaran && cust && (cust.brandOutlets?.length || 0) > 1 && (
                            <button
                              type="button"
                              onClick={() => openDuplicateForOtherBrand(po)}
                              className="p-1.5 rounded-lg text-slate-600 hover:bg-emerald-50 hover:text-emerald-600 cursor-pointer"
                              title="Buat Order Baru untuk Brand Lain dari Customer Ini"
                            >
                              <Copy className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void deleteCustomerPo(po.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                            title={isPenawaran ? 'Hapus Penawaran' : 'Hapus Sales Order'}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Input / Edit Penawaran atau Sales Order */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
            <div className="flex items-center justify-between px-6 py-4 bg-[#123b5d] text-white shrink-0">
              <div>
                <h3 className="text-base font-bold text-white">
                  {editingPo
                    ? isPenawaran
                      ? 'Edit Penawaran'
                      : 'Edit Sales Order'
                    : isPenawaran
                    ? 'Buat Penawaran Baru'
                    : 'Input Sales Order Baru'}
                </h3>
                <p className="text-[11px] text-blue-100 mt-0.5">
                  {isPenawaran
                    ? 'Status Penawaran dihitung otomatis dari Total Penawaran & DP masuk; data produk otomatis terhubung dengan Master Barang.'
                    : 'Detail pesanan Sales Order yang terhubung dengan Master Data & proses produksi.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-blue-100 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              className="flex-1 min-h-0 flex flex-col overflow-hidden text-xs"
              onSubmit={async (e) => {
                e.preventDefault();
                if (savingPo) return;
                setSavingPo(true);
                try {
                  const normalizedItems = poForm.items.map((it) => {
                    const isOffset = it.poCategory === 'Offset & Printing';
                    return {
                      itemId: isOffset ? '' : it.itemId,
                      qty: Number(it.qty) || 0,
                      price: Number(it.price) || 0,
                      ...(it.poCategory ? { poCategory: it.poCategory } : {}),
                      ...(it.printSides ? { printSides: it.printSides } : {}),
                      ...(it.artikel.trim() ? { artikel: it.artikel.trim() } : {}),
                      ...(isOffset && it.customItemName.trim()
                        ? { customItemName: it.customItemName.trim() }
                        : {}),
                    };
                  });
                  const dpVal = Number(poForm.dpAmount) || 0;
                  const resolvedPayStatus: PoPaymentStatus = isPenawaran
                    ? dpVal >= formTotal && formTotal > 0
                      ? 'Lunas'
                      : dpVal > 0
                      ? 'DP Masuk'
                      : 'Belum Bayar'
                    : poForm.paymentStatus ||
                      (dpVal >= formTotal && formTotal > 0
                        ? 'Lunas'
                        : dpVal > 0
                        ? 'DP Masuk'
                        : 'Belum Bayar');
                  const combinedArtikel = normalizedItems
                    .map((i) => i.artikel || '')
                    .filter(Boolean)
                    .join(', ');
                  const submitStatus = computePenawaranStatus({
                    totalAmount: formTotal,
                    dpAmount: dpVal,
                    financeApproved: poForm.financeApproved,
                    ownerApproved: poForm.ownerApproved,
                  });

                  const allRowDesignDrafts = poForm.items.flatMap((row, rowIdx) =>
                    row.designDrafts.map((d) => ({
                      id: d.id,
                      itemIndex: rowIdx,
                      ...(row.itemId ? { itemId: row.itemId } : {}),
                      fileName: d.fileName,
                      dataUrl: d.dataUrl,
                    }))
                  );

                  await saveCustomerPo(
                    {
                      poNumber: poForm.poNumber,
                      orderType: poForm.orderType,
                      requiresPurchasing: poForm.orderType !== 'makloon_masuk',
                      customerId: poForm.customerId,
                      picName: poForm.picName,
                      brandName: poForm.brandName,
                      artikel: combinedArtikel,
                      salesId: poForm.salesId,
                      poCategory: (normalizedItems[0]?.poCategory || 'Cetak Datar') as PoCategory,
                      items: normalizedItems,
                      totalAmount: formTotal,
                      dpAmount: dpVal,
                      dpDate: poForm.dpDate,
                      paymentStatus: resolvedPayStatus,
                      poDate: poForm.poDate,
                      dueDate: poForm.dueDate,
                      designNotes: poForm.designNotes,
                      status: editingPo ? editingPo.status : 'draft',
                      financeApproved: poForm.financeApproved,
                      ownerApproved: poForm.ownerApproved,
                      returnedToPenawaran: false,
                    },
                    editingPo?.id,
                    allRowDesignDrafts
                  );

                  if (submitStatus.needsApproval && !submitStatus.isFullyApproved) {
                    pushToast({
                      title: 'Meminta Persetujuan Finance & Owner',
                      description: `DP ${submitStatus.dpPercent}% (< 50%). Penawaran membutuhkan persetujuan Finance dan Owner sebelum masuk ke Sales Order.`,
                      variant: 'warning',
                    });
                  }
                  setModalOpen(false);
                } finally {
                  setSavingPo(false);
                }
              }}
            >
              <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-4">
                {/* Jenis Order: Order Reguler vs Makloon Masuk */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                  <label className="block font-bold text-slate-800">
                    Jenis Order / Sumber Bahan Baku
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label
                      className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                        poForm.orderType === 'regular'
                          ? 'bg-blue-50 border-blue-400 text-blue-950'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="poOrderType"
                        value="regular"
                        checked={poForm.orderType === 'regular'}
                        onChange={() => setPoForm({ ...poForm, orderType: 'regular' })}
                        className="mt-0.5 text-blue-600 focus:ring-blue-500"
                      />
                      <div>
                        <div className="font-bold">Order Reguler (Bahan dari WJP)</div>
                        <div className="text-[11px] opacity-80">
                          Pengadaan bahan baku melalui modul Purchasing / stok gudang WJP.
                        </div>
                      </div>
                    </label>

                    <label
                      className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                        poForm.orderType === 'makloon_masuk'
                          ? 'bg-teal-50 border-teal-400 text-teal-950'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="poOrderType"
                        value="makloon_masuk"
                        checked={poForm.orderType === 'makloon_masuk'}
                        onChange={() => setPoForm({ ...poForm, orderType: 'makloon_masuk' })}
                        className="mt-0.5 text-teal-600 focus:ring-teal-500"
                      />
                      <div>
                        <div className="font-bold">
                          Makloon Masuk (Barang Konsumen Dicetak di WJP)
                        </div>
                        <div className="text-[11px] opacity-80">
                          Tidak memerlukan Purchasing bahan baku · Bahan titipan dicatat di Inventory (HPP Rp0).
                        </div>
                      </div>
                    </label>
                  </div>

                  {poForm.orderType === 'makloon_masuk' && (
                    <div className="bg-teal-100/70 border border-teal-300 rounded-lg px-3 py-2 text-[11px] text-teal-950 font-medium">
                      SO ini ditandai <strong>Tidak Memerlukan Purchasing Bahan Baku</strong>. Silakan gunakan tombol{' '}
                      <strong>&quot;Terima Bahan Konsumen ke Gudang&quot;</strong> di modul Inventory untuk mencatat stok titipan konsumen bernilai <strong>HPP Rp0</strong> sebelum lanjut ke proses Mockup &amp; SPK.
                    </div>
                  )}
                </div>

                {/* Baris 1: No. Penawaran / PO, Tanggal, Estimasi Kirim */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {isPenawaran ? 'No. Penawaran' : 'No. PO'}
                    </label>
                    <input
                      required
                      value={poForm.poNumber}
                      onChange={(e) =>
                        setPoForm({ ...poForm, poNumber: e.target.value.toUpperCase() })
                      }
                      placeholder={isPenawaran ? 'PNW/WJP/001/01/2026' : 'PO/WJP/001/01/2026'}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono bg-slate-50 font-semibold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {isPenawaran ? 'Tanggal Penawaran' : 'Tanggal PO'}
                    </label>
                    <input
                      type="date"
                      required
                      value={poForm.poDate}
                      onChange={(e) => setPoForm({ ...poForm, poDate: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Estimasi Kirim
                    </label>
                    <input
                      type="date"
                      required
                      value={poForm.dueDate}
                      onChange={(e) => setPoForm({ ...poForm, dueDate: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                </div>

                {/* Baris 2: Nama CS, Brand (Search / Suggestion dari Master Konsumen), Nama PIC (Manual) */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Nama CS (Master Karyawan)
                      </label>
                      <select
                        value={poForm.salesId}
                        onChange={(e) => setPoForm({ ...poForm, salesId: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                      >
                        <option value="">-- Pilih Nama CS --</option>
                        {csEmployees.map((emp) => (
                          <option key={emp.id} value={emp.id}>
                            {emp.name} ({emp.roleTitle})
                          </option>
                        ))}
                      </select>
                      {csEmployees.length === 0 && (
                        <div className="text-[11px] text-amber-700 mt-1">
                          Belum ada data di Master Karyawan.
                        </div>
                      )}
                    </div>

                    <div ref={brandPickerRef} className="relative">
                      <label className="block font-semibold text-slate-700 mb-1">
                        Brand ({brandDirectory.length} Terdaftar)
                      </label>
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          required
                          value={poForm.brandName}
                          onFocus={() => setBrandDropdownOpen(true)}
                          onChange={(e) => {
                            const typed = e.target.value;
                            const exact = brandDirectory.find(
                              (b) => b.brandName.toLowerCase() === typed.trim().toLowerCase()
                            );
                            setPoForm({
                              ...poForm,
                              brandName: typed,
                              customerId: exact ? exact.customerId : '',
                            });
                            setBrandDropdownOpen(true);
                          }}
                          placeholder="Cari / ketik nama Brand..."
                          className="w-full pl-8 pr-7 py-2 border border-slate-200 rounded-lg bg-white font-semibold text-blue-800 placeholder:font-normal placeholder:text-slate-400"
                        />
                        {poForm.brandName && (
                          <button
                            type="button"
                            onClick={() => {
                              setPoForm({ ...poForm, brandName: '', customerId: '' });
                              setBrandDropdownOpen(true);
                            }}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                            title="Hapus pilihan brand"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {brandDropdownOpen && (
                        <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg max-h-56 overflow-y-auto divide-y divide-slate-100">
                          {filteredBrandSuggestions.length === 0 ? (
                            <div className="px-3 py-2.5 text-[11px] text-slate-500">
                              Brand &quot;{poForm.brandName}&quot; tidak ditemukan di Master Konsumen. Tetap dapat disimpan sebagai Brand baru.
                            </div>
                          ) : (
                            filteredBrandSuggestions.map((opt, bIdx) => (
                              <button
                                key={`${opt.customerId}-${opt.brandName}-${bIdx}`}
                                type="button"
                                onMouseDown={(ev) => {
                                  ev.preventDefault();
                                  setPoForm({
                                    ...poForm,
                                    brandName: opt.brandName,
                                    customerId: opt.customerId,
                                  });
                                  setBrandDropdownOpen(false);
                                }}
                                className="w-full text-left px-3 py-2 hover:bg-blue-50 transition-colors cursor-pointer"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-bold text-blue-800 text-xs">
                                    {opt.brandName}
                                  </span>
                                  {opt.phone && (
                                    <span className="font-mono text-[10px] text-emerald-700">
                                      {opt.phone}
                                    </span>
                                  )}
                                </div>
                                {opt.address && (
                                  <div className="text-[10px] text-slate-500 truncate mt-0.5">
                                    {opt.address}
                                  </div>
                                )}
                              </button>
                            ))
                          )}
                        </div>
                      )}

                      {selectedBrandOutlet?.address && (
                        <div className="text-[11px] text-slate-500 mt-1 truncate">
                          Alamat: {selectedBrandOutlet.address}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Nama PIC
                      </label>
                      <input
                        required
                        value={poForm.picName}
                        onChange={(e) => setPoForm({ ...poForm, picName: e.target.value })}
                        placeholder="Ketik nama PIC secara manual..."
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-slate-900"
                      />
                    </div>
                  </div>

                  {/* Auto-populated Contact Strip from Master Konsumen (based on selected Brand) */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80 text-[11px] text-slate-600">
                    <div className="flex items-center gap-2">
                      <Phone className="w-3.5 h-3.5 text-emerald-600" />
                      <span className="font-semibold text-slate-700">No. WhatsApp / Kontak:</span>
                      <span className="font-mono font-bold text-slate-900">
                        {selectedCustomer?.phone || '-'}
                      </span>
                      {selectedCustomer?.secondPhone && (
                        <span className="font-mono text-slate-500">
                          (Alt: {selectedCustomer.secondPhone})
                        </span>
                      )}
                    </div>
                    {selectedCustomer?.databaseHp && (
                      <span className="font-mono text-slate-500">
                        DB HP: {selectedCustomer.databaseHp}
                      </span>
                    )}
                  </div>
                </div>

                {/* Baris 3: Produk Dipesan (Kategorisasi Dropdown Master Barang) */}
                <div className="space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <label className="font-bold text-slate-800 block">
                        Produk Dipesan
                      </label>
                      <span className="text-[11px] text-slate-500">
                        Pilih Kategori Order → Kategori Barang → Jenis Barang → Nama Barang dari Master Barang.
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={productSearchFilter}
                        onChange={(e) => setProductSearchFilter(e.target.value)}
                        placeholder="Cari kode / nama / ukuran..."
                        className="px-3 py-1.5 border border-slate-200 rounded-lg text-[11px] w-48"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setRowProductFilters((prev) => [
                            ...prev,
                            { kategori: 'ALL', jenisProduk: 'ALL' },
                          ]);
                          setPoForm({
                            ...poForm,
                            items: [
                              ...poForm.items,
                              {
                                itemId: '',
                                qty: '',
                                price: '',
                                poCategory: '',
                                printSides: '',
                                artikel: '',
                                customItemName: '',
                                designDrafts: [],
                              },
                            ],
                          });
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 font-semibold hover:bg-blue-100 cursor-pointer shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Tambah Produk
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    {poForm.items.map((row, idx) => {
                      const rowFilter = rowProductFilters[idx] || {
                        kategori: 'ALL',
                        jenisProduk: 'ALL',
                      };

                      const rowJenisOptions = Array.from(
                        new Set(
                          masterProducts
                            .filter(
                              (p) =>
                                rowFilter.kategori === 'ALL' ||
                                (p.kategori || '').trim().toUpperCase() === rowFilter.kategori
                            )
                            .map((p) => (p.jenisProduk || '').trim().toUpperCase())
                            .filter(Boolean)
                        )
                      ).sort();

                      const rowFilteredProducts = filteredModalProducts.filter((p) => {
                        const kat = (p.kategori || '').trim().toUpperCase();
                        const jenis = (p.jenisProduk || '').trim().toUpperCase();
                        const matchKat = rowFilter.kategori === 'ALL' || kat === rowFilter.kategori;
                        const matchJenis =
                          rowFilter.jenisProduk === 'ALL' || jenis === rowFilter.jenisProduk;
                        return matchKat && matchJenis;
                      });

                      const selectedRowProduct = itemsById[row.itemId];
                      const matchesCurrentFilter =
                        selectedRowProduct &&
                        rowFilteredProducts.some((p) => p.id === selectedRowProduct.id);
                      const rowOptions =
                        selectedRowProduct && !matchesCurrentFilter
                          ? [selectedRowProduct, ...rowFilteredProducts]
                          : rowFilteredProducts;

                      const lineSubtotal = (Number(row.qty) || 0) * (Number(row.price) || 0);
                      const isOffsetPrinting = row.poCategory === 'Offset & Printing';

                      return (
                        <div
                          key={idx}
                          className="bg-slate-50/80 border border-slate-200 rounded-xl p-3 space-y-2.5"
                        >
                          {/* Baris Cascading Dropdown: Kategori Order -> Kategori Barang -> Jenis Barang -> Nama Barang */}
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                            <div className="sm:col-span-3">
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                Kategori Order
                              </label>
                              <select
                                required
                                value={row.poCategory}
                                onChange={(e) => {
                                  const nextCat = e.target.value as PoCategory | '';
                                  const nextOffset = nextCat === 'Offset & Printing';
                                  const wasOffset = row.poCategory === 'Offset & Printing';
                                  const next = [...poForm.items];
                                  next[idx] = {
                                    ...next[idx],
                                    poCategory: nextCat,
                                    ...(nextOffset
                                      ? { itemId: '' }
                                      : wasOffset
                                      ? { customItemName: '' }
                                      : {}),
                                  };
                                  setPoForm({ ...poForm, items: next });
                                  if (nextOffset) {
                                    setRowProductFilters((prev) => {
                                      const nextFilters = [...prev];
                                      nextFilters[idx] = {
                                        kategori: 'LAINNYA',
                                        jenisProduk: 'LAINNYA',
                                      };
                                      return nextFilters;
                                    });
                                  } else if (wasOffset) {
                                    setRowProductFilters((prev) => {
                                      const nextFilters = [...prev];
                                      nextFilters[idx] = { kategori: 'ALL', jenisProduk: 'ALL' };
                                      return nextFilters;
                                    });
                                  }
                                }}
                                className="w-full px-2.5 py-2 border border-slate-200 rounded-lg bg-white text-xs font-semibold text-slate-800"
                              >
                                <option value="">-- Pilih Kategori Order --</option>
                                {PO_CATEGORIES.map((cat) => (
                                  <option key={cat} value={cat}>
                                    {cat}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="sm:col-span-3">
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                Kategori Barang
                              </label>
                              {isOffsetPrinting ? (
                                <select
                                  disabled
                                  value="LAINNYA"
                                  className="w-full px-2.5 py-2 border border-slate-200 rounded-lg bg-slate-100 text-xs font-semibold text-slate-700 cursor-not-allowed"
                                >
                                  <option value="LAINNYA">LAINNYA</option>
                                </select>
                              ) : (
                                <select
                                  value={rowFilter.kategori}
                                  onChange={(e) => {
                                    const nextKat = e.target.value;
                                    setRowProductFilters((prev) => {
                                      const next = [...prev];
                                      next[idx] = { kategori: nextKat, jenisProduk: 'ALL' };
                                      return next;
                                    });
                                    const candidates = filteredModalProducts.filter(
                                      (p) =>
                                        nextKat === 'ALL' ||
                                        (p.kategori || '').trim().toUpperCase() === nextKat
                                    );
                                    const currentValid =
                                      !row.itemId || candidates.some((p) => p.id === row.itemId);
                                    if (!currentValid) {
                                      const nextItems = [...poForm.items];
                                      nextItems[idx] = {
                                        ...nextItems[idx],
                                        itemId: '',
                                      };
                                      setPoForm({ ...poForm, items: nextItems });
                                    }
                                  }}
                                  className="w-full px-2.5 py-2 border border-slate-200 rounded-lg bg-white text-xs font-medium text-slate-800"
                                >
                                  <option value="ALL">Semua Kategori ({availableProductCategories.length})</option>
                                  {availableProductCategories.map((kat) => (
                                    <option key={kat} value={kat}>
                                      {kat}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>

                            <div className="sm:col-span-3">
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                Jenis Barang
                              </label>
                              {isOffsetPrinting ? (
                                <select
                                  disabled
                                  value="LAINNYA"
                                  className="w-full px-2.5 py-2 border border-slate-200 rounded-lg bg-slate-100 text-xs font-semibold text-slate-700 cursor-not-allowed"
                                >
                                  <option value="LAINNYA">LAINNYA</option>
                                </select>
                              ) : (
                                <select
                                  value={rowFilter.jenisProduk}
                                  onChange={(e) => {
                                    const nextJenis = e.target.value;
                                    setRowProductFilters((prev) => {
                                      const next = [...prev];
                                      next[idx] = {
                                        kategori: rowFilter.kategori,
                                        jenisProduk: nextJenis,
                                      };
                                      return next;
                                    });
                                    const candidates = filteredModalProducts.filter((p) => {
                                      const kat = (p.kategori || '').trim().toUpperCase();
                                      const jenis = (p.jenisProduk || '').trim().toUpperCase();
                                      return (
                                        (rowFilter.kategori === 'ALL' ||
                                          kat === rowFilter.kategori) &&
                                        (nextJenis === 'ALL' || jenis === nextJenis)
                                      );
                                    });
                                    const currentValid =
                                      !row.itemId || candidates.some((p) => p.id === row.itemId);
                                    if (!currentValid) {
                                      const nextItems = [...poForm.items];
                                      nextItems[idx] = {
                                        ...nextItems[idx],
                                        itemId: '',
                                      };
                                      setPoForm({ ...poForm, items: nextItems });
                                    }
                                  }}
                                  className="w-full px-2.5 py-2 border border-slate-200 rounded-lg bg-white text-xs font-medium text-slate-800"
                                >
                                  <option value="ALL">Semua Jenis ({rowJenisOptions.length})</option>
                                  {rowJenisOptions.map((jenis) => (
                                    <option key={jenis} value={jenis}>
                                      {jenis}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>

                            <div className="sm:col-span-3">
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                {isOffsetPrinting
                                  ? 'Nama Barang (Input Manual)'
                                  : `Nama Barang (${rowFilteredProducts.length} tersedia)`}
                              </label>
                              {isOffsetPrinting ? (
                                <input
                                  type="text"
                                  required
                                  maxLength={180}
                                  value={row.customItemName}
                                  onChange={(e) => {
                                    const next = [...poForm.items];
                                    next[idx] = {
                                      ...next[idx],
                                      customItemName: e.target.value,
                                    };
                                    setPoForm({ ...poForm, items: next });
                                  }}
                                  placeholder="Ketik nama barang manual..."
                                  className="w-full px-2.5 py-2 border border-blue-300 rounded-lg bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                />
                              ) : (
                                <select
                                  required
                                  value={row.itemId}
                                  onChange={(e) => {
                                    const prod = itemsById[e.target.value];
                                    const next = [...poForm.items];
                                    next[idx] = {
                                      ...next[idx],
                                      itemId: e.target.value,
                                    };
                                    setPoForm({ ...poForm, items: next });
                                    if (prod) {
                                      setRowProductFilters((prev) => {
                                        const nextFilters = [...prev];
                                        nextFilters[idx] = {
                                          kategori:
                                            rowFilter.kategori === 'ALL'
                                              ? (prod.kategori || 'ALL').trim().toUpperCase()
                                              : rowFilter.kategori,
                                          jenisProduk:
                                            rowFilter.jenisProduk === 'ALL'
                                              ? (prod.jenisProduk || 'ALL').trim().toUpperCase()
                                              : rowFilter.jenisProduk,
                                        };
                                        return nextFilters;
                                      });
                                    }
                                  }}
                                  className="w-full px-2.5 py-2 border border-slate-200 rounded-lg bg-white text-xs font-semibold text-slate-900"
                                >
                                  <option value="">-- Pilih Nama Barang --</option>
                                  {rowOptions.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.name}
                                      {p.ukuran && p.ukuran !== '-' ? ` (Uk. ${p.ukuran})` : ''} —{' '}
                                      {p.sku}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>
                          </div>

                          {/* Baris Artikel, Jenis Cetakan, Qty, Harga Satuan */}
                          <div className="grid grid-cols-12 gap-2.5 items-end pt-1">
                            <div className="col-span-12 sm:col-span-4">
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                Artikel{' '}
                                <span className="font-normal text-slate-400">(Opsional)</span>
                              </label>
                              <input
                                type="text"
                                value={row.artikel}
                                onChange={(e) => {
                                  const next = [...poForm.items];
                                  next[idx] = {
                                    ...next[idx],
                                    artikel: e.target.value,
                                  };
                                  setPoForm({ ...poForm, items: next });
                                }}
                                placeholder="Ketik artikel manual..."
                                maxLength={150}
                                className="w-full px-2.5 py-2 border border-slate-200 rounded-lg bg-white text-xs text-slate-900"
                              />
                            </div>

                            <div className="col-span-6 sm:col-span-3">
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                Jenis Cetakan
                              </label>
                              <select
                                required
                                value={row.printSides}
                                onChange={(e) => {
                                  const next = [...poForm.items];
                                  next[idx] = {
                                    ...next[idx],
                                    printSides: e.target.value as PrintSidesType | '',
                                  };
                                  setPoForm({ ...poForm, items: next });
                                }}
                                className="w-full px-2.5 py-2 border border-slate-200 rounded-lg bg-white text-xs font-medium text-slate-800"
                              >
                                <option value="">-- Pilih Cetakan --</option>
                                <option value="1 Sisi">1 Sisi</option>
                                <option value="2 Sisi">2 Sisi</option>
                                <option value="3 Sisi">3 Sisi</option>
                                <option value="4 Sisi">4 Sisi</option>
                                <option value="Full Color">Full Color</option>
                                <option value="Custom">Custom</option>
                              </select>
                            </div>

                            <div className="col-span-6 sm:col-span-2">
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                Qty ({selectedRowProduct?.unit || 'Pcs'})
                              </label>
                              <input
                                type="number"
                                min={1}
                                required
                                value={row.qty}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  const next = [...poForm.items];
                                  next[idx] = {
                                    ...next[idx],
                                    qty: val === '' ? '' : Number(val),
                                  };
                                  setPoForm({ ...poForm, items: next });
                                }}
                                placeholder="Isi Qty manual"
                                className="w-full px-2.5 py-2 border border-slate-200 rounded-lg bg-white font-mono text-right"
                              />
                            </div>

                            <div className="col-span-12 sm:col-span-3">
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                Harga Satuan (Rp)
                              </label>
                              <input
                                type="number"
                                min={0}
                                required
                                value={row.price}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  const next = [...poForm.items];
                                  next[idx] = {
                                    ...next[idx],
                                    price: val === '' ? '' : Number(val),
                                  };
                                  setPoForm({ ...poForm, items: next });
                                }}
                                placeholder="Isi harga manual"
                                className="w-full px-2.5 py-2 border border-slate-200 rounded-lg bg-white font-mono text-right"
                              />
                            </div>
                          </div>

                          {/* Upload Gambar Sample / Desain per Produk (Bisa Lebih Dari 1 Gambar) */}
                          <div className="bg-blue-50/60 border border-blue-200/80 rounded-lg p-2.5 space-y-2">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 text-[11px]">
                                <ImagePlus className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                <span className="font-semibold text-slate-800">
                                  Gambar Sample Produk #{idx + 1} ({row.designDrafts.length} Gambar)
                                </span>
                                <span className="text-slate-500 hidden sm:inline">
                                  · Bisa upload lebih dari 1 gambar
                                </span>
                              </div>
                              <div>
                                <input
                                  ref={(el) => {
                                    rowDesignInputRefs.current[idx] = el;
                                  }}
                                  type="file"
                                  accept="image/*"
                                  multiple
                                  onChange={(e) =>
                                    void handleDesignFilesChange(idx, e.target.files)
                                  }
                                  className="hidden"
                                />
                                <button
                                  type="button"
                                  disabled={uploadingDesign}
                                  onClick={() => rowDesignInputRefs.current[idx]?.click()}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-blue-600 text-white text-[11px] font-semibold hover:bg-blue-700 disabled:opacity-60 transition-colors cursor-pointer"
                                >
                                  <Upload className="w-3 h-3" />
                                  {uploadingDesign
                                    ? 'Memproses...'
                                    : row.designDrafts.length > 0
                                    ? 'Tambah Gambar Sample'
                                    : 'Upload Gambar Sample'}
                                </button>
                              </div>
                            </div>

                            {row.designDrafts.length > 0 && (
                              <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-2 pt-0.5">
                                {row.designDrafts.map((img, imgIdx) => (
                                  <div
                                    key={`${img.fileName}-${imgIdx}`}
                                    className="group relative bg-white border border-slate-200 rounded-lg overflow-hidden"
                                  >
                                    <div className="aspect-square bg-slate-100 relative overflow-hidden">
                                      <img
                                        src={img.dataUrl}
                                        alt={img.fileName}
                                        className="w-full h-full object-cover"
                                      />
                                      <div className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/35 transition-colors flex items-center justify-center gap-1 opacity-0 group-hover:opacity-100">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setLightboxImage({
                                              fileName: `Produk #${idx + 1} — ${img.fileName}`,
                                              dataUrl: img.dataUrl,
                                            })
                                          }
                                          className="p-1 rounded-full bg-white text-slate-800 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
                                          title="Perbesar Gambar"
                                        >
                                          <Eye className="w-3 h-3" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const nextItems = [...poForm.items];
                                            nextItems[idx] = {
                                              ...nextItems[idx],
                                              designDrafts: nextItems[idx].designDrafts.filter(
                                                (_, i) => i !== imgIdx
                                              ),
                                            };
                                            setPoForm({ ...poForm, items: nextItems });
                                          }}
                                          className="p-1 rounded-full bg-white text-rose-600 hover:bg-rose-50 cursor-pointer"
                                          title="Hapus Gambar"
                                        >
                                          <Trash2 className="w-3 h-3" />
                                        </button>
                                      </div>
                                      <span className="absolute top-1 left-1 px-1 py-0.5 rounded bg-slate-900/75 text-white text-[9px] font-mono font-bold">
                                        #{imgIdx + 1}
                                      </span>
                                    </div>
                                    <div
                                      className="px-1.5 py-0.5 text-[10px] text-slate-600 truncate bg-white border-t border-slate-100"
                                      title={img.fileName}
                                    >
                                      {img.fileName}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center justify-between pt-2 border-t border-slate-200/70">
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] text-slate-500">Subtotal Item:</span>
                              <span className="font-mono font-bold text-slate-900 text-xs">
                                {formatIDR(lineSubtotal)}
                              </span>
                            </div>
                            {poForm.items.length > 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setRowProductFilters((prev) =>
                                    prev.filter((_, i) => i !== idx)
                                  );
                                  setPoForm({
                                    ...poForm,
                                    items: poForm.items.filter((_, i) => i !== idx),
                                  });
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"
                                title="Hapus Item"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Hapus Item
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Baris 4: Pembayaran DP, Tanggal DP, Status Penawaran Otomatis / Status Pembayaran */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Nominal DP (Rp)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={poForm.dpAmount}
                      placeholder="0"
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw === '') {
                          setPoForm({
                            ...poForm,
                            dpAmount: '',
                            paymentStatus: poForm.paymentStatus || '',
                          });
                          return;
                        }
                        const val = Math.max(0, Number(raw));
                        const nextPay: PoPaymentStatus =
                          val >= formTotal && formTotal > 0
                            ? 'Lunas'
                            : val > 0
                            ? 'DP Masuk'
                            : 'Belum Bayar';
                        setPoForm({
                          ...poForm,
                          dpAmount: val,
                          paymentStatus: nextPay,
                        });
                      }}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Tanggal DP Masuk
                    </label>
                    <input
                      type="date"
                      value={poForm.dpDate}
                      onChange={(e) => setPoForm({ ...poForm, dpDate: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Status Penawaran (Otomatis)
                    </label>
                    <div
                      className={`w-full px-3 py-2 rounded-lg border font-semibold flex items-center justify-between ${formPenawaranStatus.badgeClass}`}
                    >
                      <span>{formPenawaranStatus.label}</span>
                      {formPenawaranStatus.dpPercent > 0 && (
                        <span className="font-mono text-[11px]">
                          {formPenawaranStatus.dpPercent}%
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Alert Persetujuan Finance & Owner untuk DP < 50% */}
                {formPenawaranStatus.needsApproval && (
                  <div
                    role="alert"
                    className={`rounded-xl border p-3.5 space-y-2.5 ${
                      formPenawaranStatus.isFullyApproved
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-amber-50 border-amber-300 text-amber-950'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          formPenawaranStatus.isFullyApproved
                            ? 'text-emerald-600'
                            : 'text-amber-600'
                        }`}
                      />
                      <div>
                        <div className="font-bold">
                          {formPenawaranStatus.isFullyApproved
                            ? `Persetujuan DP < 50% (${formPenawaranStatus.dpPercent}%) Lengkap — Siap Masuk Sales Order`
                            : `Alert: DP Kurang dari 50% (${formPenawaranStatus.dpPercent}%) Meminta Persetujuan Finance & Owner`}
                        </div>
                        <div className="text-[11px] opacity-90 mt-0.5">
                          Sesuai ketentuan, DP di bawah 50% wajib mendapat persetujuan dari Finance dan Owner sebelum otomatis pindah ke menu Sales Order.
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 pl-6">
                      <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={poForm.financeApproved}
                          onChange={(e) =>
                            setPoForm({ ...poForm, financeApproved: e.target.checked })
                          }
                          className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                        />
                        <span>Disetujui Finance</span>
                      </label>

                      <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={poForm.ownerApproved}
                          onChange={(e) =>
                            setPoForm({ ...poForm, ownerApproved: e.target.checked })
                          }
                          className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                        />
                        <span>Disetujui Owner</span>
                      </label>
                    </div>
                  </div>
                )}

                {/* Baris 5: Keterangan / Catatan Desain */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Keterangan / Catatan Desain
                  </label>
                  <input
                    value={poForm.designNotes}
                    onChange={(e) => setPoForm({ ...poForm, designNotes: e.target.value })}
                    placeholder="Contoh: Cetak 2 warna Pantone, posisi logo tengah, finishing laminasi doff"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              {/* Footer Modal Pinned */}
              <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
                <div className="flex flex-wrap items-center gap-4 font-mono">
                  <div>
                    <span className="text-slate-500 font-sans">
                      {isPenawaran ? 'Total Penawaran: ' : 'Total PO: '}
                    </span>
                    <span className="font-bold text-slate-900">{formatIDR(formTotal)}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 font-sans">Sisa Tagihan: </span>
                    <span className="font-bold text-rose-700">{formatIDR(formRemaining)}</span>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={savingPo || uploadingDesign}
                    className="px-5 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                  >
                    {savingPo
                      ? isPenawaran
                        ? 'Menyimpan Penawaran...'
                        : 'Menyimpan Sales Order...'
                      : isPenawaran
                      ? 'Simpan Penawaran'
                      : 'Simpan Sales Order'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Lightbox Preview Gambar Desain */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/80 flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-3xl w-full overflow-hidden shadow-2xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3 bg-[#123b5d] text-white">
              <span className="text-xs font-semibold truncate">{lightboxImage.fileName}</span>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                className="p-1 text-blue-100 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-slate-100 flex items-center justify-center max-h-[75vh] overflow-auto p-4">
              <img
                src={lightboxImage.dataUrl}
                alt={lightboxImage.fileName}
                className="max-w-full max-h-[68vh] object-contain rounded-lg shadow-sm"
              />
            </div>
          </div>
        </div>
      )}
      {/* Modal: Quick Input DP & Ubah Status Penawaran / SO */}
      {quickStatusPo && (() => {
        const total = Math.max(0, Number(quickStatusPo.totalAmount) || 0);
        const parsedDp = Math.max(0, Number(String(quickDpAmount).replace(/[^\d.]/g, '')) || 0);
        const sisa = Math.max(0, total - parsedDp);
        const preview = computePenawaranStatus({
          totalAmount: total,
          dpAmount: parsedDp,
          financeApproved: quickFinanceApproved,
          ownerApproved: quickOwnerApproved,
          returnedToPenawaran: quickReturned,
        });
        const cust = partnersById[quickStatusPo.customerId];

        return (
          <div
            className="fixed inset-0 z-[55] bg-slate-900/55 flex items-center justify-center p-4"
            onClick={() => !savingQuickStatus && setQuickStatusPo(null)}
          >
            <div
              className="bg-white border border-slate-200 rounded-2xl max-w-md w-full shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-3.5 bg-[#123b5d] text-white flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold truncate">
                    Ubah Status &amp; Input DP
                  </h3>
                  <p className="text-[11px] text-blue-100 truncate">
                    {quickStatusPo.poNumber} · {cust?.name || quickStatusPo.brandName || '-'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={savingQuickStatus}
                  onClick={() => setQuickStatusPo(null)}
                  className="p-1 text-blue-100 hover:text-white cursor-pointer"
                  aria-label="Tutup modal status"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div>
                    <div className="text-[10px] font-semibold text-slate-500">Total Tagihan</div>
                    <div className="font-mono font-bold text-slate-900 text-sm">
                      {formatIDR(total)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] font-semibold text-slate-500">Sisa Tagihan</div>
                    <div className="font-mono font-bold text-rose-700 text-sm">
                      {formatIDR(sisa)}
                    </div>
                  </div>
                </div>

                {/* Preset cepat DP */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-slate-700">Pilih Cepat Nominal DP</div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[
                      { label: '0%', val: 0 },
                      { label: '30%', val: Math.round(total * 0.3) },
                      { label: '50%', val: Math.round(total * 0.5) },
                      { label: '100%', val: total },
                    ].map((btn) => (
                      <button
                        key={btn.label}
                        type="button"
                        onClick={() => {
                          setQuickDpAmount(String(btn.val));
                          if (btn.val > 0 && !quickDpDate) setQuickDpDate(getTodayISO());
                          if (btn.val >= total * 0.5 && total > 0) {
                            setQuickReturned(false);
                          }
                        }}
                        className="py-1.5 px-2 rounded-lg border border-slate-200 bg-white hover:bg-blue-50 hover:border-blue-300 hover:text-blue-700 font-semibold text-[11px] cursor-pointer"
                      >
                        {btn.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="block font-semibold text-slate-700">Nominal DP (Rp)</label>
                    <input
                      type="number"
                      min={0}
                      value={quickDpAmount}
                      onChange={(e) => setQuickDpAmount(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block font-semibold text-slate-700">Tanggal DP Masuk</label>
                    <input
                      type="date"
                      value={quickDpDate}
                      onChange={(e) => setQuickDpDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                {/* Approval & Override */}
                {(isSuperAdmin || isOwner || (parsedDp > 0 && total > 0 && parsedDp < total * 0.5)) && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="text-[11px] font-bold text-slate-700">
                      Persetujuan Masuk Sales Order
                    </div>
                    <div className="flex flex-wrap gap-3">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-slate-700">
                        <input
                          type="checkbox"
                          checked={quickFinanceApproved}
                          onChange={(e) => setQuickFinanceApproved(e.target.checked)}
                          className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        />
                        ACC Finance
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-slate-700">
                        <input
                          type="checkbox"
                          checked={quickOwnerApproved}
                          onChange={(e) => setQuickOwnerApproved(e.target.checked)}
                          className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        />
                        ACC Owner
                      </label>
                      {isSuperAdmin && (
                        <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-amber-800">
                          <input
                            type="checkbox"
                            checked={quickReturned}
                            onChange={(e) => setQuickReturned(e.target.checked)}
                            className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                          />
                          Tahan di Penawaran
                        </label>
                      )}
                    </div>
                  </div>
                )}

                {isSuperAdmin && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="block font-semibold text-slate-700">Status Order (PO)</label>
                      <select
                        value={quickPoStatus}
                        onChange={(e) => setQuickPoStatus(e.target.value as PoStatus)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                      >
                        <option value="draft">Draft (Penawaran)</option>
                        <option value="confirmed">Confirmed (Sales Order)</option>
                        <option value="in_production">In Production (Produksi)</option>
                        <option value="shipped">Shipped (Dikirim)</option>
                        <option value="completed">Completed (Selesai)</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="block font-semibold text-slate-700">Status Pembayaran</label>
                      <select
                        value={quickPaymentStatus}
                        onChange={(e) =>
                          setQuickPaymentStatus(e.target.value as PoPaymentStatus)
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                      >
                        <option value="Belum Bayar">Belum Bayar</option>
                        <option value="DP Masuk">DP Masuk</option>
                        <option value="Lunas">Lunas</option>
                      </select>
                    </div>
                  </div>
                )}

                {/* Pratinjau Hasil */}
                <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border border-slate-200 bg-white">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold ${preview.badgeClass}`}
                  >
                    {preview.label}
                    {preview.dpPercent > 0 ? ` (${preview.dpPercent}%)` : ''}
                  </span>
                  {preview.eligibleForSalesOrder ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Otomatis Masuk Sales Order
                    </span>
                  ) : (
                    <span className="text-[11px] font-semibold text-amber-700">
                      Tetap di Buat Penawaran
                    </span>
                  )}
                </div>

                <p className="text-[10px] text-slate-500 leading-relaxed">
                  Aturan standar: <strong>DP ≥ 50%</strong> atau <strong>Lunas 100%</strong> otomatis masuk Sales Order. <strong>DP &lt; 50%</strong> atau <strong>Tanpa DP</strong> butuh <strong>ACC Finance &amp; Owner</strong> (Superadmin dapat langsung ACC &amp; pindahkan ke Sales Order).
                </p>
              </div>

              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={savingQuickStatus}
                  onClick={() => setQuickStatusPo(null)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
                >
                  Batal
                </button>
                {(isSuperAdmin || isOwner) && !preview.eligibleForSalesOrder && total > 0 && (
                  <button
                    type="button"
                    disabled={savingQuickStatus}
                    onClick={() => void handleSaveQuickStatus(true)}
                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                  >
                    ACC &amp; Masuk SO
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  disabled={savingQuickStatus}
                  onClick={() => void handleSaveQuickStatus(false)}
                  className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                >
                  {savingQuickStatus ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
