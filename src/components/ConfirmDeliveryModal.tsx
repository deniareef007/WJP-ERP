import { useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Loader2,
  PackageCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { DeliveryOrder } from '../types/erp';
import { formatNumber } from '../utils/formatters';
import { compressDesignImage } from '../utils/imageUpload';

interface ConfirmDeliveryModalProps {
  delivery: DeliveryOrder;
  onClose: () => void;
}

export function ConfirmDeliveryModal({
  delivery,
  onClose,
}: ConfirmDeliveryModalProps) {
  const { partnersById, itemsById, posById, confirmDeliveryWithProof, pushToast } =
    useErp();

  const customer = partnersById[delivery.customerId];
  const item = itemsById[delivery.itemId];
  const po = delivery.poId ? posById[delivery.poId] : undefined;

  const [recipientName, setRecipientName] = useState(delivery.recipientName || '');
  const [trackingNumber, setTrackingNumber] = useState(delivery.trackingNumber || '');
  const [proofDataUrl, setProofDataUrl] = useState(delivery.proofImageDataUrl || '');
  const [proofFileName, setProofFileName] = useState(delivery.proofImageFileName || '');
  const [compressing, setCompressing] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = async (file?: File | null) => {
    if (!file) return;
    setCompressing(true);
    try {
      const compressed = await compressDesignImage(file, 900, 320000);
      setProofDataUrl(compressed.dataUrl);
      setProofFileName(compressed.fileName);
    } catch (error) {
      pushToast({
        title: 'Gagal Memproses Foto Bukti',
        description:
          error instanceof Error
            ? error.message
            : 'Pastikan file yang dipilih adalah gambar yang valid.',
        variant: 'warning',
      });
    } finally {
      setCompressing(false);
      if (cameraInputRef.current) cameraInputRef.current.value = '';
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipientName.trim()) {
      pushToast({
        title: 'Nama Penerima Barang Wajib Diisi',
        description: 'Isi nama lengkap penerima sebelum konfirmasi terkirim.',
        variant: 'warning',
      });
      return;
    }

    setSubmitting(true);
    try {
      await confirmDeliveryWithProof(delivery.id, {
        recipientName: recipientName.trim(),
        trackingNumber: trackingNumber.trim(),
        proofImageDataUrl: proofDataUrl,
        proofImageFileName: proofFileName,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl max-w-lg w-full max-h-[94vh] overflow-y-auto shadow-2xl">
        {/* Top Mobile Handle + Header */}
        <div className="sticky top-0 z-10 bg-white border-b border-slate-100 px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <PackageCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                Konfirmasi Terkirim + Foto Bukti
              </h3>
              <p className="text-[11px] font-mono text-slate-500 truncate">
                {delivery.doNumber}
                {po ? ` · ${po.poNumber}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            aria-label="Tutup modal konfirmasi terkirim"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          {/* Summary Card */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-900 truncate">
                {customer ? customer.name : delivery.customerId}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 font-bold text-[10px] shrink-0">
                Dalam Pengiriman
              </span>
            </div>
            <div className="text-slate-700 font-medium">
              {item ? item.name : delivery.itemId} —{' '}
              <span className="font-mono font-bold text-slate-900">
                {formatNumber(delivery.qty)} {item?.unit || 'Pcs'}
              </span>
            </div>
            {delivery.notes && (
              <div className="text-[11px] text-slate-500 leading-snug">
                Alamat/Brand: {delivery.notes}
              </div>
            )}
          </div>

          {/* 1. Nama Penerima Barang (Wajib) */}
          <div>
            <label className="block font-bold text-slate-800 mb-1.5">
              Nama Penerima Barang <span className="text-rose-600">*</span>
            </label>
            <input
              type="text"
              required
              maxLength={120}
              value={recipientName}
              onChange={(e) => setRecipientName(e.target.value)}
              placeholder="Contoh: Ibu Rina (Gudang / Kasir Outlet)"
              className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {/* 2. No. Resi Ekspedisi (Opsional) */}
          <div>
            <label className="block font-bold text-slate-800 mb-1.5">
              No. Resi Ekspedisi{' '}
              <span className="font-normal text-slate-500">(Opsional — jika via kargo/ekspedisi)</span>
            </label>
            <input
              type="text"
              maxLength={80}
              value={trackingNumber}
              onChange={(e) => setTrackingNumber(e.target.value.toUpperCase())}
              placeholder="Contoh: JNE-88291029 / LION-99182"
              className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl font-mono text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {/* 3. Foto Bukti Terima & Surat Jalan Bertanda Tangan */}
          <div className="space-y-2">
            <label className="block font-bold text-slate-800">
              Foto Bukti Terima &amp; Surat Jalan Bertanda Tangan
            </label>
            <p className="text-[11px] text-slate-500 leading-snug">
              Gambar otomatis dikompresi ringan sebelum disimpan ke Supabase Cloud agar
              langsung tampil di monitoring Office.
            </p>

            {/* Hidden Native Camera & File Inputs */}
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => handleFileChange(e.target.files?.[0])}
              className="hidden"
            />
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => handleFileChange(e.target.files?.[0])}
              className="hidden"
            />

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={compressing}
                onClick={() => cameraInputRef.current?.click()}
                className="flex items-center justify-center gap-2 py-3 px-3 rounded-xl bg-slate-900 text-white font-bold hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
              >
                {compressing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Camera className="w-4 h-4 text-emerald-400" />
                )}
                <span>Ambil Foto Kamera</span>
              </button>

              <button
                type="button"
                disabled={compressing}
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center justify-center gap-2 py-3 px-3 rounded-xl border border-slate-300 bg-white text-slate-800 font-bold hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
              >
                <Upload className="w-4 h-4 text-blue-600" />
                <span>Upload / Galeri</span>
              </button>
            </div>

            {proofDataUrl && (
              <div className="mt-2 relative border border-emerald-200 bg-emerald-50/40 rounded-xl p-2.5">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-[11px] font-semibold text-emerald-800 truncate">
                    ✓ Foto siap diunggah: {proofFileName || 'bukti-terima.jpg'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setProofDataUrl('');
                      setProofFileName('');
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-rose-200 text-rose-600 text-[11px] font-semibold hover:bg-rose-50 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3 h-3" />
                    Hapus
                  </button>
                </div>
                <img
                  src={proofDataUrl}
                  alt="Preview Foto Bukti Terima"
                  className="w-full max-h-56 object-contain rounded-lg border border-slate-200 bg-white"
                />
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || compressing || !recipientName.trim()}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer shadow-sm"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>Simpan &amp; Tandai Terkirim</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
