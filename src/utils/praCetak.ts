import {
  CustomerPo,
  FilmAfdukStatus,
  MockupApprovalStatus,
  PoDesignImage,
  ProductionOrder,
} from '../types/erp';

export const MOCKUP_STATUS_META: Record<
  MockupApprovalStatus,
  { label: string; shortLabel: string; badgeClass: string }
> = {
  draft_revision: {
    label: 'Draft / Revisi Desain',
    shortLabel: 'Draft / Revisi',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  acc_final: {
    label: 'ACC Mockup Final',
    shortLabel: 'ACC Final',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
};

export const FILM_AFDUK_ORDER: FilmAfdukStatus[] = [
  'waiting_film',
  'processing_film',
  'film_ready',
];

export const FILM_AFDUK_STATUS_META: Record<
  FilmAfdukStatus,
  {
    label: string;
    shortLabel: string;
    badgeClass: string;
    activeBtnClass: string;
    idleBtnClass: string;
  }
> = {
  waiting_film: {
    label: 'Menunggu Cetak Film / Afduk',
    shortLabel: 'Menunggu Film',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    activeBtnClass: 'bg-amber-500 text-white border-amber-600 shadow-xs',
    idleBtnClass: 'bg-white text-slate-600 border-slate-200 hover:bg-amber-50 hover:text-amber-800',
  },
  processing_film: {
    label: 'Proses Film / Screen',
    shortLabel: 'Proses Film',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
    activeBtnClass: 'bg-blue-600 text-white border-blue-700 shadow-xs',
    idleBtnClass: 'bg-white text-slate-600 border-slate-200 hover:bg-blue-50 hover:text-blue-700',
  },
  film_ready: {
    label: 'Film Ready (Siap Cetak)',
    shortLabel: 'Film Ready',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    activeBtnClass: 'bg-emerald-600 text-white border-emerald-700 shadow-xs',
    idleBtnClass:
      'bg-white text-slate-600 border-slate-200 hover:bg-emerald-50 hover:text-emerald-700',
  },
};

export function resolveMockupStatus(
  po: Pick<CustomerPo, 'mockupStatus' | 'praCetakClientApproved'>
): MockupApprovalStatus {
  if (po.mockupStatus === 'acc_final' || po.mockupStatus === 'draft_revision') {
    return po.mockupStatus;
  }
  return po.praCetakClientApproved ? 'acc_final' : 'draft_revision';
}

export function isRepeatOrPlainOrder(
  po: Pick<CustomerPo, 'designRepeatOrPlain' | 'poCategory'>
): boolean {
  return Boolean(po.designRepeatOrPlain) || po.poCategory === 'Retail (Polos)';
}

export function isMockupApprovedForConversion(
  po: Pick<CustomerPo, 'mockupStatus' | 'praCetakClientApproved' | 'designRepeatOrPlain' | 'poCategory'>
): boolean {
  if (isRepeatOrPlainOrder(po)) return true;
  return resolveMockupStatus(po) === 'acc_final';
}

export function resolveFilmAfdukStatus(
  po?: Pick<CustomerPo, 'filmAfdukStatus' | 'praCetakFilmReady'> | null
): FilmAfdukStatus {
  if (!po) return 'waiting_film';
  if (
    po.filmAfdukStatus === 'waiting_film' ||
    po.filmAfdukStatus === 'processing_film' ||
    po.filmAfdukStatus === 'film_ready'
  ) {
    return po.filmAfdukStatus;
  }
  return po.praCetakFilmReady ? 'film_ready' : 'waiting_film';
}

export function resolveSpkFilmAfdukStatus(
  order: Pick<ProductionOrder, 'filmAfdukStatus'>,
  linkedPo?: Pick<CustomerPo, 'filmAfdukStatus' | 'praCetakFilmReady'> | null
): FilmAfdukStatus {
  if (
    order.filmAfdukStatus === 'waiting_film' ||
    order.filmAfdukStatus === 'processing_film' ||
    order.filmAfdukStatus === 'film_ready'
  ) {
    return order.filmAfdukStatus;
  }
  return resolveFilmAfdukStatus(linkedPo);
}

export function resolvePrimaryMockupImage(
  po?: Pick<CustomerPo, 'finalMockupSnapshot'> | null,
  images: PoDesignImage[] = []
): { fileName: string; dataUrl: string } | null {
  const explicitFinal = images.find((img) => img.imageKind === 'mockup_final' && img.dataUrl);
  if (explicitFinal) {
    return { fileName: explicitFinal.fileName, dataUrl: explicitFinal.dataUrl };
  }
  if (po?.finalMockupSnapshot?.dataUrl) {
    return {
      fileName: po.finalMockupSnapshot.fileName || 'mockup-final.jpg',
      dataUrl: po.finalMockupSnapshot.dataUrl,
    };
  }
  const firstImg = images.find((img) => Boolean(img.dataUrl));
  if (firstImg) {
    return { fileName: firstImg.fileName, dataUrl: firstImg.dataUrl };
  }
  return null;
}

export function resolveSpkMockupImage(
  order: Pick<ProductionOrder, 'mockupImageDataUrl' | 'mockupImageFileName'>,
  linkedPo?: Pick<CustomerPo, 'finalMockupSnapshot'> | null,
  poImages: PoDesignImage[] = []
): { fileName: string; dataUrl: string } | null {
  if (order.mockupImageDataUrl) {
    return {
      fileName: order.mockupImageFileName || 'mockup-final.jpg',
      dataUrl: order.mockupImageDataUrl,
    };
  }
  return resolvePrimaryMockupImage(linkedPo, poImages);
}

export function getDesignSpecsList(source?: {
  designInkColors?: string;
  designPrintPosition?: string;
  designPrintAreaSize?: string;
  designNotes?: string;
  designRepeatOrPlain?: boolean;
} | null): Array<{ label: string; value: string }> {
  if (!source) return [];
  const rows: Array<{ label: string; value: string }> = [];
  if (source.designInkColors?.trim()) {
    rows.push({ label: 'Warna Tinta', value: source.designInkColors.trim() });
  }
  if (source.designPrintPosition?.trim()) {
    rows.push({ label: 'Sisi / Posisi', value: source.designPrintPosition.trim() });
  }
  if (source.designPrintAreaSize?.trim()) {
    rows.push({ label: 'Area Cetak', value: source.designPrintAreaSize.trim() });
  }
  if (source.designNotes?.trim()) {
    rows.push({ label: 'Catatan Desain', value: source.designNotes.trim() });
  }
  return rows;
}
