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
  | 'in_production'
  | 'open_produksi';

export interface AutoPoStatusResult {
  code: AutoPoStatusCode;
  label: string;
  subLabel?: string;
  badgeClass: string;
  mappedPoStatus: PoStatus;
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
      ? (dpAmount >= totalAmount && !hasPendingAr) ||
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
  const procurementReady = isMakloonMasuk
    ? customerMaterialReceived
    : linkedJobPurchases.length > 0
    ? allLinkedReceived
    : po.materialProcurementStatus === 'ready';

  // 2 Tahap Produksi: (1) Film Ready & (2) Selesai Cetak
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

  const base = {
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

  // Kondisi Completed:
  // 1) DP 100% langsung Completed setelah kirim
  // 2) DP < 100% menjadi Completed saat sisa tagihan dibayar lunas setelah kirim
  if (isPaidInFull && hasShipped && isFullyShipped) {
    return {
      ...base,
      code: 'close',
      label: 'Completed',
      subLabel: dpAmount >= totalAmount && totalAmount > 0 ? 'DP 100% · Terkirim' : 'Lunas & Terkirim',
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
      subLabel: 'Lunas (Sebagian Terkirim)',
      badgeClass: 'bg-purple-50 text-purple-700 border-purple-300',
      mappedPoStatus: 'shipped',
    };
  }

  // Kondisi Shipped: sudah kirim namun DP < 100% (menunggu pelunasan sisa tagihan) atau pengiriman parsial
  if (hasShipped || (po.status === 'shipped' && !isPaidInFull)) {
    return {
      ...base,
      code: 'menunggu_pelunasan',
      label: 'Shipped',
      subLabel: !isPaidInFull ? 'Menunggu Pelunasan Sisa Tagihan' : 'Dikirim Sebagian',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-300',
      mappedPoStatus: 'shipped',
    };
  }

  // Kondisi In Production: otomatis aktif saat Film Ready selesai dibuat (atau cetak dimulai/selesai)
  if (hasProductionActivity || po.status === 'in_production') {
    return {
      ...base,
      code: 'in_production',
      label: 'In Production',
      subLabel: printCompleted
        ? 'Tahap 2: Selesai Cetak'
        : filmReady
        ? 'Tahap 1: Film Ready'
        : 'Sedang Produksi',
      badgeClass: 'bg-blue-50 text-blue-700 border-blue-300',
      mappedPoStatus: 'in_production',
    };
  }

  // Awal masuk Sales Order sebelum Film Ready
  return {
    ...base,
    code: 'open_produksi',
    label: 'Menunggu Film',
    subLabel:
      po.filmAfdukStatus === 'processing_film' ? 'Proses Film / Screen' : 'Menunggu Film Ready',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
    mappedPoStatus: 'confirmed',
  };
}
