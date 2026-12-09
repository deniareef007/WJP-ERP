import { CustomerPo } from '../types/erp';
import { isMockupApprovedForConversion, isRepeatOrPlainOrder } from './praCetak';

export type PenawaranStatusCode =
  | 'belum_persetujuan'
  | 'menunggu_dp'
  | 'acc_tanpa_dp'
  | 'dp_lt_50_pending'
  | 'dp_lt_50_approved'
  | 'dp_50'
  | 'dp_gt_50'
  | 'lunas_100';

export type PenawaranStatusLabel =
  | 'Belum ada persetujuan'
  | 'Menunggu Bayar DP'
  | 'ACC Tanpa DP'
  | 'DP < 50%'
  | 'DP 50%'
  | 'DP > 50%'
  | 'Bayar Lunas (100%)';

export interface PenawaranStatusResult {
  code: PenawaranStatusCode;
  label: PenawaranStatusLabel;
  dpPercent: number;
  needsApproval: boolean;
  financeApproved: boolean;
  ownerApproved: boolean;
  isFullyApproved: boolean;
  returnedToPenawaran: boolean;
  dpEligibleForSalesOrder: boolean;
  mockupReadyForSalesOrder: boolean;
  isRepeatOrPlain: boolean;
  eligibleForSalesOrder: boolean;
  badgeClass: string;
}

export function computePenawaranStatus(
  po: Pick<
    CustomerPo,
    | 'totalAmount'
    | 'dpAmount'
    | 'financeApproved'
    | 'ownerApproved'
    | 'returnedToPenawaran'
    | 'mockupStatus'
    | 'praCetakClientApproved'
    | 'designRepeatOrPlain'
    | 'poCategory'
    | 'status'
  >
): PenawaranStatusResult {
  const total = Number(po.totalAmount) || 0;
  const dp = Math.max(0, Number(po.dpAmount) || 0);
  const financeApproved = Boolean(po.financeApproved);
  const ownerApproved = Boolean(po.ownerApproved);
  const returnedToPenawaran = Boolean(po.returnedToPenawaran);

  const isRepeatOrPlain = isRepeatOrPlainOrder({
    designRepeatOrPlain: po.designRepeatOrPlain,
    poCategory: po.poCategory || 'Cetak Datar',
  });
  const explicitMockupReady = isMockupApprovedForConversion({
    mockupStatus: po.mockupStatus,
    praCetakClientApproved: po.praCetakClientApproved,
    designRepeatOrPlain: po.designRepeatOrPlain,
    poCategory: po.poCategory || 'Cetak Datar',
  });
  // Pertahankan kompatibilitas SO lama yang sudah terkonfirmasi sebelum pembaruan 2-tahap
  const isLegacyActiveSo =
    po.mockupStatus === undefined &&
    po.designRepeatOrPlain === undefined &&
    po.status !== undefined &&
    po.status !== 'draft';
  const mockupReadyForSalesOrder = explicitMockupReady || isLegacyActiveSo;

  const makeResult = (
    base: Omit<
      PenawaranStatusResult,
      'mockupReadyForSalesOrder' | 'isRepeatOrPlain' | 'eligibleForSalesOrder'
    >
  ): PenawaranStatusResult => ({
    ...base,
    mockupReadyForSalesOrder,
    isRepeatOrPlain,
    eligibleForSalesOrder: base.dpEligibleForSalesOrder && mockupReadyForSalesOrder,
  });

  if (total <= 0) {
    return makeResult({
      code: 'belum_persetujuan',
      label: 'Belum ada persetujuan',
      dpPercent: 0,
      needsApproval: false,
      financeApproved,
      ownerApproved,
      isFullyApproved: false,
      returnedToPenawaran,
      dpEligibleForSalesOrder: false,
      badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    });
  }

  const ratio = dp / total;
  const dpPercent = Math.min(100, Math.round(ratio * 1000) / 10);

  if (dp <= 0) {
    if (financeApproved && ownerApproved) {
      return makeResult({
        code: 'acc_tanpa_dp',
        label: 'ACC Tanpa DP',
        dpPercent: 0,
        needsApproval: false,
        financeApproved: true,
        ownerApproved: true,
        isFullyApproved: true,
        returnedToPenawaran,
        dpEligibleForSalesOrder: !returnedToPenawaran,
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      });
    }
    return makeResult({
      code: 'menunggu_dp',
      label: 'Menunggu Bayar DP',
      dpPercent: 0,
      needsApproval: false,
      financeApproved,
      ownerApproved,
      isFullyApproved: false,
      returnedToPenawaran,
      dpEligibleForSalesOrder: false,
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    });
  }

  if (dp >= total || ratio >= 0.9999) {
    return makeResult({
      code: 'lunas_100',
      label: 'Bayar Lunas (100%)',
      dpPercent: 100,
      needsApproval: false,
      financeApproved: true,
      ownerApproved: true,
      isFullyApproved: true,
      returnedToPenawaran,
      dpEligibleForSalesOrder: !returnedToPenawaran,
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    });
  }

  if (Math.abs(ratio - 0.5) < 0.0005) {
    return makeResult({
      code: 'dp_50',
      label: 'DP 50%',
      dpPercent: 50,
      needsApproval: false,
      financeApproved: true,
      ownerApproved: true,
      isFullyApproved: true,
      returnedToPenawaran,
      dpEligibleForSalesOrder: !returnedToPenawaran,
      badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
    });
  }

  if (ratio > 0.5) {
    return makeResult({
      code: 'dp_gt_50',
      label: 'DP > 50%',
      dpPercent,
      needsApproval: false,
      financeApproved: true,
      ownerApproved: true,
      isFullyApproved: true,
      returnedToPenawaran,
      dpEligibleForSalesOrder: !returnedToPenawaran,
      badgeClass: 'bg-cyan-50 text-cyan-800 border-cyan-200',
    });
  }

  const isFullyApproved = financeApproved && ownerApproved;
  return makeResult({
    code: isFullyApproved ? 'dp_lt_50_approved' : 'dp_lt_50_pending',
    label: 'DP < 50%',
    dpPercent,
    needsApproval: true,
    financeApproved,
    ownerApproved,
    isFullyApproved,
    returnedToPenawaran,
    dpEligibleForSalesOrder: isFullyApproved && !returnedToPenawaran,
    badgeClass: isFullyApproved
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : 'bg-rose-50 text-rose-700 border-rose-200',
  });
}
