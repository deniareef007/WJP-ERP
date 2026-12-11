import { Timestamp } from '../lib/supabaseStore';

export interface AppAuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
  isAnonymous: boolean;
  providerId: string;
}

export type ModuleKey =
  | 'dashboard'
  | 'po'
  | 'sales_order'
  | 'purchasing'
  | 'inventory'
  | 'production_spk'
  | 'production_recap'
  | 'delivery'
  | 'mobile_mode'
  | 'finance_ar'
  | 'finance_cash'
  | 'master_products'
  | 'master_customers'
  | 'master_suppliers'
  | 'master_employees'
  | 'user_management';

export type ItemType = 'finished_good' | 'raw_material';
export type PackagingCategory = 'Karton' | 'Plastik' | 'Label' | 'Umum';
export type UnitType = 'Pcs' | 'Roll' | 'Kg' | 'Lembar' | 'Pack' | 'Bal';

export type PartnerType = 'customer' | 'supplier';
export type PaymentTerms = 'Tunai' | 'NET 14' | 'NET 30' | 'NET 45';

export type EmployeeDepartment =
  | 'Sales & CS'
  | 'Produksi'
  | 'Gudang'
  | 'Purchasing'
  | 'Keuangan'
  | 'Manajemen';
export type EmployeeStatus = 'active' | 'inactive';

export type MachineLineCategory = 'Karton' | 'Plastik' | 'Label';
export type MachineStatus = 'running' | 'idle' | 'maintenance';

export type PoStatus = 'draft' | 'confirmed' | 'in_production' | 'shipped' | 'completed';
export type PoCategory =
  | 'Cetak Datar'
  | 'Cetak Silinder'
  | 'Retail (Polos)'
  | 'Makloon Datar'
  | 'Makloon Silinder'
  | 'Offset & Printing'
  | 'Sample';
export type PrintSidesType = '1 Sisi' | '2 Sisi' | '3 Sisi' | '4 Sisi' | 'Full Color' | 'Custom';
export type MockupApprovalStatus = 'draft_revision' | 'acc_final';
export type FilmAfdukStatus = 'waiting_film' | 'processing_film' | 'film_ready';
export type PoPaymentStatus = 'Belum Bayar' | 'DP Masuk' | 'Lunas';
export type PoOrderType = 'regular' | 'makloon_masuk' | 'offset_printing';

export interface MockupSnapshot {
  fileName: string;
  dataUrl: string;
  capturedAt?: string;
}
export type PurchasingType =
  | 'job_order'
  | 'makloon_jasa_subkon'
  | 'makloon_terima_jadi'
  | 'general_stock';
export type SubconStage = 'pending_dispatch' | 'sent_to_vendor' | 'received_from_vendor';
export type PurchasingStatus = 'ordered' | 'received';
export type DeliveryStatus = 'ready' | 'shipped' | 'delivered';

export type MovementType = 'in' | 'out' | 'adjustment';
export type ProductionStatus = 'queued' | 'in_progress' | 'qc' | 'completed';
export type PrintType =
  | 'Sablon Cup'
  | 'Sablon Datar'
  | 'Digital'
  | 'Cetak Silinder'
  | 'Offset & Printing'
  | 'Lainnya';

export type FinanceTxType = 'income' | 'expense';
export type FinanceCategory =
  | 'Penjualan Produk'
  | 'Pembelian Bahan'
  | 'Operasional Pabrik'
  | 'Gaji & Utilitas';
export type FinanceStatus = 'paid' | 'pending';

export type UserRole =
  | 'superadmin'
  | 'admin'
  | 'sales'
  | 'designer'
  | 'purchasing'
  | 'produksi'
  | 'gudang'
  | 'finance'
  | 'driver'
  | 'staff';

export type UserAccountStatus = 'active' | 'suspended';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoUrl?: string;
  role: UserRole;
  status?: UserAccountStatus;
  allowedModules?: ModuleKey[];
  canApprove?: boolean;
  canDelete?: boolean;
  departmentNote?: string;
  lastLoginAt?: string;
  loginCount?: number;
  schemaVersion?: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface MasterItem {
  id: string;
  ownerId: string;
  sku: string;
  kategori: string;
  jenisProduk: string;
  name: string;
  ukuran: string;
  itemType: ItemType;
  packagingCategory: PackagingCategory;
  unit: UnitType;
  currentStock: number;
  minStock: number;
  unitCost: number;
  sellingPrice: number;
  contentPerPack?: number;
  specs: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type MasterItemEditStatus = 'pending' | 'approved' | 'rejected';

export interface MasterItemSnapshot {
  sku: string;
  kategori: string;
  jenisProduk: string;
  name: string;
  ukuran: string;
  itemType: ItemType;
  packagingCategory: PackagingCategory;
  unit: UnitType;
  minStock: number;
  unitCost: number;
  sellingPrice: number;
  contentPerPack: number;
  specs: string;
}

export interface MasterItemEditRequest {
  id: string;
  ownerId: string;
  itemId: string;
  previousData: MasterItemSnapshot;
  proposedData: MasterItemSnapshot;
  reason: string;
  status: MasterItemEditStatus;
  requestedByUid: string;
  requestedByName: string;
  requestedByEmail: string;
  reviewedByUid?: string;
  reviewedByName?: string;
  reviewedByEmail?: string;
  reviewNote?: string;
  reviewedAt?: Timestamp;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface BrandOutlet {
  brandName: string;
  address: string;
}

export interface MasterPartner {
  id: string;
  ownerId: string;
  code: string;
  databaseHp: string;
  name: string;
  partnerType: PartnerType;
  brandOutlets: BrandOutlet[];
  phone: string;
  secondPhone: string;
  city: string;
  paymentTerms: PaymentTerms;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface MasterEmployee {
  id: string;
  ownerId: string;
  code: string;
  name: string;
  roleTitle: string;
  department: EmployeeDepartment;
  phone: string;
  status: EmployeeStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface MasterMachine {
  id: string;
  ownerId: string;
  code: string;
  name: string;
  lineCategory: MachineLineCategory;
  capacityPerHour: number;
  status: MachineStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface BomMaterialEntry {
  materialId: string;
  qtyPerUnit: number;
}

export interface MasterBom {
  id: string;
  ownerId: string;
  productId: string;
  materials: BomMaterialEntry[];
  notes: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PoItemEntry {
  itemId: string;
  qty: number;
  price: number;
  poCategory?: PoCategory;
  printSides?: PrintSidesType;
  artikel?: string;
  customItemName?: string;
}

export interface CustomerPo {
  id: string;
  ownerId: string;
  poNumber: string;
  orderType?: PoOrderType;
  requiresPurchasing?: boolean;
  customerId: string;
  picName?: string;
  brandName: string;
  artikel?: string;
  salesId: string;
  poCategory: PoCategory;
  items: PoItemEntry[];
  totalAmount: number;
  dpAmount: number;
  dpDate: string;
  paymentStatus: PoPaymentStatus;
  poDate: string;
  dueDate: string;
  designNotes: string;
  // Tahap 1: Mockup & Spesifikasi Desain (Buat Penawaran)
  designInkColors?: string;
  designPrintPosition?: string;
  designPrintAreaSize?: string;
  designRepeatOrPlain?: boolean;
  mockupStatus?: MockupApprovalStatus;
  mockupApprovedAt?: string;
  mockupApprovedBy?: string;
  // Snapshot otomatis tersalin saat Penawaran dikonversi ke Sales Order
  finalMockupSnapshot?: MockupSnapshot | null;
  convertedToSoAt?: string;
  // Tahap 2: Kontrol Cetak Film / Afduk & Produksi (Sales Order & SPK)
  filmAfdukStatus?: FilmAfdukStatus;
  filmAfdukUpdatedAt?: string;
  filmAfdukUpdatedBy?: string;
  printCompleted?: boolean;
  printCompletedAt?: string;
  printCompletedBy?: string;
  status: PoStatus;
  financeApproved?: boolean;
  ownerApproved?: boolean;
  returnedToPenawaran?: boolean;
  materialProcurementStatus?: 'pending' | 'ready';
  hppAccumulated?: number;
  customerMaterialReceived?: boolean;
  customerMaterialQty?: number;
  customerMaterialItemName?: string;
  customerMaterialReceivedAt?: string;
  customerMaterialNotes?: string;
  praCetakMockupUploaded?: boolean;
  praCetakMockupUploadedAt?: string;
  praCetakClientApproved?: boolean;
  praCetakClientApprovedAt?: string;
  praCetakClientApprovedBy?: string;
  praCetakFilmReady?: boolean;
  praCetakFilmReadyAt?: string;
  praCetakNotes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PoDesignImage {
  id: string;
  ownerId: string;
  poId: string;
  itemIndex?: number;
  itemId?: string;
  imageKind?: 'sample' | 'mockup_final';
  fileName: string;
  dataUrl: string;
  createdAt?: Timestamp;
}

export interface PurchasingOrder {
  id: string;
  ownerId: string;
  purchNumber: string;
  purchaseType?: PurchasingType;
  poId?: string;
  poNumber?: string;
  poItemIndex?: number;
  subconStage?: SubconStage;
  supplierId: string;
  itemId: string;
  itemName?: string;
  qty: number;
  unitCost: number;
  totalAmount: number;
  orderDate: string;
  status: PurchasingStatus;
  notes: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface DeliveryOrder {
  id: string;
  ownerId: string;
  doNumber: string;
  poId: string;
  poItemIndex?: number;
  customerId: string;
  itemId: string;
  qty: number;
  keepRemainingInClientStorage?: boolean;
  titipGudangQty?: number;
  shipDate: string;
  driverName: string;
  vehicleNo: string;
  status: DeliveryStatus;
  recipientName?: string;
  trackingNumber?: string;
  proofImageDataUrl?: string;
  proofImageFileName?: string;
  deliveredAt?: string;
  notes: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface InventoryMovement {
  id: string;
  ownerId: string;
  itemId: string;
  movementType: MovementType;
  quantity: number;
  referenceNo: string;
  notes: string;
  isConsignment?: boolean;
  createdAt?: Timestamp;
}

export interface ProductionOrder {
  id: string;
  ownerId: string;
  spkNumber: string;
  poId?: string;
  poNumber?: string;
  printType?: string;
  productId: string;
  productName?: string;
  machineId: string;
  targetQty: number;
  completedQty: number;
  status: ProductionStatus;
  deadline: string;
  notes: string;
  // Salinan otomatis Mockup Final & Spesifikasi Desain dari Sales Order
  mockupImageDataUrl?: string;
  mockupImageFileName?: string;
  designInkColors?: string;
  designPrintPosition?: string;
  designPrintAreaSize?: string;
  designNotes?: string;
  designRepeatOrPlain?: boolean;
  // Tahap 2: Status Pembuatan Film / Afduk real-time
  filmAfdukStatus?: FilmAfdukStatus;
  filmAfdukUpdatedAt?: string;
  filmAfdukUpdatedBy?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type ProductionQcOutcome = 'proses' | 'lulus' | 'gagal_qc';

export interface ProductionLog {
  id: string;
  ownerId: string;
  spkId: string;
  spkNumber: string;
  poId?: string;
  poNumber?: string;
  brandName?: string;
  productId?: string;
  productName: string;
  printType: string;
  operatorId: string;
  operatorName: string;
  qtyProduced: number;
  workDate: string;
  qcOutcome: ProductionQcOutcome;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface FinanceTransaction {
  id: string;
  ownerId: string;
  docNumber: string;
  txType: FinanceTxType;
  category: FinanceCategory;
  partnerId: string;
  poId?: string;
  amount: number;
  txDate: string;
  description: string;
  status: FinanceStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant: 'success' | 'info' | 'warning' | 'error';
}
