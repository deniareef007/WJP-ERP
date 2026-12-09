import { jsPDF } from 'jspdf';
import { CustomerPo, MasterEmployee, MasterItem, MasterPartner, PoDesignImage } from '../types/erp';
import { formatDateID, formatIDR, formatNumber } from './formatters';
import { computePenawaranStatus } from './penawaranStatus';
import { drawCompanyLetterhead } from './pdfHeader';

interface ExportPenawaranPdfParams {
  po: CustomerPo;
  customer?: MasterPartner;
  sales?: MasterEmployee;
  itemsById: Record<string, MasterItem>;
  designImages?: PoDesignImage[];
}

let cachedRoboto: { regular: string; bold: string } | null | undefined = undefined;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function fetchFontBase64(url: string, timeoutMs = 2500): Promise<string | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, mode: 'cors' });
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength < 10_000) return null;
    return arrayBufferToBase64(buf);
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

async function ensureModernPdfFont(doc: jsPDF): Promise<string> {
  if (cachedRoboto === undefined) {
    const [regular, bold] = await Promise.all([
      fetchFontBase64(
        'https://cdn.jsdelivr.net/gh/google/fonts@main/apache/roboto/static/Roboto-Regular.ttf'
      ),
      fetchFontBase64(
        'https://cdn.jsdelivr.net/gh/google/fonts@main/apache/roboto/static/Roboto-Bold.ttf'
      ),
    ]);
    cachedRoboto = regular && bold ? { regular, bold } : null;
  }

  if (cachedRoboto) {
    try {
      doc.addFileToVFS('Roboto-Regular.ttf', cachedRoboto.regular);
      doc.addFont('Roboto-Regular.ttf', 'Roboto', 'normal');
      doc.addFileToVFS('Roboto-Bold.ttf', cachedRoboto.bold);
      doc.addFont('Roboto-Bold.ttf', 'Roboto', 'bold');
      return 'Roboto';
    } catch {
      cachedRoboto = null;
    }
  }

  // Fallback to standard Arial/Helvetica built into PDF specification
  return 'helvetica';
}

export async function downloadPenawaranPdf({
  po,
  customer,
  sales,
  itemsById,
  designImages = [],
}: ExportPenawaranPdfParams): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const font = await ensureModernPdfFont(doc);
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  const statusInfo = computePenawaranStatus(po);
  const matchedOutlet = customer?.brandOutlets?.find(
    (b) => b.brandName.toLowerCase() === (po.brandName || '').toLowerCase()
  );
  const remaining = Math.max(0, (po.totalAmount || 0) - (po.dpAmount || 0));

  let y = await drawCompanyLetterhead(doc, {
    title: 'SURAT PENAWARAN HARGA',
    docNumber: po.poNumber,
    subLine: `Tanggal: ${formatDateID(po.poDate)}`,
    margin,
    fontFamily: font,
  });

  // Info Card (clean aligned two-column layout)
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, y, contentWidth, 35, 2, 2, 'FD');

  doc.setTextColor(71, 85, 105);
  doc.setFontSize(7.5);
  doc.setFont(font, 'bold');
  doc.text('INFORMASI PENAWARAN', margin + 4, y + 6);
  const rightX = margin + contentWidth / 2 + 3;
  doc.text('TUJUAN PELANGGAN', rightX, y + 6);

  const leftPairs: Array<[string, string]> = [
    ['No. Penawaran', po.poNumber || '-'],
    ['Tanggal', formatDateID(po.poDate)],
    ['Estimasi Kirim', formatDateID(po.dueDate)],
    ['Sales / CS', sales ? sales.name : '-'],
  ];
  doc.setFontSize(8.5);
  leftPairs.forEach(([label, val], i) => {
    const ry = y + 12.2 + i * 5.2;
    doc.setFont(font, 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(label, margin + 4, ry);
    doc.text(':', margin + 28, ry);
    doc.setFont(font, i === 0 ? 'bold' : 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(val, margin + 30.5, ry);
  });

  const rightPairs: Array<[string, string]> = [
    ['Brand', po.brandName || '-'],
    ['Nama PIC', po.picName || customer?.name || '-'],
    ['Kontak / WA', customer?.phone || '-'],
    ['Status', `${statusInfo.label}${statusInfo.dpPercent > 0 ? ` (${statusInfo.dpPercent}%)` : ''}`],
  ];
  rightPairs.forEach(([label, val], i) => {
    const ry = y + 12.2 + i * 5.2;
    doc.setFont(font, 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(label, rightX, ry);
    doc.text(':', rightX + 21, ry);
    doc.setFont(font, i === 0 ? 'bold' : 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(val, rightX + 23.5, ry);
  });

  y += 39;

  if (matchedOutlet?.address || customer?.city) {
    const addr = matchedOutlet?.address || customer?.city || '';
    doc.setFont(font, 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    const wrappedAddr = doc.splitTextToSize(`Alamat Pengiriman: ${addr}`, contentWidth);
    doc.text(wrappedAddr, margin, y);
    y += wrappedAddr.length * 4 + 3;
  }

  // Table Header
  const colWidths = [9, 30, 56, 24, 21, 18, 24];
  const totalDefined = colWidths.reduce((a, b) => a + b, 0);
  const scale = contentWidth / totalDefined;
  const cols = colWidths.map((w) => w * scale);

  const drawTableHeader = (startY: number) => {
    doc.setFillColor(18, 59, 93);
    doc.rect(margin, startY, contentWidth, 8, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont(font, 'bold');
    doc.setFontSize(8);

    const headers = ['No', 'Kategori Order', 'Produk Dipesan', 'Artikel', 'Cetakan', 'Qty', 'Subtotal (Rp)'];
    let cx = margin;
    headers.forEach((h, i) => {
      const align = i >= 5 ? 'right' : 'left';
      const tx = align === 'right' ? cx + cols[i] - 2 : cx + 2;
      doc.text(h, tx, startY + 5.3, { align });
      cx += cols[i];
    });
    return startY + 8;
  };

  y = drawTableHeader(y);

  // Table Rows
  doc.setFont(font, 'normal');
  doc.setFontSize(8);

  po.items.forEach((entry, idx) => {
    const prod = entry.itemId ? itemsById[entry.itemId] : null;
    const prodName = prod
      ? `${prod.name}${prod.ukuran && prod.ukuran !== '-' ? ` (${prod.ukuran})` : ''}`
      : entry.customItemName || entry.itemId || '-';
    const catOrder = entry.poCategory || po.poCategory || '-';
    const artikel = entry.artikel || '-';
    const cetakan = entry.printSides || '-';
    const qtyText = `${formatNumber(entry.qty)} ${prod?.unit || 'Pcs'}\n@${formatIDR(entry.price)}`;
    const subtotalText = formatIDR((entry.qty || 0) * (entry.price || 0));

    const prodLines = doc.splitTextToSize(prodName, cols[2] - 4);
    const artLines = doc.splitTextToSize(artikel, cols[3] - 4);
    const catLines = doc.splitTextToSize(catOrder, cols[1] - 4);
    const rowLines = Math.max(prodLines.length, artLines.length, catLines.length, 2);
    const rowHeight = Math.max(10, rowLines * 4.2 + 3);

    if (y + rowHeight > pageHeight - 45) {
      doc.addPage();
      y = drawTableHeader(16);
    }

    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, contentWidth, rowHeight, 'F');
    }
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, contentWidth, rowHeight, 'S');

    doc.setTextColor(15, 23, 42);
    let cx = margin;
    doc.text(String(idx + 1), cx + 2, y + 5);
    cx += cols[0];

    doc.text(catLines, cx + 2, y + 5);
    cx += cols[1];

    doc.setFont(font, 'bold');
    doc.text(prodLines, cx + 2, y + 5);
    doc.setFont(font, 'normal');
    cx += cols[2];

    doc.text(artLines, cx + 2, y + 5);
    cx += cols[3];

    doc.text(cetakan, cx + 2, y + 5);
    cx += cols[4];

    doc.text(qtyText.split('\n'), cx + cols[5] - 2, y + 5, { align: 'right' });
    cx += cols[5];

    doc.setFont(font, 'bold');
    doc.text(subtotalText, cx + cols[6] - 2, y + 5, { align: 'right' });
    doc.setFont(font, 'normal');

    y += rowHeight;
  });

  y += 6;
  if (y > pageHeight - 60) {
    doc.addPage();
    y = 18;
  }

  // Summary Box
  const summaryWidth = 82;
  const summaryX = pageWidth - margin - summaryWidth;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(summaryX, y, summaryWidth, 26, 2, 2, 'FD');

  doc.setFont(font, 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Total Nilai Penawaran', summaryX + 4, y + 6.5);
  doc.text('Nominal DP Masuk', summaryX + 4, y + 13);
  doc.text('Sisa Tagihan', summaryX + 4, y + 19.5);

  doc.setFont(font, 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(formatIDR(po.totalAmount || 0), summaryX + summaryWidth - 4, y + 6.5, { align: 'right' });
  doc.setTextColor(4, 120, 87);
  doc.text(formatIDR(po.dpAmount || 0), summaryX + summaryWidth - 4, y + 13, { align: 'right' });
  doc.setTextColor(190, 18, 60);
  doc.text(formatIDR(remaining), summaryX + summaryWidth - 4, y + 19.5, { align: 'right' });

  // Approval / Notes on left side of summary
  doc.setTextColor(51, 65, 85);
  doc.setFont(font, 'bold');
  doc.setFontSize(8.5);
  doc.text('Catatan / Keterangan Desain:', margin, y + 5);
  doc.setFont(font, 'normal');
  doc.setFontSize(8);
  const noteLines = doc.splitTextToSize(po.designNotes || '-', contentWidth - summaryWidth - 8);
  doc.text(noteLines, margin, y + 10.5);

  if (statusInfo.needsApproval) {
    const approvalText = statusInfo.isFullyApproved
      ? 'Persetujuan DP < 50%: Disetujui Finance & Owner'
      : `Persetujuan DP < 50%: Finance (${statusInfo.financeApproved ? 'OK' : 'Menunggu'}) · Owner (${statusInfo.ownerApproved ? 'OK' : 'Menunggu'})`;
    doc.setFont(font, 'bold');
    doc.setTextColor(
      statusInfo.isFullyApproved ? 4 : 180,
      statusInfo.isFullyApproved ? 120 : 83,
      statusInfo.isFullyApproved ? 87 : 9
    );
    doc.text(approvalText, margin, y + 24);
  }

  y += Math.max(32, noteLines.length * 4 + 16);

  // Per-Product Sample / Design Preview Thumbnails
  if (designImages.length > 0) {
    if (y > pageHeight - 54) {
      doc.addPage();
      y = 18;
    }
    doc.setTextColor(51, 65, 85);
    doc.setFont(font, 'bold');
    doc.setFontSize(8.5);
    doc.text(`Lampiran Gambar Sample / Desain (${designImages.length}):`, margin, y);
    y += 5;

    const groups: Array<{ title: string; images: PoDesignImage[] }> = [];
    po.items.forEach((entry, itemIdx) => {
      const imgs = designImages.filter((img) => img.itemIndex === itemIdx);
      if (imgs.length > 0) {
        const prod = entry.itemId ? itemsById[entry.itemId] : null;
        const label = prod ? prod.name : entry.customItemName || entry.itemId || `Produk #${itemIdx + 1}`;
        groups.push({
          title: `${itemIdx + 1}. ${label}${entry.artikel ? ` · ${entry.artikel}` : ''} (${imgs.length} gambar)`,
          images: imgs,
        });
      }
    });
    const unlinked = designImages.filter(
      (img) => typeof img.itemIndex !== 'number' || img.itemIndex < 0 || img.itemIndex >= po.items.length
    );
    if (unlinked.length > 0) {
      groups.push({
        title: `Lampiran Desain / Mockup (${unlinked.length} gambar)`,
        images: unlinked,
      });
    }

    groups.forEach((group) => {
      if (y > pageHeight - 44) {
        doc.addPage();
        y = 18;
      }
      doc.setTextColor(30, 41, 59);
      doc.setFont(font, 'bold');
      doc.setFontSize(8);
      doc.text(group.title, margin, y);
      y += 3;

      let imgX = margin;
      const thumbSize = 28;
      const gap = 4;
      group.images.forEach((img) => {
        if (imgX + thumbSize > pageWidth - margin) {
          imgX = margin;
          y += thumbSize + 4;
        }
        if (y + thumbSize > pageHeight - 24) {
          doc.addPage();
          y = 18;
          imgX = margin;
        }
        try {
          const format = img.dataUrl.includes('image/png') ? 'PNG' : 'JPEG';
          doc.addImage(img.dataUrl, format, imgX, y, thumbSize, thumbSize);
          imgX += thumbSize + gap;
        } catch {
          // Skip unsupported image formats gracefully
        }
      });
      y += thumbSize + 6;
    });
  }

  // Signature Block
  if (y > pageHeight - 34) {
    doc.addPage();
    y = 20;
  }
  doc.setDrawColor(203, 213, 225);
  doc.setTextColor(71, 85, 105);
  doc.setFont(font, 'normal');
  doc.setFontSize(8);

  const sigCols = [
    { label: 'Dibuat Oleh (CS / Sales)', x: margin },
    { label: 'Disetujui Finance', x: margin + 62 },
    { label: 'Disetujui Owner', x: margin + 124 },
  ];
  sigCols.forEach((s) => {
    doc.text(s.label, s.x, y + 4);
    doc.line(s.x, y + 22, s.x + 48, y + 22);
  });

  const safeNumber = (po.poNumber || 'Penawaran').replace(/[^A-Za-z0-9_-]+/g, '-');
  doc.save(`Penawaran_${safeNumber}.pdf`);
}
