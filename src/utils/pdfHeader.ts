import { jsPDF } from 'jspdf';
import { loadCompanyLogoPng } from './companyLogo';

interface LetterheadOptions {
  title: string;
  docNumber: string;
  subLine?: string;
  margin?: number;
  fontFamily?: string;
}

/**
 * Draws an executive PT Winata Jaya Packindo letterhead on a clean white/soft-tint
 * paper surface so the logo blends seamlessly with proportional scaling.
 * Returns the vertical Y coordinate (in mm) where body content should begin.
 */
export async function drawCompanyLetterhead(
  doc: jsPDF,
  { title, docNumber, subLine, margin = 14, fontFamily = 'helvetica' }: LetterheadOptions
): Promise<number> {
  const pageWidth = doc.internal.pageSize.getWidth();

  // Soft paper-harmonized letterhead surface
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, pageWidth, 31, 'F');

  // Subtle top corporate accent bar
  doc.setFillColor(18, 59, 93);
  doc.rect(0, 0, pageWidth, 1.8, 'F');

  const logo = await loadCompanyLogoPng({ onDark: false, crop: 'full' });
  const logoHeight = 20; // mm
  const logoWidth = logoHeight * logo.aspectRatio;
  const logoX = margin;
  const logoY = 5.5;

  try {
    const format = logo.dataUrl.includes('image/png') ? 'PNG' : 'JPEG';
    doc.addImage(logo.dataUrl, format, logoX, logoY, logoWidth, logoHeight);
  } catch {
    // Fallback safely if image insertion fails
  }

  const brandTextX = logoX + logoWidth + 4.5;
  doc.setTextColor(18, 59, 93);
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(12.5);
  doc.text('PT WINATA JAYA PACKINDO', brandTextX, 12.2);

  doc.setTextColor(71, 85, 105);
  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(8);
  doc.text('Solusi Kemasan Karton, Plastik, Label & Printing', brandTextX, 17);

  doc.setTextColor(2, 132, 199);
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(8);
  doc.text('erp.wjp.co.id', brandTextX, 21.5);

  // Document Title & Number (right-aligned)
  doc.setTextColor(18, 59, 93);
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(11.5);
  doc.text(title, pageWidth - margin, 12.2, { align: 'right' });

  doc.setTextColor(15, 23, 42);
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(9.5);
  doc.text(docNumber, pageWidth - margin, 17.4, { align: 'right' });

  if (subLine) {
    doc.setTextColor(100, 116, 139);
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(8);
    doc.text(subLine, pageWidth - margin, 22.2, { align: 'right' });
  }

  // Corporate double rule divider
  doc.setDrawColor(18, 59, 93);
  doc.setLineWidth(0.7);
  doc.line(margin, 29, pageWidth - margin, 29);

  doc.setDrawColor(14, 165, 233);
  doc.setLineWidth(0.3);
  doc.line(margin, 30.2, pageWidth - margin, 30.2);

  // Reset line width
  doc.setLineWidth(0.2);

  return 36;
}
