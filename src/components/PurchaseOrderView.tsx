import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  Eye,
  FileDown,
  FileText,
  Film,
  ImagePlus,
  Lock,
  Palette,
  Phone,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import {
  CustomerPo,
  FilmAfdukStatus,
  MockupApprovalStatus,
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
import {
  FILM_AFDUK_STATUS_META,
  MOCKUP_STATUS_META,
  getDesignSpecsList,
  isRepeatOrPlainOrder,
  resolveFilmAfdukStatus,
  resolveMockupStatus,
  resolvePrimaryMockupImage,
} from '../utils/praCetak';
import { FilmAfdukControl } from './FilmAfdukControl';
import { KpiCard } from './KpiCard';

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

function deriveOrderTypeFromCategory(category: PoCategory): PoOrderType {
  if (category === 'Makloon Datar' || category === 'Makloon Silinder') {
    return 'makloon_masuk';
  }
  if (category === 'Offset & Printing') {
    return 'offset_printing';
  }
  return 'regular';
}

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
    profile,
    isSuperAdmin,
    isOwner,
    customerPos,
    partners,
    items,
    employees,
    deliveryOrders,
    transactions,
    purchasingOrders,
    orders,
    partnersById,
    itemsById,
    employeesById,
    designImagesByPoId,
    saveCustomerPo,
    updatePoQuickField,
    convertPenawaranToSalesOrder,
    updateFilmAfdukStatus,
    uploadPraCetakMockupImage,
    deletePraCetakMockupImage,
    deleteCustomerPo,
    pushToast,
    selectedMonth,
    selectedYear,
  } = useErp();

  // Mockup & Spesifikasi Desain diisi oleh Designer (Superadmin tetap terbuka penuh)
  const canEditMockup =
    isSuperAdmin ||
    profile?.role === 'designer' ||
    profile?.role === 'produksi' ||
    Boolean(profile?.departmentNote?.toLowerCase().includes('design'));

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPo, setEditingPo] = useState<CustomerPo | null>(null);
  const [detailPoId, setDetailPoId] = useState<string | null>(null);
  const [convertingPoId, setConvertingPoId] = useState<string | null>(null);
  const [updatingFilmPoId, setUpdatingFilmPoId] = useState<string | null>(null);
  const [productSearchFilter, setProductSearchFilter] = useState('');
  const [brandDropdownOpen, setBrandDropdownOpen] = useState(false);
  const [rowProductFilters, setRowProductFilters] = useState<
    Array<{ kategori: string; jenisProduk: string }>
  >([{ kategori: 'ALL', jenisProduk: 'ALL' }]);
  const [uploadingDesign, setUploadingDesign] = useState(false);
  const [mockupModalPoId, setMockupModalPoId] = useState<string | null>(null);
  const [mockupForm, setMockupForm] = useState<{
    designInkColors: string;
    designPrintPosition: string;
    designPrintAreaSize: string;
    designNotes: string;
    mockupStatus: MockupApprovalStatus;
  }>({
    designInkColors: '',
    designPrintPosition: '',
    designPrintAreaSize: '',
    designNotes: '',
    mockupStatus: 'draft_revision',
  });
  const [uploadingModalMockup, setUploadingModalMockup] = useState(false);
  const [savingMockup, setSavingMockup] = useState(false);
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
  const [quickMockupStatus, setQuickMockupStatus] = useState<MockupApprovalStatus>('draft_revision');
  const [quickRepeatOrPlain, setQuickRepeatOrPlain] = useState<boolean>(false);
  const [quickPoStatus, setQuickPoStatus] = useState<PoStatus>('draft');
  const [quickPaymentStatus, setQuickPaymentStatus] = useState<PoPaymentStatus>('Belum Bayar');
  const [savingQuickStatus, setSavingQuickStatus] = useState<boolean>(false);
  const rowDesignInputRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const modalMockupInputRef = useRef<HTMLInputElement | null>(null);
  const brandPickerRef = useRef<HTMLDivElement | null>(null);

  const detailPo = useMemo(
    () => (detailPoId ? customerPos.find((p) => p.id === detailPoId) || null : null),
    [detailPoId, customerPos]
  );

  const mockupModalPo = useMemo(
    () => (mockupModalPoId ? customerPos.find((p) => p.id === mockupModalPoId) || null : null),
    [mockupModalPoId, customerPos]
  );

  const openQuickStatusModal = (po: CustomerPo) => {
    setQuickStatusPo(po);
    setQuickDpAmount(String(Number(po.dpAmount) || 0));
    setQuickDpDate(po.dpDate || getTodayISO());
    setQuickFinanceApproved(Boolean(po.financeApproved));
    setQuickOwnerApproved(Boolean(po.ownerApproved));
    setQuickReturned(Boolean(po.returnedToPenawaran));
    setQuickMockupStatus(resolveMockupStatus(po));
    setQuickRepeatOrPlain(isRepeatOrPlainOrder(po));
    setQuickPoStatus(po.status || 'draft');
    setQuickPaymentStatus(po.paymentStatus || 'Belum Bayar');
  };

  const handleConvertToSalesOrder = async (po: CustomerPo) => {
    if (convertingPoId) return;
    setConvertingPoId(po.id);
    try {
      await convertPenawaranToSalesOrder(po.id);
    } finally {
      setConvertingPoId(null);
    }
  };

  const handleQuickFilmStatus = async (poId: string, next: FilmAfdukStatus) => {
    if (updatingFilmPoId) return;
    setUpdatingFilmPoId(poId);
    try {
      await updateFilmAfdukStatus({ poId }, next);
    } finally {
      setUpdatingFilmPoId(null);
    }
  };

  const openMockupModal = (po: CustomerPo) => {
    setMockupModalPoId(po.id);
    setMockupForm({
      designInkColors: po.designInkColors || '',
      designPrintPosition: po.designPrintPosition || '',
      designPrintAreaSize: po.designPrintAreaSize || '',
      designNotes: po.designNotes || '',
      mockupStatus: resolveMockupStatus(po),
    });
  };

  const handleModalMockupFilesChange = async (files: FileList | null) => {
    if (!mockupModalPo || !canEditMockup || !files || files.length === 0) return;
    setUploadingModalMockup(true);
    try {
      let uploadedCount = 0;
      for (const file of Array.from(files)) {
        if (!file.type.startsWith('image/')) continue;
        const compressed = await compressDesignImage(file);
        await uploadPraCetakMockupImage(mockupModalPo.id, {
          itemIndex: 0,
          fileName: compressed.fileName,
          dataUrl: compressed.dataUrl,
        });
        uploadedCount += 1;
      }
      if (uploadedCount === 0) {
        pushToast({
          title: 'Format File Tidak Didukung',
          description: 'Pilih file gambar (PNG, JPG, JPEG, atau WEBP).',
          variant: 'warning',
        });
      }
    } catch (error) {
      pushToast({
        title: 'Gagal Mengunggah Mockup',
        description: error instanceof Error ? error.message : 'Coba pilih gambar lain.',
        variant: 'error',
      });
    } finally {
      setUploadingModalMockup(false);
      if (modalMockupInputRef.current) modalMockupInputRef.current.value = '';
    }
  };

  const handleSaveMockupModal = async () => {
    if (!mockupModalPo || !canEditMockup || savingMockup) return;
    setSavingMockup(true);
    try {
      const rowImgs = designImagesByPoId[mockupModalPo.id] || [];
      const mockupImgs = rowImgs.filter((img) => img.imageKind === 'mockup_final');
      const primaryImg = mockupImgs[mockupImgs.length - 1] || rowImgs[0] || null;
      await updatePoQuickField(mockupModalPo.id, {
        designInkColors: mockupForm.designInkColors.trim(),
        designPrintPosition: mockupForm.designPrintPosition.trim(),
        designPrintAreaSize: mockupForm.designPrintAreaSize.trim(),
        designNotes: mockupForm.designNotes.trim(),
        mockupStatus: mockupForm.mockupStatus,
        ...(primaryImg
          ? {
              finalMockupSnapshot: {
                fileName: primaryImg.fileName,
                dataUrl: primaryImg.dataUrl,
                capturedAt: getTodayISO(),
              },
            }
          : {}),
      });
      setMockupModalPoId(null);
    } finally {
      setSavingMockup(false);
    }
  };

  const handleSaveQuickStatus = async (forceToSalesOrder = false) => {
    if (!quickStatusPo || savingQuickStatus) return;
    const total = Math.max(0, Number(quickStatusPo.totalAmount) || 0);
    const parsedDp = Math.max(0, Number(String(quickDpAmount).replace(/[^\d.]/g, '')) || 0);
    const mockupReady = quickRepeatOrPlain || quickMockupStatus === 'acc_final';

    if (forceToSalesOrder && !mockupReady) {
      pushToast({
        title: 'Konversi SO Ditolak — Mockup Belum ACC Final',
        description:
          'Pilih Status Mockup "ACC Mockup Final" atau centang "Repeat Order / Produk Polos" terlebih dahulu.',
        variant: 'warning',
      });
      return;
    }

    setSavingQuickStatus(true);
    try {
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
        mockupStatus: quickMockupStatus,
        designRepeatOrPlain: quickRepeatOrPlain,
        poCategory: quickStatusPo.poCategory,
        status: quickPoStatus,
      });

      const autoAfterPay = computeAutoPoStatus(
        {
          ...quickStatusPo,
          dpAmount: parsedDp,
          paymentStatus: derivedPayment,
          financeApproved: finalFinance,
          ownerApproved: finalOwner,
          returnedToPenawaran: finalReturned,
          mockupStatus: quickMockupStatus,
          designRepeatOrPlain: quickRepeatOrPlain,
        },
        deliveryOrders,
        transactions,
        purchasingOrders,
        orders
      );

      const finalPoStatus: PoStatus = preview.eligibleForSalesOrder
        ? autoAfterPay.mappedPoStatus
        : 'draft';

      await updatePoQuickField(quickStatusPo.id, {
        dpAmount: parsedDp,
        dpDate: parsedDp > 0 ? quickDpDate || getTodayISO() : '',
        paymentStatus: derivedPayment,
        financeApproved: finalFinance,
        ownerApproved: finalOwner,
        returnedToPenawaran: finalReturned,
        mockupStatus: quickMockupStatus,
        designRepeatOrPlain: quickRepeatOrPlain,
        status: finalPoStatus,
      });

      if (!isPenawaran && autoAfterPay.mappedPoStatus === 'completed') {
        pushToast({
          title: 'Pelunasan Sisa Tagihan Berhasil',
          description: `${quickStatusPo.poNumber} otomatis berstatus Completed.`,
          variant: 'success',
        });
      } else if (isPenawaran && preview.eligibleForSalesOrder) {
        pushToast({
          title: 'Penawaran Masuk Sales Order',
          description: `${quickStatusPo.poNumber} aktif di Sales Order.`,
          variant: 'success',
        });
      } else if (preview.dpEligibleForSalesOrder && !preview.mockupReadyForSalesOrder) {
        pushToast({
          title: 'DP Tersimpan — Menunggu ACC Mockup Final',
          description: 'Ubah Status Mockup ke "ACC Mockup Final" (atau Repeat Order/Polos) agar masuk Sales Order.',
          variant: 'info',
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
    imageKind?: 'sample' | 'mockup_final';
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
    poCategory: PoCategory;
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
    designInkColors: string;
    designPrintPosition: string;
    designPrintAreaSize: string;
    designRepeatOrPlain: boolean;
    mockupStatus: MockupApprovalStatus;
    mockupDrafts: PoFormDesignDraft[];
    status: PoStatus;
    financeApproved: boolean;
    ownerApproved: boolean;
  }>({
    poNumber: '',
    poCategory: 'Cetak Datar',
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
        poCategory: 'Cetak Datar',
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
    designInkColors: '',
    designPrintPosition: '',
    designPrintAreaSize: '',
    designRepeatOrPlain: false,
    mockupStatus: 'draft_revision',
    mockupDrafts: [],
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
      poCategory: 'Cetak Datar',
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
          poCategory: 'Cetak Datar',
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
      designInkColors: '',
      designPrintPosition: '',
      designPrintAreaSize: '',
      designRepeatOrPlain: false,
      mockupStatus: 'draft_revision',
      mockupDrafts: [],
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
    const headerMockups = existingDesigns
      .filter((img) => img.imageKind === 'mockup_final')
      .map((img) => ({
        id: img.id,
        imageKind: 'mockup_final' as const,
        fileName: img.fileName,
        dataUrl: img.dataUrl,
      }));
    const sampleDesigns = existingDesigns.filter((img) => img.imageKind !== 'mockup_final');
    const hasPerItemArtikel = po.items.some((x) => Boolean(x.artikel));
    const resolvedCategory = (
      PO_CATEGORIES.includes((po.poCategory || '') as PoCategory)
        ? po.poCategory
        : PO_CATEGORIES.includes((po.items[0]?.poCategory || '') as PoCategory)
        ? po.items[0]?.poCategory
        : po.orderType === 'makloon_masuk'
        ? 'Makloon Datar'
        : po.orderType === 'offset_printing'
        ? 'Offset & Printing'
        : 'Cetak Datar'
    ) as PoCategory;
    setPoForm({
      poNumber: po.poNumber,
      poCategory: resolvedCategory,
      orderType: deriveOrderTypeFromCategory(resolvedCategory),
      customerId: po.customerId,
      picName: po.picName || partnersById[po.customerId]?.name || '',
      brandName: po.brandName,
      salesId: po.salesId,
      items: po.items.map((i, idx) => {
        const rowImages = sampleDesigns
          .filter(
            (img) =>
              img.itemIndex === idx || (idx === 0 && typeof img.itemIndex !== 'number')
          )
          .map((img) => ({
            id: img.id,
            imageKind: 'sample' as const,
            fileName: img.fileName,
            dataUrl: img.dataUrl,
          }));
        return {
          itemId: i.itemId,
          qty: i.qty,
          price: i.price,
          poCategory: resolvedCategory,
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
      designInkColors: po.designInkColors || '',
      designPrintPosition: po.designPrintPosition || '',
      designPrintAreaSize: po.designPrintAreaSize || '',
      designRepeatOrPlain: Boolean(po.designRepeatOrPlain),
      mockupStatus: resolveMockupStatus(po),
      mockupDrafts: headerMockups,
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
        purchasingOrders,
        orders
      ).label.toLowerCase();
      const orderTypeLabel =
        po.orderType === 'makloon_masuk'
          ? 'makloon masuk'
          : po.orderType === 'offset_printing'
          ? 'offset printing'
          : 'order reguler';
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
    orders,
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
    const activePoCount = filteredPos.filter((po) => {
      const auto = computeAutoPoStatus(po, deliveryOrders, transactions, purchasingOrders, orders);
      return auto.mappedPoStatus !== 'completed';
    }).length;
    return { totalNilaiPo, totalDpMasuk, activePoCount };
  }, [filteredPos, deliveryOrders, transactions, purchasingOrders, orders]);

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
    mockupStatus: poForm.mockupStatus,
    designRepeatOrPlain: poForm.designRepeatOrPlain,
    poCategory: (poForm.items[0]?.poCategory || 'Cetak Datar') as PoCategory,
    status: poForm.status,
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
    <div className={isPenawaran ? 'space-y-4 font-penawaran' : 'space-y-4'}>
      {/* KPI Header Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <KpiCard
          label={isPenawaran ? 'Total Nilai Penawaran' : 'Total Nilai Sales Order'}
          value={formatIDR(kpiSummary.totalNilaiPo)}
          tone="indigo"
          icon={<FileText className="w-4 h-4" />}
        />
        <KpiCard
          label="Total DP Masuk"
          value={formatIDR(kpiSummary.totalDpMasuk)}
          tone="emerald"
          icon={<Wallet className="w-4 h-4" />}
        />
        <KpiCard
          label={isPenawaran ? 'Penawaran Aktif' : 'Sales Order Aktif'}
          value={`${formatNumber(kpiSummary.activePoCount)} ${isPenawaran ? 'Penawaran' : 'Sales Order'}`}
          tone="blue"
          icon={<CheckCircle2 className="w-4 h-4" />}
        />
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
                <th
                  className={`px-3 py-3 font-semibold whitespace-nowrap ${
                    isPenawaran ? 'min-w-[230px]' : 'min-w-[300px]'
                  }`}
                >
                  Produk / Jenis Kemasan
                </th>
                <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">Qty (Pcs)</th>
                <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">
                  Harga Satuan (Rp)
                </th>
                <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">
                  {isPenawaran ? 'Total Nilai Penawaran (Per Baris)' : 'Total Nilai PO (Per Baris)'}
                </th>
                <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">
                  {isPenawaran ? 'Total Penawaran Gabungan (Rp)' : 'Total PO Gabungan (Rp)'}
                </th>
                <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">
                  Nominal DP (Rp)
                </th>
                <th className="px-3 py-3 font-semibold whitespace-nowrap">Tanggal DP Masuk</th>
                <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">
                  Sisa Pembayaran (Rp)
                </th>
                <th className="px-3 py-3 font-semibold whitespace-nowrap">Estimasi Kirim</th>
                {isPenawaran && (
                  <th className="px-3 py-3 font-semibold whitespace-nowrap">Status Penawaran</th>
                )}
                <th className="px-3 py-3 font-semibold whitespace-nowrap min-w-[220px]">
                  Mockup &amp; Spesifikasi Desain
                </th>
                {!isPenawaran && (
                  <th className="px-3 py-3 font-semibold whitespace-nowrap">
                    Status PO &amp; Film / Afduk
                  </th>
                )}
                <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80">
              {filteredPos.length === 0 ? (
                <tr>
                  <td colSpan={20} className="px-6 py-12 text-center text-slate-500">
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
                  const penawaranStatus = computePenawaranStatus(po);
                  const autoStatus = computeAutoPoStatus(
                    po,
                    deliveryOrders,
                    transactions,
                    purchasingOrders,
                    orders
                  );
                  const remaining = isPenawaran
                    ? Math.max(0, (po.totalAmount || 0) - (po.dpAmount || 0))
                    : autoStatus.remainingPaymentAmount;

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
                            Makloon Masuk
                          </div>
                        ) : po.orderType === 'offset_printing' ? (
                          <div className="mt-1 inline-flex items-center px-1.5 py-0.5 rounded bg-violet-50 border border-violet-200 text-violet-800 font-sans text-[10px] font-bold">
                            Offset / Printing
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
                      <td
                        className={`px-3 py-2.5 ${
                          !isPenawaran ? 'whitespace-nowrap' : ''
                        }`}
                      >
                        <div className="space-y-1">
                          {po.items.map((entry, itemIdx) => {
                            const prod = entry.itemId ? itemsById[entry.itemId] : null;
                            const displayName = prod
                              ? prod.name
                              : entry.customItemName || entry.itemId || '-';
                            const fullTooltip = prod
                              ? `${prod.name} (${prod.sku}${
                                  prod.ukuran && prod.ukuran !== '-' ? ` · ${prod.ukuran}` : ''
                                })${entry.printSides ? ` — ${entry.printSides}` : ''}`
                              : `${displayName}${
                                  entry.customItemName ? ' (LAINNYA · Input Manual)' : ''
                                }${entry.printSides ? ` — ${entry.printSides}` : ''}`;

                            if (!isPenawaran) {
                              return (
                                <div
                                  key={itemIdx}
                                  title={fullTooltip}
                                  className="flex items-center gap-1.5 text-slate-800 leading-snug whitespace-nowrap"
                                >
                                  <span className="font-semibold whitespace-nowrap">
                                    {displayName}
                                  </span>
                                  {entry.printSides && (
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-semibold leading-none whitespace-nowrap shrink-0">
                                      {entry.printSides}
                                    </span>
                                  )}
                                </div>
                              );
                            }

                            return (
                              <div key={itemIdx} className="text-slate-800 leading-snug">
                                <span className="font-semibold">{displayName}</span>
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
                            <div key={itemIdx} className="font-semibold text-slate-800 leading-snug">
                              {formatNumber(entry.qty)}
                            </div>
                          ))}
                        </div>
                      </td>

                      {/* Harga Satuan (Rp) per item */}
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="space-y-1">
                          {po.items.map((entry, itemIdx) => (
                            <div key={itemIdx} className="text-slate-700 leading-snug">
                              {formatIDR(entry.price)}
                            </div>
                          ))}
                        </div>
                      </td>

                      {/* Total Nilai PO / Penawaran per baris */}
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="space-y-1">
                          {po.items.map((entry, itemIdx) => (
                            <div key={itemIdx} className="font-semibold text-slate-900 leading-snug">
                              {formatIDR((Number(entry.qty) || 0) * (Number(entry.price) || 0))}
                            </div>
                          ))}
                        </div>
                      </td>

                      {/* Total PO / Penawaran Gabungan (Rp) */}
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

                            {penawaranStatus.code === 'menunggu_dp' &&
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

                            {penawaranStatus.eligibleForSalesOrder ? (
                              <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
                                <CheckCircle2 className="w-3 h-3" />
                                Masuk Sales Order
                              </div>
                            ) : (
                              <div className="space-y-1 pt-0.5">
                                {penawaranStatus.dpEligibleForSalesOrder &&
                                  !penawaranStatus.mockupReadyForSalesOrder && (
                                    <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">
                                      <AlertTriangle className="w-3 h-3 shrink-0 text-amber-600" />
                                      DP OK · Menunggu ACC Mockup
                                    </div>
                                  )}
                                <button
                                  type="button"
                                  disabled={convertingPoId === po.id}
                                  onClick={() => void handleConvertToSalesOrder(po)}
                                  title={
                                    !penawaranStatus.dpEligibleForSalesOrder
                                      ? 'Syarat DP belum terpenuhi (DP ≥ 50% / Lunas / ACC Finance & Owner)'
                                      : !penawaranStatus.mockupReadyForSalesOrder
                                      ? 'Status Mockup harus ACC Mockup Final (kecuali Repeat Order / Produk Polos)'
                                      : 'Konversi Penawaran ini ke Sales Order & salin Mockup Final'
                                  }
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                                    penawaranStatus.dpEligibleForSalesOrder &&
                                    penawaranStatus.mockupReadyForSalesOrder
                                      ? 'bg-emerald-600 text-white border-emerald-700 hover:bg-emerald-700'
                                      : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-amber-50 hover:text-amber-800 hover:border-amber-200'
                                  }`}
                                >
                                  <ArrowRight className="w-3 h-3 shrink-0" />
                                  {convertingPoId === po.id
                                    ? 'Memproses...'
                                    : 'Konversi ke Sales Order'}
                                </button>
                              </div>
                            )}
                          </div>
                        </td>
                      )}

                      {/* Mockup & Spesifikasi Desain (Tahap 1 di Penawaran / Salinan Final di SO) */}
                      <td className="px-3 py-2.5 text-slate-600 max-w-[270px]">
                        {(() => {
                          const rowImgs = designImagesByPoId[po.id] || [];
                          const primaryMockup = resolvePrimaryMockupImage(po, rowImgs);
                          const mStatus = resolveMockupStatus(po);
                          const repeatPlain = isRepeatOrPlainOrder(po);
                          const specs = getDesignSpecsList(po);
                          const mockupMeta = MOCKUP_STATUS_META[mStatus];

                          return (
                            <div className="space-y-1.5">
                              {/* Status Mockup / Repeat Order */}
                              <div className="flex flex-wrap items-center gap-1">
                                {repeatPlain ? (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-teal-50 border border-teal-200 text-teal-800 text-[10px] font-bold">
                                    <CheckCircle2 className="w-2.5 h-2.5" />
                                    Repeat Order / Polos
                                  </span>
                                ) : isPenawaran ? (
                                  canEditMockup ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void updatePoQuickField(po.id, {
                                          mockupStatus:
                                            mStatus === 'acc_final' ? 'draft_revision' : 'acc_final',
                                        })
                                      }
                                      title="Diisi Designer — klik untuk ubah status Mockup"
                                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold cursor-pointer hover:brightness-95 ${mockupMeta.badgeClass}`}
                                    >
                                      {mStatus === 'acc_final' ? (
                                        <CheckCircle2 className="w-2.5 h-2.5" />
                                      ) : (
                                        <Clock className="w-2.5 h-2.5" />
                                      )}
                                      {mockupMeta.label}
                                    </button>
                                  ) : (
                                    <span
                                      title="Diisi oleh Designer"
                                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold ${mockupMeta.badgeClass}`}
                                    >
                                      {mStatus === 'acc_final' ? (
                                        <CheckCircle2 className="w-2.5 h-2.5" />
                                      ) : (
                                        <Clock className="w-2.5 h-2.5" />
                                      )}
                                      {mockupMeta.label}
                                    </span>
                                  )
                                ) : (
                                  <span
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold ${mockupMeta.badgeClass}`}
                                  >
                                    <CheckCircle2 className="w-2.5 h-2.5" />
                                    {primaryMockup ? 'Mockup Final' : mockupMeta.label}
                                  </span>
                                )}
                              </div>

                              {/* Thumbnails Mockup & Sample */}
                              {(primaryMockup || rowImgs.length > 0) && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {rowImgs.length > 0 ? (
                                    rowImgs.slice(0, 4).map((img, imgIdx) => {
                                      const isFinal = img.imageKind === 'mockup_final';
                                      return (
                                        <button
                                          key={img.id}
                                          type="button"
                                          onClick={() =>
                                            setLightboxImage({
                                              fileName: `${po.poNumber} — ${
                                                isFinal ? 'Mockup Final' : `Ref #${imgIdx + 1}`
                                              }: ${img.fileName}`,
                                              dataUrl: img.dataUrl,
                                            })
                                          }
                                          className={`group relative w-9 h-9 rounded-md overflow-hidden border cursor-pointer shrink-0 bg-white ${
                                            isFinal
                                              ? 'border-emerald-400 ring-1 ring-emerald-200'
                                              : 'border-slate-200 hover:border-blue-500'
                                          }`}
                                          title={`${isFinal ? 'Mockup Desain' : 'Sample'}: ${img.fileName}`}
                                        >
                                          <img
                                            src={img.dataUrl}
                                            alt={img.fileName}
                                            className="w-full h-full object-cover"
                                          />
                                          {isFinal && (
                                            <span className="absolute bottom-0 inset-x-0 bg-emerald-600/90 text-white text-[8px] font-bold text-center leading-tight">
                                              MOCKUP
                                            </span>
                                          )}
                                        </button>
                                      );
                                    })
                                  ) : primaryMockup ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setLightboxImage({
                                          fileName: `${po.poNumber} — Mockup Final: ${primaryMockup.fileName}`,
                                          dataUrl: primaryMockup.dataUrl,
                                        })
                                      }
                                      className="relative w-9 h-9 rounded-md overflow-hidden border border-emerald-400 ring-1 ring-emerald-200 cursor-pointer shrink-0 bg-white"
                                      title={`Mockup Final: ${primaryMockup.fileName}`}
                                    >
                                      <img
                                        src={primaryMockup.dataUrl}
                                        alt={primaryMockup.fileName}
                                        className="w-full h-full object-cover"
                                      />
                                      <span className="absolute bottom-0 inset-x-0 bg-emerald-600/90 text-white text-[8px] font-bold text-center leading-tight">
                                        MOCKUP
                                      </span>
                                    </button>
                                  ) : null}
                                  {rowImgs.length > 4 && (
                                    <button
                                      type="button"
                                      onClick={() => setDetailPoId(po.id)}
                                      className="text-[10px] font-semibold text-blue-700 hover:underline cursor-pointer"
                                    >
                                      +{rowImgs.length - 4} lagi
                                    </button>
                                  )}
                                </div>
                              )}

                              {/* Ringkasan Spesifikasi Desain */}
                              {specs.length > 0 && (
                                <div className="space-y-0.5 text-[10px] text-slate-600 leading-tight">
                                  {specs.slice(0, 3).map((sp) => (
                                    <div key={sp.label} className="truncate" title={`${sp.label}: ${sp.value}`}>
                                      <span className="font-semibold text-slate-700">{sp.label}:</span>{' '}
                                      {sp.value}
                                    </div>
                                  ))}
                                  {specs.length > 3 && (
                                    <div className="truncate text-slate-500" title={specs[3].value}>
                                      {specs[3].value}
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Tombol Eksekusi Mockup & Spesifikasi Desain (Diisi Designer) */}
                              <div className="pt-0.5">
                                <button
                                  type="button"
                                  onClick={() => openMockupModal(po)}
                                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-bold transition-colors cursor-pointer ${
                                    canEditMockup
                                      ? primaryMockup || specs.length > 0
                                        ? 'bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-100'
                                        : 'bg-indigo-600 border-indigo-700 text-white hover:bg-indigo-700'
                                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                                  }`}
                                  title={
                                    canEditMockup
                                      ? 'Buka Mockup & Spesifikasi Desain (Diisi Designer)'
                                      : 'Lihat Mockup & Spesifikasi Desain'
                                  }
                                >
                                  {canEditMockup ? (
                                    <>
                                      <Palette className="w-3 h-3 shrink-0" />
                                      {primaryMockup || specs.length > 0
                                        ? 'Edit Mockup'
                                        : 'Input Mockup'}
                                    </>
                                  ) : (
                                    <>
                                      <Eye className="w-3 h-3 shrink-0" />
                                      Lihat Mockup
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>
                          );
                        })()}
                      </td>

                      {/* Status Sales Order Otomatis (In Production -> Shipped -> Completed) */}
                      {!isPenawaran && (
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="space-y-1.5 min-w-[235px]">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold ${autoStatus.badgeClass}`}
                              >
                                {autoStatus.mappedPoStatus === 'completed' ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                ) : autoStatus.mappedPoStatus === 'in_production' ? (
                                  <Film className="w-3.5 h-3.5 shrink-0" />
                                ) : null}
                                <span>{autoStatus.label}</span>
                              </span>

                              {autoStatus.mappedPoStatus === 'shipped' && !autoStatus.isPaidInFull && (
                                <button
                                  type="button"
                                  onClick={() => openQuickStatusModal(po)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 text-white hover:bg-emerald-700 text-[10px] font-bold cursor-pointer"
                                  title="Catat pelunasan sisa tagihan agar SO otomatis Completed"
                                >
                                  <Wallet className="w-3 h-3 shrink-0" />
                                  Bayar Sisa
                                </button>
                              )}
                            </div>

                            {autoStatus.subLabel && (
                              <div className="text-[10px] font-semibold text-slate-600">
                                {autoStatus.subLabel}
                              </div>
                            )}

                            {/* 2 Tahap Produksi: Film Ready & Selesai Cetak */}
                            <div className="flex flex-wrap items-center gap-1 text-[10px]">
                              <span
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-semibold ${
                                  autoStatus.filmReady
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                    : 'bg-slate-50 border-slate-200 text-slate-500'
                                }`}
                              >
                                {autoStatus.filmReady ? '✓' : '○'} Film Ready
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-semibold ${
                                  autoStatus.printCompleted
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                    : 'bg-slate-50 border-slate-200 text-slate-500'
                                }`}
                              >
                                {autoStatus.printCompleted ? '✓' : '○'} Selesai Cetak
                              </span>
                            </div>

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
                            {/* Kontrol Cetak Film / Afduk 1-klik di Sales Order */}
                            <div className="pt-1.5 mt-1 border-t border-slate-100 min-w-[235px]">
                              <div className="text-[10px] font-bold text-slate-600 mb-1 flex items-center gap-1">
                                <Film className="w-3 h-3 text-indigo-600" />
                                Film / Afduk:
                                <span className="text-slate-800">
                                  {FILM_AFDUK_STATUS_META[resolveFilmAfdukStatus(po)].shortLabel}
                                </span>
                              </div>
                              <FilmAfdukControl
                                status={resolveFilmAfdukStatus(po)}
                                busy={updatingFilmPoId === po.id}
                                size="xs"
                                onChange={(next) => handleQuickFilmStatus(po.id, next)}
                              />
                            </div>
                          </div>
                        </td>
                      )}

                      {/* Aksi */}
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setDetailPoId(po.id)}
                            className="p-1.5 rounded-lg text-slate-600 hover:bg-indigo-50 hover:text-indigo-700 cursor-pointer"
                            title={
                              isPenawaran
                                ? 'Lihat Detail Penawaran & Mockup'
                                : 'Lihat Detail Sales Order, Mockup & Kontrol Film/Afduk'
                            }
                          >
                            <Eye className="w-4 h-4" />
                          </button>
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
                  const selectedCategory = poForm.poCategory;
                  const derivedOrderType = deriveOrderTypeFromCategory(selectedCategory);
                  const isOffsetOrder = selectedCategory === 'Offset & Printing';
                  const normalizedItems = poForm.items.map((it) => ({
                    itemId: isOffsetOrder ? '' : it.itemId,
                    qty: Number(it.qty) || 0,
                    price: Number(it.price) || 0,
                    poCategory: selectedCategory,
                    ...(it.printSides ? { printSides: it.printSides } : {}),
                    ...(it.artikel.trim() ? { artikel: it.artikel.trim() } : {}),
                    ...(isOffsetOrder && it.customItemName.trim()
                      ? { customItemName: it.customItemName.trim() }
                      : {}),
                  }));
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
                    mockupStatus: poForm.mockupStatus,
                    designRepeatOrPlain: poForm.designRepeatOrPlain,
                    poCategory: selectedCategory,
                    status: editingPo ? editingPo.status : 'draft',
                  });

                  const allRowDesignDrafts = [
                    ...poForm.mockupDrafts.map((m) => ({
                      id: m.id,
                      imageKind: 'mockup_final' as const,
                      fileName: m.fileName,
                      dataUrl: m.dataUrl,
                    })),
                    ...poForm.items.flatMap((row, rowIdx) =>
                      row.designDrafts.map((d) => ({
                        id: d.id,
                        itemIndex: rowIdx,
                        ...(row.itemId ? { itemId: row.itemId } : {}),
                        imageKind: 'sample' as const,
                        fileName: d.fileName,
                        dataUrl: d.dataUrl,
                      }))
                    ),
                  ];

                  await saveCustomerPo(
                    {
                      poNumber: poForm.poNumber,
                      orderType: derivedOrderType,
                      requiresPurchasing: derivedOrderType !== 'makloon_masuk',
                      customerId: poForm.customerId,
                      picName: poForm.picName,
                      brandName: poForm.brandName,
                      artikel: combinedArtikel,
                      salesId: poForm.salesId,
                      poCategory: selectedCategory,
                      items: normalizedItems,
                      totalAmount: formTotal,
                      dpAmount: dpVal,
                      dpDate: poForm.dpDate,
                      paymentStatus: resolvedPayStatus,
                      poDate: poForm.poDate,
                      dueDate: poForm.dueDate,
                      designNotes: poForm.designNotes,
                      designInkColors: poForm.designInkColors,
                      designPrintPosition: poForm.designPrintPosition,
                      designPrintAreaSize: poForm.designPrintAreaSize,
                      designRepeatOrPlain: poForm.designRepeatOrPlain,
                      mockupStatus: poForm.mockupStatus,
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
                  } else if (
                    isPenawaran &&
                    submitStatus.dpEligibleForSalesOrder &&
                    !submitStatus.mockupReadyForSalesOrder
                  ) {
                    pushToast({
                      title: 'Tersimpan di Penawaran — Menunggu ACC Mockup Final',
                      description:
                        'Pembayaran DP sudah valid. Ubah Status Mockup ke "ACC Mockup Final" (atau centang Repeat Order/Polos) untuk konversi ke Sales Order.',
                      variant: 'info',
                    });
                  }
                  setModalOpen(false);
                } finally {
                  setSavingPo(false);
                }
              }}
            >
              <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-4">
                {/* Form Isian CS: Jenis Order & Repeat Order */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="font-bold text-slate-800">Jenis Order</label>
                    <label className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-800 font-semibold text-[11px] cursor-pointer hover:bg-teal-50 hover:border-teal-300">
                      <input
                        type="checkbox"
                        checked={poForm.designRepeatOrPlain}
                        onChange={(e) =>
                          setPoForm((prev) => ({
                            ...prev,
                            designRepeatOrPlain: e.target.checked,
                          }))
                        }
                        className="w-3.5 h-3.5 rounded border-slate-300 text-teal-600 focus:ring-teal-500 cursor-pointer"
                      />
                      <span>Repeat Order (Desain Lama) / Produk Polos</span>
                    </label>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {PO_CATEGORIES.map((cat) => {
                      const active = poForm.poCategory === cat;
                      const activeTone =
                        cat === 'Makloon Datar' || cat === 'Makloon Silinder'
                          ? 'bg-teal-50 border-teal-400 text-teal-950'
                          : cat === 'Offset & Printing'
                          ? 'bg-violet-50 border-violet-400 text-violet-950'
                          : cat === 'Retail (Polos)'
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                          : cat === 'Sample'
                          ? 'bg-amber-50 border-amber-400 text-amber-950'
                          : 'bg-blue-50 border-blue-400 text-blue-950';
                      const radioTone =
                        cat === 'Makloon Datar' || cat === 'Makloon Silinder'
                          ? 'text-teal-600 focus:ring-teal-500'
                          : cat === 'Offset & Printing'
                          ? 'text-violet-600 focus:ring-violet-500'
                          : cat === 'Retail (Polos)'
                          ? 'text-emerald-600 focus:ring-emerald-500'
                          : cat === 'Sample'
                          ? 'text-amber-600 focus:ring-amber-500'
                          : 'text-blue-600 focus:ring-blue-500';
                      return (
                        <label
                          key={cat}
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg border cursor-pointer transition-colors ${
                            active
                              ? activeTone
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="radio"
                            name="poJenisOrder"
                            value={cat}
                            checked={active}
                            onChange={() => {
                              const nextOffset = cat === 'Offset & Printing';
                              const wasOffset = poForm.poCategory === 'Offset & Printing';
                              setPoForm((prev) => ({
                                ...prev,
                                poCategory: cat,
                                orderType: deriveOrderTypeFromCategory(cat),
                                ...(cat === 'Retail (Polos)' ? { designRepeatOrPlain: true } : {}),
                                items: prev.items.map((row) => ({
                                  ...row,
                                  poCategory: cat,
                                  ...(nextOffset
                                    ? { itemId: '' }
                                    : wasOffset
                                    ? { customItemName: '' }
                                    : {}),
                                })),
                              }));
                              if (nextOffset) {
                                setRowProductFilters((prev) =>
                                  prev.map(() => ({ kategori: 'LAINNYA', jenisProduk: 'LAINNYA' }))
                                );
                              } else if (wasOffset) {
                                setRowProductFilters((prev) =>
                                  prev.map(() => ({ kategori: 'ALL', jenisProduk: 'ALL' }))
                                );
                              }
                            }}
                            className={`shrink-0 ${radioTone}`}
                          />
                          <span className="font-bold text-[11px] leading-tight">{cat}</span>
                        </label>
                      );
                    })}
                  </div>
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
                        Pilih Kategori Barang → Jenis Barang → Nama Barang dari Master Barang.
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
                          const isOffset = poForm.poCategory === 'Offset & Printing';
                          setRowProductFilters((prev) => [
                            ...prev,
                            isOffset
                              ? { kategori: 'LAINNYA', jenisProduk: 'LAINNYA' }
                              : { kategori: 'ALL', jenisProduk: 'ALL' },
                          ]);
                          setPoForm({
                            ...poForm,
                            items: [
                              ...poForm.items,
                              {
                                itemId: '',
                                qty: '',
                                price: '',
                                poCategory: poForm.poCategory,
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
                      const isOffsetPrinting = poForm.poCategory === 'Offset & Printing';

                      return (
                        <div
                          key={idx}
                          className="bg-slate-50/80 border border-slate-200 rounded-xl p-3 space-y-2.5"
                        >
                          {/* Baris Cascading Dropdown: Kategori Barang -> Jenis Barang -> Nama Barang */}
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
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

                            <div className="sm:col-span-6">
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
      {/* Modal: Detail Penawaran / Sales Order (Tahap 1 Mockup & Tahap 2 Film/Afduk) */}
      {detailPo && (() => {
        const cust = partnersById[detailPo.customerId];
        const cs = detailPo.salesId ? employeesById[detailPo.salesId] : undefined;
        const pStatus = computePenawaranStatus(detailPo);
        const mStatus = resolveMockupStatus(detailPo);
        const mMeta = MOCKUP_STATUS_META[mStatus];
        const repeatPlain = isRepeatOrPlainOrder(detailPo);
        const allImgs = designImagesByPoId[detailPo.id] || [];
        const primaryMockup = resolvePrimaryMockupImage(detailPo, allImgs);
        const filmStatus = resolveFilmAfdukStatus(detailPo);
        const sisa = Math.max(0, (Number(detailPo.totalAmount) || 0) - (Number(detailPo.dpAmount) || 0));

        return (
          <div
            className="fixed inset-0 z-[54] bg-slate-900/55 flex items-center justify-center p-3 sm:p-4"
            onClick={() => setDetailPoId(null)}
          >
            <div
              className="bg-white border border-slate-200 rounded-2xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-3.5 bg-[#123b5d] text-white flex items-center justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold truncate">
                      {isPenawaran ? 'Detail Penawaran' : 'Detail Sales Order'} — {detailPo.poNumber}
                    </h3>
                    <span className="px-2 py-0.5 rounded bg-white/15 text-[10px] font-semibold">
                      {detailPo.brandName || cust?.name || '-'}
                    </span>
                  </div>
                  <p className="text-[11px] text-blue-100 truncate mt-0.5">
                    PIC: {detailPo.picName || cust?.name || '-'} · CS: {cs?.name || '-'} · Estimasi Kirim:{' '}
                    {formatDateID(detailPo.dueDate)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailPoId(null)}
                  className="p-1.5 text-blue-100 hover:text-white hover:bg-white/10 rounded-lg cursor-pointer"
                  aria-label="Tutup detail"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4 text-xs">
                {/* Ringkasan Nilai & DP */}
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2">
                    <div className="text-[10px] font-semibold text-indigo-700">Total Nilai</div>
                    <div className="font-mono font-bold text-indigo-950 text-sm tabular-nums">
                      {formatIDR(detailPo.totalAmount || 0)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2">
                    <div className="text-[10px] font-semibold text-emerald-700">
                      DP Masuk ({pStatus.dpPercent}%)
                    </div>
                    <div className="font-mono font-bold text-emerald-950 text-sm tabular-nums">
                      {formatIDR(detailPo.dpAmount || 0)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2">
                    <div className="text-[10px] font-semibold text-rose-700">Sisa Tagihan</div>
                    <div className="font-mono font-bold text-rose-950 text-sm tabular-nums">
                      {formatIDR(sisa)}
                    </div>
                  </div>
                </div>

                {/* Daftar Produk */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 font-bold text-slate-700 text-[11px]">
                    Item Produk ({detailPo.items.length})
                  </div>
                  <div className="divide-y divide-slate-100">
                    {detailPo.items.map((row, idx) => {
                      const prod = row.itemId ? itemsById[row.itemId] : undefined;
                      return (
                        <div key={idx} className="px-3.5 py-2 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate">
                              #{idx + 1} · {prod ? prod.name : row.customItemName || 'Produk Custom'}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {row.poCategory || detailPo.poCategory}
                              {row.printSides ? ` · ${row.printSides}` : ''}
                              {row.artikel ? ` · Artikel: ${row.artikel}` : ''}
                            </div>
                          </div>
                          <div className="text-right font-mono tabular-nums shrink-0">
                            <div className="font-bold text-slate-900">
                              {formatNumber(row.qty)} {prod?.unit || 'Pcs'}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              @ {formatIDR(row.price)}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Bagian Mockup & Spesifikasi Desain */}
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-bold text-indigo-950 flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5">
                        <Palette className="w-4 h-4 text-indigo-600" />
                        {isPenawaran
                          ? 'Mockup & Spesifikasi Desain'
                          : 'Mockup Final & Spesifikasi Desain'}
                      </span>
                      {isPenawaran && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-violet-100 border border-violet-200 text-violet-800 text-[10px] font-bold">
                          {!canEditMockup && <Lock className="w-2.5 h-2.5" />}
                          Diisi Designer
                        </span>
                      )}
                    </div>
                    {repeatPlain ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-800 text-[10px] font-bold">
                        <CheckCircle2 className="w-3 h-3" />
                        Repeat Order (Desain Lama) / Produk Polos
                      </span>
                    ) : (
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold ${mMeta.badgeClass}`}
                      >
                        {mStatus === 'acc_final' ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : (
                          <Clock className="w-3 h-3" />
                        )}
                        {mMeta.label}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-start">
                    {/* Preview Gambar Mockup */}
                    <div className="md:col-span-5 space-y-2">
                      {primaryMockup ? (
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxImage({
                              fileName: `${detailPo.poNumber} — ${primaryMockup.fileName}`,
                              dataUrl: primaryMockup.dataUrl,
                            })
                          }
                          className="w-full rounded-xl border border-slate-200 bg-white overflow-hidden hover:ring-2 hover:ring-indigo-500 cursor-pointer block"
                          title="Klik untuk memperbesar gambar mockup"
                        >
                          <img
                            src={primaryMockup.dataUrl}
                            alt={primaryMockup.fileName}
                            className="w-full h-44 object-contain bg-slate-50"
                          />
                          <div className="px-2.5 py-1.5 border-t border-slate-100 text-[10px] text-slate-600 truncate text-left">
                            {primaryMockup.fileName}
                          </div>
                        </button>
                      ) : (
                        <div className="h-36 rounded-xl border border-dashed border-slate-300 bg-white flex items-center justify-center p-4 text-center text-[11px] text-slate-500">
                          {repeatPlain
                            ? 'Repeat Order (Desain Lama) / Produk Polos — tidak wajib mockup baru.'
                            : 'Belum ada gambar mockup diunggah. Klik "Edit" untuk upload mockup.'}
                        </div>
                      )}
                      {allImgs.length > 1 && (
                        <div className="flex flex-wrap gap-1.5">
                          {allImgs.map((img) => (
                            <button
                              key={img.id}
                              type="button"
                              onClick={() =>
                                setLightboxImage({
                                  fileName: `${detailPo.poNumber} — ${img.fileName}`,
                                  dataUrl: img.dataUrl,
                                })
                              }
                              className="w-11 h-11 rounded-lg border border-slate-200 overflow-hidden bg-white hover:border-indigo-500 cursor-pointer"
                            >
                              <img
                                src={img.dataUrl}
                                alt={img.fileName}
                                className="w-full h-full object-cover"
                              />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Grid Spesifikasi */}
                    <div className="md:col-span-7 bg-white border border-slate-200 rounded-xl p-3 space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <div className="text-[10px] font-semibold text-slate-500">Warna Tinta</div>
                          <div className="font-semibold text-slate-900 mt-0.5">
                            {detailPo.designInkColors || '-'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] font-semibold text-slate-500">
                            Sisi / Posisi Cetak
                          </div>
                          <div className="font-semibold text-slate-900 mt-0.5">
                            {detailPo.designPrintPosition ||
                              detailPo.items.map((i) => i.printSides).filter(Boolean).join(', ') ||
                              '-'}
                          </div>
                        </div>
                        <div className="sm:col-span-2">
                          <div className="text-[10px] font-semibold text-slate-500">
                            Ukuran Area Cetak
                          </div>
                          <div className="font-semibold text-slate-900 mt-0.5">
                            {detailPo.designPrintAreaSize || '-'}
                          </div>
                        </div>
                        <div className="sm:col-span-2 pt-1 border-t border-slate-100">
                          <div className="text-[10px] font-semibold text-slate-500">
                            Catatan Desain
                          </div>
                          <div className="text-slate-800 mt-0.5 leading-relaxed">
                            {detailPo.designNotes || '-'}
                          </div>
                        </div>
                      </div>

                      {/* Kontrol cepat Status Mockup (Designer / Superadmin) & Repeat Order (CS) */}
                      {isPenawaran && (
                        <div className="pt-2.5 border-t border-slate-100 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[10px] font-bold text-slate-700">
                              Status Mockup (Diisi Designer):
                            </span>
                            <label className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-teal-800 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(detailPo.designRepeatOrPlain)}
                                onChange={(e) =>
                                  void updatePoQuickField(detailPo.id, {
                                    designRepeatOrPlain: e.target.checked,
                                  })
                                }
                                className="rounded border-slate-300 text-teal-600 cursor-pointer"
                              />
                              Repeat Order / Polos (CS)
                            </label>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              disabled={!canEditMockup}
                              onClick={() =>
                                void updatePoQuickField(detailPo.id, {
                                  mockupStatus: 'draft_revision',
                                })
                              }
                              className={`py-1.5 px-2.5 rounded-lg border text-[11px] font-bold ${
                                canEditMockup ? 'cursor-pointer' : 'cursor-not-allowed opacity-65'
                              } ${
                                mStatus === 'draft_revision'
                                  ? 'bg-amber-500 text-white border-amber-600'
                                  : 'bg-white text-slate-600 border-slate-200 hover:bg-amber-50'
                              }`}
                            >
                              Draft / Revisi Desain
                            </button>
                            <button
                              type="button"
                              disabled={!canEditMockup}
                              onClick={() =>
                                void updatePoQuickField(detailPo.id, {
                                  mockupStatus: 'acc_final',
                                })
                              }
                              className={`py-1.5 px-2.5 rounded-lg border text-[11px] font-bold ${
                                canEditMockup ? 'cursor-pointer' : 'cursor-not-allowed opacity-65'
                              } ${
                                mStatus === 'acc_final'
                                  ? 'bg-emerald-600 text-white border-emerald-700'
                                  : 'bg-white text-slate-600 border-slate-200 hover:bg-emerald-50'
                              }`}
                            >
                              ACC Mockup Final
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Checklist Syarat Konversi SO (di Penawaran) */}
                {isPenawaran && !pStatus.eligibleForSalesOrder && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
                    <div className="font-bold text-slate-800 text-[11px]">
                      Syarat Konversi ke Sales Order
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                      <div
                        className={`flex items-center gap-2 px-3 py-2 rounded-lg border ${
                          pStatus.dpEligibleForSalesOrder
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-amber-50 border-amber-200 text-amber-800'
                        }`}
                      >
                        {pStatus.dpEligibleForSalesOrder ? (
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                        )}
                        <div>
                          <div className="font-bold">1. Validasi Pembayaran DP</div>
                          <div className="text-[10px]">
                            {pStatus.dpEligibleForSalesOrder
                              ? `${pStatus.label} — Valid`
                              : `${pStatus.label} — Input DP ≥ 50% / ACC Finance & Owner`}
                          </div>
                        </div>
                      </div>
                      <div
                        className={`flex items-center gap-2 px-3 py-2 rounded-lg border ${
                          pStatus.mockupReadyForSalesOrder
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-amber-50 border-amber-200 text-amber-800'
                        }`}
                      >
                        {pStatus.mockupReadyForSalesOrder ? (
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                        )}
                        <div>
                          <div className="font-bold">2. Validasi Status Mockup</div>
                          <div className="text-[10px]">
                            {repeatPlain
                              ? 'Repeat Order / Produk Polos — Lolos'
                              : mStatus === 'acc_final'
                              ? 'ACC Mockup Final — Valid'
                              : 'Masih Draft / Revisi Desain'}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Tahap 2: Kontrol Cetak Film / Afduk (di Sales Order) */}
                {(!isPenawaran || pStatus.eligibleForSalesOrder) && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-2.5">
                    <div className="font-bold text-slate-900 flex items-center gap-1.5">
                      <Film className="w-4 h-4 text-emerald-700" />
                      Kontrol Cetak Film / Afduk
                    </div>
                    <FilmAfdukControl
                      status={filmStatus}
                      busy={updatingFilmPoId === detailPo.id}
                      size="md"
                      showHeader
                      updatedAt={detailPo.filmAfdukUpdatedAt}
                      updatedBy={detailPo.filmAfdukUpdatedBy}
                      onChange={(next) => handleQuickFilmStatus(detailPo.id, next)}
                    />
                    <p className="text-[10px] text-slate-600">
                      Setiap klik langsung tersimpan ke Supabase dan otomatis tersinkron ke halaman
                      Produksi / SPK, Mode HP Operator, dan Dashboard Office.
                    </p>
                  </div>
                )}
              </div>

              <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const target = detailPo;
                    setDetailPoId(null);
                    openEditModal(target);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit Data &amp; Mockup
                </button>
                <div className="flex items-center gap-2">
                  {isPenawaran && !pStatus.eligibleForSalesOrder && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const target = detailPo;
                          setDetailPoId(null);
                          openQuickStatusModal(target);
                        }}
                        className="px-3.5 py-2 rounded-xl border border-blue-200 bg-blue-50 text-blue-700 text-xs font-bold hover:bg-blue-100 cursor-pointer"
                      >
                        Input DP / Approval
                      </button>
                      <button
                        type="button"
                        disabled={convertingPoId === detailPo.id}
                        onClick={async () => {
                          const ok = await convertPenawaranToSalesOrder(detailPo.id);
                          if (ok) setDetailPoId(null);
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                      >
                        Konversi ke Sales Order
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setDetailPoId(null)}
                    className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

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
          mockupStatus: quickMockupStatus,
          designRepeatOrPlain: quickRepeatOrPlain,
          poCategory: quickStatusPo.poCategory,
          status: quickPoStatus,
        });
        const cust = partnersById[quickStatusPo.customerId];

        return (
          <div
            className="fixed inset-0 z-[55] bg-slate-900/55 flex items-center justify-center p-4"
            onClick={() => !savingQuickStatus && setQuickStatusPo(null)}
          >
            <div
              className="bg-white border border-slate-200 rounded-2xl max-w-md w-full shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-3.5 bg-[#123b5d] text-white flex items-center justify-between gap-2 shrink-0">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold truncate">
                    Ubah Status, DP &amp; Mockup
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

              <div className="p-5 space-y-4 text-xs overflow-y-auto">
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

                {/* Status Mockup (Diisi Designer) & Repeat Order (CS) */}
                <div className="p-3 rounded-xl bg-indigo-50/50 border border-indigo-200 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-indigo-950">
                      Status Mockup
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-violet-100 border border-violet-200 text-violet-800 text-[9px] font-bold">
                        {!canEditMockup && <Lock className="w-2.5 h-2.5" />}
                        Diisi Designer
                      </span>
                    </span>
                    <label className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-teal-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={quickRepeatOrPlain}
                        onChange={(e) => setQuickRepeatOrPlain(e.target.checked)}
                        className="rounded border-slate-300 text-teal-600"
                      />
                      Repeat / Polos
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={!canEditMockup}
                      onClick={() => setQuickMockupStatus('draft_revision')}
                      className={`py-1.5 px-2 rounded-lg border text-[10px] font-bold ${
                        canEditMockup ? 'cursor-pointer' : 'cursor-not-allowed opacity-65'
                      } ${
                        quickMockupStatus === 'draft_revision'
                          ? 'bg-amber-500 text-white border-amber-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-amber-50'
                      }`}
                    >
                      Draft / Revisi Desain
                    </button>
                    <button
                      type="button"
                      disabled={!canEditMockup}
                      onClick={() => setQuickMockupStatus('acc_final')}
                      className={`py-1.5 px-2 rounded-lg border text-[10px] font-bold ${
                        canEditMockup ? 'cursor-pointer' : 'cursor-not-allowed opacity-65'
                      } ${
                        quickMockupStatus === 'acc_final'
                          ? 'bg-emerald-600 text-white border-emerald-700'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-emerald-50'
                      }`}
                    >
                      ACC Mockup Final
                    </button>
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

                {isSuperAdmin && isPenawaran && (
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

                {!isPenawaran && (
                  <div className="space-y-1">
                    <label className="block font-semibold text-slate-700">Status Pembayaran</label>
                    <select
                      value={quickPaymentStatus}
                      onChange={(e) => {
                        const nextPay = e.target.value as PoPaymentStatus;
                        setQuickPaymentStatus(nextPay);
                        if (nextPay === 'Lunas' && total > 0) {
                          setQuickDpAmount(String(total));
                          if (!quickDpDate) setQuickDpDate(getTodayISO());
                        }
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                    >
                      <option value="Belum Bayar">Belum Bayar</option>
                      <option value="DP Masuk">DP Masuk</option>
                      <option value="Lunas">Lunas (Bayar Sisa Tagihan)</option>
                    </select>
                  </div>
                )}

                {/* Pratinjau Hasil */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-xl border border-slate-200 bg-white">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold ${preview.badgeClass}`}
                  >
                    {preview.label}
                    {preview.dpPercent > 0 ? ` (${preview.dpPercent}%)` : ''}
                  </span>
                  {preview.eligibleForSalesOrder ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Siap Masuk Sales Order
                    </span>
                  ) : preview.dpEligibleForSalesOrder && !preview.mockupReadyForSalesOrder ? (
                    <span className="text-[11px] font-semibold text-amber-700">
                      Butuh ACC Mockup Final
                    </span>
                  ) : (
                    <span className="text-[11px] font-semibold text-amber-700">
                      Tetap di Buat Penawaran
                    </span>
                  )}
                </div>
              </div>

              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2 shrink-0">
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
                    Konversi ke Sales Order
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

      {/* Modal Mockup & Spesifikasi Desain (Diisi Designer / Superadmin dari Tabel) */}
      {mockupModalPo && (() => {
        const cust = partnersById[mockupModalPo.customerId];
        const rowImgs = designImagesByPoId[mockupModalPo.id] || [];
        const mockupImgs = rowImgs.filter((img) => img.imageKind === 'mockup_final');
        const sampleImgs = rowImgs.filter((img) => img.imageKind !== 'mockup_final');
        const fallbackSnapshot =
          mockupImgs.length === 0 &&
          mockupModalPo.praCetakMockupUploaded &&
          mockupModalPo.finalMockupSnapshot?.dataUrl
            ? mockupModalPo.finalMockupSnapshot
            : null;
        const repeatPlain = isRepeatOrPlainOrder(mockupModalPo);

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
              <div className="px-5 py-3.5 bg-indigo-700 text-white flex items-center justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Palette className="w-4 h-4 shrink-0" />
                    <h3 className="font-bold text-sm">Mockup &amp; Spesifikasi Desain</h3>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/15 border border-white/25 text-white text-[10px] font-bold">
                      {!canEditMockup && <Lock className="w-2.5 h-2.5" />}
                      Diisi Designer
                    </span>
                    {repeatPlain && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-400/20 border border-teal-200/50 text-teal-50 text-[10px] font-bold">
                        <CheckCircle2 className="w-2.5 h-2.5" />
                        Repeat Order / Polos
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-indigo-100 truncate mt-0.5">
                    {mockupModalPo.poNumber} · {cust?.name || mockupModalPo.brandName || '-'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMockupModalPoId(null)}
                  className="p-1 text-indigo-100 hover:text-white cursor-pointer"
                  aria-label="Tutup modal mockup"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 text-xs overflow-y-auto">
                {/* Upload & Preview Gambar Mockup / Layout Desain */}
                <div className="bg-slate-50/70 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-bold text-slate-800 text-xs">
                      Gambar Mockup / Layout Desain{' '}
                      {repeatPlain && (
                        <span className="text-teal-700 font-medium">(Opsional)</span>
                      )}
                    </div>
                    {canEditMockup && (
                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-[11px] font-semibold hover:bg-indigo-700 cursor-pointer">
                        <ImagePlus className="w-3.5 h-3.5" />
                        {uploadingModalMockup
                          ? 'Mengunggah...'
                          : mockupImgs.length > 0
                          ? 'Tambah Mockup'
                          : 'Upload Gambar Mockup'}
                        <input
                          ref={modalMockupInputRef}
                          type="file"
                          accept="image/*"
                          multiple
                          disabled={uploadingModalMockup}
                          onChange={(e) => void handleModalMockupFilesChange(e.target.files)}
                          className="hidden"
                        />
                      </label>
                    )}
                  </div>

                  {mockupImgs.length > 0 ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
                      {mockupImgs.map((img) => (
                        <div
                          key={img.id}
                          className="relative group rounded-lg border border-emerald-300 bg-white overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setLightboxImage({
                                fileName: `${mockupModalPo.poNumber} — Mockup: ${img.fileName}`,
                                dataUrl: img.dataUrl,
                              })
                            }
                            className="block w-full h-28 cursor-pointer"
                            title="Klik untuk perbesar"
                          >
                            <img
                              src={img.dataUrl}
                              alt={img.fileName}
                              className="w-full h-full object-cover"
                            />
                          </button>
                          <div className="px-2 py-1 bg-white border-t border-slate-100 text-[10px] text-slate-600 truncate">
                            {img.fileName}
                          </div>
                          {canEditMockup && (
                            <button
                              type="button"
                              onClick={() => void deletePraCetakMockupImage(img.id)}
                              className="absolute top-1.5 right-1.5 p-1 rounded-md bg-rose-600/90 text-white hover:bg-rose-700 cursor-pointer"
                              title="Hapus gambar mockup"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : fallbackSnapshot ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
                      <div className="rounded-lg border border-emerald-300 bg-white overflow-hidden">
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxImage({
                              fileName: `${mockupModalPo.poNumber} — Mockup Final: ${fallbackSnapshot.fileName}`,
                              dataUrl: fallbackSnapshot.dataUrl,
                            })
                          }
                          className="block w-full h-28 cursor-pointer"
                          title="Klik untuk perbesar"
                        >
                          <img
                            src={fallbackSnapshot.dataUrl}
                            alt={fallbackSnapshot.fileName}
                            className="w-full h-full object-cover"
                          />
                        </button>
                        <div className="px-2 py-1 bg-white border-t border-slate-100 text-[10px] text-slate-600 truncate">
                          {fallbackSnapshot.fileName}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="border border-dashed border-slate-300 rounded-lg py-5 px-3 text-center text-[11px] text-slate-500 bg-white">
                      {repeatPlain
                        ? 'Repeat Order / Produk Polos — tidak wajib upload mockup baru.'
                        : canEditMockup
                        ? 'Belum ada gambar mockup.'
                        : 'Belum ada mockup (diisi Designer).'}
                    </div>
                  )}

                  {sampleImgs.length > 0 && (
                    <div className="pt-2 border-t border-slate-200/80 space-y-1.5">
                      <div className="text-[10px] font-semibold text-slate-500">
                        Referensi Sample ({sampleImgs.length})
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {sampleImgs.map((img, idx) => (
                          <button
                            key={img.id}
                            type="button"
                            onClick={() =>
                              setLightboxImage({
                                fileName: `${mockupModalPo.poNumber} — Sample #${idx + 1}: ${img.fileName}`,
                                dataUrl: img.dataUrl,
                              })
                            }
                            className="w-12 h-12 rounded-md overflow-hidden border border-slate-200 hover:border-blue-500 bg-white cursor-pointer"
                            title={img.fileName}
                          >
                            <img
                              src={img.dataUrl}
                              alt={img.fileName}
                              className="w-full h-full object-cover"
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Input Spesifikasi Desain */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Warna Tinta
                    </label>
                    <input
                      disabled={!canEditMockup}
                      value={mockupForm.designInkColors}
                      onChange={(e) =>
                        setMockupForm((prev) => ({ ...prev, designInkColors: e.target.value }))
                      }
                      placeholder="Contoh: 2 Warna (Hitam & Merah)"
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:bg-slate-100 disabled:text-slate-500"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Sisi / Posisi Cetak
                    </label>
                    <input
                      disabled={!canEditMockup}
                      value={mockupForm.designPrintPosition}
                      onChange={(e) =>
                        setMockupForm((prev) => ({
                          ...prev,
                          designPrintPosition: e.target.value,
                        }))
                      }
                      placeholder="Contoh: 2 Sisi (Depan & Belakang)"
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:bg-slate-100 disabled:text-slate-500"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Ukuran Area Cetak
                    </label>
                    <input
                      disabled={!canEditMockup}
                      value={mockupForm.designPrintAreaSize}
                      onChange={(e) =>
                        setMockupForm((prev) => ({
                          ...prev,
                          designPrintAreaSize: e.target.value,
                        }))
                      }
                      placeholder="Contoh: 8 x 6 cm"
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:bg-slate-100 disabled:text-slate-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Catatan Desain
                  </label>
                  <textarea
                    rows={2}
                    disabled={!canEditMockup}
                    value={mockupForm.designNotes}
                    onChange={(e) =>
                      setMockupForm((prev) => ({ ...prev, designNotes: e.target.value }))
                    }
                    placeholder="Contoh: Jarak logo 2 cm dari bibir cup, laminasi doff"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:bg-slate-100 disabled:text-slate-500 resize-none"
                  />
                </div>

                {/* Pilihan Status Mockup */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-3 border-t border-slate-200">
                  <div className="font-bold text-slate-800 text-xs">Status Mockup</div>
                  <div className="grid grid-cols-2 gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={!canEditMockup}
                      onClick={() =>
                        setMockupForm((prev) => ({ ...prev, mockupStatus: 'draft_revision' }))
                      }
                      className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border text-[11px] font-bold transition-colors ${
                        canEditMockup ? 'cursor-pointer' : 'cursor-not-allowed opacity-70'
                      } ${
                        mockupForm.mockupStatus === 'draft_revision'
                          ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-amber-50 hover:text-amber-800'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      Draft / Revisi Desain
                    </button>
                    <button
                      type="button"
                      disabled={!canEditMockup}
                      onClick={() =>
                        setMockupForm((prev) => ({ ...prev, mockupStatus: 'acc_final' }))
                      }
                      className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border text-[11px] font-bold transition-colors ${
                        canEditMockup ? 'cursor-pointer' : 'cursor-not-allowed opacity-70'
                      } ${
                        mockupForm.mockupStatus === 'acc_final'
                          ? 'bg-emerald-600 text-white border-emerald-700 shadow-xs'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-emerald-50 hover:text-emerald-700'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      ACC Mockup Final
                    </button>
                  </div>
                </div>
              </div>

              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  disabled={savingMockup}
                  onClick={() => setMockupModalPoId(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
                >
                  Tutup
                </button>
                {canEditMockup && (
                  <button
                    type="button"
                    disabled={savingMockup || uploadingModalMockup}
                    onClick={() => void handleSaveMockupModal()}
                    className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                  >
                    {savingMockup ? 'Menyimpan...' : 'Simpan Mockup'}
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
