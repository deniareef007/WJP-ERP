import * as XLSX from 'xlsx';
import {
  BrandOutlet,
  ItemType,
  PackagingCategory,
  PaymentTerms,
  UnitType,
} from '../types/erp';
import { clampNonNegativeNumber, clampText, sanitizeUpperCode } from './firestoreError';

export type ParsedMasterProductRow = {
  sku: string;
  kategori: string;
  jenisProduk: string;
  name: string;
  ukuran: string;
  unitCost: number;
  sellingPrice: number;
  contentPerPack: number;
  itemType: ItemType;
  packagingCategory: PackagingCategory;
  unit: UnitType;
  currentStock: number;
  minStock: number;
  specs: string;
};

export type ParsedMasterCustomerRow = {
  code: string;
  databaseHp: string;
  name: string;
  brandOutlets: BrandOutlet[];
  phone: string;
  secondPhone: string;
  city: string;
  paymentTerms: PaymentTerms;
};

function normalizeHeader(cell: unknown): string {
  return String(cell ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');
}

export function parseExcelNumber(raw: unknown): number {
  if (typeof raw === 'number') {
    return clampNonNegativeNumber(raw);
  }
  const str = String(raw ?? '')
    .trim()
    .replace(/rp/gi, '')
    .replace(/\s+/g, '');
  if (!str) return 0;

  // US-style thousands with decimals: e.g. "22,000.00" or "1,450,000.50"
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(str)) {
    return clampNonNegativeNumber(parseFloat(str.replace(/,/g, '')));
  }
  // Indonesian-style thousands: e.g. "22.000,00" or "22.000"
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(str)) {
    return clampNonNegativeNumber(parseFloat(str.replace(/\./g, '').replace(',', '.')));
  }
  // Simple comma decimal e.g. "4000,50"
  if (/^-?\d+,\d{1,2}$/.test(str)) {
    return clampNonNegativeNumber(parseFloat(str.replace(',', '.')));
  }

  const cleaned = str.replace(/[^0-9.-]/g, '');
  const parsed = Number(cleaned);
  return clampNonNegativeNumber(parsed);
}

function inferPackagingCategory(kategori: string, jenis: string, name: string): PackagingCategory {
  const joined = `${kategori} ${jenis} ${name}`.toUpperCase();
  if (/KARTON|BOX|DUS|KRAFT|FLUTE|CORRUGATED/.test(joined)) return 'Karton';
  if (/LABEL|STIKER|STICKER|BARCODE|THERMAL|BOPP/.test(joined)) return 'Label';
  if (/PLASTIK|KRESEK|POUCH|ZIPPER|PE |PP |OPP|HD |SHRINK|DATAR|CUP/.test(joined)) return 'Plastik';
  return 'Umum';
}

function readAllSheetMatrices(file: File): Promise<{ name: string; matrix: unknown[][] }[]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = e.target?.result;
        const workbook = XLSX.read(data, { type: 'array' });
        const sheets = workbook.SheetNames.map((name) => {
          const sheet = workbook.Sheets[name];
          const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
            header: 1,
            defval: '',
            raw: true,
          });
          return { name, matrix };
        });
        resolve(sheets);
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = () => reject(new Error('Gagal membaca file Excel.'));
    reader.readAsArrayBuffer(file);
  });
}

export async function parseMasterProductsExcel(
  file: File,
  existingCount = 0
): Promise<ParsedMasterProductRow[]> {
  const sheets = await readAllSheetMatrices(file);
  if (sheets.length === 0) return [];

  let matrix: unknown[][] = [];
  let headerIdx = -1;
  let colMap: Record<string, number> = {};

  for (const sheet of sheets) {
    for (let r = 0; r < Math.min(40, sheet.matrix.length); r++) {
      const row = sheet.matrix[r] || [];
      const normalized = row.map(normalizeHeader);
      const map: Record<string, number> = {};

      normalized.forEach((h, idx) => {
        if (!h) return;
        if (h.includes('KODE BARANG') || h.includes('KODE PRODUK') || h === 'KODE' || h === 'SKU')
          map.sku = idx;
        else if (h === 'KATEGORI' || h.includes('KATEGORI')) map.kategori = idx;
        else if (h.includes('JENIS PRODUK') || h === 'JENIS') map.jenisProduk = idx;
        else if (
          h.includes('NAMA BARANG') ||
          h.includes('NAMA PRODUK') ||
          h.includes('NAMA ITEM') ||
          h === 'NAMA'
        )
          map.name = idx;
        else if (h.includes('UKURAN') || h === 'SIZE') map.ukuran = idx;
        else if (
          h.includes('HARGA BELI') ||
          h.includes('HARGA SISTEM') ||
          h === 'HPP' ||
          h === 'HARGA'
        )
          map.unitCost = idx;
        else if (h.includes('HARGA JUAL')) map.sellingPrice = idx;
        else if (h.includes('STOK')) map.currentStock = idx;
        else if (
          h.includes('ISI KEMASAN') ||
          h.includes('ISI PCS') ||
          h.includes('QTY PACK') ||
          h.includes('ISI PACK') ||
          h === 'ISI' ||
          h === 'PCS'
        )
          map.contentPerPack = idx;
      });

      if (
        map.name !== undefined ||
        (map.sku !== undefined && (map.kategori !== undefined || map.unitCost !== undefined))
      ) {
        matrix = sheet.matrix;
        headerIdx = r;
        colMap = map;
        break;
      }
    }
    if (headerIdx !== -1) break;
  }

  if (headerIdx === -1) {
    throw new Error(
      'Header kolom tidak ditemukan. Pastikan terdapat kolom Kode Barang, KATEGORI, JENIS PRODUK, Nama Barang, Ukuran, dan Harga Beli Sistem.'
    );
  }

  const results: ParsedMasterProductRow[] = [];
  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const row = matrix[r] || [];
    const rawName = String(row[colMap.name] ?? '').trim();
    const rawSku = String(row[colMap.sku] ?? '').trim();
    if (!rawName && !rawSku) continue;

    const kategori = clampText(String(row[colMap.kategori] ?? '').trim().toUpperCase(), 80);
    const jenisProduk = clampText(String(row[colMap.jenisProduk] ?? '').trim().toUpperCase(), 100);
    const ukuran = clampText(String(row[colMap.ukuran] ?? '').trim().toUpperCase(), 80);
    const name = clampText(rawName || rawSku, 180);

    let sku = sanitizeUpperCode(rawSku, 50);
    if (!sku) {
      sku = `BRG-${String(existingCount + results.length + 1).padStart(5, '0')}`;
    }

    const contentPerPack =
      colMap.contentPerPack !== undefined
        ? Math.max(1, parseExcelNumber(row[colMap.contentPerPack]))
        : 1;

    const rawUnitCost = colMap.unitCost !== undefined ? parseExcelNumber(row[colMap.unitCost]) : 0;
    const rawSellingPrice =
      colMap.sellingPrice !== undefined ? parseExcelNumber(row[colMap.sellingPrice]) : 0;

    // Harga satuan per Pcs dibagi dengan Isi Kemasan PCS jika > 1
    const unitCost =
      contentPerPack > 1 ? Number((rawUnitCost / contentPerPack).toFixed(2)) : rawUnitCost;
    const sellingPrice =
      contentPerPack > 1 ? Number((rawSellingPrice / contentPerPack).toFixed(2)) : rawSellingPrice;

    const currentStock =
      colMap.currentStock !== undefined ? parseExcelNumber(row[colMap.currentStock]) : 0;

    const specsParts = [jenisProduk, ukuran ? `Uk. ${ukuran}` : ''].filter(Boolean);

    results.push({
      sku,
      kategori: kategori || 'UMUM',
      jenisProduk: jenisProduk || '-',
      name,
      ukuran: ukuran || '-',
      unitCost,
      sellingPrice,
      contentPerPack,
      itemType: 'finished_good',
      packagingCategory: inferPackagingCategory(kategori, jenisProduk, name),
      unit: 'Pcs',
      currentStock,
      minStock: 0,
      specs: clampText(specsParts.join(' · '), 240),
    });
  }

  return results;
}

export function splitBrandsAndAddresses(
  rawBrands: string,
  rawAddresses: string,
  splitAddressByComma: boolean
): BrandOutlet[] {
  const brands = rawBrands
    .split(/[,;\n|]+/)
    .map((s) => s.trim())
    .filter((s) => s && s !== '-');

  const addressRegex = splitAddressByComma ? /[,;\n|]+/ : /[;\n|]+/;
  const addresses = rawAddresses
    .split(addressRegex)
    .map((s) => s.trim())
    .filter((s) => s && s !== '-');

  const count = Math.max(brands.length, addresses.length);
  if (count === 0) return [];

  const outlets: BrandOutlet[] = [];
  for (let i = 0; i < Math.min(30, count); i++) {
    const brandName = clampText(brands[i] ?? brands[0] ?? '', 100);
    const address = clampText(
      addresses[i] ?? (addresses.length === 1 ? addresses[0] : ''),
      240
    );
    if (brandName || address) {
      outlets.push({ brandName, address });
    }
  }
  return outlets;
}

export async function parseMasterCustomersExcel(
  file: File,
  options: { splitAddressByComma?: boolean } = {},
  existingCount = 0
): Promise<ParsedMasterCustomerRow[]> {
  const sheets = await readAllSheetMatrices(file);
  if (sheets.length === 0) return [];

  let matrix: unknown[][] = [];
  let headerIdx = -1;
  let colMap: Record<string, number> = {};

  for (const sheet of sheets) {
    for (let r = 0; r < Math.min(40, sheet.matrix.length); r++) {
      const row = sheet.matrix[r] || [];
      const normalized = row.map(normalizeHeader);
      const map: Record<string, number> = {};

      normalized.forEach((h, idx) => {
        if (!h) return;
        if (h.includes('ID PELANGGAN') || h.includes('ID KONSUMEN') || h === 'KODE') map.code = idx;
        else if (h.includes('DATABASE HP') || h === 'DB HP') map.databaseHp = idx;
        else if (
          h.includes('NAMA PIC') ||
          h === 'PIC' ||
          h.includes('NAMA KONSUMEN') ||
          h.includes('NAMA PELANGGAN') ||
          h.includes('NAMA CUSTOMER') ||
          h === 'CUSTOMER'
        )
          map.name = idx;
        else if (h.includes('NAMA BRAND') || h === 'BRAND') map.brand = idx;
        else if (h.includes('ALAMAT') || h === 'ADDRESS') map.address = idx;
        else if (
          h.includes('NOMOR TELEPON') ||
          h.includes('NO TELEPON') ||
          h.includes('NO. TELEPON') ||
          h.includes('NO TELP') ||
          h.includes('NO. TELP') ||
          h.includes('NO HP') ||
          h === 'TELEPON' ||
          h === 'TELP' ||
          h === 'WHATSAPP' ||
          h === 'WA'
        )
          map.phone = idx;
        else if (
          h.includes('NOMOR KEDUA') ||
          h.includes('NO KEDUA') ||
          h.includes('TELEPON 2') ||
          h.includes('HP 2')
        )
          map.secondPhone = idx;
      });

      if (map.name !== undefined || map.brand !== undefined) {
        matrix = sheet.matrix;
        headerIdx = r;
        colMap = map;
        break;
      }
    }
    if (headerIdx !== -1) break;
  }

  if (headerIdx === -1) {
    throw new Error(
      'Header kolom Master Konsumen tidak ditemukan. Pastikan terdapat kolom ID PELANGGAN, Database HP, NAMA PIC, NAMA BRAND, ALAMAT, NOMOR TELEPON, NOMOR KEDUA.'
    );
  }

  const results: ParsedMasterCustomerRow[] = [];
  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const row = matrix[r] || [];
    const rawCode = String(row[colMap.code] ?? '').trim();
    const rawDbHp = String(row[colMap.databaseHp] ?? '').trim();
    const rawPic = String(row[colMap.name] ?? '').trim();
    const rawBrand = String(row[colMap.brand] ?? '').trim();
    const rawAddr = String(row[colMap.address] ?? '').trim();
    const rawPhone = String(row[colMap.phone] ?? '').trim();
    const rawSecondPhone = String(row[colMap.secondPhone] ?? '').trim();

    if (!rawPic && !rawBrand && !rawAddr && !rawPhone) continue;

    const brandOutlets = splitBrandsAndAddresses(
      rawBrand,
      rawAddr,
      Boolean(options.splitAddressByComma)
    );

    const isAutoCode =
      !rawCode ||
      /GENERATE|OTOMATIS/i.test(rawCode) ||
      sanitizeUpperCode(rawCode, 50).length < 1;

    const code = isAutoCode
      ? `CUST-${String(existingCount + results.length + 1).padStart(4, '0')}`
      : sanitizeUpperCode(rawCode, 50);

    const fallbackName = brandOutlets[0]?.brandName || `Pelanggan ${results.length + 1}`;
    const cleanPhone = rawPhone === '-' ? '' : clampText(rawPhone, 50);
    const cleanSecondPhone = rawSecondPhone === '-' ? '' : clampText(rawSecondPhone, 50);

    results.push({
      code,
      databaseHp: clampText(rawDbHp === '-' ? '' : rawDbHp, 40),
      name: clampText(rawPic || fallbackName, 150),
      brandOutlets,
      phone: cleanPhone,
      secondPhone: cleanSecondPhone,
      city: clampText(brandOutlets.map((b) => b.address).filter(Boolean).join(' ; '), 240),
      paymentTerms: 'Tunai',
    });
  }

  return results;
}

export function downloadMasterProductTemplate(): void {
  const rows = [
    ['Master Barang', '', '', '', '', '', ''],
    ['Template Upload Massal WinataERP', '', '', '', '', '', ''],
    [
      'Kode Barang',
      'KATEGORI',
      'JENIS PRODUK',
      'Nama Barang',
      'Ukuran',
      'Isi Kemasan (Pcs)',
      'Harga Beli Sistem',
    ],
    ['KK00142', 'DATAR', 'KANTONG KRESEK', 'PE BENING BERLIAN UK.24', '24', 100, 22000],
    [
      'KK00151',
      'DATAR',
      'KANTONG KRESEK',
      'PE ZIPPER DOFF DAN BENING LANDSCAPE(70 MICRON)',
      '20X15',
      50,
      45750,
    ],
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Master Barang');
  XLSX.writeFile(wb, 'Template_Master_Produk_WJP.xlsx');
}

export function downloadMasterCustomerTemplate(): void {
  const rows = [
    [
      'ID PELANGGAN',
      'Database HP',
      'NAMA PIC',
      'NAMA BRAND',
      'ALAMAT',
      'NOMOR TELEPON',
      'NOMOR KEDUA',
    ],
    [
      'Generate Otomatis',
      '1414',
      'KAK ANAS',
      'THREECUP, TJIMANOEK',
      'JL. CIMANUK NO. 43; JL. VETERAN NO. 10',
      '+6282130359811',
      '-',
    ],
    [
      'Generate Otomatis',
      '8910',
      'DAMAR SUGARA',
      'SUGARA COFFEE, SUGARA',
      'KAMPOEANG KOPI SUGARA, DS KARANG GINTUNG',
      '+6282318456019',
      '-',
    ],
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Master Pelanggan');
  XLSX.writeFile(wb, 'Template_Master_Konsumen_WJP.xlsx');
}
