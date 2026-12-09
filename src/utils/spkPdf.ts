import { jsPDF } from 'jspdf';
import {
  CustomerPo,
  MasterBom,
  MasterItem,
  MasterMachine,
  ProductionOrder,
} from '../types/erp';
import { formatDateID, formatNumber } from './formatters';
import { drawCompanyLetterhead } from './pdfHeader';
import {
  FILM_AFDUK_STATUS_META,
  getDesignSpecsList,
  isRepeatOrPlainOrder,
  resolveSpkFilmAfdukStatus,
} from './praCetak';

interface ExportSpkPdfParams {
  order: ProductionOrder;
  product?: MasterItem;
  machine?: MasterMachine;
  bom?: MasterBom;
  itemsById: Record<string, MasterItem>;
  linkedPo?: CustomerPo;
  mockupDataUrl?: string;
}

const SPK_STATUS_LABEL: Record<ProductionOrder['status'], string> = {
  queued: 'Antrean',
  in_progress: 'Sedang Proses',
  qc: 'Quality Control',
  completed: 'Selesai',
};

export async function downloadSpkPdf({
  order,
  product,
  machine,
  bom,
  itemsById,
  linkedPo,
  mockupDataUrl,
}: ExportSpkPdfParams): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  let y = await drawCompanyLetterhead(doc, {
    title: 'SURAT PERINTAH KERJA (SPK)',
    docNumber: order.spkNumber,
    subLine: `Deadline: ${formatDateID(order.deadline)}`,
    margin,
  });

  const pct = Math.min(
    100,
    Math.round((order.completedQty / Math.max(1, order.targetQty)) * 100)
  );

  // Info Card
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, y, contentWidth, 34, 2, 2, 'FD');

  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('DETAIL PRODUKSI', margin + 4, y + 6);
  doc.text('TARGET & JENIS CETAK', margin + contentWidth / 2 + 2, y + 6);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);

  const displayProdName = product ? product.name : order.productName || order.productId || '-';
  const leftRows = [
    `No. SPK  : ${order.spkNumber}`,
    `No. SO   : ${order.poNumber || '-'}`,
    `Produk   : ${displayProdName}`,
    `Status   : ${SPK_STATUS_LABEL[order.status]}`,
  ];
  leftRows.forEach((line, i) => {
    doc.text(line, margin + 4, y + 12 + i * 5);
  });

  const rightX = margin + contentWidth / 2 + 2;
  const rightRows = [
    `Jenis Cetak : ${order.printType || (machine ? machine.name : '-')}`,
    `Target      : ${formatNumber(order.targetQty)} ${product?.unit || 'Pcs'}`,
    `Output      : ${formatNumber(order.completedQty)} ${product?.unit || 'Pcs'} (${pct}%)`,
    `Deadline    : ${formatDateID(order.deadline)}`,
  ];
  rightRows.forEach((line, i) => {
    doc.text(line, rightX, y + 12 + i * 5);
  });

  y += 38;

  // Mockup Final & Spesifikasi Desain Section
  const filmStatus = resolveSpkFilmAfdukStatus(order, linkedPo);
  const filmStatusLabel = FILM_AFDUK_STATUS_META[filmStatus].label;
  const repeatOrPlain =
    Boolean(order.designRepeatOrPlain) ||
    (linkedPo ? isRepeatOrPlainOrder(linkedPo) : false);
  const designSpecs = getDesignSpecsList({
    designInkColors: order.designInkColors ?? linkedPo?.designInkColors,
    designPrintPosition: order.designPrintPosition ?? linkedPo?.designPrintPosition,
    designPrintAreaSize: order.designPrintAreaSize ?? linkedPo?.designPrintAreaSize,
    designNotes: order.designNotes ?? linkedPo?.designNotes,
  });
  const effectiveMockupUrl =
    mockupDataUrl || order.mockupImageDataUrl || linkedPo?.finalMockupSnapshot?.dataUrl;

  const hasMockupSection = Boolean(effectiveMockupUrl) || designSpecs.length > 0 || repeatOrPlain;
  const boxHeight = effectiveMockupUrl ? 40 : Math.max(22, 14 + designSpecs.length * 4.5);

  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, y, contentWidth, boxHeight, 2, 2, 'FD');

  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('MOCKUP FINAL & SPESIFIKASI DESAIN (PRA-CETAK)', margin + 4, y + 5.5);

  const textColWidth = effectiveMockupUrl ? contentWidth - 46 : contentWidth - 8;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(`Status Film / Afduk : ${filmStatusLabel}`, margin + 4, y + 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  let specY = y + 15.5;
  if (repeatOrPlain) {
    doc.text('Tipe Desain         : Repeat Order (Desain Lama) / Produk Polos', margin + 4, specY);
    specY += 4.5;
  }
  if (designSpecs.length > 0) {
    designSpecs.forEach((spec) => {
      if (specY > y + boxHeight - 2.5) return;
      const line = `${spec.label}: ${spec.value}`;
      const wrapped = doc.splitTextToSize(line, textColWidth);
      doc.text(wrapped[0] || line, margin + 4, specY);
      specY += 4.5;
    });
  } else if (!hasMockupSection) {
    doc.setTextColor(100, 116, 139);
    doc.text('Belum ada spesifikasi desain khusus.', margin + 4, specY);
  }

  if (effectiveMockupUrl && effectiveMockupUrl.startsWith('data:image/')) {
    try {
      const imgFormat = effectiveMockupUrl.includes('image/png')
        ? 'PNG'
        : effectiveMockupUrl.includes('image/webp')
        ? 'WEBP'
        : 'JPEG';
      const imgX = margin + contentWidth - 38;
      const imgY = y + 3;
      doc.setDrawColor(203, 213, 225);
      doc.setFillColor(255, 255, 255);
      doc.rect(imgX, imgY, 34, 34, 'FD');
      doc.addImage(effectiveMockupUrl, imgFormat, imgX + 1, imgY + 1, 32, 32, undefined, 'FAST');
    } catch {
      // Skip image embedding if jsPDF rejects unsupported format
    }
  }

  y += boxHeight + 6;

  // BOM Table
  doc.setTextColor(18, 59, 93);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('KEBUTUHAN BAHAN BAKU (RESEP BOM)', margin, y);
  y += 4;

  const cols = [12, 34, 72, 32, 32];
  doc.setFillColor(18, 59, 93);
  doc.rect(margin, y, contentWidth, 8, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);

  const headers = ['No', 'SKU Bahan', 'Nama Bahan Baku', 'Takaran / Unit', 'Total Kebutuhan'];
  let cx = margin;
  headers.forEach((h, i) => {
    const align = i >= 3 ? 'right' : 'left';
    const tx = align === 'right' ? cx + cols[i] - 2 : cx + 2;
    doc.text(h, tx, y + 5.3, { align });
    cx += cols[i];
  });
  y += 8;

  if (!bom || bom.materials.length === 0) {
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, contentWidth, 10, 'S');
    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text('Belum ada resep BOM terhubung untuk produk ini.', margin + 4, y + 6);
    y += 14;
  } else {
    bom.materials.forEach((entry, idx) => {
      const raw = itemsById[entry.materialId];
      const totalNeed = entry.qtyPerUnit * order.targetQty;
      const rowHeight = 9;

      if (y + rowHeight > pageHeight - 40) {
        doc.addPage();
        y = 18;
      }

      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, contentWidth, rowHeight, 'F');
      }
      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, y, contentWidth, rowHeight, 'S');

      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      cx = margin;
      doc.text(String(idx + 1), cx + 2, y + 5.8);
      cx += cols[0];
      doc.text(raw?.sku || '-', cx + 2, y + 5.8);
      cx += cols[1];
      doc.setFont('helvetica', 'bold');
      doc.text(raw ? raw.name : entry.materialId, cx + 2, y + 5.8);
      doc.setFont('helvetica', 'normal');
      cx += cols[2];
      doc.text(`${entry.qtyPerUnit} ${raw?.unit || ''}`, cx + cols[3] - 2, y + 5.8, {
        align: 'right',
      });
      cx += cols[3];
      doc.setFont('helvetica', 'bold');
      doc.text(`${formatNumber(totalNeed)} ${raw?.unit || ''}`, cx + cols[4] - 2, y + 5.8, {
        align: 'right',
      });
      y += rowHeight;
    });
    y += 6;
  }

  // Notes
  doc.setTextColor(51, 65, 85);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('Catatan Produksi:', margin, y + 2);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const noteLines = doc.splitTextToSize(order.notes || '-', contentWidth);
  doc.text(noteLines, margin, y + 7);
  y += Math.max(18, noteLines.length * 4 + 10);

  if (y > pageHeight - 36) {
    doc.addPage();
    y = 20;
  }

  // Signature Block
  doc.setDrawColor(203, 213, 225);
  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const sigCols = [
    { label: 'PPIC / Kepala Produksi', x: margin },
    { label: 'Operator Produksi', x: margin + 62 },
    { label: 'Quality Control (QC)', x: margin + 124 },
  ];
  sigCols.forEach((s) => {
    doc.text(s.label, s.x, y + 4);
    doc.line(s.x, y + 22, s.x + 48, y + 22);
  });

  const safeNumber = (order.spkNumber || 'SPK').replace(/[^A-Za-z0-9_-]+/g, '-');
  doc.save(`SPK_${safeNumber}.pdf`);
}
