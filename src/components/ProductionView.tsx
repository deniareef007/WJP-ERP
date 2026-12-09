import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle,
  CheckCircle2,
  Clock,
  Eye,
  Factory,
  FileDown,
  Film,
  ImagePlus,
  Layers,
  PackageCheck,
  Palette,
  Play,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import {
  CustomerPo,
  FilmAfdukStatus,
  PoDesignImage,
  PrintType,
  ProductionOrder,
  ProductionStatus,
} from '../types/erp';
import {
  CATEGORY_COLOR_MAP,
  formatDateID,
  formatNumber,
  getTodayISO,
  matchesPeriod,
} from '../utils/formatters';
import { compressDesignImage } from '../utils/imageUpload';
import { extractFriendlyFirestoreError } from '../utils/firestoreError';
import { computePenawaranStatus } from '../utils/penawaranStatus';
import { computeAutoPoStatus } from '../utils/poStatus';
import {
  FILM_AFDUK_STATUS_META,
  getDesignSpecsList,
  isRepeatOrPlainOrder,
  resolveFilmAfdukStatus,
  resolvePrimaryMockupImage,
  resolveSpkFilmAfdukStatus,
  resolveSpkMockupImage,
} from '../utils/praCetak';
import { downloadSpkPdf } from '../utils/spkPdf';
import { FilmAfdukControl } from './FilmAfdukControl';
import { KpiCard } from './KpiCard';

interface ProductionViewProps {
  subView: 'pracetak' | 'spk';
  createSignal: number;
}

const STATUS_META: Record<ProductionStatus, { label: string; colorClass: string }> = {
  queued: { label: 'Antrean', colorClass: 'bg-slate-100 text-slate-700' },
  in_progress: { label: 'Sedang Proses', colorClass: 'bg-indigo-50 text-indigo-700' },
  qc: { label: 'Quality Control', colorClass: 'bg-cyan-50 text-cyan-700' },
  completed: { label: 'Selesai', colorClass: 'bg-emerald-50 text-emerald-700' },
};

const PRINT_TYPE_OPTIONS: PrintType[] = [
  'Sablon Cup',
  'Sablon Datar',
  'Digital',
  'Cetak Silinder',
  'Offset & Printing',
  'Lainnya',
];

function inferPrintTypeFromPo(po: CustomerPo): PrintType {
  const cat = (po.poCategory || '').toLowerCase();
  if (cat.includes('datar')) return 'Sablon Datar';
  if (cat.includes('silinder')) return 'Sablon Cup';
  if (cat.includes('offset') || cat.includes('sample')) return 'Digital';
  return 'Sablon Cup';
}

function getPraCetakStepLabel(po: CustomerPo): string {
  const filmStatus = resolveFilmAfdukStatus(po);
  if (filmStatus === 'film_ready') return FILM_AFDUK_STATUS_META.film_ready.label;
  if (filmStatus === 'processing_film') return FILM_AFDUK_STATUS_META.processing_film.label;
  if (po.praCetakClientApproved || po.mockupStatus === 'acc_final') {
    return FILM_AFDUK_STATUS_META.waiting_film.label;
  }
  if (po.praCetakMockupUploaded) return 'Menunggu ACC Mockup Klien (CS)';
  return 'Menunggu Upload Mockup (Designer)';
}

export function ProductionView({ subView }: ProductionViewProps) {
  const {
    customerPos,
    purchasingOrders,
    deliveryOrders,
    transactions,
    machines,
    orders,
    itemsById,
    partnersById,
    posById,
    machinesById,
    bomsByProductId,
    designImagesByPoId,
    uploadPraCetakMockupImage,
    deletePraCetakMockupImage,
    updatePraCetakStage,
    updateFilmAfdukStatus,
    createProductionOrder,
    updateProductionProgress,
    completeProductionOrder,
    pushToast,
    selectedMonth,
    selectedYear,
  } = useErp();

  const [search, setSearch] = useState('');
  const [printTypeFilter, setPrintTypeFilter] = useState<'ALL' | PrintType>('ALL');
  const [praCetakStageFilter, setPraCetakStageFilter] = useState<
    'ALL' | 'pending_mockup' | 'pending_acc' | 'pending_film' | 'film_ready'
  >('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ProductionStatus>('ALL');
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [updatingStageKey, setUpdatingStageKey] = useState<string | null>(null);
  const [updatingFilmKey, setUpdatingFilmKey] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<{
    fileName: string;
    dataUrl: string;
    imageKind?: PoDesignImage['imageKind'];
  } | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});

  // Modal Create & Cetak SPK dari SO yang sudah siap
  const [spkModalPo, setSpkModalPo] = useState<CustomerPo | null>(null);
  const [spkForm, setSpkForm] = useState({
    spkNumber: '',
    poItemIdx: 0,
    printType: 'Sablon Cup' as PrintType,
    machineId: '',
    targetQty: 1000,
    deadline: getTodayISO(),
    notes: '',
  });

  useEffect(() => {
    setSearch('');
  }, [subView]);

  // Issued active Sales Orders (berjalan paralel dengan Purchasing)
  const activeSalesOrders = useMemo(() => {
    return customerPos.filter((po) => {
      if (po.returnedToPenawaran || po.status === 'completed') return false;
      const penawaran = computePenawaranStatus(po);
      return penawaran.eligibleForSalesOrder;
    });
  }, [customerPos]);

  // Enrich active SOs with readiness & mockup metadata
  const enrichedSalesOrders = useMemo(() => {
    return activeSalesOrders.map((po) => {
      const autoStatus = computeAutoPoStatus(po, deliveryOrders, transactions, purchasingOrders, orders);
      const poImages = designImagesByPoId[po.id] || [];
      const mockupImages = poImages.filter((img) => img.imageKind === 'mockup_final');
      const sampleImages = poImages.filter((img) => img.imageKind !== 'mockup_final');
      const linkedSpks = orders.filter((o) => o.poId === po.id);
      const inferredPrintType = inferPrintTypeFromPo(po);

      const primaryMockup = resolvePrimaryMockupImage(po, poImages);
      const designSpecs = getDesignSpecsList(po);
      const repeatPlain = isRepeatOrPlainOrder(po);
      const filmStatus = resolveFilmAfdukStatus(po);

      const hasMockupUploaded =
        Boolean(po.praCetakMockupUploaded) || mockupImages.length > 0 || Boolean(primaryMockup) || repeatPlain;
      const hasClientApproved =
        Boolean(po.praCetakClientApproved) || po.mockupStatus === 'acc_final' || repeatPlain;
      const hasFilmReady = filmStatus === 'film_ready';
      const isMaterialReady = autoStatus.procurementReady;
      const canPrintSpk = isMaterialReady && hasFilmReady;

      return {
        po,
        autoStatus,
        mockupImages,
        sampleImages,
        primaryMockup,
        designSpecs,
        repeatPlain,
        filmStatus,
        linkedSpks,
        inferredPrintType,
        hasMockupUploaded,
        hasClientApproved,
        hasFilmReady,
        isMaterialReady,
        canPrintSpk,
      };
    });
  }, [activeSalesOrders, deliveryOrders, transactions, purchasingOrders, designImagesByPoId, orders]);

  // Filtered SO queue for Pra-Cetak (ACC Mockup)
  const filteredPraCetakSos = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedSalesOrders.filter((entry) => {
      const { po, inferredPrintType, hasMockupUploaded, hasClientApproved, hasFilmReady } = entry;
      const matchPeriod = matchesPeriod(po.poDate || po.createdAt, selectedMonth, selectedYear);
      if (!matchPeriod) return false;

      if (printTypeFilter !== 'ALL' && inferredPrintType !== printTypeFilter) return false;

      if (praCetakStageFilter === 'pending_mockup' && hasMockupUploaded) return false;
      if (
        praCetakStageFilter === 'pending_acc' &&
        (!hasMockupUploaded || hasClientApproved)
      ) {
        return false;
      }
      if (
        praCetakStageFilter === 'pending_film' &&
        (!hasClientApproved || hasFilmReady)
      ) {
        return false;
      }
      if (praCetakStageFilter === 'film_ready' && !hasFilmReady) return false;

      if (!q) return true;
      const cust = partnersById[po.customerId];
      const itemNames = po.items
        .map((row) =>
          row.itemId ? itemsById[row.itemId]?.name || '' : row.customItemName || ''
        )
        .join(' ')
        .toLowerCase();

      return (
        po.poNumber.toLowerCase().includes(q) ||
        po.brandName.toLowerCase().includes(q) ||
        (cust?.name || '').toLowerCase().includes(q) ||
        itemNames.includes(q) ||
        inferredPrintType.toLowerCase().includes(q)
      );
    });
  }, [
    enrichedSalesOrders,
    search,
    printTypeFilter,
    praCetakStageFilter,
    selectedMonth,
    selectedYear,
    partnersById,
    itemsById,
  ]);

  const praCetakSummary = useMemo(() => {
    const total = enrichedSalesOrders.length;
    const waitingMockup = enrichedSalesOrders.filter((e) => !e.hasMockupUploaded).length;
    const waitingAcc = enrichedSalesOrders.filter(
      (e) => e.hasMockupUploaded && !e.hasClientApproved
    ).length;
    const filmReady = enrichedSalesOrders.filter((e) => e.hasFilmReady).length;
    return { total, waitingMockup, waitingAcc, filmReady };
  }, [enrichedSalesOrders]);

  // Filtered SO readiness queue for SPK Gatekeeper
  const filteredSpkGateSos = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedSalesOrders.filter((entry) => {
      const { po, inferredPrintType, linkedSpks } = entry;
      const matchPeriod = matchesPeriod(po.dueDate || po.poDate || po.createdAt, selectedMonth, selectedYear);
      if (!matchPeriod) return false;

      const effectivePrintType = linkedSpks[0]?.printType || inferredPrintType;
      if (printTypeFilter !== 'ALL' && effectivePrintType !== printTypeFilter && inferredPrintType !== printTypeFilter) {
        return false;
      }

      if (!q) return true;
      const cust = partnersById[po.customerId];
      const itemNames = po.items
        .map((row) =>
          row.itemId ? itemsById[row.itemId]?.name || '' : row.customItemName || ''
        )
        .join(' ')
        .toLowerCase();
      const spkNums = linkedSpks.map((s) => s.spkNumber).join(' ').toLowerCase();

      return (
        po.poNumber.toLowerCase().includes(q) ||
        po.brandName.toLowerCase().includes(q) ||
        (cust?.name || '').toLowerCase().includes(q) ||
        itemNames.includes(q) ||
        spkNums.includes(q) ||
        effectivePrintType.toLowerCase().includes(q)
      );
    });
  }, [
    enrichedSalesOrders,
    search,
    printTypeFilter,
    selectedMonth,
    selectedYear,
    partnersById,
    itemsById,
  ]);

  // Filtered ProductionOrder queue for 1-click Operator SPK Cards
  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      const matchPeriod = matchesPeriod(o.deadline || o.createdAt, selectedMonth, selectedYear);
      const matchStatus = statusFilter === 'ALL' || o.status === statusFilter;
      const product = o.productId ? itemsById[o.productId] : undefined;
      const displayPrintType = o.printType || '';
      const matchPrintType =
        printTypeFilter === 'ALL' ||
        displayPrintType.toLowerCase() === printTypeFilter.toLowerCase();
      const matchQ =
        !q ||
        o.spkNumber.toLowerCase().includes(q) ||
        (o.poNumber || '').toLowerCase().includes(q) ||
        (product?.name || o.productName || '').toLowerCase().includes(q) ||
        displayPrintType.toLowerCase().includes(q);
      return matchPeriod && matchStatus && matchPrintType && matchQ;
    });
  }, [orders, statusFilter, printTypeFilter, search, itemsById, selectedMonth, selectedYear]);

  const handleUploadMockupFile = async (
    po: CustomerPo,
    itemIndex: number,
    itemId: string,
    fileList: FileList | null
  ) => {
    if (!fileList || fileList.length === 0) return;
    const key = `${po.id}-${itemIndex}`;
    setUploadingKey(key);
    try {
      for (let i = 0; i < fileList.length; i++) {
        const compressed = await compressDesignImage(fileList[i]);
        await uploadPraCetakMockupImage(po.id, {
          itemIndex,
          itemId: itemId || undefined,
          fileName: compressed.fileName,
          dataUrl: compressed.dataUrl,
        });
      }
    } catch (err) {
      pushToast({
        title: 'Gagal Mengunggah Mockup',
        description: err instanceof Error ? err.message : 'Format gambar tidak valid.',
        variant: 'error',
      });
    } finally {
      setUploadingKey(null);
    }
  };

  const handleStageAction = async (
    poId: string,
    stage: 'mockup_uploaded' | 'client_approved' | 'film_ready' | 'reset_revision',
    notes: string
  ) => {
    const key = `${poId}-${stage}`;
    if (updatingStageKey) return;
    setUpdatingStageKey(key);
    try {
      await updatePraCetakStage(poId, stage, notes);
    } catch (err) {
      pushToast({
        title: 'Gagal Memperbarui Pra-Cetak',
        description: extractFriendlyFirestoreError(err),
        variant: 'error',
      });
    } finally {
      setUpdatingStageKey(null);
    }
  };

  const handleFilmStatusChange = async (
    target: { poId?: string; spkId?: string },
    nextStatus: FilmAfdukStatus,
    key: string
  ) => {
    if (updatingFilmKey) return;
    setUpdatingFilmKey(key);
    try {
      await updateFilmAfdukStatus(target, nextStatus);
    } catch (err) {
      pushToast({
        title: 'Gagal Memperbarui Status Film / Afduk',
        description: extractFriendlyFirestoreError(err),
        variant: 'error',
      });
    } finally {
      setUpdatingFilmKey(null);
    }
  };

  const openSpkModalForPo = (po: CustomerPo) => {
    const firstItem = po.items[0];
    setSpkForm({
      spkNumber: `SPK-2026-${String(orders.length + 45).padStart(3, '0')}`,
      poItemIdx: 0,
      printType: inferPrintTypeFromPo(po),
      machineId: machines[0]?.id || '',
      targetQty: Math.max(1, Number(firstItem?.qty) || 1000),
      deadline: po.dueDate || getTodayISO(),
      notes: po.praCetakNotes || po.designNotes || '',
    });
    setSpkModalPo(po);
  };

  const handleDownloadExistingSpkPdf = async (order: ProductionOrder) => {
    const product = order.productId ? itemsById[order.productId] : undefined;
    const machine = order.machineId ? machinesById[order.machineId] : undefined;
    const bom = product ? bomsByProductId[product.id] : undefined;
    const linkedPo = order.poId
      ? posById[order.poId] || customerPos.find((p) => p.id === order.poId)
      : undefined;
    const poImages = order.poId ? designImagesByPoId[order.poId] || [] : [];
    const resolvedMockup = resolveSpkMockupImage(order, linkedPo, poImages);
    await downloadSpkPdf({
      order,
      product,
      machine,
      bom,
      itemsById,
      linkedPo,
      mockupDataUrl: resolvedMockup?.dataUrl,
    });
    pushToast({
      title: 'PDF SPK Diunduh',
      description: order.spkNumber,
      variant: 'success',
    });
  };

  return (
    <div className="space-y-4">
      {/* ===================================================================== */}
      {/* SUB-MENU 1: PRA-CETAK (ACC MOCKUP) — PARALEL DENGAN PURCHASING        */}
      {/* ===================================================================== */}
      {subView === 'pracetak' && (
        <>
          <div className="bg-indigo-50/80 border border-indigo-200 rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                <Layers className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs font-bold text-indigo-950">
                  Alur Pra-Cetak Berjalan Paralel dengan Purchasing
                </div>
                <p className="text-[11px] text-indigo-800 mt-0.5 leading-relaxed">
                  Begitu Sales Order (SO) terbit, tim Designer, CS, dan Afduk langsung memproses{' '}
                  <strong>1. Upload Mockup</strong> &rarr; <strong>2. ACC Mockup Klien</strong>{' '}
                  &rarr; <strong>3. Print Mockup &amp; Film/Screen Siap</strong> tanpa menunggu bahan
                  baku tiba dari supplier.
                </p>
              </div>
            </div>
          </div>

          {/* Summary KPI */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiCard
              label="Antrean SO Aktif"
              value={`${formatNumber(praCetakSummary.total)} SO`}
              tone="indigo"
              icon={<Layers className="w-4 h-4" />}
            />
            <KpiCard
              label="1. Menunggu Upload Mockup"
              value={`${formatNumber(praCetakSummary.waitingMockup)} SO`}
              tone="amber"
              icon={<Upload className="w-4 h-4" />}
            />
            <KpiCard
              label="2. Menunggu ACC Klien"
              value={`${formatNumber(praCetakSummary.waitingAcc)} SO`}
              tone="blue"
              icon={<Clock className="w-4 h-4" />}
            />
            <KpiCard
              label="3. Film/Screen Siap"
              value={`${formatNumber(praCetakSummary.filmReady)} SO`}
              tone="emerald"
              icon={<CheckCircle2 className="w-4 h-4" />}
            />
          </div>

          {/* Search & Filter */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari No. SO, Brand, Konsumen, atau nama produk..."
                className="w-full pl-10 pr-4 py-2 bg-white border border-slate-200 rounded-full text-xs"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <select
                value={printTypeFilter}
                onChange={(e) => setPrintTypeFilter(e.target.value as 'ALL' | PrintType)}
                className="px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-700"
              >
                <option value="ALL">Semua Jenis Cetak</option>
                {PRINT_TYPE_OPTIONS.map((pt) => (
                  <option key={pt} value={pt}>
                    {pt}
                  </option>
                ))}
              </select>
              <select
                value={praCetakStageFilter}
                onChange={(e) =>
                  setPraCetakStageFilter(
                    e.target.value as
                      | 'ALL'
                      | 'pending_mockup'
                      | 'pending_acc'
                      | 'pending_film'
                      | 'film_ready'
                  )
                }
                className="px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-700"
              >
                <option value="ALL">Semua Tahap Pra-Cetak</option>
                <option value="pending_mockup">1. Menunggu Upload Mockup</option>
                <option value="pending_acc">2. Menunggu ACC Mockup Klien</option>
                <option value="pending_film">3. Menunggu Print &amp; Film/Screen</option>
                <option value="film_ready">Film/Screen Siap</option>
              </select>
            </div>
          </div>

          {/* Queue List */}
          {filteredPraCetakSos.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-xs text-slate-500">
              Belum ada Sales Order aktif di antrean Pra-Cetak sesuai filter.
            </div>
          ) : (
            <div className="space-y-4">
              {filteredPraCetakSos.map(
                ({
                  po,
                  mockupImages,
                  sampleImages,
                  designSpecs,
                  repeatPlain,
                  filmStatus,
                  inferredPrintType,
                  hasMockupUploaded,
                  hasClientApproved,
                  hasFilmReady,
                  isMaterialReady,
                }) => {
                  const cust = partnersById[po.customerId];
                  const noteVal =
                    noteDrafts[po.id] !== undefined ? noteDrafts[po.id] : po.praCetakNotes || '';
                  const filmBusyKey = `pc-${po.id}`;

                  return (
                    <div
                      key={po.id}
                      className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
                    >
                      {/* SO Header */}
                      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-extrabold text-slate-900">
                              {po.poNumber}
                            </span>
                            <span className="px-2.5 py-0.5 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-semibold">
                              {inferredPrintType}
                            </span>
                            {po.orderType === 'makloon_masuk' && (
                              <span className="px-2.5 py-0.5 rounded-lg bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-bold">
                                Makloon Masuk
                              </span>
                            )}
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-semibold border ${
                                isMaterialReady
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                  : 'bg-slate-50 border-slate-200 text-slate-600'
                              }`}
                              title="Status bahan berjalan paralel di modul Purchasing / Gudang"
                            >
                              Bahan: {isMaterialReady ? 'Barang Tiba' : 'Menunggu Barang (Paralel)'}
                            </span>
                          </div>
                          <div className="text-xs font-semibold text-slate-800">
                            {po.brandName}
                            {cust ? ` · ${cust.name}` : ''}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Tgl SO: {formatDateID(po.poDate)} · Target Kirim:{' '}
                            <span className="font-semibold text-slate-700">
                              {formatDateID(po.dueDate)}
                            </span>
                            {repeatPlain ? ' · Repeat Order / Produk Polos' : ''}
                          </div>
                          {designSpecs.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              {designSpecs.map((spec) => (
                                <span
                                  key={spec.label}
                                  className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[10px] text-slate-700"
                                >
                                  <span className="text-slate-500">{spec.label}:</span>{' '}
                                  <strong className="text-slate-900">{spec.value}</strong>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border ${
                              hasFilmReady
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                : hasClientApproved
                                ? 'bg-blue-50 border-blue-200 text-blue-800'
                                : hasMockupUploaded
                                ? 'bg-amber-50 border-amber-200 text-amber-800'
                                : 'bg-slate-100 border-slate-200 text-slate-700'
                            }`}
                          >
                            {hasFilmReady ? (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            ) : (
                              <Clock className="w-3.5 h-3.5" />
                            )}
                            {getPraCetakStepLabel(po)}
                          </span>
                        </div>
                      </div>

                      {/* 3-Stage Stepper Progress Bar */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {/* Tahap 1 */}
                        <div
                          className={`rounded-xl border p-3 ${
                            hasMockupUploaded
                              ? 'bg-emerald-50/70 border-emerald-200'
                              : 'bg-amber-50/60 border-amber-200'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-700">
                              1. Upload Mockup
                            </span>
                            {hasMockupUploaded ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            ) : (
                              <Upload className="w-4 h-4 text-amber-600 shrink-0" />
                            )}
                          </div>
                          <div className="text-[11px] text-slate-600 mt-1">
                            Oleh: <strong>Designer</strong> · Upload mockup final per item.
                          </div>
                          {po.praCetakMockupUploadedAt && (
                            <div className="text-[10px] text-emerald-700 font-medium mt-1">
                              Selesai {formatDateID(po.praCetakMockupUploadedAt)}
                            </div>
                          )}
                        </div>

                        {/* Tahap 2 */}
                        <div
                          className={`rounded-xl border p-3 ${
                            hasClientApproved
                              ? 'bg-emerald-50/70 border-emerald-200'
                              : hasMockupUploaded
                              ? 'bg-blue-50/60 border-blue-200'
                              : 'bg-slate-50 border-slate-200 opacity-75'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-700">
                              2. ACC Mockup Klien
                            </span>
                            {hasClientApproved ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            ) : (
                              <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
                            )}
                          </div>
                          <div className="text-[11px] text-slate-600 mt-1">
                            Oleh: <strong>CS</strong> · Konfirmasi persetujuan desain klien.
                          </div>
                          {hasClientApproved && (
                            <div className="text-[10px] text-emerald-700 font-medium mt-1">
                              ACC {po.praCetakClientApprovedAt ? formatDateID(po.praCetakClientApprovedAt) : ''}
                              {po.praCetakClientApprovedBy ? ` · ${po.praCetakClientApprovedBy}` : ''}
                            </div>
                          )}
                        </div>

                        {/* Tahap 3: Kontrol Film / Afduk 1-Klik */}
                        <div
                          className={`rounded-xl border p-3 space-y-2 ${
                            hasFilmReady
                              ? 'bg-emerald-50/70 border-emerald-200'
                              : filmStatus === 'processing_film'
                              ? 'bg-blue-50/60 border-blue-200'
                              : hasClientApproved
                              ? 'bg-indigo-50/60 border-indigo-200'
                              : 'bg-slate-50 border-slate-200'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-700">
                              Tahap 1: Film Ready (Afduk)
                            </span>
                            {hasFilmReady ? (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px] font-bold">
                                <CheckCircle2 className="w-3 h-3" />
                                Film Ready
                              </span>
                            ) : (
                              <Film className="w-4 h-4 text-indigo-600 shrink-0" />
                            )}
                          </div>
                          <FilmAfdukControl
                            size="xs"
                            status={filmStatus}
                            busy={updatingFilmKey === filmBusyKey}
                            onChange={(next) =>
                              handleFilmStatusChange({ poId: po.id }, next, filmBusyKey)
                            }
                          />
                          {!hasFilmReady && (
                            <button
                              type="button"
                              disabled={updatingFilmKey === filmBusyKey}
                              onClick={() =>
                                handleFilmStatusChange({ poId: po.id }, 'film_ready', filmBusyKey)
                              }
                              className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Selesai (Film Ready)
                            </button>
                          )}
                          {(po.filmAfdukUpdatedAt || po.praCetakFilmReadyAt) && (
                            <div className="text-[10px] text-slate-600 font-medium truncate">
                              Update {formatDateID(po.filmAfdukUpdatedAt || po.praCetakFilmReadyAt || '')}
                              {po.filmAfdukUpdatedBy ? ` · ${po.filmAfdukUpdatedBy}` : ''}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Item List & Per-Item Mockup Upload */}
                      <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5 space-y-3">
                        <div className="text-xs font-bold text-slate-800">
                          Daftar Item Pesanan &amp; Upload Mockup Final ({po.items.length} Item)
                        </div>
                        <div className="divide-y divide-slate-200/80">
                          {po.items.map((row, itemIdx) => {
                            const master = row.itemId ? itemsById[row.itemId] : undefined;
                            const itemName = master
                              ? `${master.sku} — ${master.name}`
                              : row.customItemName || 'Item Manual';
                            const itemMockups = mockupImages.filter(
                              (img) =>
                                img.itemIndex === itemIdx ||
                                (img.itemIndex === undefined && row.itemId && img.itemId === row.itemId)
                            );
                            const itemSamples = sampleImages.filter(
                              (img) =>
                                img.itemIndex === itemIdx ||
                                (img.itemIndex === undefined && row.itemId && img.itemId === row.itemId)
                            );
                            const isUploading = uploadingKey === `${po.id}-${itemIdx}`;

                            return (
                              <div
                                key={`${po.id}-item-${itemIdx}`}
                                className="py-3 first:pt-0 last:pb-0 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                              >
                                <div className="space-y-1 min-w-0">
                                  <div className="text-xs font-bold text-slate-900">
                                    #{itemIdx + 1} · {itemName}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                                    <span className="font-mono font-semibold">
                                      Qty: {formatNumber(row.qty)} {master?.unit || 'Pcs'}
                                    </span>
                                    {master?.ukuran && master.ukuran !== '-' && (
                                      <span>· Ukuran: {master.ukuran}</span>
                                    )}
                                    {row.printSides && <span>· Sisi Cetak: {row.printSides}</span>}
                                    {row.artikel && <span>· Artikel: {row.artikel}</span>}
                                  </div>
                                  {itemSamples.length > 0 && (
                                    <div className="flex items-center gap-1.5 pt-1">
                                      <span className="text-[10px] font-semibold text-slate-500">
                                        Ref Penawaran:
                                      </span>
                                      {itemSamples.map((img) => (
                                        <button
                                          key={img.id}
                                          type="button"
                                          onClick={() => setPreviewImage(img)}
                                          className="w-8 h-8 rounded border border-slate-300 overflow-hidden hover:ring-2 hover:ring-blue-500 cursor-pointer"
                                          title={`Lihat referensi: ${img.fileName}`}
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

                                {/* Uploaded Mockup Final Thumbnails + Upload Button */}
                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                  {itemMockups.map((img) => (
                                    <div
                                      key={img.id}
                                      className="relative group w-12 h-12 rounded-lg border-2 border-emerald-400 overflow-hidden bg-white"
                                    >
                                      <button
                                        type="button"
                                        onClick={() => setPreviewImage(img)}
                                        className="w-full h-full block cursor-pointer"
                                        title={`Mockup Final: ${img.fileName}`}
                                      >
                                        <img
                                          src={img.dataUrl}
                                          alt={img.fileName}
                                          className="w-full h-full object-cover"
                                        />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => deletePraCetakMockupImage(img.id)}
                                        className="absolute top-0.5 right-0.5 p-0.5 rounded bg-rose-600/90 text-white opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                                        title="Hapus mockup"
                                      >
                                        <Trash2 className="w-2.5 h-2.5" />
                                      </button>
                                    </div>
                                  ))}

                                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-semibold hover:bg-slate-800 cursor-pointer">
                                    <ImagePlus className="w-3.5 h-3.5" />
                                    {isUploading
                                      ? 'Mengunggah...'
                                      : itemMockups.length > 0
                                      ? 'Tambah / Ganti Mockup'
                                      : 'Upload Mockup'}
                                    <input
                                      type="file"
                                      accept="image/*"
                                      multiple
                                      disabled={isUploading}
                                      onChange={(e) => {
                                        handleUploadMockupFile(
                                          po,
                                          itemIdx,
                                          row.itemId || '',
                                          e.target.files
                                        );
                                        e.target.value = '';
                                      }}
                                      className="hidden"
                                    />
                                  </label>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Notes + 3-Stage Action Buttons */}
                      <div className="pt-2 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <input
                            type="text"
                            value={noteVal}
                            onChange={(e) =>
                              setNoteDrafts((prev) => ({ ...prev, [po.id]: e.target.value }))
                            }
                            placeholder="Catatan Pra-Cetak (mis. kode warna Pantone, ukuran screen, hasil ACC WA klien)..."
                            className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {!hasMockupUploaded && (
                            <button
                              type="button"
                              disabled={updatingStageKey !== null}
                              onClick={() =>
                                handleStageAction(po.id, 'mockup_uploaded', noteVal)
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 disabled:opacity-60 cursor-pointer"
                            >
                              <Upload className="w-3.5 h-3.5" />
                              {updatingStageKey === `${po.id}-mockup_uploaded`
                                ? 'Menyimpan...'
                                : 'Konfirmasi Mockup Final (Designer)'}
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={hasClientApproved || updatingStageKey !== null}
                            onClick={() => handleStageAction(po.id, 'client_approved', noteVal)}
                            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                              hasClientApproved
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default'
                                : 'bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer'
                            }`}
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            {updatingStageKey === `${po.id}-client_approved`
                              ? 'Menyimpan ACC...'
                              : hasClientApproved
                              ? 'ACC Mockup Klien (Selesai)'
                              : 'ACC Mockup Klien'}
                          </button>

                          <button
                            type="button"
                            disabled={hasFilmReady || updatingStageKey !== null}
                            onClick={() => handleStageAction(po.id, 'film_ready', noteVal)}
                            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                              hasFilmReady
                                ? 'bg-emerald-600 text-white cursor-default'
                                : 'bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer'
                            }`}
                            title="Tandai mockup fisik & film/screen siap cetak"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            {updatingStageKey === `${po.id}-film_ready`
                              ? 'Menyimpan...'
                              : hasFilmReady
                              ? 'Film/Screen Siap'
                              : 'Print Mockup & Film/Screen Siap'}
                          </button>

                          {(hasClientApproved || hasFilmReady) && (
                            <button
                              type="button"
                              disabled={updatingStageKey !== null}
                              onClick={() =>
                                handleStageAction(po.id, 'reset_revision', noteVal)
                              }
                              title="Buka kembali untuk revisi mockup"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 text-xs font-semibold hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Revisi
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                }
              )}
            </div>
          )}
        </>
      )}

      {/* ===================================================================== */}
      {/* SUB-MENU 2: SPK — GERBANG KESIAPAN & ANTREAN 1-KLIK OPERATOR          */}
      {/* ===================================================================== */}
      {subView === 'spk' && (
        <>
          {/* Filter Bar */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari No. SPK, No. SO, produk, brand, atau jenis cetak..."
                className="w-full pl-10 pr-4 py-2 bg-white border border-slate-200 rounded-full text-xs"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <select
                value={printTypeFilter}
                onChange={(e) => setPrintTypeFilter(e.target.value as 'ALL' | PrintType)}
                className="px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-700"
              >
                <option value="ALL">Semua Jenis Cetak</option>
                <option value="Sablon Cup">Sablon Cup</option>
                <option value="Sablon Datar">Sablon Datar</option>
                <option value="Digital">Digital</option>
                <option value="Cetak Silinder">Cetak Silinder</option>
                <option value="Offset & Printing">Offset &amp; Printing</option>
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | ProductionStatus)}
                className="px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-700"
              >
                <option value="ALL">Semua Status SPK</option>
                <option value="queued">Antrean</option>
                <option value="in_progress">Sedang Proses</option>
                <option value="qc">Quality Control</option>
                <option value="completed">Selesai</option>
              </select>
            </div>
          </div>

          {/* Section 1: Kontrol Film/Afduk & Cetak SPK per SO */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Kesiapan Cetak SPK &amp; Kontrol Film / Afduk
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono tabular-nums">
                  {filteredSpkGateSos.filter((s) => s.filmStatus === 'film_ready').length} Film Siap
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 font-mono tabular-nums">
                  {filteredSpkGateSos.filter((s) => s.filmStatus === 'processing_film').length}{' '}
                  Proses Film
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-mono tabular-nums">
                  {filteredSpkGateSos.filter((s) => s.filmStatus === 'waiting_film').length} Menunggu
                  Film
                </span>
              </div>
            </div>

            {filteredSpkGateSos.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Belum ada Sales Order aktif untuk dicetak SPK-nya sesuai filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Mockup &amp; Nomor SO</th>
                      <th className="px-4 py-3 font-semibold">Produk &amp; Spesifikasi Desain</th>
                      <th className="px-4 py-3 font-semibold">Status Bahan Baku</th>
                      <th className="px-4 py-3 font-semibold min-w-[270px]">
                        Status Film / Afduk (1-Klik)
                      </th>
                      <th className="px-4 py-3 font-semibold">SPK Terbit</th>
                      <th className="px-4 py-3 font-semibold text-right">Aksi Cetak SPK</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredSpkGateSos.map(
                      ({
                        po,
                        primaryMockup,
                        designSpecs,
                        repeatPlain,
                        filmStatus,
                        inferredPrintType,
                        isMaterialReady,
                        canPrintSpk,
                        linkedSpks,
                      }) => {
                        const cust = partnersById[po.customerId];
                        const totalQty = po.items.reduce(
                          (sum, r) => sum + (Number(r.qty) || 0),
                          0
                        );
                        const itemSummary = po.items
                          .map((row) =>
                            row.itemId
                              ? itemsById[row.itemId]?.name || row.itemId
                              : row.customItemName || 'Item Manual'
                          )
                          .join(', ');
                        const soFilmKey = `gate-${po.id}`;

                        return (
                          <tr key={po.id} className="hover:bg-slate-50/70 align-top">
                            <td className="px-4 py-3">
                              <div className="flex items-start gap-2.5">
                                {primaryMockup ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPreviewImage({
                                        fileName: primaryMockup.fileName,
                                        dataUrl: primaryMockup.dataUrl,
                                        imageKind: 'mockup_final',
                                      })
                                    }
                                    className="relative w-11 h-11 rounded-lg border border-slate-200 overflow-hidden bg-white shrink-0 hover:ring-2 hover:ring-blue-500 cursor-pointer"
                                    title={`Perbesar Mockup Final: ${primaryMockup.fileName}`}
                                  >
                                    <img
                                      src={primaryMockup.dataUrl}
                                      alt={primaryMockup.fileName}
                                      className="w-full h-full object-cover"
                                    />
                                    <span className="absolute inset-x-0 bottom-0 bg-slate-900/75 text-white text-[7px] font-bold text-center">
                                      MOCKUP
                                    </span>
                                  </button>
                                ) : (
                                  <div className="w-11 h-11 rounded-lg border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center text-[8px] font-semibold text-slate-400 text-center px-0.5 shrink-0">
                                    {repeatPlain ? 'POLOS' : 'No Img'}
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className="font-mono font-bold text-slate-900 whitespace-nowrap">
                                    {po.poNumber}
                                  </div>
                                  <div className="font-semibold text-slate-800 truncate max-w-[160px]">
                                    {po.brandName}
                                  </div>
                                  <div className="text-[11px] text-slate-500 truncate max-w-[160px]">
                                    {cust?.name || ''} · {formatDateID(po.dueDate)}
                                  </div>
                                </div>
                              </div>
                            </td>

                            <td className="px-4 py-3">
                              <div className="font-semibold text-slate-900 max-w-xs truncate">
                                {itemSummary}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                                  {linkedSpks[0]?.printType || inferredPrintType}
                                </span>
                                <span className="font-mono tabular-nums text-[11px] text-slate-600">
                                  {formatNumber(totalQty)} Pcs
                                </span>
                                {repeatPlain && (
                                  <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-semibold">
                                    Repeat / Polos
                                  </span>
                                )}
                              </div>
                              {designSpecs.length > 0 && (
                                <div className="mt-1.5 text-[10px] text-slate-600 max-w-xs line-clamp-2 leading-snug">
                                  {designSpecs.map((s) => `${s.label}: ${s.value}`).join(' · ')}
                                </div>
                              )}
                            </td>

                            <td className="px-4 py-3 whitespace-nowrap">
                              {isMaterialReady ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Barang Tiba
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold">
                                  <Clock className="w-3.5 h-3.5" />
                                  Menunggu Barang
                                </span>
                              )}
                            </td>

                            <td className="px-4 py-3">
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[10px] font-bold uppercase tracking-wide text-slate-600">
                                    Tahap 1: Film Ready
                                  </span>
                                  {filmStatus === 'film_ready' && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px] font-bold">
                                      <CheckCircle2 className="w-3 h-3" />
                                      In Production
                                    </span>
                                  )}
                                </div>
                                <FilmAfdukControl
                                  size="xs"
                                  showHeader
                                  status={filmStatus}
                                  busy={updatingFilmKey === soFilmKey}
                                  updatedAt={
                                    po.filmAfdukUpdatedAt
                                      ? formatDateID(po.filmAfdukUpdatedAt)
                                      : undefined
                                  }
                                  updatedBy={po.filmAfdukUpdatedBy}
                                  onChange={(next) =>
                                    handleFilmStatusChange({ poId: po.id }, next, soFilmKey)
                                  }
                                />
                                {filmStatus !== 'film_ready' && (
                                  <button
                                    type="button"
                                    disabled={updatingFilmKey === soFilmKey}
                                    onClick={() =>
                                      handleFilmStatusChange({ poId: po.id }, 'film_ready', soFilmKey)
                                    }
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    Selesai (Film Ready)
                                  </button>
                                )}
                              </div>
                            </td>

                            <td className="px-4 py-3">
                              {linkedSpks.length === 0 ? (
                                <span className="text-[11px] text-slate-400">Belum ada SPK</span>
                              ) : (
                                <div className="space-y-1">
                                  {linkedSpks.map((spk) => (
                                    <div key={spk.id} className="flex items-center gap-1.5">
                                      <span className="font-mono font-bold text-indigo-700 text-[11px]">
                                        {spk.spkNumber}
                                      </span>
                                      <span
                                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${STATUS_META[spk.status].colorClass}`}
                                      >
                                        {STATUS_META[spk.status].label}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </td>

                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => openSpkModalForPo(po)}
                                title={
                                  canPrintSpk
                                    ? 'Buat & Cetak SPK Produksi (Bahan & Film sudah siap)'
                                    : 'Terbitkan SPK (Mockup Final & spesifikasi otomatis tersalin; status film tetap bisa diperbarui dari SPK & Mode HP)'
                                }
                                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                                  canPrintSpk
                                    ? 'bg-blue-600 text-white hover:bg-blue-700'
                                    : 'bg-indigo-600 text-white hover:bg-indigo-700'
                                }`}
                              >
                                <Printer className="w-3.5 h-3.5" />
                                Cetak SPK
                              </button>
                            </td>
                          </tr>
                        );
                      }
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Section 2: Kartu Antrean SPK 1-Klik Operator */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                Antrean SPK Produksi ({filteredOrders.length})
              </h2>
              <span className="text-[11px] text-slate-500">
                Kontrol 1-klik operator: Antrean &rarr; Sedang Proses &rarr; Quality Control &rarr;
                Selesai
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredOrders.length === 0 ? (
                <div className="col-span-full bg-white border border-slate-200 rounded-2xl p-10 text-center text-xs text-slate-500">
                  Belum ada Surat Perintah Kerja (SPK) yang sesuai filter.
                </div>
              ) : (
                filteredOrders.map((order) => {
                  const product = order.productId ? itemsById[order.productId] : undefined;
                  const machine = order.machineId ? machinesById[order.machineId] : undefined;
                  const bom = product ? bomsByProductId[product.id] : undefined;
                  const pct = Math.min(
                    100,
                    Math.round((order.completedQty / Math.max(1, order.targetQty)) * 100)
                  );
                  const meta = STATUS_META[order.status];
                  const catTheme = product
                    ? CATEGORY_COLOR_MAP[product.packagingCategory]
                    : CATEGORY_COLOR_MAP.Umum;

                  const bomShortages =
                    bom?.materials.filter((m) => {
                      const raw = itemsById[m.materialId];
                      return !raw || raw.currentStock < m.qtyPerUnit * order.targetQty;
                    }) || [];

                  const linkedPo = order.poId
                    ? posById[order.poId] || customerPos.find((p) => p.id === order.poId)
                    : undefined;
                  const poImages = order.poId ? designImagesByPoId[order.poId] || [] : [];
                  const spkMockup = resolveSpkMockupImage(order, linkedPo, poImages);
                  const designSpecs = getDesignSpecsList({
                    designInkColors: order.designInkColors ?? linkedPo?.designInkColors,
                    designPrintPosition: order.designPrintPosition ?? linkedPo?.designPrintPosition,
                    designPrintAreaSize: order.designPrintAreaSize ?? linkedPo?.designPrintAreaSize,
                    designNotes: order.designNotes ?? linkedPo?.designNotes,
                  });
                  const repeatPlain =
                    Boolean(order.designRepeatOrPlain) ||
                    (linkedPo ? isRepeatOrPlainOrder(linkedPo) : false);
                  const filmStatus = resolveSpkFilmAfdukStatus(order, linkedPo);
                  const filmUpdatedAt = order.filmAfdukUpdatedAt || linkedPo?.filmAfdukUpdatedAt;
                  const filmUpdatedBy = order.filmAfdukUpdatedBy || linkedPo?.filmAfdukUpdatedBy;
                  const spkFilmKey = `spk-${order.id}`;

                  return (
                    <div
                      key={order.id}
                      className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs">
                              <span className="font-mono font-bold text-slate-800">
                                {order.spkNumber}
                              </span>
                              {order.poNumber && (
                                <>
                                  <span className="text-slate-300">·</span>
                                  <span className="font-mono font-semibold text-indigo-700">
                                    SO: {order.poNumber}
                                  </span>
                                </>
                              )}
                              <span className="text-slate-300">·</span>
                              <span className="text-slate-500">
                                Target {formatDateID(order.deadline)}
                              </span>
                            </div>
                            <h3 className="text-base font-bold text-slate-900 mt-1 truncate">
                              {product
                                ? product.name
                                : order.productName || order.productId}
                            </h3>
                            <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                              <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                                <Factory className="w-3.5 h-3.5 text-slate-400" />
                                {order.printType || (machine ? machine.name : 'Produksi Umum')}
                              </span>
                              {product && (
                                <span className={`font-semibold ${catTheme.text}`}>
                                  · {product.packagingCategory}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleDownloadExistingSpkPdf(order)}
                              title="Download Surat Perintah Kerja (SPK) PDF"
                              className="p-1.5 rounded-lg text-slate-500 hover:bg-emerald-50 hover:text-emerald-700 cursor-pointer"
                            >
                              <FileDown className="w-4 h-4" />
                            </button>
                            <span
                              className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap ${meta.colorClass}`}
                            >
                              {meta.label}
                            </span>
                          </div>
                        </div>

                        {/* Mockup Final & Spesifikasi Desain (Salinan dari SO/Penawaran) */}
                        {(spkMockup || designSpecs.length > 0 || repeatPlain) && (
                          <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 flex items-start gap-3">
                            {spkMockup ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setPreviewImage({
                                    fileName: spkMockup.fileName,
                                    dataUrl: spkMockup.dataUrl,
                                    imageKind: 'mockup_final',
                                  })
                                }
                                className="relative w-16 h-16 rounded-xl border border-slate-200 overflow-hidden bg-white shrink-0 hover:ring-2 hover:ring-blue-500 cursor-pointer"
                                title="Perbesar Gambar Mockup Final"
                              >
                                <img
                                  src={spkMockup.dataUrl}
                                  alt={spkMockup.fileName}
                                  className="w-full h-full object-cover"
                                />
                                <span className="absolute inset-x-0 bottom-0 bg-slate-900/75 text-white text-[8px] font-bold text-center py-0.5">
                                  MOCKUP
                                </span>
                              </button>
                            ) : (
                              <div className="w-14 h-14 rounded-xl border border-dashed border-slate-300 bg-white flex items-center justify-center text-[9px] font-semibold text-slate-400 text-center px-1 shrink-0">
                                Repeat / Polos
                              </div>
                            )}
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-700">
                                  <Palette className="w-3 h-3 text-indigo-600" />
                                  Spesifikasi Desain
                                </span>
                                {repeatPlain && (
                                  <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[9px] font-bold">
                                    Repeat / Polos
                                  </span>
                                )}
                              </div>
                              {designSpecs.length > 0 ? (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-0.5 text-[11px]">
                                  {designSpecs.map((spec) => (
                                    <div key={spec.label} className="truncate text-slate-700">
                                      <span className="text-slate-500">{spec.label}:</span>{' '}
                                      <span className="font-semibold text-slate-900">
                                        {spec.value}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <div className="text-[11px] text-slate-500">
                                  {repeatPlain
                                    ? 'Repeat order desain lama / produk polos.'
                                    : 'Klik gambar untuk melihat mockup final.'}
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Tahap 1: Kontrol Film / Afduk -> Trigger In Production */}
                        <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-2.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-600">
                              <Film className="w-3 h-3 text-indigo-600" />
                              Tahap 1: Film Ready
                            </div>
                            {filmStatus === 'film_ready' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px] font-bold">
                                <CheckCircle2 className="w-3 h-3" />
                                Film Ready
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">
                                Menunggu Film
                              </span>
                            )}
                          </div>
                          <FilmAfdukControl
                            size="sm"
                            showHeader
                            status={filmStatus}
                            busy={updatingFilmKey === spkFilmKey}
                            disabled={order.status === 'completed'}
                            updatedAt={filmUpdatedAt ? formatDateID(filmUpdatedAt) : undefined}
                            updatedBy={filmUpdatedBy}
                            onChange={(next) =>
                              handleFilmStatusChange(
                                { poId: order.poId, spkId: order.id },
                                next,
                                spkFilmKey
                              )
                            }
                          />
                          {filmStatus !== 'film_ready' && order.status !== 'completed' && (
                            <button
                              type="button"
                              disabled={updatingFilmKey === spkFilmKey}
                              onClick={() =>
                                handleFilmStatusChange(
                                  { poId: order.poId, spkId: order.id },
                                  'film_ready',
                                  spkFilmKey
                                )
                              }
                              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Selesai (Film Ready)
                            </button>
                          )}
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-600">Progres Output</span>
                            <span className="font-mono tabular-nums font-bold text-slate-900">
                              {formatNumber(order.completedQty)} / {formatNumber(order.targetQty)}{' '}
                              {product?.unit || 'Pcs'} ({pct}%)
                            </span>
                          </div>
                          <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-200"
                              style={{
                                width: `${pct}%`,
                                backgroundColor:
                                  order.status === 'completed' ? '#059669' : catTheme.hex,
                              }}
                            />
                          </div>
                        </div>

                        {bom ? (
                          <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 text-xs space-y-1">
                            <div className="flex items-center justify-between font-semibold text-slate-700">
                              <span>Kebutuhan Bahan Baku (BOM)</span>
                              {order.status !== 'completed' && (
                                <span
                                  className={
                                    bomShortages.length > 0 ? 'text-amber-700' : 'text-emerald-700'
                                  }
                                >
                                  {bomShortages.length > 0
                                    ? `${bomShortages.length} bahan kurang`
                                    : 'Bahan tersedia'}
                                </span>
                              )}
                            </div>
                            {bom.materials.map((entry, idx) => {
                              const raw = itemsById[entry.materialId];
                              const need = entry.qtyPerUnit * order.targetQty;
                              const enough = raw && raw.currentStock >= need;
                              return (
                                <div
                                  key={idx}
                                  className="flex items-center justify-between text-slate-600"
                                >
                                  <span className="truncate pr-2">
                                    {raw ? raw.name : entry.materialId}
                                  </span>
                                  <span
                                    className={`font-mono tabular-nums shrink-0 ${
                                      order.status !== 'completed' && !enough
                                        ? 'text-rose-600 font-semibold'
                                        : ''
                                    }`}
                                  >
                                    Butuh {formatNumber(need)} {raw?.unit || ''}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          order.notes && (
                            <div className="text-xs text-slate-500 bg-slate-50 rounded-lg px-3 py-2">
                              Catatan: {order.notes}
                            </div>
                          )
                        )}
                      </div>

                      {order.status !== 'completed' ? (
                        <div className="pt-3 border-t border-slate-100 space-y-2">
                          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wide text-slate-500">
                            <span>Tahap 2: Proses &amp; Selesai Cetak</span>
                            {filmStatus === 'film_ready' && (
                              <span className="text-emerald-700">Film Ready ✓</span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {order.status === 'queued' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateProductionProgress(
                                      order.id,
                                      'in_progress',
                                      Math.max(order.completedQty, Math.round(order.targetQty * 0.25))
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
                                >
                                  <Play className="w-3.5 h-3.5" />
                                  Mulai
                                </button>
                              )}
                              {order.status === 'in_progress' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateProductionProgress(
                                        order.id,
                                        'in_progress',
                                        Math.min(
                                          order.targetQty,
                                          order.completedQty +
                                            Math.max(1, Math.round(order.targetQty * 0.25))
                                        )
                                      )
                                    }
                                    className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                                  >
                                    +25% Output
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateProductionProgress(order.id, 'qc', order.targetQty)
                                    }
                                    className="px-3 py-1.5 rounded-lg bg-cyan-600 text-white text-xs font-semibold hover:bg-cyan-700 cursor-pointer"
                                  >
                                    Masuk QC
                                  </button>
                                </>
                              )}
                              {order.status === 'qc' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateProductionProgress(
                                      order.id,
                                      'in_progress',
                                      order.completedQty
                                    )
                                  }
                                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                                >
                                  Revisi
                                </button>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => completeProductionOrder(order.id)}
                              title="Selesaikan cetak, potong bahan baku (BOM) & masukkan stok jadi"
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 cursor-pointer"
                            >
                              <PackageCheck className="w-3.5 h-3.5" />
                              Selesai Cetak
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="pt-3 border-t border-slate-100 flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                          <CheckCircle className="w-4 h-4" />
                          Tahap 2: Selesai Cetak ✓ — Stok Gudang &amp; BOM Tersinkron
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}

      {/* Modal: Cetak / Terbitkan SPK dari SO */}
      {spkModalPo && (() => {
        const modalImages = designImagesByPoId[spkModalPo.id] || [];
        const modalMockup = resolvePrimaryMockupImage(spkModalPo, modalImages);
        const modalSpecs = getDesignSpecsList(spkModalPo);
        const modalRepeat = isRepeatOrPlainOrder(spkModalPo);
        const modalFilmStatus = resolveFilmAfdukStatus(spkModalPo);
        const modalFilmMeta = FILM_AFDUK_STATUS_META[modalFilmStatus];

        return (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">Cetak SPK Produksi</h3>
                <p className="text-[11px] text-slate-600 font-semibold mt-0.5">
                  {spkModalPo.poNumber} · {spkModalPo.brandName} ·{' '}
                  <span className="text-indigo-700">{modalFilmMeta.label}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSpkModalPo(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Preview Mockup Final & Spesifikasi Desain yang otomatis tersalin */}
            <div className="mb-4 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 flex items-start gap-3">
              {modalMockup ? (
                <button
                  type="button"
                  onClick={() =>
                    setPreviewImage({
                      fileName: modalMockup.fileName,
                      dataUrl: modalMockup.dataUrl,
                      imageKind: 'mockup_final',
                    })
                  }
                  className="w-14 h-14 rounded-lg border border-indigo-200 bg-white overflow-hidden shrink-0 cursor-pointer"
                  title="Perbesar Mockup Final"
                >
                  <img
                    src={modalMockup.dataUrl}
                    alt={modalMockup.fileName}
                    className="w-full h-full object-cover"
                  />
                </button>
              ) : (
                <div className="w-14 h-14 rounded-lg border border-dashed border-indigo-300 bg-white flex items-center justify-center text-[9px] font-semibold text-indigo-400 text-center px-1 shrink-0">
                  {modalRepeat ? 'Repeat / Polos' : 'No Mockup'}
                </div>
              )}
              <div className="min-w-0 flex-1 space-y-0.5 text-[11px]">
                <div className="font-bold text-indigo-950">
                  Mockup Final &amp; Spesifikasi Desain
                </div>
                {modalSpecs.length > 0 ? (
                  <div className="text-indigo-900/90 leading-snug">
                    {modalSpecs.map((s) => `${s.label}: ${s.value}`).join(' · ')}
                  </div>
                ) : (
                  <div className="text-indigo-800/80">
                    {modalRepeat
                      ? 'Repeat Order (Desain Lama) / Produk Polos.'
                      : 'Tidak ada catatan spesifikasi tambahan.'}
                  </div>
                )}
              </div>
            </div>

            <form
              className="space-y-3.5 text-xs"
              onSubmit={async (e) => {
                e.preventDefault();
                const selectedRow = spkModalPo.items[spkForm.poItemIdx] || spkModalPo.items[0];
                const product = selectedRow?.itemId ? itemsById[selectedRow.itemId] : undefined;
                const prodName = product
                  ? product.name
                  : selectedRow?.customItemName || spkModalPo.brandName;

                const created = await createProductionOrder({
                  spkNumber: spkForm.spkNumber,
                  poId: spkModalPo.id,
                  poNumber: spkModalPo.poNumber,
                  printType: spkForm.printType,
                  productId: selectedRow?.itemId || '',
                  productName: prodName,
                  machineId: spkForm.machineId,
                  targetQty: spkForm.targetQty,
                  deadline: spkForm.deadline,
                  notes: spkForm.notes,
                });

                if (created) {
                  const machine = created.machineId ? machinesById[created.machineId] : undefined;
                  const bom = product ? bomsByProductId[product.id] : undefined;
                  await downloadSpkPdf({
                    order: created,
                    product,
                    machine,
                    bom,
                    itemsById,
                    linkedPo: spkModalPo,
                    mockupDataUrl: modalMockup?.dataUrl,
                  });
                  setSpkModalPo(null);
                }
              }}
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Nomor SPK</label>
                  <input
                    required
                    value={spkForm.spkNumber}
                    onChange={(e) =>
                      setSpkForm({ ...spkForm, spkNumber: e.target.value.toUpperCase() })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Deadline</label>
                  <input
                    type="date"
                    required
                    value={spkForm.deadline}
                    onChange={(e) => setSpkForm({ ...spkForm, deadline: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Item Produk dari SO {spkModalPo.poNumber}
                </label>
                <select
                  value={spkForm.poItemIdx}
                  onChange={(e) => {
                    const idx = Number(e.target.value);
                    const row = spkModalPo.items[idx];
                    setSpkForm({
                      ...spkForm,
                      poItemIdx: idx,
                      targetQty: row ? Math.max(1, Number(row.qty) || 1) : spkForm.targetQty,
                    });
                  }}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white font-medium"
                >
                  {spkModalPo.items.map((row, idx) => {
                    const master = row.itemId ? itemsById[row.itemId] : undefined;
                    const label = master
                      ? `${master.sku} — ${master.name}`
                      : row.customItemName || `Item #${idx + 1}`;
                    return (
                      <option key={idx} value={idx}>
                        {label} (Qty SO: {formatNumber(row.qty)})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Jenis Cetak</label>
                  <select
                    required
                    value={spkForm.printType}
                    onChange={(e) =>
                      setSpkForm({ ...spkForm, printType: e.target.value as PrintType })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white font-semibold"
                  >
                    {PRINT_TYPE_OPTIONS.map((pt) => (
                      <option key={pt} value={pt}>
                        {pt}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Target Kuantitas
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={spkForm.targetQty}
                    onChange={(e) =>
                      setSpkForm({ ...spkForm, targetQty: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Catatan Produksi</label>
                <input
                  value={spkForm.notes}
                  onChange={(e) => setSpkForm({ ...spkForm, notes: e.target.value })}
                  placeholder="Instruksi cetak / spesifikasi kemasan / catatan afduk"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSpkModalPo(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  Terbitkan &amp; Cetak SPK
                </button>
              </div>
            </form>
          </div>
        </div>
        );
      })()}

      {/* Lightbox Modal: Preview Gambar Mockup / Desain */}
      {previewImage && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4"
          onClick={() => setPreviewImage(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-2xl w-full p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 truncate">
                <Eye className="w-4 h-4 text-blue-600 shrink-0" />
                <span className="truncate">{previewImage.fileName}</span>
                {previewImage.imageKind === 'mockup_final' && (
                  <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                    Mockup Final
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="bg-slate-100 rounded-xl overflow-hidden flex items-center justify-center max-h-[75vh]">
              <img
                src={previewImage.dataUrl}
                alt={previewImage.fileName}
                className="max-h-[72vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
