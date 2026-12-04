import { jsPDF } from 'jspdf';
import { CustomerPo, DeliveryOrder, MasterItem, MasterPartner } from '../types/erp';
import { formatDateID, formatNumber } from './formatters';
import { drawCompanyLetterhead } from './pdfHeader';

interface ExportSuratJalanPdfParams {
  delivery: DeliveryOrder;
  customer?: MasterPartner;
  item?: MasterItem;
  po?: CustomerPo;
}

const DELIVERY_STATUS_LABEL: Record<DeliveryOrder['status'], string> = {
  ready: 'Siap Muat',
  shipped: 'Dalam Pengiriman',
  delivered: 'Terkirim',
};

const COPIES = [
  {
    code: 'RANGKAP 1: KONSUMEN',
    accentRgb: [18, 59, 93] as [number, number, number],
  },
  {
    code: 'RANGKAP 2: ARSIP PT WINATA JAYA PACKINDO',
    accentRgb: [51, 65, 85] as [number, number, number],
  },
];

export async function downloadSuratJalanPdf({
  delivery,
  customer,
  item,
  po,
}: ExportSuratJalanPdfParams): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  for (let copyIndex = 0; copyIndex < COPIES.length; copyIndex++) {
    const copy = COPIES[copyIndex];
    if (copyIndex > 0) {
      doc.addPage();
    }

    let y = await drawCompanyLetterhead(doc, {
      title: 'SURAT JALAN (DELIVERY ORDER)',
      docNumber: delivery.doNumber,
      subLine: `${copy.code} · Tgl Kirim: ${formatDateID(delivery.shipDate)}`,
      margin,
    });

    // Copy Banner Badge
    doc.setFillColor(copy.accentRgb[0], copy.accentRgb[1], copy.accentRgb[2]);
    doc.roundedRect(margin, y, contentWidth, 7.5, 1.5, 1.5, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(copy.code, pageWidth / 2, y + 5, { align: 'center' });
    y += 11;

    // Info Card
    doc.setDrawColor(226, 232, 240);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(margin, y, contentWidth, 38, 2, 2, 'FD');

    doc.setTextColor(71, 85, 105);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text('INFORMASI PENGIRIMAN', margin + 4, y + 6);
    doc.text('TUJUAN KONSUMEN', margin + contentWidth / 2 + 2, y + 6);

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);

    const leftRows = [
      `No. Surat Jalan : ${delivery.doNumber}`,
      `Tanggal Kirim   : ${formatDateID(delivery.shipDate)}`,
      `Referensi SO/PO : ${po ? po.poNumber : '-'}`,
      `Supir / Armada  : ${delivery.driverName || '-'} (${delivery.vehicleNo || '-'})`,
      `No. Resi Eksp.  : ${delivery.trackingNumber || '-'}`,
    ];
    leftRows.forEach((line, i) => {
      doc.text(line, margin + 4, y + 12 + i * 5);
    });

    const rightX = margin + contentWidth / 2 + 2;
    const rightRows = [
      `Konsumen : ${customer ? customer.name : delivery.customerId}`,
      `Brand    : ${po?.brandName || '-'}`,
      `Kontak   : ${customer?.phone || '-'}`,
      `Kota     : ${customer?.city || '-'}`,
      `Status   : ${DELIVERY_STATUS_LABEL[delivery.status]}`,
    ];
    rightRows.forEach((line, i) => {
      doc.text(line, rightX, y + 12 + i * 5);
    });

    y += 43;

    if (delivery.notes) {
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      const wrappedAddr = doc.splitTextToSize(
        `Tujuan Brand / Alamat Kirim: ${delivery.notes}`,
        contentWidth
      );
      doc.text(wrappedAddr, margin, y);
      y += wrappedAddr.length * 4 + 4;
    }

    // Table Header
    const cols = [12, 34, 78, 28, 30];
    doc.setFillColor(18, 59, 93);
    doc.rect(margin, y, contentWidth, 8, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);

    const headers = ['No', 'SKU Produk', 'Nama Produk / Kemasan', 'Qty Kirim', 'Satuan'];
    let cx = margin;
    headers.forEach((h, i) => {
      const align = i === 3 ? 'right' : 'left';
      const tx = align === 'right' ? cx + cols[i] - 2 : cx + 2;
      doc.text(h, tx, y + 5.3, { align });
      cx += cols[i];
    });
    y += 8;

    // Item Row
    const prodName = item
      ? `${item.name}${item.ukuran && item.ukuran !== '-' ? ` (${item.ukuran})` : ''}`
      : delivery.itemId;
    const prodLines = doc.splitTextToSize(prodName, cols[2] - 4);
    const rowHeight = Math.max(14, prodLines.length * 4.5 + 5);

    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, contentWidth, rowHeight, 'S');
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);

    cx = margin;
    doc.text('1', cx + 2, y + 6.5);
    cx += cols[0];
    doc.text(item?.sku || '-', cx + 2, y + 6.5);
    cx += cols[1];
    doc.setFont('helvetica', 'bold');
    doc.text(prodLines, cx + 2, y + 6.5);
    doc.setFont('helvetica', 'normal');
    cx += cols[2];
    doc.setFont('helvetica', 'bold');
    doc.text(formatNumber(delivery.qty), cx + cols[3] - 2, y + 6.5, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    cx += cols[3];
    doc.text(item?.unit || 'Pcs', cx + 2, y + 6.5);

    y += rowHeight + 8;

    if (delivery.keepRemainingInClientStorage && (delivery.titipGudangQty ?? 0) > 0) {
      doc.setFillColor(245, 243, 255);
      doc.setDrawColor(196, 181, 253);
      doc.roundedRect(margin, y, contentWidth, 10, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(109, 40, 217);
      doc.text(
        `Alokasi Gudang Titipan Klien: Sisa ${formatNumber(delivery.titipGudangQty ?? 0)} ${
          item?.unit || 'Pcs'
        } disimpan sementara di Stok Gudang Titipan Klien.`,
        margin + 3,
        y + 6.2
      );
      y += 14;
    } else {
      y += 2;
    }

    if (delivery.recipientName) {
      doc.setFillColor(236, 253, 245);
      doc.setDrawColor(167, 243, 208);
      doc.roundedRect(margin, y, contentWidth, 10, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(4, 120, 87);
      doc.text(
        `Konfirmasi Terkirim: Diterima oleh ${delivery.recipientName}${
          delivery.deliveredAt ? ` (${formatDateID(delivery.deliveredAt.slice(0, 10))})` : ''
        }`,
        margin + 3,
        y + 6.2
      );
      y += 14;
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(
      'Harap periksa kesesuaian jumlah dan kondisi barang saat serah terima di lokasi tujuan.',
      margin,
      y
    );
    y += 10;

    if (y > pageHeight - 46) {
      doc.addPage();
      y = 20;
    }

    // 3 Signature Columns
    doc.setDrawColor(148, 163, 184);
    doc.setTextColor(30, 41, 59);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    const sigCols = [
      { label: 'Pengirim / Driver', nameHint: delivery.driverName || '( ............................ )', x: margin },
      { label: 'Gudang / Admin', nameHint: '( ............................ )', x: margin + 62 },
      {
        label: 'Penerima (Nama Terang & Stempel)',
        nameHint: delivery.recipientName || '( ............................ )',
        x: margin + 122,
      },
    ];
    sigCols.forEach((s) => {
      doc.text(s.label, s.x, y + 4);
      doc.line(s.x, y + 24, s.x + 54, y + 24);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.text(s.nameHint, s.x, y + 28.5);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
    });

    // Footer Copy Legend
    const footerY = pageHeight - 10;
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, footerY - 4, pageWidth - margin, footerY - 4);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      'Rangkap 1: Konsumen | Rangkap 2: Arsip PT Winata Jaya Packindo',
      margin,
      footerY
    );
    doc.setFont('helvetica', 'normal');
    doc.text(`Halaman ${copyIndex + 1} / 2`, pageWidth - margin, footerY, { align: 'right' });
  }

  const safeNumber = (delivery.doNumber || 'Surat-Jalan').replace(/[^A-Za-z0-9_-]+/g, '-');
  doc.save(`Surat_Jalan_2Rangkap_${safeNumber}.pdf`);
}
