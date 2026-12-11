import {
  CustomerPo,
  DeliveryOrder,
  FinanceTransaction,
  PoStatus,
  ProductionOrder,
  PurchasingOrder,
  PurchasingType,
} from '../types/erp';

export function isSoLinkedPurchasingType(purchaseType?: PurchasingType): boolean {
  return (
    purchaseType === 'job_order' ||
    purchaseType === 'makloon_jasa_subkon' ||
    purchaseType === 'makloon_terima_jadi'
  );
}

export type AutoPoStatusCode =
  | 'close'
  | 'partial_titip_gudang'
  | 'menunggu_pelunasan'
  | 'shipped_ready'
  | 'in_production'
  | 'open_produksi';

export interface AutoPoStatusResult {
  code: AutoPoStatusCode;
  label: string;
  subLabel?: string;
  badgeClass: string;
  mappedPoStatus: PoStatus;
  processDays: number;
  isPaidInFull: boolean;
  effectivePaidAmount: number;
  remainingPaymentAmount: number;
  orderedQty: number;
  deliveredQty: number;
  readyQty: number;
  remainingQty: number;
  titipGudangQty: number;
  hasTitipGudang: boolean;
  filmReady: boolean;
  printCompleted: boolean;
  procurementReady: boolean;
  jobOrderHpp: number;
  isMakloonMasuk: boolean;
  requiresPurchasing: boolean;
  customerMaterialReceived: boolean;
}

function parseDateOnly(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    const d = (value as { toDate: () => Date }).toDate();
    if (!Number.isNaN(d.getTime())) {
      return new Date(d.getFullYear(), d.getMonth(), d.getDate());
    }
  }
  const str = String(value).trim();
  const m = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

export function computeAutoPoStatus(
  po: CustomerPo,
  deliveryOrders: DeliveryOrder[],
  transactions: FinanceTransaction[],
  purchasingOrders: PurchasingOrder[] = [],
  productionOrders: ProductionOrder[] = []
): AutoPoStatusResult {
  const orderedQty = po.items.reduce((sum, row) => sum + (Number(row.qty) || 0), 0);

  const poDos = deliveryOrders.filter((d) => d.poId === po.id);
  const shippedOrDelivered = poDos.filter(
    (d) => d.status === 'shipped' || d.status === 'delivered'
  );
  const deliveredQty = shippedOrDelivered.reduce((sum, d) => sum + (Number(d.qty) || 0), 0);
  const readyQty = poDos
    .filter((d) => d.status === 'ready')
    .reduce((sum, d) => sum + (Number(d.qty) || 0), 0);

  const remainingQty = Math.max(0, orderedQty - deliveredQty);
  const hasTitipFlag = poDos.some((d) => Boolean(d.keepRemainingInClientStorage));
  const hasShipped = deliveredQty > 0;
  const isFullyShipped = orderedQty > 0 ? deliveredQty >= orderedQty : hasShipped;
  const hasTitipGudang = hasShipped && remainingQty > 0 && hasTitipFlag;
  const titipGudangQty = hasTitipGudang ? remainingQty : 0;

  // Monitoring AR payment aggregation for this PO
  const poNumberUpper = (po.poNumber || '').trim().toUpperCase();
  const linkedArTxs = transactions.filter((t) => {
    if (t.txType !== 'income') return false;
    if (t.poId && t.poId === po.id) return true;
    if (!t.poId && poNumberUpper) {
      return (
        t.docNumber.toUpperCase().includes(poNumberUpper) ||
        t.description.toUpperCase().includes(poNumberUpper)
      );
    }
    return false;
  });

  let paidArDpOnly = 0;
  let paidArNonDp = 0;
  let hasPendingAr = false;

  for (const tx of linkedArTxs) {
    if (tx.status === 'pending') {
      hasPendingAr = true;
      continue;
    }
    const descLower = (tx.description || '').toLowerCase();
    const isDpOnlyTx =
      descLower.includes('dp') &&
      !descLower.includes('pelunasan') &&
      !descLower.includes('sisa') &&
      !descLower.includes('lunas');
    if (isDpOnlyTx) {
      paidArDpOnly += Number(tx.amount) || 0;
    } else {
      paidArNonDp += Number(tx.amount) || 0;
    }
  }

  const totalAmount = Number(po.totalAmount) || 0;
  const dpAmount = Number(po.dpAmount) || 0;
  const effectivePaidAmount = Math.max(dpAmount, paidArDpOnly) + paidArNonDp;
  const remainingPaymentAmount = Math.max(0, totalAmount - effectivePaidAmount);

  const isPaidInFull =
    totalAmount > 0
      ? totalAmount - dpAmount <= 0 ||
        (dpAmount >= totalAmount && !hasPendingAr) ||
        (po.paymentStatus === 'Lunas' && !hasPendingAr) ||
        (effectivePaidAmount >= totalAmount && !hasPendingAr)
      : po.paymentStatus === 'Lunas';

  const isMakloonMasuk = po.orderType === 'makloon_masuk';
  const requiresPurchasing = !isMakloonMasuk && po.requiresPurchasing !== false;
  const customerMaterialReceived = Boolean(po.customerMaterialReceived);

  // Linked SO-level Purchasing & Makloon Subcon HPP & readiness
  const linkedJobPurchases = purchasingOrders.filter(
    (pur) => isSoLinkedPurchasingType(pur.purchaseType) && pur.poId === po.id
  );
  const computedHpp = linkedJobPurchases.reduce(
    (sum, pur) => sum + (Number(pur.totalAmount) || 0),
    0
  );
  const jobOrderHpp = Math.max(Number(po.hppAccumulated) || 0, computedHpp);
  const allLinkedReceived =
    linkedJobPurchases.length > 0 &&
    linkedJobPurchases.every((pur) => pur.status === 'received');
  const customerMaterialReady =
    customerMaterialReceived || po.materialProcurementStatus === 'ready';
  const procurementReady = isMakloonMasuk
    ? linkedJobPurchases.length > 0
      ? customerMaterialReady && allLinkedReceived
      : customerMaterialReady
    : linkedJobPurchases.length > 0
    ? allLinkedReceived
    : po.materialProcurementStatus === 'ready';
  const hasMakloonVendorPurchase = linkedJobPurchases.some(
    (pur) =>
      pur.purchaseType === 'makloon_jasa_subkon' ||
      pur.purchaseType === 'makloon_terima_jadi'
  );

  // Tahap Produksi
  const linkedSpks = productionOrders.filter((o) => o.poId === po.id);
  const filmReady =
    po.filmAfdukStatus === 'film_ready' ||
    Boolean(po.praCetakFilmReady) ||
    linkedSpks.some((o) => o.filmAfdukStatus === 'film_ready');
  const printCompleted =
    Boolean(po.printCompleted) ||
    (linkedSpks.length > 0 && linkedSpks.every((o) => o.status === 'completed'));
  const hasProductionActivity =
    filmReady ||
    printCompleted ||
    linkedSpks.some((o) => o.status === 'in_progress' || o.status === 'qc' || o.status === 'completed');

  // Hitung lama hari proses PO/SO
  const now = new Date();
  const todayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startDate =
    parseDateOnly(po.poDate) ||
    parseDateOnly(po.convertedToSoAt) ||
    parseDateOnly(po.createdAt) ||
    todayDate;

  const isDone = isPaidInFull && hasShipped && isFullyShipped;
  let endDate = todayDate;
  if (isDone && shippedOrDelivered.length > 0) {
    const deliveryDates = shippedOrDelivered
      .map((d) => parseDateOnly(d.deliveredAt) || parseDateOnly(d.shipDate) || parseDateOnly(d.updatedAt))
      .filter((d): d is Date => Boolean(d));
    if (deliveryDates.length > 0) {
      endDate = new Date(Math.max(...deliveryDates.map((d) => d.getTime())));
    }
  }
  const processDays = Math.max(0, Math.floor((endDate.getTime() - startDate.getTime()) / 86400000));

  const base = {
    processDays,
    isPaidInFull,
    effectivePaidAmount,
    remainingPaymentAmount,
    orderedQty,
    deliveredQty,
    readyQty,
    remainingQty,
    titipGudangQty,
    hasTitipGudang,
    filmReady,
    printCompleted,
    procurementReady,
    jobOrderHpp,
    isMakloonMasuk,
    requiresPurchasing,
    customerMaterialReceived,
  };

  // 5. Done: barang terkirim penuh & SO - DP = 0 atau AR sudah dibayar lunas
  if (isDone) {
    return {
      ...base,
      code: 'close',
      label: 'Done',
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-300',
      mappedPoStatus: 'completed',
      remainingQty: 0,
      titipGudangQty: 0,
      hasTitipGudang: false,
    };
  }

  // Pengiriman Parsial Lunas + Titip Gudang Klien
  if (isPaidInFull && hasShipped && !isFullyShipped && hasTitipFlag) {
    return {
      ...base,
      code: 'partial_titip_gudang',
      label: 'Shipped · Titip Gudang',
      badgeClass: 'bg-purple-50 text-purple-700 border-purple-300',
      mappedPoStatus: 'shipped',
    };
  }

  // 4. Menunggu Pelunasan: setelah barang dikirim jika SO - DP > 0
  if (hasShipped && !isPaidInFull) {
    return {
      ...base,
      code: 'menunggu_pelunasan',
      label: 'Menunggu Pelunasan',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-300',
      mappedPoStatus: 'shipped',
    };
  }

  // 3. Shipped: setelah selesai produksi (atau pengiriman parsial lunas)
  if (printCompleted || hasShipped) {
    return {
      ...base,
      code: 'shipped_ready',
      label: 'Shipped',
      badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-300',
      mappedPoStatus: 'shipped',
    };
  }

  // 2. In Production: bahan baku tiba, pesanan makloon vendor dibuat purchasing, atau barang makloon konsumen tiba
  const inProductionTriggered =
    procurementReady ||
    hasMakloonVendorPurchase ||
    (isMakloonMasuk && customerMaterialReady) ||
    hasProductionActivity ||
    po.status === 'in_production';

  if (inProductionTriggered) {
    return {
      ...base,
      code: 'in_production',
      label: 'In Production',
      badgeClass: 'bg-blue-50 text-blue-700 border-blue-300',
      mappedPoStatus: 'in_production',
    };
  }

  // 1. Waiting Material: sebelum bahan baku / barang konsumen tiba
  return {
    ...base,
    code: 'open_produksi',
    label: 'Waiting Material',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
    mappedPoStatus: 'confirmed',
  };
}
