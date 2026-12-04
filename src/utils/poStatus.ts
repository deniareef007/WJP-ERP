import {
  CustomerPo,
  DeliveryOrder,
  FinanceTransaction,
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
  | 'open_produksi'
  | 'menunggu_pelunasan';

export interface AutoPoStatusResult {
  code: AutoPoStatusCode;
  label: string;
  badgeClass: string;
  isPaidInFull: boolean;
  effectivePaidAmount: number;
  orderedQty: number;
  deliveredQty: number;
  readyQty: number;
  remainingQty: number;
  titipGudangQty: number;
  hasTitipGudang: boolean;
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
  purchasingOrders: PurchasingOrder[] = []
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
  const hasTitipGudang = deliveredQty > 0 && remainingQty > 0 && hasTitipFlag;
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

  const isPaidInFull =
    totalAmount > 0 &&
    ((dpAmount >= totalAmount && !hasPendingAr) ||
      (po.paymentStatus === 'Lunas' && !hasPendingAr) ||
      (effectivePaidAmount >= totalAmount && !hasPendingAr));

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
  const procurementReady = isMakloonMasuk
    ? customerMaterialReceived
    : po.materialProcurementStatus === 'ready' ||
      linkedJobPurchases.some((pur) => pur.status === 'received');

  if (isPaidInFull && orderedQty > 0 && deliveredQty >= orderedQty) {
    return {
      code: 'close',
      label: 'CLOSE',
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-300',
      isPaidInFull,
      effectivePaidAmount,
      orderedQty,
      deliveredQty,
      readyQty,
      remainingQty: 0,
      titipGudangQty: 0,
      hasTitipGudang: false,
      procurementReady,
      jobOrderHpp,
      isMakloonMasuk,
      requiresPurchasing,
      customerMaterialReceived,
    };
  }

  if (isPaidInFull && deliveredQty > 0 && deliveredQty < orderedQty) {
    return {
      code: 'partial_titip_gudang',
      label: 'PARTIAL - TITIP GUDANG (LUNAS)',
      badgeClass: 'bg-purple-50 text-purple-700 border-purple-300',
      isPaidInFull,
      effectivePaidAmount,
      orderedQty,
      deliveredQty,
      readyQty,
      remainingQty,
      titipGudangQty: remainingQty,
      hasTitipGudang: true,
      procurementReady,
      jobOrderHpp,
      isMakloonMasuk,
      requiresPurchasing,
      customerMaterialReceived,
    };
  }

  if (!isPaidInFull && (deliveredQty > 0 || hasPendingAr)) {
    return {
      code: 'menunggu_pelunasan',
      label: 'MENUNGGU PELUNASAN',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-300',
      isPaidInFull,
      effectivePaidAmount,
      orderedQty,
      deliveredQty,
      readyQty,
      remainingQty,
      titipGudangQty,
      hasTitipGudang,
      procurementReady,
      jobOrderHpp,
      isMakloonMasuk,
      requiresPurchasing,
      customerMaterialReceived,
    };
  }

  return {
    code: 'open_produksi',
    label: 'OPEN / PRODUKSI',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-300',
    isPaidInFull,
    effectivePaidAmount,
    orderedQty,
    deliveredQty,
    readyQty,
    remainingQty,
    titipGudangQty,
    hasTitipGudang,
    procurementReady,
    jobOrderHpp,
    isMakloonMasuk,
    requiresPurchasing,
    customerMaterialReceived,
  };
}
