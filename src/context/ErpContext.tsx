import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import { fetchSupabaseAuthSettings, supabase } from '../lib/supabase';
import {
  clearCollectionCache,
  collection,
  db,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  isTransientNetworkError,
  onSnapshot,
  query,
  refreshAllCollections,
  serverTimestamp,
  setDoc,
  subscribeTableMissing,
  updateDoc,
  where,
  writeBatch,
} from '../lib/supabaseStore';
import {
  AppAuthUser,
  CustomerPo,
  DeliveryOrder,
  DeliveryStatus,
  FilmAfdukStatus,
  FinanceStatus,
  FinanceTransaction,
  InventoryMovement,
  MachineStatus,
  MasterBom,
  MasterEmployee,
  MasterItem,
  MasterItemEditRequest,
  MasterItemSnapshot,
  MasterMachine,
  MasterPartner,
  MockupApprovalStatus,
  ModuleKey,
  MovementType,
  PoCategory,
  PoDesignImage,
  PoOrderType,
  PoPaymentStatus,
  PoStatus,
  PrintSidesType,
  ProductionLog,
  ProductionOrder,
  ProductionQcOutcome,
  ProductionStatus,
  PurchasingOrder,
  PurchasingType,
  SubconStage,
  ToastMessage,
  UserAccountStatus,
  UserProfile,
  UserRole,
} from '../types/erp';
import { computePenawaranStatus } from '../utils/penawaranStatus';
import { computeAutoPoStatus, isSoLinkedPurchasingType } from '../utils/poStatus';
import {
  FILM_AFDUK_STATUS_META,
  isMockupApprovedForConversion,
  isRepeatOrPlainOrder,
  resolveFilmAfdukStatus,
  resolvePrimaryMockupImage,
} from '../utils/praCetak';
import {
  ALL_MODULE_KEYS,
  NON_SUPERADMIN_MODULE_KEYS,
  ROLE_PRESETS,
  SUPERADMIN_EMAIL,
  isBootstrappedSuperAdminEmail,
  isSuperAdminUser,
  resolveEffectiveModules,
} from '../utils/rbac';
import {
  ParsedMasterCustomerRow,
  ParsedMasterProductRow,
} from '../utils/excelImport';
import {
  OperationType,
  clampNonNegativeNumber,
  clampText,
  extractFriendlyFirestoreError,
  generateDocId,
  handleFirestoreError,
  sanitizeUpperCode,
  setErrorContextUser,
} from '../utils/firestoreError';

function mapSupabaseUser(supaUser: SupabaseUser | null | undefined): AppAuthUser | null {
  if (!supaUser) return null;
  const meta = (supaUser.user_metadata || {}) as Record<string, unknown>;
  const fullName =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    (typeof meta.display_name === 'string' && meta.display_name.trim()) ||
    (supaUser.email ? supaUser.email.split('@')[0] : 'Pengguna ERP');
  const avatar =
    (typeof meta.avatar_url === 'string' && meta.avatar_url.trim()) ||
    (typeof meta.picture === 'string' && meta.picture.trim()) ||
    null;

  return {
    uid: supaUser.id,
    email: supaUser.email ?? null,
    displayName: fullName,
    photoURL: avatar,
    emailVerified: Boolean(supaUser.email_confirmed_at || supaUser.confirmed_at || true),
    isAnonymous: Boolean(supaUser.is_anonymous),
    providerId: String(supaUser.app_metadata?.provider || 'email'),
  };
}

const CURRENT_SCHEMA_VERSION = 2;

const ALL_ERP_COLLECTIONS = [
  'masterItemEditRequests',
  'poDesignImages',
  'customerPos',
  'purchasingOrders',
  'deliveryOrders',
  'inventoryMovements',
  'productionOrders',
  'productionLogs',
  'financeTransactions',
  'masterBoms',
  'masterMachines',
  'masterEmployees',
  'masterPartners',
  'masterItems',
] as const;

interface ErpContextValue {
  user: AppAuthUser | null;
  profile: UserProfile | null;
  isSuperAdmin: boolean;
  isOwner: boolean;
  isAccountSuspended: boolean;
  allowedModules: ModuleKey[];
  authReady: boolean;
  dataLoading: boolean;
  purging: boolean;
  supabaseTableMissing: boolean;
  lastSyncedAt: Date | null;
  selectedMonth: string;
  setSelectedMonth: (month: string) => void;
  selectedYear: string;
  setSelectedYear: (year: string) => void;
  availableYears: string[];
  resetPeriodFilter: () => void;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;

  signInWithEmail: (
    email: string,
    password: string
  ) => Promise<{ ok: boolean; unconfirmedEmail?: boolean; error?: string }>;
  signUpWithEmail: (
    email: string,
    password: string,
    displayName: string
  ) => Promise<{ ok: boolean; needsEmailConfirmation?: boolean; error?: string }>;
  resendConfirmationEmail: (email: string) => Promise<{ ok: boolean; error?: string }>;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshCloudData: () => Promise<void>;
  purgeAllDatabaseData: () => Promise<void>;
  updateMemberRules: (
    memberUid: string,
    payload: {
      role: UserRole;
      status: UserAccountStatus;
      allowedModules: ModuleKey[];
      canApprove: boolean;
      canDelete: boolean;
      departmentNote: string;
    }
  ) => Promise<void>;

  // Live collections
  memberUsers: UserProfile[];
  items: MasterItem[];
  masterItemEditRequests: MasterItemEditRequest[];
  partners: MasterPartner[];
  employees: MasterEmployee[];
  machines: MasterMachine[];
  boms: MasterBom[];
  customerPos: CustomerPo[];
  poDesignImages: PoDesignImage[];
  purchasingOrders: PurchasingOrder[];
  deliveryOrders: DeliveryOrder[];
  movements: InventoryMovement[];
  orders: ProductionOrder[];
  productionLogs: ProductionLog[];
  transactions: FinanceTransaction[];

  // Live relational lookup maps
  itemsById: Record<string, MasterItem>;
  partnersById: Record<string, MasterPartner>;
  employeesById: Record<string, MasterEmployee>;
  machinesById: Record<string, MasterMachine>;
  bomsByProductId: Record<string, MasterBom>;
  posById: Record<string, CustomerPo>;
  designImagesByPoId: Record<string, PoDesignImage[]>;

  // Staged Excel upload before "Simpan ke Database"
  stagedProducts: ParsedMasterProductRow[];
  setStagedProducts: React.Dispatch<React.SetStateAction<ParsedMasterProductRow[]>>;
  stagedCustomers: ParsedMasterCustomerRow[];
  setStagedCustomers: React.Dispatch<React.SetStateAction<ParsedMasterCustomerRow[]>>;
  savingStagedProducts: boolean;
  savingStagedCustomers: boolean;
  saveProgressProducts: { done: number; total: number } | null;
  saveProgressCustomers: { done: number; total: number } | null;
  saveErrorProducts: string | null;
  saveErrorCustomers: string | null;
  commitStagedProducts: () => Promise<void>;
  commitStagedCustomers: () => Promise<void>;

  // Master Data CRUD & Mass Upload
  saveMasterItem: (
    payload: Omit<MasterItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
    editReason?: string
  ) => Promise<void>;
  requestMasterItemEdit: (
    itemId: string,
    proposed: Omit<MasterItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    reason?: string
  ) => Promise<boolean>;
  approveMasterItemEdit: (requestId: string, reviewNote?: string) => Promise<void>;
  rejectMasterItemEdit: (requestId: string, reviewNote?: string) => Promise<void>;
  cancelMasterItemEditRequest: (requestId: string) => Promise<void>;
  bulkImportMasterItems: (
    rows: Omit<MasterItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>[],
    onProgress?: (done: number, total: number) => void
  ) => Promise<number>;
  deleteMasterItem: (itemId: string) => Promise<void>;

  saveMasterPartner: (
    payload: Omit<MasterPartner, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  bulkImportMasterPartners: (
    rows: Omit<MasterPartner, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>[],
    onProgress?: (done: number, total: number) => void
  ) => Promise<number>;
  deleteMasterPartner: (partnerId: string) => Promise<void>;

  saveMasterEmployee: (
    payload: Omit<MasterEmployee, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  deleteMasterEmployee: (employeeId: string) => Promise<void>;

  saveMasterMachine: (
    payload: Omit<MasterMachine, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  updateMachineStatus: (machineId: string, status: MachineStatus) => Promise<void>;
  deleteMasterMachine: (machineId: string) => Promise<void>;

  saveMasterBom: (
    payload: Omit<MasterBom, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  deleteMasterBom: (bomId: string) => Promise<void>;

  // Input PO
  saveCustomerPo: (
    payload: Omit<CustomerPo, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
    designDrafts?: Array<{
      id?: string;
      itemIndex?: number;
      itemId?: string;
      imageKind?: 'sample' | 'mockup_final';
      fileName: string;
      dataUrl: string;
    }>
  ) => Promise<void>;
  updatePoStatus: (poId: string, status: PoStatus) => Promise<void>;
  updatePoQuickField: (
    poId: string,
    patch: Partial<
      Pick<
        CustomerPo,
        | 'salesId'
        | 'poCategory'
        | 'dpAmount'
        | 'dpDate'
        | 'paymentStatus'
        | 'status'
        | 'financeApproved'
        | 'ownerApproved'
        | 'returnedToPenawaran'
        | 'materialProcurementStatus'
        | 'customerMaterialReceived'
        | 'designInkColors'
        | 'designPrintPosition'
        | 'designPrintAreaSize'
        | 'designNotes'
        | 'designRepeatOrPlain'
        | 'mockupStatus'
        | 'mockupApprovedAt'
        | 'mockupApprovedBy'
        | 'finalMockupSnapshot'
        | 'convertedToSoAt'
        | 'filmAfdukStatus'
        | 'filmAfdukUpdatedAt'
        | 'filmAfdukUpdatedBy'
        | 'praCetakMockupUploaded'
        | 'praCetakClientApproved'
        | 'praCetakClientApprovedAt'
        | 'praCetakClientApprovedBy'
        | 'praCetakFilmReady'
        | 'praCetakFilmReadyAt'
      >
    >
  ) => Promise<void>;
  convertPenawaranToSalesOrder: (
    poId: string,
    overrides?: {
      dpAmount?: number;
      dpDate?: string;
      financeApproved?: boolean;
      ownerApproved?: boolean;
    }
  ) => Promise<boolean>;
  deleteCustomerPo: (poId: string) => Promise<void>;

  // Input Purchasing
  createPurchasingOrder: (
    payload: Omit<PurchasingOrder, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  createPurchasingOrdersBatch: (
    payloads: Array<Omit<PurchasingOrder, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>
  ) => Promise<void>;
  updatePurchasingSubconStage: (purchId: string, nextStage: SubconStage) => Promise<void>;
  updatePurchasingOrderPrice: (
    purchId: string,
    payload: { unitCost: number; qty?: number; notes?: string }
  ) => Promise<void>;
  receivePurchasingOrder: (purchId: string) => Promise<void>;
  deletePurchasingOrder: (purchId: string) => Promise<void>;

  // Delivery Order
  createDeliveryOrder: (
    payload: Omit<DeliveryOrder, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  updateDeliveryStatus: (doId: string, status: DeliveryStatus) => Promise<void>;
  confirmDeliveryWithProof: (
    doId: string,
    payload: {
      recipientName: string;
      trackingNumber?: string;
      proofImageDataUrl?: string;
      proofImageFileName?: string;
    }
  ) => Promise<void>;
  deleteDeliveryOrder: (doId: string) => Promise<void>;

  // Inventory actions
  recordStockMovement: (payload: {
    itemId: string;
    movementType: MovementType;
    quantity: number;
    referenceNo: string;
    notes: string;
  }) => Promise<void>;
  receiveCustomerMakloonMaterial: (
    poId: string,
    payload: {
      itemId?: string;
      itemName: string;
      qty: number;
      receivedDate: string;
      notes: string;
    }
  ) => Promise<void>;

  // Pra-Cetak (ACC Mockup) actions
  uploadPraCetakMockupImage: (
    poId: string,
    payload: {
      itemIndex: number;
      itemId?: string;
      fileName: string;
      dataUrl: string;
    }
  ) => Promise<void>;
  deletePraCetakMockupImage: (imageId: string) => Promise<void>;
  updatePraCetakStage: (
    poId: string,
    stage: 'mockup_uploaded' | 'client_approved' | 'film_ready' | 'reset_revision',
    notes?: string
  ) => Promise<void>;
  updateFilmAfdukStatus: (
    target: { poId?: string; spkId?: string },
    nextStatus: FilmAfdukStatus,
    notes?: string
  ) => Promise<void>;

  // Production actions
  createProductionOrder: (payload: {
    spkNumber: string;
    poId?: string;
    poNumber?: string;
    printType?: string;
    productId: string;
    productName?: string;
    machineId: string;
    targetQty: number;
    deadline: string;
    notes: string;
  }) => Promise<ProductionOrder | null>;
  updateProductionProgress: (
    orderId: string,
    status: ProductionStatus,
    completedQty: number,
    operatorId?: string
  ) => Promise<void>;
  completeProductionOrder: (orderId: string, operatorId?: string) => Promise<void>;
  recordOperatorProductionOutput: (payload: {
    orderId: string;
    operatorId: string;
    qtyProduced: number;
    workDate?: string;
    notes?: string;
    nextStatus?: ProductionStatus;
  }) => Promise<void>;
  recordManualProductionLog: (payload: {
    spkNumber?: string;
    poId?: string;
    productId?: string;
    productName: string;
    printType: string;
    operatorId: string;
    qtyProduced: number;
    workDate: string;
    qcOutcome?: ProductionQcOutcome;
    notes?: string;
  }) => Promise<void>;
  failProductionQc: (orderId: string, reason?: string) => Promise<void>;
  deleteProductionLog: (logId: string) => Promise<void>;

  // Finance / Monitoring AR actions
  createFinanceTransaction: (
    payload: Omit<FinanceTransaction, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  toggleTransactionStatus: (txId: string) => Promise<void>;
  deleteFinanceTransaction: (txId: string) => Promise<void>;
}

const ErpContext = createContext<ErpContextValue | null>(null);

async function purgeAllCollectionsForUser(uid: string, isAdmin: boolean): Promise<number> {
  let deletedCount = 0;
  for (const colName of ALL_ERP_COLLECTIONS) {
    const colRef = collection(db, colName);
    const snap = isAdmin
      ? await getDocs(colRef)
      : await getDocs(query(colRef, where('ownerId', '==', uid)));

    if (snap.empty) continue;

    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    deletedCount += snap.docs.length;
  }
  return deletedCount;
}

export function ErpProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AppAuthUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [schemaReady, setSchemaReady] = useState(false);
  const [dataLoading, setDataLoading] = useState(false);
  const [purging, setPurging] = useState(false);
  const [supabaseTableMissing, setSupabaseTableMissing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<string>('ALL');
  const [selectedYear, setSelectedYear] = useState<string>('ALL');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const [memberUsers, setMemberUsers] = useState<UserProfile[]>([]);
  const [items, setItems] = useState<MasterItem[]>([]);
  const [masterItemEditRequests, setMasterItemEditRequests] = useState<MasterItemEditRequest[]>([]);
  const [partners, setPartners] = useState<MasterPartner[]>([]);
  const [employees, setEmployees] = useState<MasterEmployee[]>([]);
  const [machines, setMachines] = useState<MasterMachine[]>([]);
  const [boms, setBoms] = useState<MasterBom[]>([]);
  const [customerPos, setCustomerPos] = useState<CustomerPo[]>([]);
  const [poDesignImages, setPoDesignImages] = useState<PoDesignImage[]>([]);
  const [purchasingOrders, setPurchasingOrders] = useState<PurchasingOrder[]>([]);
  const [deliveryOrders, setDeliveryOrders] = useState<DeliveryOrder[]>([]);
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [orders, setOrders] = useState<ProductionOrder[]>([]);
  const [productionLogs, setProductionLogs] = useState<ProductionLog[]>([]);
  const [transactions, setTransactions] = useState<FinanceTransaction[]>([]);

  const [stagedProducts, setStagedProducts] = useState<ParsedMasterProductRow[]>([]);
  const [stagedCustomers, setStagedCustomers] = useState<ParsedMasterCustomerRow[]>([]);
  const [savingStagedProducts, setSavingStagedProducts] = useState(false);
  const [savingStagedCustomers, setSavingStagedCustomers] = useState(false);
  const [saveProgressProducts, setSaveProgressProducts] = useState<{ done: number; total: number } | null>(null);
  const [saveProgressCustomers, setSaveProgressCustomers] = useState<{ done: number; total: number } | null>(null);
  const [saveErrorProducts, setSaveErrorProducts] = useState<string | null>(null);
  const [saveErrorCustomers, setSaveErrorCustomers] = useState<string | null>(null);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  useEffect(() => {
    return subscribeTableMissing(setSupabaseTableMissing);
  }, []);

  useEffect(() => {
    let mounted = true;
    let activeSyncId = 0;

    const handleSessionUser = async (supaUser: SupabaseUser | null) => {
      const syncId = ++activeSyncId;
      const currentUser = mapSupabaseUser(supaUser);
      if (!mounted) return;

      setUser(currentUser);
      setErrorContextUser(
        currentUser ? { userId: currentUser.uid, email: currentUser.email } : null
      );
      setSchemaReady(false);

      if (currentUser) {
        const userRef = doc(db, 'users', currentUser.uid);
        const isAdminEmail = isBootstrappedSuperAdminEmail(currentUser.email);
        const nowIso = new Date().toISOString();
        const fallbackRole: UserRole = isAdminEmail ? 'superadmin' : 'staff';
        const fallbackPreset = ROLE_PRESETS[fallbackRole];
        const cleanDisplayName = clampText(currentUser.displayName || 'Pengguna ERP', 120);
        const cleanEmail = clampText(currentUser.email || 'user@wjp.co.id', 200);
        const cleanPhotoUrl = clampText(currentUser.photoURL || '', 500);

        try {
          const snap = await getDoc(userRef);
          if (!mounted || syncId !== activeSyncId) return;

          if (!snap.exists()) {
            // Cek apakah email sudah ada dari hasil import backup-wjp-erp.json (UID lama Firebase)
            let inherited: Partial<UserProfile> | null = null;
            if (currentUser.email) {
              try {
                const allUsersSnap = await getDocs(collection(db, 'users'));
                const normalizedEmail = currentUser.email.trim().toLowerCase();
                const match = allUsersSnap.docs.find((d) => {
                  const rowEmail = String(d.data().email || '').trim().toLowerCase();
                  return rowEmail === normalizedEmail;
                });
                if (match) {
                  inherited = match.data() as Partial<UserProfile>;
                }
              } catch {
                // Abaikan jika tabel belum dibuat
              }
            }

            const role: UserRole = isAdminEmail
              ? 'superadmin'
              : (inherited?.role as UserRole) || 'staff';
            const preset = ROLE_PRESETS[role] || ROLE_PRESETS.staff;
            const resolvedModules = isAdminEmail
              ? ALL_MODULE_KEYS
              : Array.isArray(inherited?.allowedModules) && inherited.allowedModules.length > 0
              ? inherited.allowedModules
              : preset.defaultModules;
            const resolvedStatus: UserAccountStatus = isAdminEmail
              ? 'active'
              : inherited?.status === 'suspended'
              ? 'suspended'
              : 'active';

            const newProfile = {
              uid: currentUser.uid,
              displayName: clampText(inherited?.displayName || cleanDisplayName, 120),
              email: cleanEmail,
              photoUrl: clampText(cleanPhotoUrl || inherited?.photoUrl || '', 500),
              role,
              status: resolvedStatus,
              allowedModules: resolvedModules,
              canApprove: isAdminEmail
                ? true
                : typeof inherited?.canApprove === 'boolean'
                ? inherited.canApprove
                : preset.defaultCanApprove,
              canDelete: isAdminEmail
                ? true
                : typeof inherited?.canDelete === 'boolean'
                ? inherited.canDelete
                : preset.defaultCanDelete,
              departmentNote:
                inherited?.departmentNote ||
                (isAdminEmail ? 'Superadmin Utama PT Winata Jaya Packindo' : ''),
              lastLoginAt: nowIso,
              loginCount: (Number(inherited?.loginCount) || 0) + 1,
              schemaVersion: CURRENT_SCHEMA_VERSION,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            await setDoc(userRef, newProfile);
            if (!mounted || syncId !== activeSyncId) return;
            setProfile({
              uid: currentUser.uid,
              displayName: newProfile.displayName,
              email: cleanEmail,
              photoUrl: newProfile.photoUrl,
              role,
              status: resolvedStatus,
              allowedModules: resolvedModules,
              canApprove: newProfile.canApprove,
              canDelete: newProfile.canDelete,
              departmentNote: newProfile.departmentNote,
              lastLoginAt: nowIso,
              loginCount: newProfile.loginCount,
              schemaVersion: CURRENT_SCHEMA_VERSION,
            });
          } else {
            const existingProfile = snap.data() as unknown as UserProfile;
            const mergedDisplayName = clampText(
              currentUser.displayName || existingProfile.displayName || 'Pengguna ERP',
              120
            );
            const mergedEmail = clampText(
              currentUser.email || existingProfile.email || 'user@wjp.co.id',
              200
            );
            const mergedPhotoUrl = clampText(
              currentUser.photoURL || existingProfile.photoUrl || '',
              500
            );
            const nextLoginCount = (Number(existingProfile.loginCount) || 0) + 1;

            if (isAdminEmail) {
              await updateDoc(userRef, {
                displayName: mergedDisplayName,
                email: mergedEmail,
                photoUrl: mergedPhotoUrl,
                role: 'superadmin',
                status: 'active',
                allowedModules: ALL_MODULE_KEYS,
                canApprove: true,
                canDelete: true,
                lastLoginAt: nowIso,
                loginCount: nextLoginCount,
                schemaVersion: CURRENT_SCHEMA_VERSION,
                updatedAt: serverTimestamp(),
              });
              if (!mounted || syncId !== activeSyncId) return;
              setProfile({
                ...existingProfile,
                displayName: mergedDisplayName,
                email: mergedEmail,
                photoUrl: mergedPhotoUrl,
                role: 'superadmin',
                status: 'active',
                allowedModules: ALL_MODULE_KEYS,
                canApprove: true,
                canDelete: true,
                lastLoginAt: nowIso,
                loginCount: nextLoginCount,
                schemaVersion: CURRENT_SCHEMA_VERSION,
              });
            } else {
              await updateDoc(userRef, {
                displayName: mergedDisplayName,
                email: mergedEmail,
                photoUrl: mergedPhotoUrl,
                lastLoginAt: nowIso,
                loginCount: nextLoginCount,
                schemaVersion: CURRENT_SCHEMA_VERSION,
                updatedAt: serverTimestamp(),
              });
              if (!mounted || syncId !== activeSyncId) return;
              setProfile({
                ...existingProfile,
                displayName: mergedDisplayName,
                email: mergedEmail,
                photoUrl: mergedPhotoUrl,
                lastLoginAt: nowIso,
                loginCount: nextLoginCount,
                schemaVersion: CURRENT_SCHEMA_VERSION,
              });
            }
          }
        } catch (error) {
          if (isTransientNetworkError(error)) {
            console.warn('Supabase profile sync warning (jaringan):', error);
          } else {
            console.error('Supabase profile sync error:', error);
          }
          if (mounted && syncId === activeSyncId) {
            // Tetap izinkan UI terbuka agar user dapat melihat panduan SQL setup / Import JSON
            setProfile({
              uid: currentUser.uid,
              displayName: cleanDisplayName,
              email: cleanEmail,
              photoUrl: cleanPhotoUrl,
              role: fallbackRole,
              status: 'active',
              allowedModules: fallbackPreset.defaultModules,
              canApprove: fallbackPreset.defaultCanApprove,
              canDelete: fallbackPreset.defaultCanDelete,
              departmentNote: isAdminEmail ? 'Superadmin Utama PT Winata Jaya Packindo' : '',
              lastLoginAt: nowIso,
              loginCount: 1,
              schemaVersion: CURRENT_SCHEMA_VERSION,
            });
            pushToast({
              title: isTransientNetworkError(error)
                ? 'Koneksi Supabase Terganggu'
                : 'Sinkronisasi Profil Supabase',
              description: isTransientNetworkError(error)
                ? 'Gagal menghubungi server Supabase sementara. Sistem akan mencoba menyambung ulang otomatis.'
                : error instanceof Error
                ? error.message
                : 'Pastikan tabel erp_collections sudah dibuat di Supabase SQL Editor.',
              variant: 'warning',
            });
          }
        } finally {
          if (mounted && syncId === activeSyncId) {
            setSchemaReady(true);
          }
        }
      } else {
        clearCollectionCache();
        setProfile(null);
        setMemberUsers([]);
        setItems([]);
        setMasterItemEditRequests([]);
        setPartners([]);
        setEmployees([]);
        setMachines([]);
        setBoms([]);
        setCustomerPos([]);
        setPoDesignImages([]);
        setPurchasingOrders([]);
        setDeliveryOrders([]);
        setMovements([]);
        setOrders([]);
        setProductionLogs([]);
        setTransactions([]);
        setStagedProducts([]);
        setStagedCustomers([]);
      }

      if (mounted && syncId === activeSyncId) {
        setAuthReady(true);
      }
    };

    void supabase.auth
      .getSession()
      .then(({ data }) => {
        void handleSessionUser(data.session?.user ?? null);
      })
      .catch(() => {
        if (mounted) setAuthReady(true);
      });

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION' || event === 'TOKEN_REFRESHED') return;
      // Defer async Supabase DB calls outside onAuthStateChange callback
      // to avoid Supabase JS v2 internal auth lock deadlocks.
      const nextUser = session?.user ?? null;
      window.setTimeout(() => {
        if (mounted) {
          void handleSessionUser(nextUser);
        }
      }, 0);
    });

    return () => {
      mounted = false;
      authListener.subscription.unsubscribe();
    };
  }, [pushToast]);

  // Auto-delete poDesignImages older than 3 days after status becomes completed
  useEffect(() => {
    if (!authReady || !user || customerPos.length === 0 || poDesignImages.length === 0) return;
    const nowMs = Date.now();
    const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
    const completedPoIds = new Set(
      customerPos
        .filter((po) => {
          if (po.status !== 'completed') return false;
          const updatedTime = po.updatedAt?.toMillis?.() || po.createdAt?.toMillis?.() || 0;
          return updatedTime > 0 && nowMs - updatedTime > threeDaysMs;
        })
        .map((po) => po.id)
    );
    if (completedPoIds.size === 0) return;

    const expiredImages = poDesignImages.filter((img) => completedPoIds.has(img.poId));
    if (expiredImages.length === 0) return;

    (async () => {
      try {
        for (let i = 0; i < expiredImages.length; i += 400) {
          const chunk = expiredImages.slice(i, i + 400);
          const batch = writeBatch(db);
          chunk.forEach((img) => {
            batch.delete(doc(db, 'poDesignImages', img.id));
          });
          await batch.commit();
        }
      } catch (err) {
        console.error('Auto-delete expired design images error:', err);
      }
    })();
  }, [authReady, user, customerPos, poDesignImages]);

  useEffect(() => {
    if (!authReady || !schemaReady || !user) {
      setDataLoading(false);
      return;
    }

    setDataLoading(true);
    let pendingInitial = 15;
    let errorToastShown = false;
    let errorLogged = false;
    const markLoaded = () => {
      pendingInitial = Math.max(0, pendingInitial - 1);
      if (pendingInitial === 0) setDataLoading(false);
      setLastSyncedAt(new Date());
    };
    const handleListError = (colName: string, err: Error) => {
      const transient = isTransientNetworkError(err);
      if (!errorLogged) {
        errorLogged = true;
        if (transient) {
          console.warn(`Supabase connection interrupted (${colName}):`, err.message);
        } else {
          console.error(`Supabase listener error (${colName}):`, err.message);
        }
      }
      pendingInitial = Math.max(0, pendingInitial - 1);
      if (pendingInitial === 0) setDataLoading(false);
      if (!errorToastShown) {
        errorToastShown = true;
        pushToast({
          title: transient ? 'Koneksi Supabase Terputus Sementara' : 'Gagal Memuat Data Supabase',
          description: transient
            ? 'Tidak dapat terhubung ke server Supabase saat ini. Sistem mencoba menyambung ulang secara otomatis.'
            : err.message,
          variant: transient ? 'warning' : 'error',
        });
      }
    };

    const isAdminEmail = isBootstrappedSuperAdminEmail(user.email);

    const unsubUsers = onSnapshot(
      isAdminEmail
        ? collection(db, 'users')
        : query(collection(db, 'users'), where('uid', '==', user.uid)),
      (snap) => {
        const rows = snap.docs.map((d) => {
          const data = d.data() as Partial<UserProfile>;
          return {
            ...data,
            uid: data.uid || d.id,
            displayName: data.displayName || 'Pengguna ERP',
            email: data.email || '',
            photoUrl: data.photoUrl || '',
            role: (data.role || 'staff') as UserRole,
            status: (data.status || 'active') as UserAccountStatus,
            allowedModules: Array.isArray(data.allowedModules) ? data.allowedModules : undefined,
            canApprove: Boolean(data.canApprove),
            canDelete: Boolean(data.canDelete),
            departmentNote: data.departmentNote || '',
            lastLoginAt: data.lastLoginAt || '',
            loginCount: typeof data.loginCount === 'number' ? data.loginCount : 1,
          } as UserProfile;
        });
        rows.sort((a, b) => {
          if (a.role === 'superadmin' && b.role !== 'superadmin') return -1;
          if (b.role === 'superadmin' && a.role !== 'superadmin') return 1;
          return (b.lastLoginAt || '').localeCompare(a.lastLoginAt || '');
        });
        setMemberUsers(rows);
        const ownDoc = rows.find((r) => r.uid === user.uid);
        if (ownDoc) {
          setProfile(ownDoc);
        }
        markLoaded();
      },
      (err) => handleListError('users', err)
    );

    // Koleksi operasional & master dibaca bersama (company-wide) agar seluruh data
    // termasuk hasil import backup-wjp-erp.json langsung tampil dan sinkron di semua perangkat.
    const unsubItems = onSnapshot(
      collection(db, 'masterItems'),
      (snap) => {
        const rows = snap.docs.map((d) => {
          const data = d.data() as Partial<MasterItem>;
          return {
            ...data,
            id: data.id || d.id,
            sku: data.sku || '',
            kategori: data.kategori || data.packagingCategory || 'UMUM',
            jenisProduk: data.jenisProduk || '-',
            ukuran: data.ukuran || '-',
          } as MasterItem;
        });
        rows.sort((a, b) => (a.sku || '').localeCompare(b.sku || ''));
        setItems(rows);
        markLoaded();
      },
      (err) => handleListError('masterItems', err)
    );

    const unsubPartners = onSnapshot(
      collection(db, 'masterPartners'),
      (snap) => {
        const rows = snap.docs.map((d) => {
          const data = d.data() as Partial<MasterPartner>;
          return {
            ...data,
            id: data.id || d.id,
            code: data.code || '',
            databaseHp: data.databaseHp || '',
            brandOutlets: Array.isArray(data.brandOutlets) ? data.brandOutlets : [],
            secondPhone: data.secondPhone || '',
          } as MasterPartner;
        });
        rows.sort((a, b) => (a.code || '').localeCompare(b.code || ''));
        setPartners(rows);
        markLoaded();
      },
      (err) => handleListError('masterPartners', err)
    );

    const unsubEmployees = onSnapshot(
      collection(db, 'masterEmployees'),
      (snap) => {
        const rows = snap.docs.map((d) => {
          const data = d.data() as Partial<MasterEmployee>;
          return { ...data, id: data.id || d.id, code: data.code || '' } as MasterEmployee;
        });
        rows.sort((a, b) => (a.code || '').localeCompare(b.code || ''));
        setEmployees(rows);
        markLoaded();
      },
      (err) => handleListError('masterEmployees', err)
    );

    const unsubMachines = onSnapshot(
      collection(db, 'masterMachines'),
      (snap) => {
        const rows = snap.docs.map((d) => {
          const data = d.data() as Partial<MasterMachine>;
          return { ...data, id: data.id || d.id, code: data.code || '' } as MasterMachine;
        });
        rows.sort((a, b) => (a.code || '').localeCompare(b.code || ''));
        setMachines(rows);
        markLoaded();
      },
      (err) => handleListError('masterMachines', err)
    );

    const unsubBoms = onSnapshot(
      collection(db, 'masterBoms'),
      (snap) => {
        setBoms(snap.docs.map((d) => ({ ...d.data(), id: (d.data().id as string) || d.id }) as MasterBom));
        markLoaded();
      },
      (err) => handleListError('masterBoms', err)
    );

    const unsubPos = onSnapshot(
      collection(db, 'customerPos'),
      (snap) => {
        const rows = snap.docs.map((d) => {
          const data = d.data() as Partial<CustomerPo>;
          return {
            ...data,
            id: data.id || d.id,
            poDate: data.poDate || '',
            poCategory: data.poCategory || 'Cetak Datar',
            orderType:
              data.orderType === 'makloon_masuk'
                ? 'makloon_masuk'
                : data.orderType === 'offset_printing'
                ? 'offset_printing'
                : 'regular',
            requiresPurchasing:
              data.orderType === 'makloon_masuk' ? false : data.requiresPurchasing !== false,
            dpAmount: typeof data.dpAmount === 'number' ? data.dpAmount : 0,
            dpDate: data.dpDate || '',
            paymentStatus:
              data.paymentStatus ||
              ((data.dpAmount ?? 0) >= (data.totalAmount ?? 0) && (data.totalAmount ?? 0) > 0
                ? 'Lunas'
                : (data.dpAmount ?? 0) > 0
                ? 'DP Masuk'
                : 'Belum Bayar'),
            financeApproved: Boolean(data.financeApproved),
            ownerApproved: Boolean(data.ownerApproved),
            returnedToPenawaran: Boolean(data.returnedToPenawaran),
            materialProcurementStatus: data.materialProcurementStatus || 'pending',
            hppAccumulated: typeof data.hppAccumulated === 'number' ? data.hppAccumulated : 0,
            customerMaterialReceived: Boolean(data.customerMaterialReceived),
            customerMaterialQty:
              typeof data.customerMaterialQty === 'number' ? data.customerMaterialQty : 0,
            customerMaterialItemName: data.customerMaterialItemName || '',
            customerMaterialReceivedAt: data.customerMaterialReceivedAt || '',
            customerMaterialNotes: data.customerMaterialNotes || '',
            praCetakMockupUploaded: Boolean(data.praCetakMockupUploaded),
            praCetakMockupUploadedAt: data.praCetakMockupUploadedAt || '',
            praCetakClientApproved: Boolean(data.praCetakClientApproved),
            praCetakClientApprovedAt: data.praCetakClientApprovedAt || '',
            praCetakClientApprovedBy: data.praCetakClientApprovedBy || '',
            praCetakFilmReady: Boolean(data.praCetakFilmReady),
            praCetakFilmReadyAt: data.praCetakFilmReadyAt || '',
            praCetakNotes: data.praCetakNotes || '',
          } as CustomerPo;
        });
        rows.sort((a, b) => (b.poDate || '').localeCompare(a.poDate || ''));
        setCustomerPos(rows);
        markLoaded();
      },
      (err) => handleListError('customerPos', err)
    );

    const unsubPoDesigns = onSnapshot(
      collection(db, 'poDesignImages'),
      (snap) => {
        const rows = snap.docs.map((d) => ({ ...d.data(), id: (d.data().id as string) || d.id }) as PoDesignImage);
        rows.sort((a, b) => (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0));
        setPoDesignImages(rows);
        markLoaded();
      },
      (err) => handleListError('poDesignImages', err)
    );

    const unsubPurch = onSnapshot(
      collection(db, 'purchasingOrders'),
      (snap) => {
        const validTypes = new Set<PurchasingType>([
          'job_order',
          'makloon_jasa_subkon',
          'makloon_terima_jadi',
          'general_stock',
        ]);
        const rows = snap.docs.map((d) => {
          const data = d.data() as Partial<PurchasingOrder>;
          const purchaseType: PurchasingType =
            data.purchaseType && validTypes.has(data.purchaseType)
              ? data.purchaseType
              : 'general_stock';
          return {
            ...data,
            id: data.id || d.id,
            orderDate: data.orderDate || '',
            purchaseType,
            poId: data.poId || '',
            poNumber: data.poNumber || '',
            ...(data.subconStage ? { subconStage: data.subconStage } : {}),
          } as PurchasingOrder;
        });
        rows.sort((a, b) => (b.orderDate || '').localeCompare(a.orderDate || ''));
        setPurchasingOrders(rows);
        markLoaded();
      },
      (err) => handleListError('purchasingOrders', err)
    );

    const unsubDo = onSnapshot(
      collection(db, 'deliveryOrders'),
      (snap) => {
        const rows = snap.docs.map((d) => {
          const data = d.data() as Partial<DeliveryOrder>;
          return {
            ...data,
            id: data.id || d.id,
            shipDate: data.shipDate || '',
            keepRemainingInClientStorage: Boolean(data.keepRemainingInClientStorage),
            titipGudangQty: typeof data.titipGudangQty === 'number' ? data.titipGudangQty : 0,
            recipientName: data.recipientName || '',
            trackingNumber: data.trackingNumber || '',
            proofImageDataUrl: data.proofImageDataUrl || '',
            proofImageFileName: data.proofImageFileName || '',
            deliveredAt: data.deliveredAt || '',
          } as DeliveryOrder;
        });
        rows.sort((a, b) => (b.shipDate || '').localeCompare(a.shipDate || ''));
        setDeliveryOrders(rows);
        markLoaded();
      },
      (err) => handleListError('deliveryOrders', err)
    );

    const unsubMovements = onSnapshot(
      collection(db, 'inventoryMovements'),
      (snap) => {
        const rows = snap.docs.map((d) => ({ ...d.data(), id: (d.data().id as string) || d.id }) as InventoryMovement);
        rows.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setMovements(rows);
        markLoaded();
      },
      (err) => handleListError('inventoryMovements', err)
    );

    const unsubOrders = onSnapshot(
      collection(db, 'productionOrders'),
      (snap) => {
        const rows = snap.docs.map((d) => ({ ...d.data(), id: (d.data().id as string) || d.id }) as ProductionOrder);
        rows.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setOrders(rows);
        markLoaded();
      },
      (err) => handleListError('productionOrders', err)
    );

    const unsubProductionLogs = onSnapshot(
      collection(db, 'productionLogs'),
      (snap) => {
        const rows = snap.docs.map((d) => {
          const data = d.data() as Partial<ProductionLog>;
          return {
            ...data,
            id: data.id || d.id,
            spkId: data.spkId || '',
            spkNumber: data.spkNumber || '-',
            productName: data.productName || '-',
            printType: data.printType || 'Lainnya',
            operatorId: data.operatorId || '',
            operatorName: data.operatorName || '-',
            qtyProduced: typeof data.qtyProduced === 'number' ? data.qtyProduced : 0,
            workDate: data.workDate || '',
            qcOutcome:
              data.qcOutcome === 'lulus' || data.qcOutcome === 'gagal_qc'
                ? data.qcOutcome
                : 'proses',
          } as ProductionLog;
        });
        rows.sort((a, b) => {
          const dCmp = (b.workDate || '').localeCompare(a.workDate || '');
          if (dCmp !== 0) return dCmp;
          return (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0);
        });
        setProductionLogs(rows);
        markLoaded();
      },
      (err) => handleListError('productionLogs', err)
    );

    const unsubFinance = onSnapshot(
      collection(db, 'financeTransactions'),
      (snap) => {
        const rows = snap.docs.map((d) => {
          const data = d.data() as Partial<FinanceTransaction>;
          return { ...data, id: data.id || d.id, txDate: data.txDate || '' } as FinanceTransaction;
        });
        rows.sort((a, b) => (b.txDate || '').localeCompare(a.txDate || ''));
        setTransactions(rows);
        markLoaded();
      },
      (err) => handleListError('financeTransactions', err)
    );

    const unsubItemEditRequests = onSnapshot(
      collection(db, 'masterItemEditRequests'),
      (snap) => {
        const rows = snap.docs.map((d) => ({ ...d.data(), id: (d.data().id as string) || d.id }) as MasterItemEditRequest);
        rows.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setMasterItemEditRequests(rows);
        markLoaded();
      },
      (err) => handleListError('masterItemEditRequests', err)
    );

    return () => {
      unsubUsers();
      unsubItems();
      unsubItemEditRequests();
      unsubPartners();
      unsubEmployees();
      unsubMachines();
      unsubBoms();
      unsubPos();
      unsubPoDesigns();
      unsubPurch();
      unsubDo();
      unsubMovements();
      unsubOrders();
      unsubProductionLogs();
      unsubFinance();
    };
  }, [authReady, schemaReady, user, pushToast]);

  const isSuperAdmin = useMemo(
    () => isSuperAdminUser(profile, user?.email),
    [profile, user?.email]
  );

  const isOwner = useMemo(
    () => isSuperAdmin || profile?.role === 'admin' || Boolean(profile?.canApprove),
    [isSuperAdmin, profile?.role, profile?.canApprove]
  );

  const canDeleteRecords = useMemo(
    () => isSuperAdmin || profile?.role === 'admin' || Boolean(profile?.canDelete),
    [isSuperAdmin, profile?.role, profile?.canDelete]
  );

  const requireDeletePermission = useCallback(() => {
    if (canDeleteRecords) return true;
    pushToast({
      title: 'Akses Hapus Dibatasi',
      description: 'Role / rule akun Anda tidak memiliki izin hapus data. Hubungi Superadmin.',
      variant: 'warning',
    });
    return false;
  }, [canDeleteRecords, pushToast]);

  const isAccountSuspended = useMemo(
    () => !isSuperAdmin && profile?.status === 'suspended',
    [isSuperAdmin, profile?.status]
  );

  const allowedModules = useMemo(
    () => resolveEffectiveModules(profile, user?.email),
    [profile, user?.email]
  );

  const itemsById = useMemo(() => {
    const map: Record<string, MasterItem> = {};
    for (const item of items) map[item.id] = item;
    return map;
  }, [items]);

  const partnersById = useMemo(() => {
    const map: Record<string, MasterPartner> = {};
    for (const p of partners) map[p.id] = p;
    return map;
  }, [partners]);

  const employeesById = useMemo(() => {
    const map: Record<string, MasterEmployee> = {};
    for (const e of employees) map[e.id] = e;
    return map;
  }, [employees]);

  const machinesById = useMemo(() => {
    const map: Record<string, MasterMachine> = {};
    for (const m of machines) map[m.id] = m;
    return map;
  }, [machines]);

  const bomsByProductId = useMemo(() => {
    const map: Record<string, MasterBom> = {};
    for (const b of boms) map[b.productId] = b;
    return map;
  }, [boms]);

  const posById = useMemo(() => {
    const map: Record<string, CustomerPo> = {};
    for (const p of customerPos) map[p.id] = p;
    return map;
  }, [customerPos]);

  const designImagesByPoId = useMemo(() => {
    const map: Record<string, PoDesignImage[]> = {};
    for (const img of poDesignImages) {
      if (!map[img.poId]) map[img.poId] = [];
      map[img.poId].push(img);
    }
    return map;
  }, [poDesignImages]);

  const availableYears = useMemo(() => {
    const currentYear = String(new Date().getFullYear());
    const set = new Set<string>(['2025', '2026', currentYear]);
    customerPos.forEach((p) => {
      if (p.poDate?.length >= 4) set.add(p.poDate.slice(0, 4));
    });
    purchasingOrders.forEach((p) => {
      if (p.orderDate?.length >= 4) set.add(p.orderDate.slice(0, 4));
    });
    deliveryOrders.forEach((d) => {
      if (d.shipDate?.length >= 4) set.add(d.shipDate.slice(0, 4));
    });
    orders.forEach((o) => {
      if (o.deadline?.length >= 4) set.add(o.deadline.slice(0, 4));
    });
    productionLogs.forEach((l) => {
      if (l.workDate?.length >= 4) set.add(l.workDate.slice(0, 4));
    });
    transactions.forEach((t) => {
      if (t.txDate?.length >= 4) set.add(t.txDate.slice(0, 4));
    });
    movements.forEach((m) => {
      const yr = m.createdAt?.toDate?.()?.getFullYear?.();
      if (yr) set.add(String(yr));
    });
    return Array.from(set).sort().reverse();
  }, [customerPos, purchasingOrders, deliveryOrders, orders, productionLogs, transactions, movements]);

  const resetPeriodFilter = useCallback(() => {
    setSelectedMonth('ALL');
    setSelectedYear('ALL');
  }, []);

  const signInWithEmail = useCallback(
    async (
      email: string,
      password: string
    ): Promise<{ ok: boolean; unconfirmedEmail?: boolean; error?: string }> => {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail || !password) {
        return { ok: false, error: 'Email dan kata sandi wajib diisi.' };
      }
      const { error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (error) {
        const lower = error.message.toLowerCase();
        const isUnconfirmed = lower.includes('email not confirmed');
        const friendly = lower.includes('invalid login credentials')
          ? 'Email atau kata sandi salah. Jika baru pindah ke Supabase, silakan klik tab "Daftar Akun" terlebih dahulu.'
          : isUnconfirmed
          ? 'Email Anda belum diverifikasi di Supabase. Klik link verifikasi di inbox/Spam, atau matikan "Confirm email" di Supabase Dashboard → Authentication → Providers → Email.'
          : error.message;
        pushToast({
          title: isUnconfirmed ? 'Email Belum Diverifikasi' : 'Gagal Masuk',
          description: friendly,
          variant: 'error',
        });
        return { ok: false, unconfirmedEmail: isUnconfirmed, error: friendly };
      }
      return { ok: true };
    },
    [pushToast]
  );

  const signUpWithEmail = useCallback(
    async (
      email: string,
      password: string,
      displayName: string
    ): Promise<{ ok: boolean; needsEmailConfirmation?: boolean; error?: string }> => {
      const cleanEmail = email.trim().toLowerCase();
      const cleanName = clampText(displayName || cleanEmail.split('@')[0] || 'Pengguna ERP', 120);
      if (!cleanEmail || password.length < 6) {
        return { ok: false, error: 'Gunakan email valid dan kata sandi minimal 6 karakter.' };
      }
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          emailRedirectTo: window.location.origin,
          data: {
            full_name: cleanName,
            display_name: cleanName,
          },
        },
      });
      if (error) {
        const friendly = error.message.toLowerCase().includes('already registered')
          ? 'Email ini sudah terdaftar. Silakan masuk melalui tab "Masuk".'
          : error.message;
        pushToast({
          title: 'Gagal Mendaftar Akun',
          description: friendly,
          variant: 'error',
        });
        return { ok: false, error: friendly };
      }
      if (!data.session) {
        pushToast({
          title: 'Verifikasi Email Diperlukan',
          description:
            'Akun berhasil dibuat. Klik tautan konfirmasi di inbox email Anda untuk masuk.',
          variant: 'info',
        });
        return { ok: true, needsEmailConfirmation: true };
      }
      pushToast({
        title: 'Akun Berhasil Dibuat',
        description: `Selamat datang, ${cleanName}!`,
        variant: 'success',
      });
      return { ok: true, needsEmailConfirmation: false };
    },
    [pushToast]
  );

  const resendConfirmationEmail = useCallback(
    async (email: string): Promise<{ ok: boolean; error?: string }> => {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail) {
        return { ok: false, error: 'Masukkan alamat email Anda terlebih dahulu.' };
      }
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: cleanEmail,
        options: {
          emailRedirectTo: window.location.origin,
        },
      });
      if (error) {
        const lower = error.message.toLowerCase();
        const friendly = lower.includes('rate limit')
          ? 'Batas kirim email Supabase tercapai (2 email/jam di paket gratis). Konfirmasi langsung lewat Supabase Dashboard → Authentication → Users atau matikan Confirm email.'
          : error.message;
        pushToast({
          title: 'Gagal Mengirim Ulang Email',
          description: friendly,
          variant: 'warning',
        });
        return { ok: false, error: friendly };
      }
      pushToast({
        title: 'Email Verifikasi Dikirim Ulang',
        description: `Silakan cek inbox atau folder Spam di ${cleanEmail}.`,
        variant: 'success',
      });
      return { ok: true };
    },
    [pushToast]
  );

  const signInWithGoogle = useCallback(async () => {
    try {
      const settings = await fetchSupabaseAuthSettings();
      if (!settings.googleEnabled) {
        pushToast({
          title: 'Login Google Belum Aktif di Supabase',
          description:
            'Aktifkan provider Google di Supabase Dashboard → Authentication → Providers, atau langsung masuk dengan Email & Kata Sandi.',
          variant: 'warning',
        });
        return;
      }
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.origin,
        },
      });
      if (error) {
        throw error;
      }
    } catch (error) {
      pushToast({
        title: 'Gagal masuk dengan Google (Supabase)',
        description:
          error instanceof Error
            ? `${error.message} — Anda juga bisa langsung login menggunakan Email & Kata Sandi.`
            : 'Silakan login menggunakan Email & Kata Sandi.',
        variant: 'error',
      });
    }
  }, [pushToast]);

  const signOut = useCallback(async () => {
    clearCollectionCache();
    await supabase.auth.signOut();
  }, []);

  const refreshCloudData = useCallback(async () => {
    try {
      await refreshAllCollections();
      setLastSyncedAt(new Date());
      pushToast({
        title: 'Sinkronisasi Berhasil',
        description: 'Seluruh data terbaru telah dimuat dari Supabase Cloud.',
        variant: 'success',
      });
    } catch (error) {
      pushToast({
        title: 'Gagal Menyinkronkan Data',
        description: error instanceof Error ? error.message : 'Silakan coba lagi.',
        variant: 'error',
      });
    }
  }, [pushToast]);

  const updateMemberRules = useCallback(
    async (
      memberUid: string,
      payload: {
        role: UserRole;
        status: UserAccountStatus;
        allowedModules: ModuleKey[];
        canApprove: boolean;
        canDelete: boolean;
        departmentNote: string;
      }
    ) => {
      if (!user || !isSuperAdmin) {
        pushToast({
          title: 'Akses Ditolak',
          description: 'Hanya Superadmin yang dapat mengatur rule pengguna.',
          variant: 'error',
        });
        return;
      }
      const target = memberUsers.find((m) => m.uid === memberUid);
      const isTargetBootstrapped =
        target?.email?.trim().toLowerCase() === SUPERADMIN_EMAIL;

      const finalRole: UserRole = isTargetBootstrapped ? 'superadmin' : payload.role;
      const finalStatus: UserAccountStatus = isTargetBootstrapped ? 'active' : payload.status;
      const validNonSuper = new Set<ModuleKey>(NON_SUPERADMIN_MODULE_KEYS);
      const finalModules: ModuleKey[] =
        finalRole === 'superadmin'
          ? ALL_MODULE_KEYS
          : Array.from(
              new Set(
                payload.allowedModules.filter((m): m is ModuleKey => validNonSuper.has(m))
              )
            ).slice(0, 20);

      try {
        await updateDoc(doc(db, 'users', memberUid), {
          role: finalRole,
          status: finalStatus,
          allowedModules: finalModules,
          canApprove: finalRole === 'superadmin' ? true : Boolean(payload.canApprove),
          canDelete: finalRole === 'superadmin' ? true : Boolean(payload.canDelete),
          departmentNote: clampText(payload.departmentNote || '', 200),
          updatedAt: serverTimestamp(),
        });
        pushToast({
          title: 'Rule Member Diperbarui',
          description: `${target?.displayName || target?.email || memberUid} → ${
            ROLE_PRESETS[finalRole].label
          } (${finalStatus === 'active' ? 'Aktif' : 'Dinonaktifkan'})`,
          variant: 'success',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${memberUid}`);
      }
    },
    [user, isSuperAdmin, memberUsers, pushToast]
  );

  const purgeAllDatabaseData = useCallback(async () => {
    if (!user) return;
    if (!isSuperAdmin) {
      pushToast({
        title: 'Akses Ditolak',
        description: 'Hanya Superadmin yang dapat mengosongkan seluruh database.',
        variant: 'error',
      });
      return;
    }
    setPurging(true);
    try {
      const deleted = await purgeAllCollectionsForUser(user.uid, true);
      pushToast({
        title: 'Seluruh Database Berhasil Dikosongkan',
        description: `${deleted} dokumen lama dihapus bersih dari Supabase Cloud.`,
        variant: 'success',
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'purgeAllDatabaseData');
    } finally {
      setPurging(false);
    }
  }, [user, isSuperAdmin, pushToast]);

  // --- Master Item CRUD, Edit Approval Workflow & Mass Upload ---
  const toItemSnapshot = useCallback(
    (source: {
      sku: string;
      kategori?: string;
      jenisProduk?: string;
      name: string;
      ukuran?: string;
      itemType: MasterItem['itemType'];
      packagingCategory: MasterItem['packagingCategory'];
      unit: MasterItem['unit'];
      minStock: number;
      unitCost: number;
      sellingPrice: number;
      contentPerPack?: number;
      specs?: string;
    }): MasterItemSnapshot => ({
      sku: sanitizeUpperCode(source.sku, 50),
      kategori: clampText((source.kategori || 'UMUM').toUpperCase(), 80),
      jenisProduk: clampText((source.jenisProduk || '-').toUpperCase(), 100),
      name: clampText(source.name, 180),
      ukuran: clampText((source.ukuran || '-').toUpperCase(), 80),
      itemType: source.itemType,
      packagingCategory: source.packagingCategory,
      unit: source.unit,
      minStock: clampNonNegativeNumber(source.minStock),
      unitCost: clampNonNegativeNumber(source.unitCost),
      sellingPrice: clampNonNegativeNumber(source.sellingPrice),
      contentPerPack: Math.max(1, clampNonNegativeNumber(source.contentPerPack ?? 1)),
      specs: clampText(source.specs || '', 240),
    }),
    []
  );

  const requestMasterItemEdit = useCallback(
    async (
      itemId: string,
      proposed: Omit<MasterItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      reason = ''
    ): Promise<boolean> => {
      if (!user) return false;
      const existing = items.find((it) => it.id === itemId);
      if (!existing) {
        pushToast({
          title: 'Produk Tidak Ditemukan',
          description: 'Data Master Produk asal tidak ditemukan.',
          variant: 'error',
        });
        return false;
      }

      const previousData = toItemSnapshot(existing);
      const proposedData = toItemSnapshot(proposed);

      if (proposedData.sku.length < 1 || proposedData.name.length < 1) {
        pushToast({
          title: 'Validasi Gagal',
          description: 'Kode Barang dan Nama Barang wajib diisi.',
          variant: 'warning',
        });
        return false;
      }

      const hasChanged =
        previousData.sku !== proposedData.sku ||
        previousData.kategori !== proposedData.kategori ||
        previousData.jenisProduk !== proposedData.jenisProduk ||
        previousData.name !== proposedData.name ||
        previousData.ukuran !== proposedData.ukuran ||
        previousData.itemType !== proposedData.itemType ||
        previousData.packagingCategory !== proposedData.packagingCategory ||
        previousData.unit !== proposedData.unit ||
        previousData.minStock !== proposedData.minStock ||
        previousData.unitCost !== proposedData.unitCost ||
        previousData.sellingPrice !== proposedData.sellingPrice ||
        previousData.contentPerPack !== proposedData.contentPerPack ||
        previousData.specs !== proposedData.specs;

      if (!hasChanged) {
        pushToast({
          title: 'Tidak Ada Perubahan',
          description: 'Tidak ada kolom Master Produk yang berubah untuk diajukan ke Owner.',
          variant: 'info',
        });
        return false;
      }

      const reqId = generateDocId('ime');
      try {
        await setDoc(doc(db, 'masterItemEditRequests', reqId), {
          id: reqId,
          ownerId: user.uid,
          itemId: existing.id,
          previousData,
          proposedData,
          reason: clampText(reason.trim() || 'Pembaruan data Master Produk', 240),
          status: 'pending',
          requestedByUid: user.uid,
          requestedByName: clampText(
            profile?.displayName || user.displayName || user.email || 'Pengguna ERP',
            120
          ),
          requestedByEmail: clampText(user.email || 'user@wjp.co.id', 200),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        pushToast({
          title: 'Pengajuan Edit Terkirim ke Owner',
          description: `Perubahan ${proposedData.name} (${proposedData.sku}) menunggu Approval Owner sebelum diterapkan.`,
          variant: 'info',
        });
        return true;
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `masterItemEditRequests/${reqId}`);
        return false;
      }
    },
    [user, profile, items, toItemSnapshot, pushToast]
  );

  const approveMasterItemEdit = useCallback(
    async (requestId: string, reviewNote = '') => {
      if (!user) return;
      if (!isOwner) {
        pushToast({
          title: 'Membutuhkan Approval Owner',
          description: 'Hanya Owner / Admin yang berwenang menyetujui perubahan Master Produk.',
          variant: 'warning',
        });
        return;
      }
      const req = masterItemEditRequests.find((r) => r.id === requestId);
      if (!req || req.status !== 'pending') return;

      const batch = writeBatch(db);
      const now = serverTimestamp();
      const proposed = toItemSnapshot(req.proposedData);

      batch.update(doc(db, 'masterItems', req.itemId), {
        ...proposed,
        updatedAt: now,
      });
      batch.update(doc(db, 'masterItemEditRequests', req.id), {
        status: 'approved',
        reviewedByUid: user.uid,
        reviewedByName: clampText(
          profile?.displayName || user.displayName || user.email || 'Owner',
          120
        ),
        reviewedByEmail: clampText(user.email || 'owner@wjp.co.id', 200),
        reviewNote: clampText(reviewNote.trim(), 240),
        reviewedAt: now,
        updatedAt: now,
      });

      try {
        await batch.commit();
        pushToast({
          title: 'Edit Master Produk Disetujui Owner',
          description: `${proposed.name} (${proposed.sku}) resmi diperbarui dan tersinkron ke seluruh modul.`,
          variant: 'success',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `masterItemEditRequests/${requestId}`);
      }
    },
    [user, profile, isOwner, masterItemEditRequests, toItemSnapshot, pushToast]
  );

  const rejectMasterItemEdit = useCallback(
    async (requestId: string, reviewNote = '') => {
      if (!user) return;
      if (!isOwner) {
        pushToast({
          title: 'Membutuhkan Akses Owner',
          description: 'Hanya Owner / Admin yang berwenang menolak pengajuan edit Master Produk.',
          variant: 'warning',
        });
        return;
      }
      const req = masterItemEditRequests.find((r) => r.id === requestId);
      if (!req || req.status !== 'pending') return;

      const now = serverTimestamp();
      try {
        await updateDoc(doc(db, 'masterItemEditRequests', req.id), {
          status: 'rejected',
          reviewedByUid: user.uid,
          reviewedByName: clampText(
            profile?.displayName || user.displayName || user.email || 'Owner',
            120
          ),
          reviewedByEmail: clampText(user.email || 'owner@wjp.co.id', 200),
          reviewNote: clampText(reviewNote.trim() || 'Ditolak oleh Owner', 240),
          reviewedAt: now,
          updatedAt: now,
        });
        pushToast({
          title: 'Pengajuan Edit Ditolak Owner',
          description: `Data ${req.previousData.name} (${req.previousData.sku}) tetap dipertahankan.`,
          variant: 'info',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `masterItemEditRequests/${requestId}`);
      }
    },
    [user, profile, isOwner, masterItemEditRequests, pushToast]
  );

  const cancelMasterItemEditRequest = useCallback(
    async (requestId: string) => {
      if (!user) return;
      try {
        await deleteDoc(doc(db, 'masterItemEditRequests', requestId));
        pushToast({
          title: 'Pengajuan Edit Dibatalkan',
          variant: 'info',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `masterItemEditRequests/${requestId}`);
      }
    },
    [user, pushToast]
  );

  const saveMasterItem = useCallback(
    async (
      payload: Omit<MasterItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string,
      editReason?: string
    ) => {
      if (!user) return;
      if (existingId) {
        await requestMasterItemEdit(existingId, payload, editReason);
        return;
      }

      const sku = sanitizeUpperCode(payload.sku, 50);
      const name = clampText(payload.name, 180);
      if (sku.length < 1 || name.length < 1) {
        pushToast({
          title: 'Validasi Gagal',
          description: 'Kode Barang dan Nama Barang wajib diisi.',
          variant: 'warning',
        });
        return;
      }

      const id = generateDocId('itm');
      const docRef = doc(db, 'masterItems', id);
      const cleanFields = toItemSnapshot(payload);

      try {
        await setDoc(docRef, {
          id,
          ownerId: user.uid,
          ...cleanFields,
          currentStock: clampNonNegativeNumber(payload.currentStock),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        pushToast({
          title: 'Produk Master Ditambahkan',
          description: `${name} (${sku}) siap dipilih di seluruh modul.`,
          variant: 'success',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `masterItems/${id}`);
      }
    },
    [user, requestMasterItemEdit, toItemSnapshot, pushToast]
  );

  const bulkImportMasterItems = useCallback(
    async (
      rows: Omit<MasterItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>[],
      onProgress?: (done: number, total: number) => void
    ): Promise<number> => {
      if (!user) {
        pushToast({
          title: 'Sesi Login Belum Siap',
          description: 'Silakan login ulang terlebih dahulu sebelum menyimpan ke database.',
          variant: 'error',
        });
        throw new Error('Pengguna belum terautentikasi.');
      }
      if (rows.length === 0) return 0;

      const validCategories = new Set(['Karton', 'Plastik', 'Label', 'Umum']);
      const validUnits = new Set(['Pcs', 'Roll', 'Kg', 'Lembar', 'Pack', 'Bal']);

      const existingBySku = new Map<string, MasterItem>();
      items.forEach((it) => existingBySku.set(it.sku.toUpperCase(), it));

      const deduped = new Map<string, Omit<MasterItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>();
      for (const row of rows) {
        const sku = sanitizeUpperCode(row.sku, 50);
        const name = clampText(row.name, 180);
        if (!sku || !name) continue;
        deduped.set(sku, {
          sku,
          name,
          kategori: clampText((row.kategori || 'UMUM').toUpperCase(), 80),
          jenisProduk: clampText((row.jenisProduk || '-').toUpperCase(), 100),
          ukuran: clampText((row.ukuran || '-').toUpperCase(), 80),
          itemType: row.itemType === 'raw_material' ? 'raw_material' : 'finished_good',
          packagingCategory: validCategories.has(row.packagingCategory)
            ? row.packagingCategory
            : 'Umum',
          unit: validUnits.has(row.unit) ? row.unit : 'Pcs',
          unitCost: clampNonNegativeNumber(row.unitCost),
          sellingPrice: clampNonNegativeNumber(row.sellingPrice),
          contentPerPack: Math.max(1, clampNonNegativeNumber(row.contentPerPack ?? 1)),
          currentStock: clampNonNegativeNumber(row.currentStock),
          minStock: clampNonNegativeNumber(row.minStock),
          specs: clampText(row.specs || '', 240),
        });
      }

      const entries = Array.from(deduped.values());
      const total = entries.length;
      if (total === 0) {
        throw new Error('Tidak ada baris valid dengan Kode Barang dan Nama Barang.');
      }

      const CHUNK_SIZE = 50;
      let done = 0;
      let savedCount = 0;
      let failedCount = 0;
      let firstChunkError: unknown = null;

      for (let i = 0; i < total; i += CHUNK_SIZE) {
        const chunk = entries.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        const now = serverTimestamp();

        for (let idx = 0; idx < chunk.length; idx++) {
          const entry = chunk[idx];
          const matched = existingBySku.get(entry.sku);
          if (matched) {
            batch.update(doc(db, 'masterItems', matched.id), {
              sku: entry.sku,
              kategori: entry.kategori,
              jenisProduk: entry.jenisProduk,
              name: entry.name,
              ukuran: entry.ukuran,
              itemType: entry.itemType,
              packagingCategory: entry.packagingCategory,
              unit: entry.unit,
              minStock: entry.minStock,
              unitCost: entry.unitCost,
              sellingPrice: entry.sellingPrice,
              contentPerPack: entry.contentPerPack,
              specs: entry.specs,
              updatedAt: now,
            });
          } else {
            const newId = generateDocId('itm', i + idx);
            batch.set(doc(db, 'masterItems', newId), {
              id: newId,
              ownerId: user.uid,
              ...entry,
              createdAt: now,
              updatedAt: now,
            });
          }
        }

        try {
          await batch.commit();
          savedCount += chunk.length;
        } catch (batchErr) {
          for (let idx = 0; idx < chunk.length; idx++) {
            const entry = chunk[idx];
            const matched = existingBySku.get(entry.sku);
            const rowNow = serverTimestamp();
            try {
              if (matched) {
                await updateDoc(doc(db, 'masterItems', matched.id), {
                  sku: entry.sku,
                  kategori: entry.kategori,
                  jenisProduk: entry.jenisProduk,
                  name: entry.name,
                  ukuran: entry.ukuran,
                  itemType: entry.itemType,
                  packagingCategory: entry.packagingCategory,
                  unit: entry.unit,
                  minStock: entry.minStock,
                  unitCost: entry.unitCost,
                  sellingPrice: entry.sellingPrice,
                  contentPerPack: entry.contentPerPack,
                  specs: entry.specs,
                  updatedAt: rowNow,
                });
              } else {
                const newId = generateDocId('itm', i + idx);
                await setDoc(doc(db, 'masterItems', newId), {
                  id: newId,
                  ownerId: user.uid,
                  ...entry,
                  createdAt: rowNow,
                  updatedAt: rowNow,
                });
              }
              savedCount += 1;
            } catch (rowErr) {
              failedCount += 1;
              if (!firstChunkError) firstChunkError = rowErr || batchErr;
              console.error(`Gagal simpan SKU ${entry.sku}:`, rowErr);
            }
          }
        }

        done += chunk.length;
        onProgress?.(done, total);
        if (i + CHUNK_SIZE < total) {
          await new Promise((r) => setTimeout(r, 30));
        }
      }

      if (savedCount === 0) {
        if (firstChunkError) {
          const msg = extractFriendlyFirestoreError(firstChunkError);
          pushToast({
            title: 'Gagal Menyimpan ke Database',
            description: msg,
            variant: 'error',
          });
          handleFirestoreError(firstChunkError, OperationType.WRITE, 'masterItems/bulkImport');
        }
        throw new Error('Tidak ada data produk yang berhasil disimpan ke Firestore.');
      }

      pushToast({
        title: `Upload Massal Master Produk Selesai`,
        description:
          failedCount > 0
            ? `${savedCount} dari ${total} barang tersimpan (${failedCount} gagal: ${extractFriendlyFirestoreError(firstChunkError)}).`
            : `${savedCount} dari ${total} barang berhasil disimpan ke Cloud.`,
        variant: failedCount > 0 ? 'warning' : 'success',
      });
      return savedCount;
    },
    [user, items, pushToast]
  );

  const deleteMasterItem = useCallback(
    async (itemId: string) => {
      if (!requireDeletePermission()) return;
      const usedInBom = boms.some(
        (b) => b.productId === itemId || b.materials.some((m) => m.materialId === itemId)
      );
      const usedInOrder = orders.some((o) => o.productId === itemId);
      const usedInPo = customerPos.some((po) => po.items.some((i) => i.itemId === itemId));
      if (usedInBom || usedInOrder || usedInPo) {
        pushToast({
          title: 'Tidak Dapat Menghapus Item Master',
          description: 'Item sedang terhubung dengan PO, Resep BOM, atau SPK Produksi.',
          variant: 'warning',
        });
        return;
      }
      try {
        await deleteDoc(doc(db, 'masterItems', itemId));
        pushToast({ title: 'Item Master dihapus', variant: 'info' });
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `masterItems/${itemId}`);
      }
    },
    [requireDeletePermission, boms, orders, customerPos, pushToast]
  );

  // --- Master Partner (Konsumen & Supplier) ---
  const saveMasterPartner = useCallback(
    async (
      payload: Omit<MasterPartner, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ) => {
      if (!user) return;
      const code = sanitizeUpperCode(payload.code, 50);
      const name = clampText(payload.name, 150);
      if (code.length < 1 || name.length < 1) {
        pushToast({
          title: 'Validasi Gagal',
          description: 'ID Pelanggan / Kode dan Nama PIC / Perusahaan wajib diisi.',
          variant: 'warning',
        });
        return;
      }

      const cleanOutlets = (payload.brandOutlets || [])
        .map((b) => ({
          brandName: clampText(b.brandName || '', 100),
          address: clampText(b.address || '', 240),
        }))
        .filter((b) => b.brandName || b.address)
        .slice(0, 30);

      const id = existingId || generateDocId('prt');
      const docRef = doc(db, 'masterPartners', id);
      const cleanFields = {
        code,
        databaseHp: clampText(payload.databaseHp || '', 40),
        name,
        partnerType: payload.partnerType,
        brandOutlets: cleanOutlets,
        phone: clampText(payload.phone || '', 50),
        secondPhone: clampText(payload.secondPhone || '', 50),
        city: clampText(
          payload.city || cleanOutlets.map((b) => b.address).filter(Boolean).join(' ; '),
          240
        ),
        paymentTerms: payload.paymentTerms,
      };
      try {
        if (existingId) {
          await updateDoc(docRef, { ...cleanFields, updatedAt: serverTimestamp() });
          pushToast({
            title: 'Master Mitra Diperbarui Otomatis',
            description: `${name} langsung diperbarui di PO, Purchasing, DO, dan Monitoring AR.`,
            variant: 'success',
          });
        } else {
          await setDoc(docRef, {
            id,
            ownerId: user.uid,
            ...cleanFields,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          pushToast({ title: 'Data Mitra Disimpan', description: name, variant: 'success' });
        }
      } catch (error) {
        handleFirestoreError(
          error,
          existingId ? OperationType.UPDATE : OperationType.CREATE,
          `masterPartners/${id}`
        );
      }
    },
    [user, pushToast]
  );

  const bulkImportMasterPartners = useCallback(
    async (
      rows: Omit<MasterPartner, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>[],
      onProgress?: (done: number, total: number) => void
    ): Promise<number> => {
      if (!user) {
        pushToast({
          title: 'Sesi Login Belum Siap',
          description: 'Silakan login ulang terlebih dahulu sebelum menyimpan ke database.',
          variant: 'error',
        });
        throw new Error('Pengguna belum terautentikasi.');
      }
      if (rows.length === 0) return 0;

      const validTerms = new Set(['Tunai', 'NET 14', 'NET 30', 'NET 45']);
      const total = rows.length;
      const CHUNK_SIZE = 50;
      let done = 0;
      let savedCount = 0;
      let failedCount = 0;
      let firstChunkError: unknown = null;

      for (let i = 0; i < total; i += CHUNK_SIZE) {
        const chunk = rows.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        const now = serverTimestamp();

        const prepared = chunk.map((row, idx) => {
          const code =
            sanitizeUpperCode(row.code, 50) ||
            `CUST-${String(partners.length + i + idx + 1).padStart(4, '0')}`;
          const name = clampText(row.name || code, 150) || code;
          const cleanOutlets = (row.brandOutlets || [])
            .map((b) => ({
              brandName: clampText(b.brandName || '', 100),
              address: clampText(b.address || '', 240),
            }))
            .filter((b) => b.brandName || b.address)
            .slice(0, 30);

          const newId = generateDocId('prt', i + idx);
          return {
            newId,
            docData: {
              id: newId,
              ownerId: user.uid,
              code,
              databaseHp: clampText(row.databaseHp || '', 40),
              name,
              partnerType: row.partnerType === 'supplier' ? 'supplier' : 'customer',
              brandOutlets: cleanOutlets,
              phone: clampText(row.phone || '', 50),
              secondPhone: clampText(row.secondPhone || '', 50),
              city: clampText(
                row.city || cleanOutlets.map((b) => b.address).filter(Boolean).join(' ; '),
                240
              ),
              paymentTerms: validTerms.has(row.paymentTerms) ? row.paymentTerms : 'Tunai',
            },
          };
        });

        for (const item of prepared) {
          batch.set(doc(db, 'masterPartners', item.newId), {
            ...item.docData,
            createdAt: now,
            updatedAt: now,
          });
        }

        try {
          await batch.commit();
          savedCount += prepared.length;
        } catch (batchErr) {
          for (const item of prepared) {
            const rowNow = serverTimestamp();
            try {
              await setDoc(doc(db, 'masterPartners', item.newId), {
                ...item.docData,
                createdAt: rowNow,
                updatedAt: rowNow,
              });
              savedCount += 1;
            } catch (rowErr) {
              failedCount += 1;
              if (!firstChunkError) firstChunkError = rowErr || batchErr;
              console.error(`Gagal simpan Konsumen ${item.docData.code}:`, rowErr);
            }
          }
        }

        done += chunk.length;
        onProgress?.(done, total);
        if (i + CHUNK_SIZE < total) {
          await new Promise((r) => setTimeout(r, 30));
        }
      }

      if (savedCount === 0) {
        if (firstChunkError) {
          const msg = extractFriendlyFirestoreError(firstChunkError);
          pushToast({
            title: 'Gagal Menyimpan Master Konsumen',
            description: msg,
            variant: 'error',
          });
          handleFirestoreError(firstChunkError, OperationType.WRITE, 'masterPartners/bulkImport');
        }
        throw new Error('Tidak ada data konsumen yang berhasil disimpan ke Firestore.');
      }

      pushToast({
        title: `Upload Massal Master Konsumen Selesai`,
        description:
          failedCount > 0
            ? `${savedCount} dari ${total} konsumen tersimpan (${failedCount} gagal: ${extractFriendlyFirestoreError(firstChunkError)}).`
            : `${savedCount} dari ${total} konsumen beserta pemisahan brand & alamat tersimpan.`,
        variant: failedCount > 0 ? 'warning' : 'success',
      });
      return savedCount;
    },
    [user, partners.length, pushToast]
  );

  const commitStagedProducts = useCallback(async () => {
    if (stagedProducts.length === 0 || savingStagedProducts) return;
    setSaveErrorProducts(null);
    setSavingStagedProducts(true);
    setSaveProgressProducts({ done: 0, total: stagedProducts.length });
    try {
      await bulkImportMasterItems(stagedProducts, (done, total) =>
        setSaveProgressProducts({ done, total })
      );
      setStagedProducts([]);
      setSaveProgressProducts(null);
    } catch (error) {
      const msg = extractFriendlyFirestoreError(error);
      setSaveErrorProducts(`Gagal menyimpan ke database: ${msg}`);
    } finally {
      setSavingStagedProducts(false);
    }
  }, [stagedProducts, savingStagedProducts, bulkImportMasterItems]);

  const commitStagedCustomers = useCallback(async () => {
    if (stagedCustomers.length === 0 || savingStagedCustomers) return;
    setSaveErrorCustomers(null);
    setSavingStagedCustomers(true);
    setSaveProgressCustomers({ done: 0, total: stagedCustomers.length });
    try {
      await bulkImportMasterPartners(
        stagedCustomers.map((c) => ({
          ...c,
          partnerType: 'customer' as const,
        })),
        (done, total) => setSaveProgressCustomers({ done, total })
      );
      setStagedCustomers([]);
      setSaveProgressCustomers(null);
    } catch (error) {
      const msg = extractFriendlyFirestoreError(error);
      setSaveErrorCustomers(`Gagal menyimpan ke database: ${msg}`);
    } finally {
      setSavingStagedCustomers(false);
    }
  }, [stagedCustomers, savingStagedCustomers, bulkImportMasterPartners]);

  const deleteMasterPartner = useCallback(
    async (partnerId: string) => {
      if (!requireDeletePermission()) return;
      const used =
        transactions.some((t) => t.partnerId === partnerId) ||
        customerPos.some((po) => po.customerId === partnerId) ||
        purchasingOrders.some((p) => p.supplierId === partnerId) ||
        deliveryOrders.some((d) => d.customerId === partnerId);
      if (used) {
        pushToast({
          title: 'Mitra Tidak Dapat Dihapus',
          description: 'Mitra masih tercatat pada PO, Purchasing, DO, atau Monitoring AR.',
          variant: 'warning',
        });
        return;
      }
      try {
        await deleteDoc(doc(db, 'masterPartners', partnerId));
        pushToast({ title: 'Data mitra dihapus', variant: 'info' });
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `masterPartners/${partnerId}`);
      }
    },
    [requireDeletePermission, transactions, customerPos, purchasingOrders, deliveryOrders, pushToast]
  );

  // --- Master Employee ---
  const saveMasterEmployee = useCallback(
    async (
      payload: Omit<MasterEmployee, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ) => {
      if (!user) return;
      const code = sanitizeUpperCode(payload.code, 40).replace(/_/g, '-');
      const name = clampText(payload.name, 120);
      const roleTitle = clampText(payload.roleTitle, 80);
      if (code.length < 2 || name.length < 2 || roleTitle.length < 2) {
        pushToast({
          title: 'Validasi Gagal',
          description: 'Kode NIK, nama, dan jabatan minimal 2 karakter.',
          variant: 'warning',
        });
        return;
      }
      const id = existingId || generateDocId('emp');
      const docRef = doc(db, 'masterEmployees', id);
      const cleanFields = {
        code,
        name,
        roleTitle,
        department: payload.department,
        phone: clampText(payload.phone || '', 40),
        status: payload.status,
      };
      try {
        if (existingId) {
          await updateDoc(docRef, { ...cleanFields, updatedAt: serverTimestamp() });
          pushToast({
            title: 'Master Karyawan Diperbarui Otomatis',
            description: `${name} (${roleTitle}) langsung tersinkron di Input PO.`,
            variant: 'success',
          });
        } else {
          await setDoc(docRef, {
            id,
            ownerId: user.uid,
            ...cleanFields,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          pushToast({ title: 'Karyawan Baru Disimpan', description: name, variant: 'success' });
        }
      } catch (error) {
        handleFirestoreError(
          error,
          existingId ? OperationType.UPDATE : OperationType.CREATE,
          `masterEmployees/${id}`
        );
      }
    },
    [user, pushToast]
  );

  const deleteMasterEmployee = useCallback(
    async (employeeId: string) => {
      if (!requireDeletePermission()) return;
      try {
        await deleteDoc(doc(db, 'masterEmployees', employeeId));
        pushToast({ title: 'Data karyawan dihapus', variant: 'info' });
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `masterEmployees/${employeeId}`);
      }
    },
    [requireDeletePermission, pushToast]
  );

  // --- Master Machine ---
  const saveMasterMachine = useCallback(
    async (
      payload: Omit<MasterMachine, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ) => {
      if (!user) return;
      const code = sanitizeUpperCode(payload.code, 40).replace(/_/g, '-');
      const name = clampText(payload.name, 120);
      if (code.length < 2 || name.length < 2) {
        pushToast({
          title: 'Validasi Gagal',
          description: 'Kode mesin dan nama minimal 2 karakter.',
          variant: 'warning',
        });
        return;
      }
      const id = existingId || generateDocId('mch');
      const docRef = doc(db, 'masterMachines', id);
      const cleanFields = {
        code,
        name,
        lineCategory: payload.lineCategory,
        capacityPerHour: clampNonNegativeNumber(payload.capacityPerHour),
        status: payload.status,
      };
      try {
        if (existingId) {
          await updateDoc(docRef, { ...cleanFields, updatedAt: serverTimestamp() });
          pushToast({
            title: 'Master Mesin Diperbarui Otomatis',
            description: `${name} tersinkron ke jadwal Produksi.`,
            variant: 'success',
          });
        } else {
          await setDoc(docRef, {
            id,
            ownerId: user.uid,
            ...cleanFields,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          pushToast({ title: 'Mesin Baru Ditambahkan', description: name, variant: 'success' });
        }
      } catch (error) {
        handleFirestoreError(
          error,
          existingId ? OperationType.UPDATE : OperationType.CREATE,
          `masterMachines/${id}`
        );
      }
    },
    [user, pushToast]
  );

  const updateMachineStatus = useCallback(
    async (machineId: string, status: MachineStatus) => {
      try {
        await updateDoc(doc(db, 'masterMachines', machineId), {
          status,
          updatedAt: serverTimestamp(),
        });
        pushToast({ title: 'Status mesin diperbarui real-time', variant: 'success' });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `masterMachines/${machineId}`);
      }
    },
    [pushToast]
  );

  const deleteMasterMachine = useCallback(
    async (machineId: string) => {
      if (!requireDeletePermission()) return;
      if (orders.some((o) => o.machineId === machineId)) {
        pushToast({
          title: 'Mesin Tidak Dapat Dihapus',
          description: 'Mesin sedang digunakan oleh SPK Produksi.',
          variant: 'warning',
        });
        return;
      }
      try {
        await deleteDoc(doc(db, 'masterMachines', machineId));
        pushToast({ title: 'Mesin dihapus', variant: 'info' });
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `masterMachines/${machineId}`);
      }
    },
    [requireDeletePermission, orders, pushToast]
  );

  // --- Master BOM ---
  const saveMasterBom = useCallback(
    async (
      payload: Omit<MasterBom, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ) => {
      if (!user) return;
      const validMaterials = payload.materials
        .filter((m) => m.materialId && m.qtyPerUnit > 0)
        .slice(0, 20);
      if (!payload.productId || validMaterials.length === 0) {
        pushToast({
          title: 'Validasi BOM Gagal',
          description: 'Pilih produk jadi dan minimal 1 bahan baku.',
          variant: 'warning',
        });
        return;
      }
      const id = existingId || generateDocId('bom');
      const docRef = doc(db, 'masterBoms', id);
      const cleanFields = {
        productId: payload.productId,
        materials: validMaterials.map((m) => ({
          materialId: m.materialId,
          qtyPerUnit: Number(m.qtyPerUnit),
        })),
        notes: clampText(payload.notes || '', 240),
      };
      try {
        if (existingId) {
          await updateDoc(docRef, { ...cleanFields, updatedAt: serverTimestamp() });
          pushToast({ title: 'Resep BOM Diperbarui', variant: 'success' });
        } else {
          await setDoc(docRef, {
            id,
            ownerId: user.uid,
            ...cleanFields,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          pushToast({ title: 'Resep BOM Tersimpan', variant: 'success' });
        }
      } catch (error) {
        handleFirestoreError(
          error,
          existingId ? OperationType.UPDATE : OperationType.CREATE,
          `masterBoms/${id}`
        );
      }
    },
    [user, pushToast]
  );

  const deleteMasterBom = useCallback(
    async (bomId: string) => {
      if (!requireDeletePermission()) return;
      try {
        await deleteDoc(doc(db, 'masterBoms', bomId));
        pushToast({ title: 'Resep BOM dihapus', variant: 'info' });
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `masterBoms/${bomId}`);
      }
    },
    [requireDeletePermission, pushToast]
  );

  // --- Input PO ---
  const saveCustomerPo = useCallback(
    async (
      payload: Omit<CustomerPo, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string,
      designDrafts?: Array<{
        id?: string;
        itemIndex?: number;
        itemId?: string;
        imageKind?: 'sample' | 'mockup_final';
        fileName: string;
        dataUrl: string;
      }>
    ) => {
      if (!user) return;
      const poNumber = payload.poNumber
        .trim()
        .toUpperCase()
        .replace(/\s+/g, '-')
        .replace(/[^A-Z0-9\-/]/g, '')
        .slice(0, 50);
      const validCategories = new Set<PoCategory>([
        'Cetak Datar',
        'Cetak Silinder',
        'Retail (Polos)',
        'Makloon Datar',
        'Makloon Silinder',
        'Offset & Printing',
        'Sample',
      ]);
      const validPrintSides = new Set<PrintSidesType>([
        '1 Sisi',
        '2 Sisi',
        '3 Sisi',
        '4 Sisi',
        'Full Color',
        'Custom',
      ]);
      const validItems = payload.items
        .filter((i) => (i.itemId || (i.customItemName && i.customItemName.trim())) && i.qty > 0)
        .slice(0, 20)
        .map((i) => ({
          itemId: i.itemId || '',
          qty: clampNonNegativeNumber(i.qty),
          price: clampNonNegativeNumber(i.price),
          ...(i.poCategory && validCategories.has(i.poCategory) ? { poCategory: i.poCategory } : {}),
          ...(i.printSides && validPrintSides.has(i.printSides) ? { printSides: i.printSides } : {}),
          ...(i.artikel && i.artikel.trim() ? { artikel: clampText(i.artikel, 150) } : {}),
          ...(i.customItemName && i.customItemName.trim()
            ? { customItemName: clampText(i.customItemName, 180) }
            : {}),
        }));
      const cleanBrandName = clampText(payload.brandName || '', 100);
      if (poNumber.length < 3 || (!payload.customerId && !cleanBrandName) || validItems.length === 0) {
        pushToast({
          title: 'Data Belum Lengkap',
          description: 'Isi Nomor Dokumen, Brand, dan minimal 1 item produk.',
          variant: 'warning',
        });
        return;
      }
      const totalAmount = validItems.reduce((sum, i) => sum + i.qty * i.price, 0);
      const dpAmount = clampNonNegativeNumber(payload.dpAmount ?? 0);
      const validPayStatuses = new Set<PoPaymentStatus>(['Belum Bayar', 'DP Masuk', 'Lunas']);
      const firstItemCategory = validItems.find((i) => i.poCategory)?.poCategory;
      const poCategory: PoCategory =
        firstItemCategory ||
        (validCategories.has(payload.poCategory) ? payload.poCategory : 'Cetak Datar');
      const inferredPay: PoPaymentStatus =
        dpAmount >= totalAmount && totalAmount > 0
          ? 'Lunas'
          : dpAmount > 0
          ? 'DP Masuk'
          : 'Belum Bayar';
      const paymentStatus: PoPaymentStatus = validPayStatuses.has(payload.paymentStatus)
        ? payload.paymentStatus
        : inferredPay;

      const id = existingId || generateDocId('po');
      const docRef = doc(db, 'customerPos', id);
      const aggregatedItemArtikel = validItems
        .map((i) => ('artikel' in i && typeof i.artikel === 'string' ? i.artikel : ''))
        .filter(Boolean)
        .join(', ');
      const orderType: PoOrderType =
        payload.orderType === 'makloon_masuk'
          ? 'makloon_masuk'
          : payload.orderType === 'offset_printing'
          ? 'offset_printing'
          : 'regular';
      const requiresPurchasing = orderType !== 'makloon_masuk';
      const existingPo = existingId ? posById[existingId] : undefined;
      const todayIso = new Date().toISOString().slice(0, 10);
      const actorName = clampText(
        profile?.displayName || user.displayName || user.email || 'Admin WinataERP',
        120
      );
      const cleanDesignInkColors = clampText(payload.designInkColors || '', 160);
      const cleanDesignPrintPosition = clampText(payload.designPrintPosition || '', 160);
      const cleanDesignPrintAreaSize = clampText(payload.designPrintAreaSize || '', 120);
      const cleanDesignNotes = clampText(payload.designNotes || '', 240);
      const designRepeatOrPlain = Boolean(payload.designRepeatOrPlain);
      const mockupStatus: MockupApprovalStatus =
        payload.mockupStatus === 'acc_final' ? 'acc_final' : 'draft_revision';
      const drafts = designDrafts ?? [];
      const explicitMockupDraft =
        drafts.find((d) => d.imageKind === 'mockup_final' && d.dataUrl) ||
        drafts.find((d) => Boolean(d.dataUrl));
      const existingImgs = existingId
        ? poDesignImages.filter((img) => img.poId === existingId)
        : [];
      const primaryMockup = explicitMockupDraft
        ? { fileName: explicitMockupDraft.fileName, dataUrl: explicitMockupDraft.dataUrl }
        : resolvePrimaryMockupImage(existingPo, existingImgs);
      const hasAnyMockupImage = Boolean(primaryMockup?.dataUrl);
      const isAccFinal = mockupStatus === 'acc_final';
      const evaluatedStatus = computePenawaranStatus({
        totalAmount,
        dpAmount,
        financeApproved: Boolean(payload.financeApproved),
        ownerApproved: Boolean(payload.ownerApproved),
        returnedToPenawaran: Boolean(payload.returnedToPenawaran),
        mockupStatus,
        designRepeatOrPlain,
        poCategory,
        status: payload.status,
      });
      const resolvedPoStatus: PoStatus =
        evaluatedStatus.eligibleForSalesOrder && payload.status === 'draft'
          ? 'confirmed'
          : payload.status;
      const resolvedFilmAfdukStatus: FilmAfdukStatus =
        payload.filmAfdukStatus ||
        existingPo?.filmAfdukStatus ||
        (existingPo?.praCetakFilmReady ? 'film_ready' : 'waiting_film');
      const finalMockupSnapshot =
        evaluatedStatus.eligibleForSalesOrder || isAccFinal
          ? primaryMockup
            ? {
                fileName: clampText(primaryMockup.fileName || 'mockup-final.jpg', 140),
                dataUrl: primaryMockup.dataUrl,
                capturedAt: existingPo?.finalMockupSnapshot?.capturedAt || todayIso,
              }
            : existingPo?.finalMockupSnapshot || null
          : existingPo?.finalMockupSnapshot || null;

      const cleanFields = {
        poNumber,
        orderType,
        requiresPurchasing,
        customerId: payload.customerId || '',
        picName: clampText(payload.picName || '', 120),
        brandName: cleanBrandName,
        artikel: clampText(
          payload.artikel?.trim() ? payload.artikel : aggregatedItemArtikel,
          150
        ),
        salesId: payload.salesId || '',
        poCategory,
        items: validItems,
        totalAmount,
        dpAmount,
        dpDate: clampText(payload.dpDate || '', 20),
        paymentStatus,
        poDate: clampText(payload.poDate, 20),
        dueDate: clampText(payload.dueDate, 20),
        designNotes: cleanDesignNotes,
        designInkColors: cleanDesignInkColors,
        designPrintPosition: cleanDesignPrintPosition,
        designPrintAreaSize: cleanDesignPrintAreaSize,
        designRepeatOrPlain,
        mockupStatus,
        mockupApprovedAt: isAccFinal
          ? payload.mockupApprovedAt || existingPo?.mockupApprovedAt || todayIso
          : '',
        mockupApprovedBy: isAccFinal
          ? payload.mockupApprovedBy || existingPo?.mockupApprovedBy || actorName
          : '',
        finalMockupSnapshot,
        convertedToSoAt: evaluatedStatus.eligibleForSalesOrder
          ? existingPo?.convertedToSoAt || todayIso
          : existingPo?.convertedToSoAt || '',
        filmAfdukStatus: resolvedFilmAfdukStatus,
        praCetakMockupUploaded: hasAnyMockupImage || designRepeatOrPlain,
        praCetakMockupUploadedAt:
          hasAnyMockupImage || designRepeatOrPlain
            ? existingPo?.praCetakMockupUploadedAt || todayIso
            : '',
        praCetakClientApproved: isAccFinal || designRepeatOrPlain,
        praCetakClientApprovedAt:
          isAccFinal || designRepeatOrPlain
            ? existingPo?.praCetakClientApprovedAt || todayIso
            : '',
        praCetakClientApprovedBy:
          isAccFinal || designRepeatOrPlain
            ? existingPo?.praCetakClientApprovedBy || actorName
            : '',
        praCetakFilmReady: resolvedFilmAfdukStatus === 'film_ready',
        status: resolvedPoStatus,
        financeApproved: Boolean(payload.financeApproved),
        ownerApproved: Boolean(payload.ownerApproved),
        returnedToPenawaran: Boolean(payload.returnedToPenawaran),
      };
      try {
        const existingImgById = new Map(existingImgs.map((img) => [img.id, img]));
        const unchangedKeptIds = new Set(
          drafts
            .filter((d) => {
              if (!d.id) return false;
              const prev = existingImgById.get(d.id);
              if (!prev) return false;
              return (
                (prev.itemIndex ?? null) === (typeof d.itemIndex === 'number' ? d.itemIndex : null) &&
                (prev.itemId || '') === (d.itemId || '') &&
                (prev.imageKind || 'sample') === (d.imageKind || 'sample')
              );
            })
            .map((d) => d.id as string)
        );
        const toDelete = designDrafts
          ? existingImgs.filter((img) => !unchangedKeptIds.has(img.id))
          : [];
        const toCreate = designDrafts
          ? drafts.filter((d) => (!d.id || !unchangedKeptIds.has(d.id)) && d.dataUrl)
          : [];

        const primaryBatch = writeBatch(db);
        const now = serverTimestamp();

        if (existingId) {
          primaryBatch.update(docRef, { ...cleanFields, updatedAt: now });
          // Sinkronkan spesifikasi desain & mockup final ke SPK terhubung jika ada
          const linkedSpks = orders.filter((o) => o.poId === existingId);
          linkedSpks.forEach((spk) => {
            primaryBatch.update(doc(db, 'productionOrders', spk.id), {
              designInkColors: cleanDesignInkColors,
              designPrintPosition: cleanDesignPrintPosition,
              designPrintAreaSize: cleanDesignPrintAreaSize,
              designNotes: cleanDesignNotes,
              designRepeatOrPlain,
              ...(finalMockupSnapshot?.dataUrl
                ? {
                    mockupImageDataUrl: finalMockupSnapshot.dataUrl,
                    mockupImageFileName: finalMockupSnapshot.fileName,
                  }
                : {}),
              updatedAt: now,
            });
          });
        } else {
          primaryBatch.set(docRef, {
            id,
            ownerId: user.uid,
            ...cleanFields,
            createdAt: now,
            updatedAt: now,
          });
        }

        toDelete.forEach((img) => {
          primaryBatch.delete(doc(db, 'poDesignImages', img.id));
        });

        const FIRST_CHUNK = 8;
        toCreate.slice(0, FIRST_CHUNK).forEach((draft, idx) => {
          const imgId = generateDocId('img', idx);
          primaryBatch.set(doc(db, 'poDesignImages', imgId), {
            id: imgId,
            ownerId: user.uid,
            poId: id,
            ...(typeof draft.itemIndex === 'number' && draft.itemIndex >= 0
              ? { itemIndex: draft.itemIndex }
              : {}),
            ...(draft.itemId ? { itemId: draft.itemId } : {}),
            ...(draft.imageKind ? { imageKind: draft.imageKind } : {}),
            fileName: clampText(draft.fileName || `design-${idx + 1}.jpg`, 140),
            dataUrl: draft.dataUrl,
            createdAt: now,
          });
        });

        await primaryBatch.commit();

        for (let i = FIRST_CHUNK; i < toCreate.length; i += FIRST_CHUNK) {
          const chunk = toCreate.slice(i, i + FIRST_CHUNK);
          const extraBatch = writeBatch(db);
          const extraNow = serverTimestamp();
          chunk.forEach((draft, idx) => {
            const imgId = generateDocId('img', i + idx);
            extraBatch.set(doc(db, 'poDesignImages', imgId), {
              id: imgId,
              ownerId: user.uid,
              poId: id,
              ...(typeof draft.itemIndex === 'number' && draft.itemIndex >= 0
                ? { itemIndex: draft.itemIndex }
                : {}),
              ...(draft.itemId ? { itemId: draft.itemId } : {}),
              ...(draft.imageKind ? { imageKind: draft.imageKind } : {}),
              fileName: clampText(draft.fileName || `design-${i + idx + 1}.jpg`, 140),
              dataUrl: draft.dataUrl,
              createdAt: extraNow,
            });
          });
          await extraBatch.commit();
        }

        pushToast({
          title: existingId ? 'Data Penawaran / Order Diperbarui' : 'Data Penawaran / Order Tersimpan',
          description:
            toCreate.length > 0
              ? `${poNumber} (${toCreate.length} gambar desain diunggah)`
              : poNumber,
          variant: 'success',
        });
      } catch (error) {
        handleFirestoreError(
          error,
          existingId ? OperationType.UPDATE : OperationType.CREATE,
          `customerPos/${id}`
        );
      }
    },
    [user, profile, posById, poDesignImages, orders, pushToast]
  );

  const updatePoStatus = useCallback(
    async (poId: string, status: PoStatus) => {
      try {
        await updateDoc(doc(db, 'customerPos', poId), {
          status,
          updatedAt: serverTimestamp(),
        });
        pushToast({ title: 'Status PO diperbarui', variant: 'info' });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `customerPos/${poId}`);
      }
    },
    [pushToast]
  );

  const updatePoQuickField = useCallback(
    async (
      poId: string,
      patch: Partial<
        Pick<
          CustomerPo,
          | 'salesId'
          | 'poCategory'
          | 'dpAmount'
          | 'dpDate'
          | 'paymentStatus'
          | 'status'
          | 'financeApproved'
          | 'ownerApproved'
          | 'returnedToPenawaran'
          | 'materialProcurementStatus'
          | 'customerMaterialReceived'
          | 'designInkColors'
          | 'designPrintPosition'
          | 'designPrintAreaSize'
          | 'designNotes'
          | 'designRepeatOrPlain'
          | 'mockupStatus'
          | 'mockupApprovedAt'
          | 'mockupApprovedBy'
          | 'finalMockupSnapshot'
          | 'convertedToSoAt'
          | 'filmAfdukStatus'
          | 'filmAfdukUpdatedAt'
          | 'filmAfdukUpdatedBy'
          | 'praCetakMockupUploaded'
          | 'praCetakClientApproved'
          | 'praCetakClientApprovedAt'
          | 'praCetakClientApprovedBy'
          | 'praCetakFilmReady'
          | 'praCetakFilmReadyAt'
        >
      >
    ) => {
      try {
        const existing = posById[poId];
        const todayIso = new Date().toISOString().slice(0, 10);
        const actorName = clampText(
          profile?.displayName || user?.displayName || user?.email || 'Admin WinataERP',
          120
        );
        const cleanPatch: Record<string, unknown> = { ...patch };
        if (typeof patch.dpAmount === 'number') {
          const safeDp = clampNonNegativeNumber(patch.dpAmount);
          cleanPatch.dpAmount = safeDp;
          if (!patch.paymentStatus) {
            const total = Number(existing?.totalAmount) || 0;
            cleanPatch.paymentStatus =
              total > 0 && safeDp >= total
                ? 'Lunas'
                : safeDp > 0
                ? 'DP Masuk'
                : 'Belum Bayar';
          }
        }
        if (typeof patch.dpDate === 'string') {
          cleanPatch.dpDate = clampText(patch.dpDate, 20);
        }
        if (typeof patch.designInkColors === 'string') {
          cleanPatch.designInkColors = clampText(patch.designInkColors, 160);
        }
        if (typeof patch.designPrintPosition === 'string') {
          cleanPatch.designPrintPosition = clampText(patch.designPrintPosition, 160);
        }
        if (typeof patch.designPrintAreaSize === 'string') {
          cleanPatch.designPrintAreaSize = clampText(patch.designPrintAreaSize, 120);
        }
        if (typeof patch.designNotes === 'string') {
          cleanPatch.designNotes = clampText(patch.designNotes, 240);
        }
        if (patch.mockupStatus === 'acc_final') {
          cleanPatch.mockupApprovedAt = patch.mockupApprovedAt || existing?.mockupApprovedAt || todayIso;
          cleanPatch.mockupApprovedBy = patch.mockupApprovedBy || existing?.mockupApprovedBy || actorName;
          cleanPatch.praCetakClientApproved = true;
          cleanPatch.praCetakClientApprovedAt = existing?.praCetakClientApprovedAt || todayIso;
          cleanPatch.praCetakClientApprovedBy = existing?.praCetakClientApprovedBy || actorName;
          cleanPatch.praCetakMockupUploaded = true;
          const imgs = designImagesByPoId[poId] || [];
          const primaryImg = resolvePrimaryMockupImage(existing, imgs);
          if (primaryImg && !patch.finalMockupSnapshot) {
            cleanPatch.finalMockupSnapshot = {
              fileName: clampText(primaryImg.fileName, 140),
              dataUrl: primaryImg.dataUrl,
              capturedAt: todayIso,
            };
          }
        } else if (patch.mockupStatus === 'draft_revision') {
          cleanPatch.mockupApprovedAt = '';
          cleanPatch.mockupApprovedBy = '';
          cleanPatch.praCetakClientApproved = Boolean(patch.designRepeatOrPlain ?? existing?.designRepeatOrPlain);
        }
        if (patch.designRepeatOrPlain === true) {
          cleanPatch.praCetakMockupUploaded = true;
          cleanPatch.praCetakClientApproved = true;
          cleanPatch.praCetakClientApprovedAt = existing?.praCetakClientApprovedAt || todayIso;
          cleanPatch.praCetakClientApprovedBy = existing?.praCetakClientApprovedBy || actorName;
        }
        if (existing) {
          const merged = { ...existing, ...cleanPatch } as CustomerPo;
          const nextEval = computePenawaranStatus(merged);
          if (nextEval.eligibleForSalesOrder) {
            if (!existing.filmAfdukStatus && !cleanPatch.filmAfdukStatus) {
              cleanPatch.filmAfdukStatus = existing.praCetakFilmReady ? 'film_ready' : 'waiting_film';
            }
            if (!existing.convertedToSoAt && !cleanPatch.convertedToSoAt) {
              cleanPatch.convertedToSoAt = todayIso;
            }
            if (!merged.finalMockupSnapshot) {
              const primaryImg = resolvePrimaryMockupImage(existing, designImagesByPoId[poId] || []);
              if (primaryImg) {
                cleanPatch.finalMockupSnapshot = {
                  fileName: clampText(primaryImg.fileName, 140),
                  dataUrl: primaryImg.dataUrl,
                  capturedAt: todayIso,
                };
              }
            }
            const recomputedMerged = { ...merged, ...cleanPatch } as CustomerPo;
            const autoStatus = computeAutoPoStatus(
              recomputedMerged,
              deliveryOrders,
              transactions,
              purchasingOrders,
              orders
            );
            cleanPatch.status = autoStatus.mappedPoStatus;
            if (autoStatus.isPaidInFull) {
              cleanPatch.paymentStatus = 'Lunas';
            }
          }
        }

        await updateDoc(doc(db, 'customerPos', poId), {
          ...cleanPatch,
          updatedAt: serverTimestamp(),
        });
        pushToast({
          title: 'Status Penawaran / Order Diperbarui',
          variant: 'success',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `customerPos/${poId}`);
      }
    },
    [posById, profile, user, designImagesByPoId, deliveryOrders, transactions, purchasingOrders, orders, pushToast]
  );

  const convertPenawaranToSalesOrder = useCallback(
    async (
      poId: string,
      overrides?: {
        dpAmount?: number;
        dpDate?: string;
        financeApproved?: boolean;
        ownerApproved?: boolean;
      }
    ): Promise<boolean> => {
      if (!user) return false;
      const po = posById[poId];
      if (!po) return false;

      const todayIso = new Date().toISOString().slice(0, 10);
      const actorName = clampText(
        profile?.displayName || user.displayName || user.email || 'Admin WinataERP',
        120
      );
      const nextDp =
        typeof overrides?.dpAmount === 'number'
          ? clampNonNegativeNumber(overrides.dpAmount)
          : Math.max(0, Number(po.dpAmount) || 0);
      const nextFinance =
        typeof overrides?.financeApproved === 'boolean'
          ? overrides.financeApproved
          : Boolean(po.financeApproved);
      const nextOwner =
        typeof overrides?.ownerApproved === 'boolean'
          ? overrides.ownerApproved
          : Boolean(po.ownerApproved);

      const statusEval = computePenawaranStatus({
        ...po,
        dpAmount: nextDp,
        financeApproved: nextFinance,
        ownerApproved: nextOwner,
        returnedToPenawaran: false,
      });

      // 1. Validasi aturan Pembayaran DP yang sudah ada
      if (!statusEval.dpEligibleForSalesOrder) {
        const dpReason =
          nextDp <= 0
            ? 'Nominal DP belum masuk (0%). Input DP minimal 50% / Lunas, atau lengkapi ACC Finance & Owner.'
            : statusEval.needsApproval && !statusEval.isFullyApproved
            ? `DP ${statusEval.dpPercent}% (< 50%) membutuhkan persetujuan Finance & Owner terlebih dahulu.`
            : 'Total nilai penawaran harus lebih dari Rp0.';
        pushToast({
          title: 'Konversi SO Ditolak — Pembayaran DP Belum Valid',
          description: dpReason,
          variant: 'warning',
        });
        return false;
      }

      // 2. Validasi Tahap 1 Pra-Cetak: Status Mockup harus "ACC Mockup Final" (kecuali Repeat Order / Produk Polos)
      const repeatOrPlain = isRepeatOrPlainOrder(po);
      const mockupOk = isMockupApprovedForConversion(po);
      if (!mockupOk) {
        pushToast({
          title: 'Konversi SO Ditolak — Mockup Belum ACC Final',
          description:
            'Ubah Status Mockup ke "ACC Mockup Final" atau centang "Repeat Order (Desain Lama) / Produk Polos" sebelum konversi ke Sales Order.',
          variant: 'warning',
        });
        return false;
      }

      const imgs = designImagesByPoId[po.id] || [];
      const primaryImg = resolvePrimaryMockupImage(po, imgs);
      const snapshot = primaryImg
        ? {
            fileName: clampText(primaryImg.fileName || 'mockup-final.jpg', 140),
            dataUrl: primaryImg.dataUrl,
            capturedAt: todayIso,
          }
        : po.finalMockupSnapshot || null;

      const total = Math.max(0, Number(po.totalAmount) || 0);
      const nextPayStatus: PoPaymentStatus =
        total > 0 && nextDp >= total ? 'Lunas' : nextDp > 0 ? 'DP Masuk' : 'Belum Bayar';
      const nextFilmStatus: FilmAfdukStatus = resolveFilmAfdukStatus(po);

      try {
        const now = serverTimestamp();
        const batch = writeBatch(db);
        batch.update(doc(db, 'customerPos', po.id), {
          dpAmount: nextDp,
          dpDate: nextDp > 0 ? clampText(overrides?.dpDate || po.dpDate || todayIso, 20) : '',
          paymentStatus: nextPayStatus,
          financeApproved: nextFinance,
          ownerApproved: nextOwner,
          returnedToPenawaran: false,
          status:
            nextFilmStatus === 'film_ready'
              ? 'in_production'
              : po.status === 'draft'
              ? 'confirmed'
              : po.status,
          convertedToSoAt: po.convertedToSoAt || todayIso,
          finalMockupSnapshot: snapshot,
          filmAfdukStatus: nextFilmStatus,
          filmAfdukUpdatedAt: po.filmAfdukUpdatedAt || todayIso,
          filmAfdukUpdatedBy: po.filmAfdukUpdatedBy || actorName,
          praCetakMockupUploaded: Boolean(snapshot?.dataUrl) || repeatOrPlain,
          praCetakClientApproved: true,
          praCetakClientApprovedAt: po.praCetakClientApprovedAt || po.mockupApprovedAt || todayIso,
          praCetakClientApprovedBy: po.praCetakClientApprovedBy || po.mockupApprovedBy || actorName,
          praCetakFilmReady: nextFilmStatus === 'film_ready',
          updatedAt: now,
        });

        // Salin otomatis Mockup Final & Spesifikasi Desain ke SPK yang sudah terhubung (jika ada)
        const linkedSpks = orders.filter((o) => o.poId === po.id);
        linkedSpks.forEach((spk) => {
          batch.update(doc(db, 'productionOrders', spk.id), {
            designInkColors: po.designInkColors || '',
            designPrintPosition: po.designPrintPosition || '',
            designPrintAreaSize: po.designPrintAreaSize || '',
            designNotes: po.designNotes || '',
            designRepeatOrPlain: repeatOrPlain,
            filmAfdukStatus: nextFilmStatus,
            ...(snapshot?.dataUrl
              ? {
                  mockupImageDataUrl: snapshot.dataUrl,
                  mockupImageFileName: snapshot.fileName,
                }
              : {}),
            updatedAt: now,
          });
        });

        await batch.commit();
        pushToast({
          title: 'Berhasil Konversi ke Sales Order',
          description: `${po.poNumber} aktif di Sales Order.`,
          variant: 'success',
        });
        return true;
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `customerPos/${po.id}/convertToSo`);
        return false;
      }
    },
    [user, profile, posById, designImagesByPoId, orders, pushToast]
  );

  const deleteCustomerPo = useCallback(
    async (poId: string) => {
      if (!requireDeletePermission()) return;
      try {
        const linkedImages = poDesignImages.filter((img) => img.poId === poId);
        const batch = writeBatch(db);
        batch.delete(doc(db, 'customerPos', poId));
        linkedImages.forEach((img) => {
          batch.delete(doc(db, 'poDesignImages', img.id));
        });
        await batch.commit();
        pushToast({ title: 'Data dihapus', variant: 'info' });
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `customerPos/${poId}`);
      }
    },
    [requireDeletePermission, poDesignImages, pushToast]
  );

  // --- Input Purchasing ---
  const createPurchasingOrder = useCallback(
    async (payload: Omit<PurchasingOrder, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => {
      if (!user) return;
      const purchNumber = sanitizeUpperCode(payload.purchNumber, 50).replace(/_/g, '-');
      const qty = Math.max(1, clampNonNegativeNumber(payload.qty));
      const unitCost = clampNonNegativeNumber(payload.unitCost);
      const totalAmount = qty * unitCost;
      const validTypes = new Set<PurchasingType>([
        'job_order',
        'makloon_jasa_subkon',
        'makloon_terima_jadi',
        'general_stock',
      ]);
      const purchaseType: PurchasingType =
        payload.purchaseType && validTypes.has(payload.purchaseType)
          ? payload.purchaseType
          : 'general_stock';
      const needsSoLink = isSoLinkedPurchasingType(purchaseType);
      const linkedPo = needsSoLink && payload.poId ? posById[payload.poId] : undefined;

      if (purchNumber.length < 3 || !payload.supplierId || !payload.itemId) {
        pushToast({
          title: 'Data Purchasing Belum Lengkap',
          description: 'Pilih nomor PO pembelian, supplier, dan item bahan.',
          variant: 'warning',
        });
        return;
      }
      if (needsSoLink && !linkedPo) {
        pushToast({
          title: 'Nomor SO / PO Konsumen Wajib Dipilih',
          description:
            'Pilih Nomor SO aktif agar biaya pembelian / tarif makloon langsung tercatat ke HPP SO tersebut.',
          variant: 'warning',
        });
        return;
      }

      const subconStage: SubconStage | undefined =
        purchaseType === 'makloon_jasa_subkon'
          ? payload.subconStage === 'sent_to_vendor'
            ? 'sent_to_vendor'
            : 'pending_dispatch'
          : undefined;

      const id = generateDocId('pur');
      const batch = writeBatch(db);
      const now = serverTimestamp();

      batch.set(doc(db, 'purchasingOrders', id), {
        id,
        ownerId: user.uid,
        purchNumber,
        purchaseType,
        poId: linkedPo ? linkedPo.id : '',
        poNumber: linkedPo ? linkedPo.poNumber : '',
        ...(payload.poItemIndex !== undefined ? { poItemIndex: payload.poItemIndex } : {}),
        ...(subconStage ? { subconStage } : {}),
        supplierId: payload.supplierId,
        itemId: payload.itemId,
        ...(payload.itemName ? { itemName: clampText(payload.itemName, 160) } : {}),
        qty,
        unitCost,
        totalAmount,
        orderDate: clampText(payload.orderDate, 20),
        status: 'ordered',
        notes: clampText(payload.notes || '', 240),
        createdAt: now,
        updatedAt: now,
      });

      if (linkedPo) {
        const nextHpp = clampNonNegativeNumber((linkedPo.hppAccumulated || 0) + totalAmount);
        batch.update(doc(db, 'customerPos', linkedPo.id), {
          hppAccumulated: nextHpp,
          materialProcurementStatus: 'pending',
          updatedAt: now,
        });
      }

      try {
        await batch.commit();
        const typeLabel =
          purchaseType === 'makloon_jasa_subkon'
            ? 'Tarif Makloon Jasa Subkon'
            : purchaseType === 'makloon_terima_jadi'
            ? 'Tarif Makloon Subkon Terima Jadi'
            : purchaseType === 'job_order'
            ? 'Belanja Bahan Baku'
            : 'Stok Umum / Produksi';
        pushToast({
          title: 'Purchasing Dicatat',
          description: linkedPo
            ? `${purchNumber} (${typeLabel}) terikat ke SO ${linkedPo.poNumber} (HPP +${totalAmount.toLocaleString('id-ID')})`
            : `${purchNumber} (${typeLabel})`,
          variant: 'success',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `purchasingOrders/${id}`);
      }
    },
    [user, posById, pushToast]
  );

  const createPurchasingOrdersBatch = useCallback(
    async (
      payloads: Array<Omit<PurchasingOrder, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>
    ) => {
      if (!user || payloads.length === 0) return;

      const validTypes = new Set<PurchasingType>([
        'job_order',
        'makloon_jasa_subkon',
        'makloon_terima_jadi',
        'general_stock',
      ]);

      const batch = writeBatch(db);
      const now = serverTimestamp();
      const hppAdditionsByPo: Record<string, number> = {};
      let createdCount = 0;

      for (const payload of payloads) {
        const purchNumber = sanitizeUpperCode(payload.purchNumber, 50).replace(/_/g, '-');
        const qty = Math.max(1, clampNonNegativeNumber(payload.qty));
        const unitCost = clampNonNegativeNumber(payload.unitCost);
        const totalAmount = qty * unitCost;
        const purchaseType: PurchasingType =
          payload.purchaseType && validTypes.has(payload.purchaseType)
            ? payload.purchaseType
            : 'job_order';
        const needsSoLink = isSoLinkedPurchasingType(purchaseType);
        const linkedPo = needsSoLink && payload.poId ? posById[payload.poId] : undefined;

        if (
          purchNumber.length < 3 ||
          !payload.supplierId ||
          (!payload.itemId && !payload.itemName)
        ) {
          pushToast({
            title: 'Data Item Purchasing Belum Lengkap',
            description: 'Pastikan supplier dan nama barang pada setiap item terpilih sudah diisi.',
            variant: 'warning',
          });
          return;
        }
        if (needsSoLink && !linkedPo) {
          pushToast({
            title: 'Nomor SO / PO Konsumen Wajib Dipilih',
            description: 'Pilih Nomor SO aktif terlebih dahulu.',
            variant: 'warning',
          });
          return;
        }

        const subconStage: SubconStage | undefined =
          purchaseType === 'makloon_jasa_subkon'
            ? payload.subconStage === 'sent_to_vendor'
              ? 'sent_to_vendor'
              : 'pending_dispatch'
            : undefined;

        const id = generateDocId('pur');
        batch.set(doc(db, 'purchasingOrders', id), {
          id,
          ownerId: user.uid,
          purchNumber,
          purchaseType,
          poId: linkedPo ? linkedPo.id : '',
          poNumber: linkedPo ? linkedPo.poNumber : '',
          ...(payload.poItemIndex !== undefined ? { poItemIndex: payload.poItemIndex } : {}),
          ...(subconStage ? { subconStage } : {}),
          supplierId: payload.supplierId,
          itemId: payload.itemId || '',
          ...(payload.itemName ? { itemName: clampText(payload.itemName, 160) } : {}),
          qty,
          unitCost,
          totalAmount,
          orderDate: clampText(payload.orderDate, 20),
          status: 'ordered',
          notes: clampText(payload.notes || '', 240),
          createdAt: now,
          updatedAt: now,
        });

        if (linkedPo) {
          hppAdditionsByPo[linkedPo.id] = (hppAdditionsByPo[linkedPo.id] || 0) + totalAmount;
        }
        createdCount += 1;
      }

      Object.entries(hppAdditionsByPo).forEach(([poId, addedHpp]) => {
        const linkedPo = posById[poId];
        if (!linkedPo) return;
        const nextHpp = clampNonNegativeNumber((linkedPo.hppAccumulated || 0) + addedHpp);
        batch.update(doc(db, 'customerPos', poId), {
          hppAccumulated: nextHpp,
          materialProcurementStatus: 'pending',
          updatedAt: now,
        });
      });

      try {
        await batch.commit();
        const totalBatchAmount = Object.values(hppAdditionsByPo).reduce((s, v) => s + v, 0);
        pushToast({
          title: `${createdCount} Item Purchasing Disimpan`,
          description:
            totalBatchAmount > 0
              ? `Belanja per item SO dicatat (Total HPP +${totalBatchAmount.toLocaleString('id-ID')}).`
              : `${createdCount} item belanja berhasil disimpan.`,
          variant: 'success',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, 'purchasingOrders/batch');
      }
    },
    [user, posById, pushToast]
  );

  const updatePurchasingSubconStage = useCallback(
    async (purchId: string, nextStage: SubconStage) => {
      if (!user) return;
      const pur = purchasingOrders.find((p) => p.id === purchId);
      if (!pur || pur.purchaseType !== 'makloon_jasa_subkon') return;

      const batch = writeBatch(db);
      const now = serverTimestamp();
      const willComplete = nextStage === 'received_from_vendor';

      batch.update(doc(db, 'purchasingOrders', pur.id), {
        subconStage: nextStage,
        ...(willComplete ? { status: 'received' } : {}),
        updatedAt: now,
      });

      const linkedPo = pur.poId ? posById[pur.poId] : undefined;
      if (willComplete && linkedPo) {
        const linkedOrders = purchasingOrders.filter(
          (p) => isSoLinkedPurchasingType(p.purchaseType) && p.poId === linkedPo.id
        );
        const linkedTotalHpp = linkedOrders.reduce((s, p) => s + (Number(p.totalAmount) || 0), 0);
        const allReceived = linkedOrders.every((p) =>
          p.id === pur.id ? true : p.status === 'received'
        );
        batch.update(doc(db, 'customerPos', linkedPo.id), {
          materialProcurementStatus: allReceived ? 'ready' : 'pending',
          hppAccumulated: Math.max(linkedPo.hppAccumulated || 0, linkedTotalHpp),
          updatedAt: now,
        });
      }

      try {
        await batch.commit();
        pushToast({
          title: willComplete
            ? 'Barang Jadi Diterima dari Vendor'
            : 'Titipan Makloon Dikirim ke Vendor',
          description: willComplete
            ? `${pur.purchNumber} selesai makloon dan barang telah diterima untuk SO ${linkedPo?.poNumber || ''}.`
            : `${pur.purchNumber} ditandai "Titipan Makloon · Bahan di Vendor".`,
          variant: 'success',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `purchasingOrders/${purchId}`);
      }
    },
    [user, purchasingOrders, posById, pushToast]
  );

  const updatePurchasingOrderPrice = useCallback(
    async (
      purchId: string,
      payload: { unitCost: number; qty?: number; notes?: string }
    ) => {
      if (!user) return;
      const pur = purchasingOrders.find((p) => p.id === purchId);
      if (!pur) return;

      const canEditQty = !(pur.status === 'received' && pur.purchaseType === 'general_stock');
      const nextQty =
        canEditQty && payload.qty !== undefined
          ? Math.max(1, clampNonNegativeNumber(payload.qty))
          : Math.max(1, clampNonNegativeNumber(pur.qty));
      const nextUnitCost = clampNonNegativeNumber(payload.unitCost);
      const nextTotalAmount = nextQty * nextUnitCost;
      const nextNotes =
        payload.notes !== undefined ? clampText(payload.notes, 240) : pur.notes || '';

      const batch = writeBatch(db);
      const now = serverTimestamp();

      batch.update(doc(db, 'purchasingOrders', pur.id), {
        qty: nextQty,
        unitCost: nextUnitCost,
        totalAmount: nextTotalAmount,
        notes: nextNotes,
        updatedAt: now,
      });

      const linkedPo =
        isSoLinkedPurchasingType(pur.purchaseType) && pur.poId ? posById[pur.poId] : undefined;
      if (linkedPo) {
        const linkedOrders = purchasingOrders.filter(
          (p) => isSoLinkedPurchasingType(p.purchaseType) && p.poId === linkedPo.id
        );
        const nextHpp = linkedOrders.reduce(
          (s, p) => s + (p.id === pur.id ? nextTotalAmount : Number(p.totalAmount) || 0),
          0
        );
        batch.update(doc(db, 'customerPos', linkedPo.id), {
          hppAccumulated: clampNonNegativeNumber(nextHpp),
          updatedAt: now,
        });
      }

      try {
        await batch.commit();
        pushToast({
          title: 'Harga Beli Final Disimpan',
          description: `${pur.purchNumber}: harga satuan menjadi Rp ${nextUnitCost.toLocaleString('id-ID')} (Total Rp ${nextTotalAmount.toLocaleString('id-ID')}).`,
          variant: 'success',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `purchasingOrders/${purchId}/price`);
      }
    },
    [user, purchasingOrders, posById, pushToast]
  );

  const receivePurchasingOrder = useCallback(
    async (purchId: string) => {
      if (!user) return;
      const pur = purchasingOrders.find((p) => p.id === purchId);
      if (!pur || pur.status === 'received') return;
      const item = pur.itemId ? itemsById[pur.itemId] : undefined;
      const isSoLinked = isSoLinkedPurchasingType(pur.purchaseType) && Boolean(pur.poId);
      if (!isSoLinked && !item) return;

      const batch = writeBatch(db);
      const now = serverTimestamp();

      batch.update(doc(db, 'purchasingOrders', pur.id), {
        status: 'received',
        ...(pur.purchaseType === 'makloon_jasa_subkon'
          ? { subconStage: 'received_from_vendor' }
          : {}),
        updatedAt: now,
      });

      const linkedPo = isSoLinked && pur.poId ? posById[pur.poId] : undefined;

      if (isSoLinked && linkedPo) {
        const linkedOrders = purchasingOrders.filter(
          (p) => isSoLinkedPurchasingType(p.purchaseType) && p.poId === linkedPo.id
        );
        const linkedTotalHpp = linkedOrders.reduce((s, p) => s + (Number(p.totalAmount) || 0), 0);
        const allReceived = linkedOrders.every((p) =>
          p.id === pur.id ? true : p.status === 'received'
        );
        batch.update(doc(db, 'customerPos', linkedPo.id), {
          materialProcurementStatus: allReceived ? 'ready' : 'pending',
          hppAccumulated: Math.max(linkedPo.hppAccumulated || 0, linkedTotalHpp),
          updatedAt: now,
        });
      } else if (item) {
        const nextStock = Number((item.currentStock + pur.qty).toFixed(2));
        const movId = generateDocId('mov_pur');
        batch.update(doc(db, 'masterItems', item.id), {
          currentStock: nextStock,
          updatedAt: now,
        });
        batch.set(doc(db, 'inventoryMovements', movId), {
          id: movId,
          ownerId: user.uid,
          itemId: item.id,
          movementType: 'in',
          quantity: pur.qty,
          referenceNo: pur.purchNumber,
          notes: `Penerimaan stok umum dari ${partnersById[pur.supplierId]?.name || 'Supplier'}`,
          createdAt: now,
        });
      }

      const displayItemName = item?.name || pur.itemName || pur.itemId;
      try {
        await batch.commit();
        pushToast({
          title:
            pur.purchaseType === 'makloon_jasa_subkon'
              ? 'Barang Jadi Diterima dari Vendor'
              : pur.purchaseType === 'makloon_terima_jadi'
              ? 'Barang Makloon Terima Jadi Diterima'
              : isSoLinked && linkedPo
              ? 'Bahan Baku Item SO Diterima'
              : 'Barang Diterima ke Gudang',
          description:
            isSoLinked && linkedPo
              ? `${displayItemName} (${linkedPo.poNumber}) ditandai tiba.`
              : `+${pur.qty} ${item?.unit || 'unit'} ${displayItemName} otomatis ditambahkan ke saldo stok umum Inventory.`,
          variant: 'success',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `purchasingOrders/${purchId}/receive`);
      }
    },
    [user, purchasingOrders, itemsById, partnersById, posById, pushToast]
  );

  const deletePurchasingOrder = useCallback(
    async (purchId: string) => {
      if (!requireDeletePermission()) return;
      const target = purchasingOrders.find((p) => p.id === purchId);
      try {
        const batch = writeBatch(db);
        batch.delete(doc(db, 'purchasingOrders', purchId));

        if (isSoLinkedPurchasingType(target?.purchaseType) && target?.poId && posById[target.poId]) {
          const remainingForPo = purchasingOrders.filter(
            (p) =>
              p.id !== purchId &&
              isSoLinkedPurchasingType(p.purchaseType) &&
              p.poId === target.poId
          );
          const nextHpp = remainingForPo.reduce((s, p) => s + (Number(p.totalAmount) || 0), 0);
          const allReceived =
            remainingForPo.length > 0 && remainingForPo.every((p) => p.status === 'received');
          batch.update(doc(db, 'customerPos', target.poId), {
            hppAccumulated: clampNonNegativeNumber(nextHpp),
            materialProcurementStatus: allReceived ? 'ready' : 'pending',
            updatedAt: serverTimestamp(),
          });
        }

        await batch.commit();
        pushToast({ title: 'Data purchasing dihapus', variant: 'info' });
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `purchasingOrders/${purchId}`);
      }
    },
    [requireDeletePermission, purchasingOrders, posById, pushToast]
  );

  // --- Delivery Order ---
  const createDeliveryOrder = useCallback(
    async (payload: Omit<DeliveryOrder, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => {
      if (!user) return;
      const doNumber = sanitizeUpperCode(payload.doNumber, 50).replace(/_/g, '-');
      const qty = Math.max(1, clampNonNegativeNumber(payload.qty));
      if (doNumber.length < 3 || !payload.customerId || !payload.itemId) {
        pushToast({
          title: 'Data Delivery Order Belum Lengkap',
          description: 'Isi No. DO, Konsumen, dan Produk yang dikirim.',
          variant: 'warning',
        });
        return;
      }
      const id = generateDocId('do');
      const keepRemainingInClientStorage = Boolean(payload.keepRemainingInClientStorage);
      const titipGudangQty = keepRemainingInClientStorage
        ? clampNonNegativeNumber(payload.titipGudangQty ?? 0)
        : 0;
      try {
        await setDoc(doc(db, 'deliveryOrders', id), {
          id,
          ownerId: user.uid,
          doNumber,
          poId: payload.poId || '',
          ...(typeof payload.poItemIndex === 'number' && payload.poItemIndex >= 0
            ? { poItemIndex: payload.poItemIndex }
            : {}),
          customerId: payload.customerId,
          itemId: payload.itemId,
          qty,
          keepRemainingInClientStorage,
          titipGudangQty,
          shipDate: clampText(payload.shipDate, 20),
          driverName: clampText(payload.driverName || '', 80),
          vehicleNo: clampText(payload.vehicleNo || '', 30),
          status: 'ready',
          notes: clampText(payload.notes || '', 240),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        pushToast({
          title: 'Delivery Order Dibuat',
          description:
            keepRemainingInClientStorage && titipGudangQty > 0
              ? `${doNumber} · Sisa ${titipGudangQty} masuk alokasi Gudang Titipan Klien.`
              : doNumber,
          variant: 'success',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `deliveryOrders/${id}`);
      }
    },
    [user, pushToast]
  );

  const updateDeliveryStatus = useCallback(
    async (doId: string, status: DeliveryStatus) => {
      if (!user) return;
      const doItem = deliveryOrders.find((d) => d.id === doId);
      if (!doItem || doItem.status === 'delivered') return;

      if (doItem.status === 'ready' && status === 'shipped') {
        const item = itemsById[doItem.itemId];
        if (!item) return;
        const batch = writeBatch(db);
        const now = serverTimestamp();
        const nextStock = Math.max(0, Number((item.currentStock - doItem.qty).toFixed(2)));
        const movId = generateDocId('mov_do');
        const titipNote =
          doItem.keepRemainingInClientStorage && (doItem.titipGudangQty || 0) > 0
            ? ` (Pengiriman parsial · sisa ${doItem.titipGudangQty} ${item.unit} Titip Gudang Klien)`
            : '';

        batch.update(doc(db, 'deliveryOrders', doId), { status, updatedAt: now });
        batch.update(doc(db, 'masterItems', item.id), {
          currentStock: nextStock,
          updatedAt: now,
        });
        batch.set(doc(db, 'inventoryMovements', movId), {
          id: movId,
          ownerId: user.uid,
          itemId: item.id,
          movementType: 'out',
          quantity: doItem.qty,
          referenceNo: doItem.doNumber,
          notes: clampText(
            `Pengiriman DO ke ${partnersById[doItem.customerId]?.name || 'Konsumen'}${titipNote}`,
            240
          ),
          createdAt: now,
        });

        let shipStatusNote = '';
        if (doItem.poId && posById[doItem.poId]) {
          const linkedPo = posById[doItem.poId];
          const simulatedDos = deliveryOrders.map((d) =>
            d.id === doId ? { ...d, status: 'shipped' as DeliveryStatus } : d
          );
          const autoStatus = computeAutoPoStatus(
            linkedPo,
            simulatedDos,
            transactions,
            purchasingOrders,
            orders
          );
          batch.update(doc(db, 'customerPos', linkedPo.id), {
            status: autoStatus.mappedPoStatus,
            updatedAt: now,
          });
          if (autoStatus.mappedPoStatus === 'completed') {
            shipStatusNote = ` DP 100% — Status SO ${linkedPo.poNumber} otomatis Completed!`;
          } else if (autoStatus.mappedPoStatus === 'shipped') {
            shipStatusNote = ` Status SO ${linkedPo.poNumber} otomatis Shipped.`;
          }
        }

        try {
          await batch.commit();
          pushToast({
            title: `DO ${doItem.doNumber} Dalam Pengiriman`,
            description: `Stok ${item.name} otomatis berkurang ${doItem.qty} ${item.unit}.${shipStatusNote}`,
            variant: 'success',
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, `deliveryOrders/${doId}/ship`);
        }
        return;
      }

      if (status === 'delivered') {
        const batch = writeBatch(db);
        const now = serverTimestamp();
        const deliveredAtIso = new Date().toISOString();

        batch.update(doc(db, 'deliveryOrders', doId), {
          status: 'delivered',
          deliveredAt: deliveredAtIso,
          updatedAt: now,
        });

        let autoClosedPoNumber = '';
        if (doItem.poId && posById[doItem.poId]) {
          const linkedPo = posById[doItem.poId];
          const simulatedDos = deliveryOrders.map((d) =>
            d.id === doId ? { ...d, status: 'delivered' as DeliveryStatus, deliveredAt: deliveredAtIso } : d
          );
          const autoStatus = computeAutoPoStatus(
            linkedPo,
            simulatedDos,
            transactions,
            purchasingOrders,
            orders
          );
          batch.update(doc(db, 'customerPos', linkedPo.id), {
            status: autoStatus.mappedPoStatus,
            updatedAt: now,
          });
          if (autoStatus.mappedPoStatus === 'completed') {
            autoClosedPoNumber = linkedPo.poNumber;
          }
        }

        try {
          await batch.commit();
          pushToast({
            title: `DO ${doItem.doNumber} Terkirim`,
            description: autoClosedPoNumber
              ? `Pembayaran lunas & terkirim — Status SO ${autoClosedPoNumber} otomatis Completed.`
              : 'Status pengiriman diperbarui & SO berstatus Shipped (menunggu pelunasan).',
            variant: 'success',
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, `deliveryOrders/${doId}/deliver`);
        }
        return;
      }

      try {
        await updateDoc(doc(db, 'deliveryOrders', doId), {
          status,
          updatedAt: serverTimestamp(),
        });
        pushToast({ title: 'Status Delivery Order diperbarui', variant: 'success' });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `deliveryOrders/${doId}`);
      }
    },
    [user, deliveryOrders, itemsById, partnersById, posById, transactions, purchasingOrders, orders, pushToast]
  );

  const confirmDeliveryWithProof = useCallback(
    async (
      doId: string,
      payload: {
        recipientName: string;
        trackingNumber?: string;
        proofImageDataUrl?: string;
        proofImageFileName?: string;
      }
    ) => {
      if (!user) return;
      const doItem = deliveryOrders.find((d) => d.id === doId);
      if (!doItem || doItem.status === 'delivered') return;

      const cleanRecipient = clampText(payload.recipientName, 120);
      if (!cleanRecipient) {
        pushToast({
          title: 'Nama Penerima Wajib Diisi',
          description: 'Masukkan nama lengkap penerima barang sebelum konfirmasi terkirim.',
          variant: 'warning',
        });
        return;
      }

      const rawProof = (payload.proofImageDataUrl || '').trim();
      const safeProofDataUrl =
        rawProof.startsWith('data:image/') && rawProof.length <= 440000 ? rawProof : '';

      const batch = writeBatch(db);
      const now = serverTimestamp();
      const deliveredAtIso = new Date().toISOString();

      batch.update(doc(db, 'deliveryOrders', doId), {
        status: 'delivered',
        recipientName: cleanRecipient,
        trackingNumber: clampText(payload.trackingNumber || '', 80),
        proofImageDataUrl: safeProofDataUrl,
        proofImageFileName: safeProofDataUrl ? clampText(payload.proofImageFileName || '', 140) : '',
        deliveredAt: deliveredAtIso,
        updatedAt: now,
      });

      let autoClosedPoNumber = '';
      if (doItem.poId && posById[doItem.poId]) {
        const linkedPo = posById[doItem.poId];
        const simulatedDos = deliveryOrders.map((d) =>
          d.id === doId
            ? {
                ...d,
                status: 'delivered' as DeliveryStatus,
                recipientName: cleanRecipient,
                deliveredAt: deliveredAtIso,
              }
            : d
        );
        const autoStatus = computeAutoPoStatus(
          linkedPo,
          simulatedDos,
          transactions,
          purchasingOrders,
          orders
        );
        batch.update(doc(db, 'customerPos', linkedPo.id), {
          status: autoStatus.mappedPoStatus,
          updatedAt: now,
        });
        if (autoStatus.mappedPoStatus === 'completed') {
          autoClosedPoNumber = linkedPo.poNumber;
        }
      }

      try {
        await batch.commit();
        pushToast({
          title: `DO ${doItem.doNumber} Terkirim`,
          description: autoClosedPoNumber
            ? `Diterima oleh ${cleanRecipient}. Status SO ${autoClosedPoNumber} otomatis Completed.`
            : `Diterima oleh ${cleanRecipient}. Status SO Shipped — menunggu pelunasan sisa tagihan.`,
          variant: 'success',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `deliveryOrders/${doId}/confirmProof`);
      }
    },
    [user, deliveryOrders, posById, transactions, purchasingOrders, orders, pushToast]
  );

  const deleteDeliveryOrder = useCallback(
    async (doId: string) => {
      if (!requireDeletePermission()) return;
      try {
        await deleteDoc(doc(db, 'deliveryOrders', doId));
        pushToast({ title: 'Delivery Order dihapus', variant: 'info' });
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `deliveryOrders/${doId}`);
      }
    },
    [requireDeletePermission, pushToast]
  );

  // --- Inventory Movement ---
  const recordStockMovement = useCallback(
    async (payload: {
      itemId: string;
      movementType: MovementType;
      quantity: number;
      referenceNo: string;
      notes: string;
    }) => {
      if (!user) return;
      const item = itemsById[payload.itemId];
      if (!item) return;

      const qty = clampNonNegativeNumber(payload.quantity);
      const refNo = clampText(payload.referenceNo, 60) || `ADJ-${Date.now().toString().slice(-6)}`;
      let nextStock = item.currentStock;
      if (payload.movementType === 'in') nextStock = item.currentStock + qty;
      if (payload.movementType === 'out') nextStock = Math.max(0, item.currentStock - qty);
      if (payload.movementType === 'adjustment') nextStock = qty;

      const batch = writeBatch(db);
      const movId = generateDocId('mov');
      batch.set(doc(db, 'inventoryMovements', movId), {
        id: movId,
        ownerId: user.uid,
        itemId: item.id,
        movementType: payload.movementType,
        quantity: qty,
        referenceNo: refNo,
        notes: clampText(payload.notes || '', 240),
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'masterItems', item.id), {
        currentStock: Number(nextStock.toFixed(2)),
        updatedAt: serverTimestamp(),
      });

      try {
        await batch.commit();
        pushToast({
          title: 'Mutasi Stok Dicatat',
          description: `Stok ${item.name} kini ${nextStock} ${item.unit}.`,
          variant: 'success',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, 'inventoryMovements/batch');
      }
    },
    [user, itemsById, pushToast]
  );

  const receiveCustomerMakloonMaterial = useCallback(
    async (
      poId: string,
      payload: {
        itemId?: string;
        itemName: string;
        qty: number;
        receivedDate: string;
        notes: string;
      }
    ) => {
      if (!user) return;
      const po = posById[poId];
      if (!po || po.orderType !== 'makloon_masuk') return;

      const qty = Math.max(1, clampNonNegativeNumber(payload.qty));
      const itemName = clampText(payload.itemName.trim() || 'Bahan Titipan Konsumen', 180);
      const receivedDate = clampText(payload.receivedDate || '', 30);
      const notes = clampText(payload.notes || '', 240);

      const batch = writeBatch(db);
      const now = serverTimestamp();

      batch.update(doc(db, 'customerPos', po.id), {
        customerMaterialReceived: true,
        customerMaterialQty: qty,
        customerMaterialItemName: itemName,
        customerMaterialReceivedAt: receivedDate,
        customerMaterialNotes: notes,
        materialProcurementStatus: 'ready',
        updatedAt: now,
      });

      const resolvedItemId =
        payload.itemId && itemsById[payload.itemId]
          ? payload.itemId
          : po.items.find((row) => row.itemId && itemsById[row.itemId])?.itemId;

      if (resolvedItemId) {
        const movId = generateDocId('mov_mak');
        batch.set(doc(db, 'inventoryMovements', movId), {
          id: movId,
          ownerId: user.uid,
          itemId: resolvedItemId,
          movementType: 'in',
          quantity: qty,
          referenceNo: po.poNumber,
          notes: clampText(
            `Titipan Bahan Konsumen Makloon (HPP Rp0): ${itemName}${notes ? ` — ${notes}` : ''}`,
            240
          ),
          isConsignment: true,
          createdAt: now,
        });
      }

      try {
        await batch.commit();
        pushToast({
          title: 'Bahan Konsumen Diterima ke Gudang (HPP Rp0)',
          description: `${po.poNumber} · ${qty.toLocaleString('id-ID')} Pcs (${itemName}) siap lanjut ke proses Mockup & SPK.`,
          variant: 'success',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `customerPos/${poId}/makloonReceipt`);
      }
    },
    [user, posById, itemsById, pushToast]
  );

  // --- Pra-Cetak (ACC Mockup) ---
  const uploadPraCetakMockupImage = useCallback(
    async (
      poId: string,
      payload: {
        itemIndex: number;
        itemId?: string;
        fileName: string;
        dataUrl: string;
      }
    ) => {
      if (!user) return;
      const po = posById[poId];
      if (!po) return;
      const imgId = generateDocId('mkp');
      const todayIso = new Date().toISOString().slice(0, 10);
      const batch = writeBatch(db);
      const now = serverTimestamp();

      batch.set(doc(db, 'poDesignImages', imgId), {
        id: imgId,
        ownerId: user.uid,
        poId: po.id,
        itemIndex: Math.max(0, Math.floor(payload.itemIndex)),
        ...(payload.itemId ? { itemId: payload.itemId } : {}),
        imageKind: 'mockup_final',
        fileName: clampText(payload.fileName || 'mockup-final.jpg', 140),
        dataUrl: payload.dataUrl,
        createdAt: now,
      });

      batch.update(doc(db, 'customerPos', po.id), {
        praCetakMockupUploaded: true,
        praCetakMockupUploadedAt: po.praCetakMockupUploadedAt || todayIso,
        updatedAt: now,
      });

      try {
        await batch.commit();
        pushToast({
          title: 'Mockup Final Diunggah',
          description: `${po.poNumber} · Tahap Upload Mockup (Designer) tersimpan.`,
          variant: 'success',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `poDesignImages/${imgId}`);
      }
    },
    [user, posById, pushToast]
  );

  const deletePraCetakMockupImage = useCallback(
    async (imageId: string) => {
      if (!user) return;
      const target = poDesignImages.find((img) => img.id === imageId);
      if (!target) return;
      const remainingMockups = poDesignImages.filter(
        (img) => img.poId === target.poId && img.id !== imageId && img.imageKind === 'mockup_final'
      );
      const batch = writeBatch(db);
      batch.delete(doc(db, 'poDesignImages', imageId));
      if (remainingMockups.length === 0 && posById[target.poId]) {
        batch.update(doc(db, 'customerPos', target.poId), {
          praCetakMockupUploaded: false,
          praCetakMockupUploadedAt: '',
          praCetakClientApproved: false,
          praCetakClientApprovedAt: '',
          praCetakClientApprovedBy: '',
          praCetakFilmReady: false,
          praCetakFilmReadyAt: '',
          updatedAt: serverTimestamp(),
        });
      }
      try {
        await batch.commit();
        pushToast({
          title: 'Mockup Dihapus',
          variant: 'info',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `poDesignImages/${imageId}`);
      }
    },
    [user, poDesignImages, posById, pushToast]
  );

  const updatePraCetakStage = useCallback(
    async (
      poId: string,
      stage: 'mockup_uploaded' | 'client_approved' | 'film_ready' | 'reset_revision',
      notes?: string
    ) => {
      if (!user) return;
      const po = posById[poId];
      if (!po) return;
      const todayIso = new Date().toISOString().slice(0, 10);
      const actorName = clampText(
        profile?.displayName || user.displayName || user.email || 'CS / Tim Pra-Cetak',
        120
      );
      const cleanNotes = notes !== undefined ? clampText(notes, 240) : undefined;

      const isSuper = isSuperAdminUser(profile, user.email);
      if (stage === 'film_ready' && !po.praCetakClientApproved && !isSuper) {
        pushToast({
          title: 'Tahap 2 Belum Selesai',
          description: 'Mockup harus mendapat ACC Klien oleh CS sebelum Film/Screen dinyatakan siap.',
          variant: 'warning',
        });
        return;
      }

      const patch: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };
      if (cleanNotes !== undefined) {
        patch.praCetakNotes = cleanNotes;
      }

      if (stage === 'mockup_uploaded') {
        patch.praCetakMockupUploaded = true;
        patch.praCetakMockupUploadedAt = po.praCetakMockupUploadedAt || todayIso;
      } else if (stage === 'client_approved') {
        patch.praCetakMockupUploaded = true;
        patch.praCetakMockupUploadedAt = po.praCetakMockupUploadedAt || todayIso;
        patch.praCetakClientApproved = true;
        patch.praCetakClientApprovedAt = todayIso;
        patch.praCetakClientApprovedBy = actorName;
        patch.mockupStatus = 'acc_final';
        patch.mockupApprovedAt = todayIso;
        patch.mockupApprovedBy = actorName;
        const primaryImg = resolvePrimaryMockupImage(po, designImagesByPoId[po.id] || []);
        if (primaryImg) {
          patch.finalMockupSnapshot = {
            fileName: clampText(primaryImg.fileName, 140),
            dataUrl: primaryImg.dataUrl,
            capturedAt: todayIso,
          };
        }
      } else if (stage === 'film_ready') {
        patch.praCetakMockupUploaded = true;
        patch.praCetakMockupUploadedAt = po.praCetakMockupUploadedAt || todayIso;
        patch.praCetakClientApproved = true;
        patch.praCetakClientApprovedAt = po.praCetakClientApprovedAt || todayIso;
        patch.praCetakClientApprovedBy = po.praCetakClientApprovedBy || actorName;
        patch.mockupStatus = 'acc_final';
        patch.mockupApprovedAt = po.mockupApprovedAt || todayIso;
        patch.mockupApprovedBy = po.mockupApprovedBy || actorName;
        patch.praCetakFilmReady = true;
        patch.praCetakFilmReadyAt = todayIso;
        patch.filmAfdukStatus = 'film_ready';
        patch.filmAfdukUpdatedAt = todayIso;
        patch.filmAfdukUpdatedBy = actorName;
      } else if (stage === 'reset_revision') {
        patch.praCetakClientApproved = false;
        patch.praCetakClientApprovedAt = '';
        patch.praCetakClientApprovedBy = '';
        patch.mockupStatus = 'draft_revision';
        patch.mockupApprovedAt = '';
        patch.mockupApprovedBy = '';
        patch.praCetakFilmReady = false;
        patch.praCetakFilmReadyAt = '';
        patch.filmAfdukStatus = 'waiting_film';
        patch.filmAfdukUpdatedAt = todayIso;
        patch.filmAfdukUpdatedBy = actorName;
      }

      try {
        const batch = writeBatch(db);
        if (stage === 'film_ready' || stage === 'reset_revision') {
          const syncedFilm: FilmAfdukStatus =
            stage === 'film_ready' ? 'film_ready' : 'waiting_film';
          const simulatedPo: CustomerPo = {
            ...po,
            filmAfdukStatus: syncedFilm,
            praCetakFilmReady: stage === 'film_ready',
          };
          const autoStatus = computeAutoPoStatus(
            simulatedPo,
            deliveryOrders,
            transactions,
            purchasingOrders,
            orders
          );
          if (computePenawaranStatus(po).eligibleForSalesOrder) {
            patch.status = autoStatus.mappedPoStatus;
          }
          orders
            .filter((o) => o.poId === po.id)
            .forEach((spk) => {
              batch.update(doc(db, 'productionOrders', spk.id), {
                filmAfdukStatus: syncedFilm,
                filmAfdukUpdatedAt: todayIso,
                filmAfdukUpdatedBy: actorName,
                updatedAt: serverTimestamp(),
              });
            });
        }
        batch.update(doc(db, 'customerPos', po.id), patch);
        await batch.commit();
        const toastTitle =
          stage === 'mockup_uploaded'
            ? 'Mockup Final Siap Ditinjau'
            : stage === 'client_approved'
            ? 'ACC Mockup Final Tercatat'
            : stage === 'film_ready'
            ? 'Film Ready — Status SO In Production'
            : 'Status Pra-Cetak Dibuka Kembali untuk Revisi';
        pushToast({
          title: toastTitle,
          description: po.poNumber,
          variant: stage === 'reset_revision' ? 'info' : 'success',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `customerPos/${po.id}/praCetak`);
      }
    },
    [user, profile, posById, designImagesByPoId, deliveryOrders, transactions, purchasingOrders, orders, pushToast]
  );

  const updateFilmAfdukStatus = useCallback(
    async (
      target: { poId?: string; spkId?: string },
      nextStatus: FilmAfdukStatus,
      notes?: string
    ) => {
      if (!user) return;
      const validStatuses = new Set<FilmAfdukStatus>([
        'waiting_film',
        'processing_film',
        'film_ready',
      ]);
      if (!validStatuses.has(nextStatus)) return;

      const spk = target.spkId ? orders.find((o) => o.id === target.spkId) : undefined;
      const resolvedPoId = target.poId || spk?.poId || '';
      const po = resolvedPoId ? posById[resolvedPoId] : undefined;
      if (!po && !spk) return;

      const nowIso = new Date().toLocaleString('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
      const todayIso = new Date().toISOString().slice(0, 10);
      const actorName = clampText(
        profile?.displayName || user.displayName || user.email || 'Operator Afduk',
        120
      );
      const isReady = nextStatus === 'film_ready';
      const now = serverTimestamp();

      let autoSwitchedToInProduction = false;

      try {
        const batch = writeBatch(db);
        if (po) {
          const simulatedPo: CustomerPo = {
            ...po,
            filmAfdukStatus: nextStatus,
            praCetakFilmReady: isReady,
          };
          const autoStatus = computeAutoPoStatus(
            simulatedPo,
            deliveryOrders,
            transactions,
            purchasingOrders,
            orders
          );
          const poEligible = computePenawaranStatus(po).eligibleForSalesOrder;

          const poPatch: Record<string, unknown> = {
            filmAfdukStatus: nextStatus,
            filmAfdukUpdatedAt: nowIso,
            filmAfdukUpdatedBy: actorName,
            praCetakFilmReady: isReady,
            praCetakFilmReadyAt: isReady ? todayIso : '',
            updatedAt: now,
          };
          if (poEligible) {
            poPatch.status = autoStatus.mappedPoStatus;
            if (isReady && autoStatus.mappedPoStatus === 'in_production' && po.status !== 'in_production') {
              autoSwitchedToInProduction = true;
            }
          }
          if (notes !== undefined) {
            poPatch.praCetakNotes = clampText(notes, 240);
          }
          batch.update(doc(db, 'customerPos', po.id), poPatch);

          orders
            .filter((o) => o.poId === po.id)
            .forEach((linkedSpk) => {
              batch.update(doc(db, 'productionOrders', linkedSpk.id), {
                filmAfdukStatus: nextStatus,
                filmAfdukUpdatedAt: nowIso,
                filmAfdukUpdatedBy: actorName,
                updatedAt: now,
              });
            });
        } else if (spk) {
          batch.update(doc(db, 'productionOrders', spk.id), {
            filmAfdukStatus: nextStatus,
            filmAfdukUpdatedAt: nowIso,
            filmAfdukUpdatedBy: actorName,
            updatedAt: now,
          });
        }

        await batch.commit();
        pushToast({
          title: autoSwitchedToInProduction
            ? 'Film Ready — Status SO In Production'
            : `Status Film/Afduk: ${FILM_AFDUK_STATUS_META[nextStatus].label}`,
          description: po ? po.poNumber : spk?.spkNumber || '',
          variant: isReady ? 'success' : 'info',
        });
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.UPDATE,
          po ? `customerPos/${po.id}/filmAfduk` : `productionOrders/${spk?.id}/filmAfduk`
        );
      }
    },
    [user, profile, orders, posById, deliveryOrders, transactions, purchasingOrders, pushToast]
  );

  // --- Production Orders ---
  const createProductionOrder = useCallback(
    async (payload: {
      spkNumber: string;
      poId?: string;
      poNumber?: string;
      printType?: string;
      productId: string;
      productName?: string;
      machineId: string;
      targetQty: number;
      deadline: string;
      notes: string;
    }): Promise<ProductionOrder | null> => {
      if (!user) return null;
      const spkNumber = sanitizeUpperCode(payload.spkNumber, 50).replace(/_/g, '-');
      const targetQty = Math.max(1, clampNonNegativeNumber(payload.targetQty));
      if (spkNumber.length < 3 || (!payload.productId && !payload.productName)) {
        pushToast({
          title: 'Data SPK Belum Lengkap',
          description: 'Isi nomor SPK dan produk target.',
          variant: 'warning',
        });
        return null;
      }

      const linkedPo = payload.poId ? posById[payload.poId] : undefined;
      const linkedPrimaryMockup = linkedPo
        ? resolvePrimaryMockupImage(linkedPo, designImagesByPoId[linkedPo.id] || [])
        : null;
      const inheritedFilmStatus: FilmAfdukStatus = linkedPo
        ? resolveFilmAfdukStatus(linkedPo)
        : 'waiting_film';

      const id = generateDocId('spk');
      const docPayload = {
        id,
        ownerId: user.uid,
        spkNumber,
        ...(payload.poId ? { poId: payload.poId } : {}),
        ...(payload.poNumber ? { poNumber: clampText(payload.poNumber, 50) } : {}),
        ...(payload.printType ? { printType: clampText(payload.printType, 60) } : {}),
        productId: payload.productId || '',
        ...(payload.productName ? { productName: clampText(payload.productName, 180) } : {}),
        machineId: payload.machineId || '',
        targetQty,
        completedQty: 0,
        status: 'queued' as ProductionStatus,
        deadline: clampText(payload.deadline, 20),
        notes: clampText(payload.notes || '', 240),
        // Salinan otomatis Mockup Final & Spesifikasi Desain dari SO
        ...(linkedPrimaryMockup?.dataUrl
          ? {
              mockupImageDataUrl: linkedPrimaryMockup.dataUrl,
              mockupImageFileName: clampText(linkedPrimaryMockup.fileName, 140),
            }
          : {}),
        designInkColors: clampText(linkedPo?.designInkColors || '', 160),
        designPrintPosition: clampText(linkedPo?.designPrintPosition || '', 160),
        designPrintAreaSize: clampText(linkedPo?.designPrintAreaSize || '', 120),
        designNotes: clampText(linkedPo?.designNotes || '', 240),
        designRepeatOrPlain: linkedPo ? isRepeatOrPlainOrder(linkedPo) : false,
        filmAfdukStatus: inheritedFilmStatus,
        filmAfdukUpdatedAt: linkedPo?.filmAfdukUpdatedAt || '',
        filmAfdukUpdatedBy: linkedPo?.filmAfdukUpdatedBy || '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        await setDoc(doc(db, 'productionOrders', id), docPayload);
        pushToast({
          title: 'SPK Produksi Diterbitkan',
          description: `${spkNumber} masuk ke antrean produksi dengan mockup & spesifikasi desain SO.`,
          variant: 'success',
        });
        return {
          id,
          ownerId: user.uid,
          spkNumber,
          poId: payload.poId || '',
          poNumber: payload.poNumber || '',
          printType: payload.printType || '',
          productId: payload.productId || '',
          productName: payload.productName || '',
          machineId: payload.machineId || '',
          targetQty,
          completedQty: 0,
          status: 'queued',
          deadline: clampText(payload.deadline, 20),
          notes: clampText(payload.notes || '', 240),
          mockupImageDataUrl: linkedPrimaryMockup?.dataUrl,
          mockupImageFileName: linkedPrimaryMockup?.fileName,
          designInkColors: docPayload.designInkColors,
          designPrintPosition: docPayload.designPrintPosition,
          designPrintAreaSize: docPayload.designPrintAreaSize,
          designNotes: docPayload.designNotes,
          designRepeatOrPlain: docPayload.designRepeatOrPlain,
          filmAfdukStatus: inheritedFilmStatus,
          filmAfdukUpdatedAt: docPayload.filmAfdukUpdatedAt,
          filmAfdukUpdatedBy: docPayload.filmAfdukUpdatedBy,
        };
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `productionOrders/${id}`);
        return null;
      }
    },
    [user, posById, designImagesByPoId, pushToast]
  );

  const updateProductionProgress = useCallback(
    async (
      orderId: string,
      status: ProductionStatus,
      completedQty: number,
      operatorId?: string
    ) => {
      const order = orders.find((o) => o.id === orderId);
      if (!order || status === 'completed') return;
      const nextCompletedQty = Math.min(order.targetQty, clampNonNegativeNumber(completedQty));
      const deltaQty = Math.max(0, nextCompletedQty - (Number(order.completedQty) || 0));
      const emp = operatorId ? employeesById[operatorId] : undefined;
      try {
        const batch = writeBatch(db);
        const now = serverTimestamp();
        const todayIso = new Date().toISOString().slice(0, 10);
        batch.update(doc(db, 'productionOrders', orderId), {
          status,
          completedQty: nextCompletedQty,
          updatedAt: now,
        });
        if (user && emp && deltaQty > 0) {
          const linkedPo = order.poId ? posById[order.poId] : undefined;
          const product = order.productId ? itemsById[order.productId] : undefined;
          const logId = generateDocId('plog');
          batch.set(doc(db, 'productionLogs', logId), {
            id: logId,
            ownerId: user.uid,
            spkId: order.id,
            spkNumber: order.spkNumber,
            ...(order.poId ? { poId: order.poId } : {}),
            ...(order.poNumber ? { poNumber: order.poNumber } : {}),
            ...(linkedPo?.brandName ? { brandName: clampText(linkedPo.brandName, 120) } : {}),
            ...(order.productId ? { productId: order.productId } : {}),
            productName: clampText(product?.name || order.productName || 'Produk Produksi', 180),
            printType: clampText(order.printType || 'Produksi Umum', 60),
            operatorId: emp.id,
            operatorName: clampText(emp.name, 120),
            qtyProduced: deltaQty,
            workDate: todayIso,
            qcOutcome: 'proses' as ProductionQcOutcome,
            notes: `Update progres ${order.spkNumber}`,
            createdAt: now,
            updatedAt: now,
          });
        }
        if (order.poId && posById[order.poId]) {
          const linkedPo = posById[order.poId];
          const simulatedOrders = orders.map((o) =>
            o.id === orderId ? { ...o, status, completedQty: nextCompletedQty } : o
          );
          const autoStatus = computeAutoPoStatus(
            linkedPo,
            deliveryOrders,
            transactions,
            purchasingOrders,
            simulatedOrders
          );
          batch.update(doc(db, 'customerPos', linkedPo.id), {
            status: autoStatus.mappedPoStatus,
            updatedAt: now,
          });
        }
        await batch.commit();
        pushToast({
          title: 'Progres Produksi Diperbarui',
          description: emp && deltaQty > 0
            ? `${order.spkNumber} · +${deltaQty} Pcs dicatat untuk ${emp.name}.`
            : `${order.spkNumber} kini berstatus ${status === 'in_progress' ? 'Sedang Proses' : status === 'qc' ? 'Quality Control' : 'Antrean'}.`,
          variant: 'info',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `productionOrders/${orderId}`);
      }
    },
    [user, orders, employeesById, itemsById, posById, deliveryOrders, transactions, purchasingOrders, pushToast]
  );

  const completeProductionOrder = useCallback(
    async (orderId: string, operatorId?: string) => {
      if (!user) return;
      const order = orders.find((o) => o.id === orderId);
      if (!order || order.status === 'completed') return;

      const product = order.productId ? itemsById[order.productId] : undefined;
      const emp = operatorId ? employeesById[operatorId] : undefined;
      const remainingDelta = Math.max(0, order.targetQty - (Number(order.completedQty) || 0));

      const batch = writeBatch(db);
      const now = serverTimestamp();
      const todayIso = new Date().toISOString().slice(0, 10);
      const actorName = clampText(
        profile?.displayName || user.displayName || user.email || 'Karyawan Produksi',
        120
      );

      batch.update(doc(db, 'productionOrders', order.id), {
        status: 'completed',
        completedQty: order.targetQty,
        updatedAt: now,
      });

      // Catat sisa output ke operator jika dipilih, dan tandai log 'proses' SPK ini menjadi 'lulus'
      if (emp && remainingDelta > 0) {
        const linkedPo = order.poId ? posById[order.poId] : undefined;
        const logId = generateDocId('plog');
        batch.set(doc(db, 'productionLogs', logId), {
          id: logId,
          ownerId: user.uid,
          spkId: order.id,
          spkNumber: order.spkNumber,
          ...(order.poId ? { poId: order.poId } : {}),
          ...(order.poNumber ? { poNumber: order.poNumber } : {}),
          ...(linkedPo?.brandName ? { brandName: clampText(linkedPo.brandName, 120) } : {}),
          ...(order.productId ? { productId: order.productId } : {}),
          productName: clampText(product?.name || order.productName || 'Produk Produksi', 180),
          printType: clampText(order.printType || 'Produksi Umum', 60),
          operatorId: emp.id,
          operatorName: clampText(emp.name, 120),
          qtyProduced: remainingDelta,
          workDate: todayIso,
          qcOutcome: 'lulus' as ProductionQcOutcome,
          notes: `Penyelesaian cetak ${order.spkNumber}`,
          createdAt: now,
          updatedAt: now,
        });
      }

      for (const existingLog of productionLogs) {
        if (existingLog.spkId === order.id && existingLog.qcOutcome === 'proses') {
          batch.update(doc(db, 'productionLogs', existingLog.id), {
            qcOutcome: 'lulus' as ProductionQcOutcome,
            updatedAt: now,
          });
        }
      }

      if (order.poId && posById[order.poId]) {
        const linkedPo = posById[order.poId];
        const simulatedOrders = orders.map((o) =>
          o.id === order.id
            ? { ...o, status: 'completed' as ProductionStatus, completedQty: order.targetQty }
            : o
        );
        const allSpksCompleted = simulatedOrders
          .filter((o) => o.poId === linkedPo.id)
          .every((o) => o.status === 'completed');
        const simulatedPo: CustomerPo = {
          ...linkedPo,
          ...(allSpksCompleted
            ? {
                printCompleted: true,
                printCompletedAt: todayIso,
                printCompletedBy: actorName,
              }
            : {}),
        };
        const autoStatus = computeAutoPoStatus(
          simulatedPo,
          deliveryOrders,
          transactions,
          purchasingOrders,
          simulatedOrders
        );
        batch.update(doc(db, 'customerPos', linkedPo.id), {
          ...(allSpksCompleted
            ? {
                printCompleted: true,
                printCompletedAt: todayIso,
                printCompletedBy: actorName,
              }
            : {}),
          status: autoStatus.mappedPoStatus,
          updatedAt: now,
        });
      }

      let deductedCount = 0;
      if (product) {
        const finishedNextStock = Number((product.currentStock + order.targetQty).toFixed(2));
        batch.update(doc(db, 'masterItems', product.id), {
          currentStock: finishedNextStock,
          updatedAt: now,
        });
        const fgMovId = generateDocId('mov_fg');
        batch.set(doc(db, 'inventoryMovements', fgMovId), {
          id: fgMovId,
          ownerId: user.uid,
          itemId: product.id,
          movementType: 'in',
          quantity: order.targetQty,
          referenceNo: order.spkNumber,
          notes: `Hasil produksi selesai ${order.spkNumber}`,
          createdAt: now,
        });

        const bom = bomsByProductId[product.id];
        if (bom) {
          for (const mat of bom.materials) {
            const rawItem = itemsById[mat.materialId];
            if (!rawItem) continue;
            const usedQty = Number((mat.qtyPerUnit * order.targetQty).toFixed(2));
            const nextRawStock = Math.max(0, Number((rawItem.currentStock - usedQty).toFixed(2)));
            batch.update(doc(db, 'masterItems', rawItem.id), {
              currentStock: nextRawStock,
              updatedAt: now,
            });
            const rmMovId = generateDocId('mov_rm');
            batch.set(doc(db, 'inventoryMovements', rmMovId), {
              id: rmMovId,
              ownerId: user.uid,
              itemId: rawItem.id,
              movementType: 'out',
              quantity: usedQty,
              referenceNo: order.spkNumber,
              notes: `Pemakaian bahan otomatis BOM untuk ${product.name}`,
              createdAt: now,
            });
            deductedCount++;
          }
        }
      }

      try {
        await batch.commit();
        pushToast({
          title: `Selesai Cetak — ${order.spkNumber}`,
          description: product
            ? `+${order.targetQty} ${product.unit} ${product.name} masuk stok${deductedCount > 0 ? ` dan ${deductedCount} bahan baku otomatis terpotong` : ''}.`
            : `${order.productName || 'Item Produksi'} (${order.targetQty} Pcs) selesai cetak.`,
          variant: 'success',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `productionOrders/${order.id}/complete`);
      }
    },
    [user, profile, orders, productionLogs, employeesById, posById, deliveryOrders, transactions, purchasingOrders, itemsById, bomsByProductId, pushToast]
  );

  const recordOperatorProductionOutput = useCallback(
    async (payload: {
      orderId: string;
      operatorId: string;
      qtyProduced: number;
      workDate?: string;
      notes?: string;
      nextStatus?: ProductionStatus;
    }) => {
      if (!user) return;
      const order = orders.find((o) => o.id === payload.orderId);
      const emp = employeesById[payload.operatorId];
      const qtyProduced = Math.round(clampNonNegativeNumber(payload.qtyProduced));
      if (!order || !emp || qtyProduced <= 0) {
        pushToast({
          title: 'Data Output Operator Tidak Valid',
          description: 'Pilih operator dan masukkan jumlah hasil cetak lebih dari 0.',
          variant: 'warning',
        });
        return;
      }

      const product = order.productId ? itemsById[order.productId] : undefined;
      const linkedPo = order.poId ? posById[order.poId] : undefined;
      const todayIso = new Date().toISOString().slice(0, 10);
      const workDate = clampText(payload.workDate || todayIso, 20);
      const nextCompletedQty = Math.min(
        order.targetQty,
        (Number(order.completedQty) || 0) + qtyProduced
      );
      const nextStatus: ProductionStatus =
        payload.nextStatus && payload.nextStatus !== 'completed'
          ? payload.nextStatus
          : nextCompletedQty >= order.targetQty
          ? 'qc'
          : 'in_progress';

      const batch = writeBatch(db);
      const now = serverTimestamp();
      const logId = generateDocId('plog');

      batch.set(doc(db, 'productionLogs', logId), {
        id: logId,
        ownerId: user.uid,
        spkId: order.id,
        spkNumber: order.spkNumber,
        ...(order.poId ? { poId: order.poId } : {}),
        ...(order.poNumber ? { poNumber: order.poNumber } : {}),
        ...(linkedPo?.brandName ? { brandName: clampText(linkedPo.brandName, 120) } : {}),
        ...(order.productId ? { productId: order.productId } : {}),
        productName: clampText(product?.name || order.productName || 'Produk Produksi', 180),
        printType: clampText(order.printType || 'Produksi Umum', 60),
        operatorId: emp.id,
        operatorName: clampText(emp.name, 120),
        qtyProduced,
        workDate,
        qcOutcome: 'proses' as ProductionQcOutcome,
        notes: clampText(payload.notes || '', 240),
        createdAt: now,
        updatedAt: now,
      });

      if (order.status !== 'completed') {
        batch.update(doc(db, 'productionOrders', order.id), {
          completedQty: nextCompletedQty,
          status: nextStatus,
          updatedAt: now,
        });
      }

      if (linkedPo) {
        const simulatedOrders = orders.map((o) =>
          o.id === order.id && o.status !== 'completed'
            ? { ...o, completedQty: nextCompletedQty, status: nextStatus }
            : o
        );
        const autoStatus = computeAutoPoStatus(
          linkedPo,
          deliveryOrders,
          transactions,
          purchasingOrders,
          simulatedOrders
        );
        batch.update(doc(db, 'customerPos', linkedPo.id), {
          status: autoStatus.mappedPoStatus,
          updatedAt: now,
        });
      }

      try {
        await batch.commit();
        pushToast({
          title: 'Output Operator Tercatat',
          description: `${emp.name} mencetak ${qtyProduced.toLocaleString('id-ID')} Pcs (${order.spkNumber}).`,
          variant: 'success',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `productionLogs/${logId}`);
      }
    },
    [user, orders, employeesById, itemsById, posById, deliveryOrders, transactions, purchasingOrders, pushToast]
  );

  const recordManualProductionLog = useCallback(
    async (payload: {
      spkNumber?: string;
      poId?: string;
      productId?: string;
      productName: string;
      printType: string;
      operatorId: string;
      qtyProduced: number;
      workDate: string;
      qcOutcome?: ProductionQcOutcome;
      notes?: string;
    }) => {
      if (!user) return;
      const emp = employeesById[payload.operatorId];
      const qtyProduced = Math.round(clampNonNegativeNumber(payload.qtyProduced));
      if (!emp || qtyProduced <= 0 || !payload.productName.trim()) {
        pushToast({
          title: 'Data Rekap Belum Lengkap',
          description: 'Pilih operator, isi nama produk, dan qty lebih dari 0.',
          variant: 'warning',
        });
        return;
      }

      const logId = generateDocId('plog');
      const now = serverTimestamp();
      const linkedPo = payload.poId ? posById[payload.poId] : undefined;

      try {
        await setDoc(doc(db, 'productionLogs', logId), {
          id: logId,
          ownerId: user.uid,
          spkId: '',
          spkNumber: clampText(payload.spkNumber || 'MANUAL', 50),
          ...(payload.poId ? { poId: payload.poId } : {}),
          ...(linkedPo?.poNumber ? { poNumber: linkedPo.poNumber } : {}),
          ...(linkedPo?.brandName ? { brandName: clampText(linkedPo.brandName, 120) } : {}),
          ...(payload.productId ? { productId: payload.productId } : {}),
          productName: clampText(payload.productName, 180),
          printType: clampText(payload.printType || 'Produksi Umum', 60),
          operatorId: emp.id,
          operatorName: clampText(emp.name, 120),
          qtyProduced,
          workDate: clampText(payload.workDate || new Date().toISOString().slice(0, 10), 20),
          qcOutcome: (payload.qcOutcome || 'lulus') as ProductionQcOutcome,
          notes: clampText(payload.notes || 'Input manual rekap produksi', 240),
          createdAt: now,
          updatedAt: now,
        });
        pushToast({
          title: 'Catatan Rekap Produksi Disimpan',
          description: `${emp.name} · ${qtyProduced.toLocaleString('id-ID')} Pcs ditambahkan ke Rekap Produksi.`,
          variant: 'success',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `productionLogs/${logId}`);
      }
    },
    [user, employeesById, posById, pushToast]
  );

  const failProductionQc = useCallback(
    async (orderId: string, reason?: string) => {
      if (!user) return;
      const order = orders.find((o) => o.id === orderId);
      if (!order) return;

      const wasCompleted = order.status === 'completed';
      const product = order.productId ? itemsById[order.productId] : undefined;
      const cleanReason = clampText(reason || 'Gagal QC — cetak ulang dari awal', 180);

      const batch = writeBatch(db);
      const now = serverTimestamp();

      // Kembalikan progres SPK ke 0% (antrean awal)
      batch.update(doc(db, 'productionOrders', order.id), {
        status: 'queued' as ProductionStatus,
        completedQty: 0,
        updatedAt: now,
      });

      // Pertahankan seluruh riwayat produksi operator & tandai sebagai gagal_qc agar upah operator tetap dibayar
      for (const log of productionLogs) {
        if (log.spkId === order.id && log.qcOutcome !== 'gagal_qc') {
          batch.update(doc(db, 'productionLogs', log.id), {
            qcOutcome: 'gagal_qc' as ProductionQcOutcome,
            notes: log.notes ? `${log.notes} (${cleanReason})` : cleanReason,
            updatedAt: now,
          });
        }
      }

      // Jika SPK sudah sempat berstatus Selesai Cetak, balikkan penambahan stok barang jadi
      if (wasCompleted && product) {
        const nextStock = Math.max(0, Number((product.currentStock - order.targetQty).toFixed(2)));
        batch.update(doc(db, 'masterItems', product.id), {
          currentStock: nextStock,
          updatedAt: now,
        });
        const revMovId = generateDocId('mov_qc');
        batch.set(doc(db, 'inventoryMovements', revMovId), {
          id: revMovId,
          ownerId: user.uid,
          itemId: product.id,
          movementType: 'out',
          quantity: order.targetQty,
          referenceNo: order.spkNumber,
          notes: `Gagal QC — reset stok hasil cetak ${order.spkNumber}`,
          createdAt: now,
        });
      }

      // Kembalikan status SO terkait jika sebelumnya ditandai selesai cetak
      if (order.poId && posById[order.poId]) {
        const linkedPo = posById[order.poId];
        const simulatedOrders = orders.map((o) =>
          o.id === order.id
            ? { ...o, status: 'queued' as ProductionStatus, completedQty: 0 }
            : o
        );
        const simulatedPo: CustomerPo = {
          ...linkedPo,
          printCompleted: false,
          printCompletedAt: '',
          printCompletedBy: '',
        };
        const autoStatus = computeAutoPoStatus(
          simulatedPo,
          deliveryOrders,
          transactions,
          purchasingOrders,
          simulatedOrders
        );
        batch.update(doc(db, 'customerPos', linkedPo.id), {
          printCompleted: false,
          printCompletedAt: '',
          printCompletedBy: '',
          status: autoStatus.mappedPoStatus,
          updatedAt: now,
        });
      }

      try {
        await batch.commit();
        pushToast({
          title: `Gagal QC — ${order.spkNumber} Di-reset`,
          description:
            'Progres output dikembalikan ke 0%. Riwayat kerja operator tetap tersimpan di Rekap Produksi untuk upah.',
          variant: 'warning',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `productionOrders/${order.id}/failQc`);
      }
    },
    [user, orders, productionLogs, itemsById, posById, deliveryOrders, transactions, purchasingOrders, pushToast]
  );

  const deleteProductionLog = useCallback(
    async (logId: string) => {
      if (!requireDeletePermission()) return;
      try {
        await deleteDoc(doc(db, 'productionLogs', logId));
        pushToast({
          title: 'Catatan Produksi Dihapus',
          description: 'Entri riwayat produksi telah dihapus.',
          variant: 'info',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `productionLogs/${logId}`);
      }
    },
    [requireDeletePermission, pushToast]
  );

  // --- Finance CRUD ---
  const createFinanceTransaction = useCallback(
    async (payload: Omit<FinanceTransaction, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => {
      if (!user) return;
      const docNumber = sanitizeUpperCode(payload.docNumber, 50).replace(/_/g, '-');
      const description = clampText(payload.description, 240);
      if (docNumber.length < 3 || description.length < 2) {
        pushToast({
          title: 'Data Keuangan Belum Lengkap',
          description: 'Nomor dokumen minimal 3 karakter dan deskripsi minimal 2 karakter.',
          variant: 'warning',
        });
        return;
      }

      const id = generateDocId('fin');
      const amount = clampNonNegativeNumber(payload.amount);
      const txDate = clampText(payload.txDate, 20);
      const now = serverTimestamp();

      const newTxRecord: FinanceTransaction = {
        id,
        ownerId: user.uid,
        docNumber,
        txType: payload.txType,
        category: payload.category,
        partnerId: payload.partnerId || '',
        ...(payload.poId ? { poId: payload.poId } : {}),
        amount,
        txDate,
        description,
        status: payload.status,
      };

      const linkedPo =
        payload.txType === 'income'
          ? payload.poId
            ? posById[payload.poId]
            : customerPos.find((p) => {
                const poUpper = (p.poNumber || '').trim().toUpperCase();
                return (
                  poUpper.length > 0 &&
                  (docNumber.includes(poUpper) || description.toUpperCase().includes(poUpper))
                );
              })
          : undefined;

      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'financeTransactions', id), {
          ...newTxRecord,
          createdAt: now,
          updatedAt: now,
        });

        let autoCompletedPoNumber = '';
        if (linkedPo) {
          const simulatedTxs = [...transactions, newTxRecord];
          const autoStatus = computeAutoPoStatus(
            linkedPo,
            deliveryOrders,
            simulatedTxs,
            purchasingOrders,
            orders
          );
          batch.update(doc(db, 'customerPos', linkedPo.id), {
            ...(autoStatus.isPaidInFull ? { paymentStatus: 'Lunas' as PoPaymentStatus } : {}),
            status: autoStatus.mappedPoStatus,
            updatedAt: now,
          });
          if (autoStatus.mappedPoStatus === 'completed') {
            autoCompletedPoNumber = linkedPo.poNumber;
          }
        }

        await batch.commit();
        pushToast({
          title: autoCompletedPoNumber
            ? `Pelunasan Tercatat — SO ${autoCompletedPoNumber} Completed`
            : 'Transaksi Tercatat',
          description: autoCompletedPoNumber
            ? `${docNumber} disimpan & sisa tagihan lunas. Status Sales Order otomatis Completed.`
            : `${docNumber} disimpan ke Monitoring AR & Kas.`,
          variant: 'success',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `financeTransactions/${id}`);
      }
    },
    [user, posById, customerPos, transactions, deliveryOrders, purchasingOrders, orders, pushToast]
  );

  const toggleTransactionStatus = useCallback(
    async (txId: string) => {
      const tx = transactions.find((t) => t.id === txId);
      if (!tx) return;
      const nextStatus: FinanceStatus = tx.status === 'paid' ? 'pending' : 'paid';
      const now = serverTimestamp();

      const linkedPo =
        tx.txType === 'income'
          ? tx.poId
            ? posById[tx.poId]
            : customerPos.find((p) => {
                const poUpper = (p.poNumber || '').trim().toUpperCase();
                return (
                  poUpper.length > 0 &&
                  (tx.docNumber.toUpperCase().includes(poUpper) ||
                    tx.description.toUpperCase().includes(poUpper))
                );
              })
          : undefined;

      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'financeTransactions', txId), {
          status: nextStatus,
          updatedAt: now,
        });

        let autoCompletedPoNumber = '';
        if (linkedPo) {
          const simulatedTxs = transactions.map((t) =>
            t.id === txId ? { ...t, status: nextStatus } : t
          );
          const autoStatus = computeAutoPoStatus(
            linkedPo,
            deliveryOrders,
            simulatedTxs,
            purchasingOrders,
            orders
          );
          const nextPayStatus: PoPaymentStatus = autoStatus.isPaidInFull
            ? 'Lunas'
            : (linkedPo.dpAmount || 0) > 0
            ? 'DP Masuk'
            : 'Belum Bayar';
          batch.update(doc(db, 'customerPos', linkedPo.id), {
            paymentStatus: nextPayStatus,
            status: autoStatus.mappedPoStatus,
            updatedAt: now,
          });
          if (autoStatus.mappedPoStatus === 'completed') {
            autoCompletedPoNumber = linkedPo.poNumber;
          }
        }

        await batch.commit();
        pushToast({
          title: autoCompletedPoNumber
            ? `Lunas — SO ${autoCompletedPoNumber} Otomatis Completed`
            : nextStatus === 'paid'
            ? 'Ditandai Lunas'
            : 'Dikembalikan ke Tertunda',
          description: tx.docNumber,
          variant: 'success',
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `financeTransactions/${txId}`);
      }
    },
    [transactions, posById, customerPos, deliveryOrders, purchasingOrders, orders, pushToast]
  );

  const deleteFinanceTransaction = useCallback(
    async (txId: string) => {
      if (!requireDeletePermission()) return;
      try {
        await deleteDoc(doc(db, 'financeTransactions', txId));
        pushToast({ title: 'Transaksi dihapus', variant: 'info' });
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `financeTransactions/${txId}`);
      }
    },
    [requireDeletePermission, pushToast]
  );

  const value = useMemo<ErpContextValue>(
    () => ({
      user,
      profile,
      isSuperAdmin,
      isOwner,
      isAccountSuspended,
      allowedModules,
      authReady,
      dataLoading,
      purging,
      lastSyncedAt,
      selectedMonth,
      setSelectedMonth,
      selectedYear,
      setSelectedYear,
      supabaseTableMissing,
      availableYears,
      resetPeriodFilter,
      toasts,
      dismissToast,
      pushToast,
      signInWithEmail,
      signUpWithEmail,
      resendConfirmationEmail,
      signInWithGoogle,
      signOut,
      refreshCloudData,
      purgeAllDatabaseData,
      updateMemberRules,
      memberUsers,
      items,
      masterItemEditRequests,
      partners,
      employees,
      machines,
      boms,
      customerPos,
      poDesignImages,
      purchasingOrders,
      deliveryOrders,
      movements,
      orders,
      productionLogs,
      transactions,
      itemsById,
      partnersById,
      employeesById,
      machinesById,
      bomsByProductId,
      posById,
      designImagesByPoId,
      stagedProducts,
      setStagedProducts,
      stagedCustomers,
      setStagedCustomers,
      savingStagedProducts,
      savingStagedCustomers,
      saveProgressProducts,
      saveProgressCustomers,
      saveErrorProducts,
      saveErrorCustomers,
      commitStagedProducts,
      commitStagedCustomers,
      saveMasterItem,
      requestMasterItemEdit,
      approveMasterItemEdit,
      rejectMasterItemEdit,
      cancelMasterItemEditRequest,
      bulkImportMasterItems,
      deleteMasterItem,
      saveMasterPartner,
      bulkImportMasterPartners,
      deleteMasterPartner,
      saveMasterEmployee,
      deleteMasterEmployee,
      saveMasterMachine,
      updateMachineStatus,
      deleteMasterMachine,
      saveMasterBom,
      deleteMasterBom,
      saveCustomerPo,
      updatePoStatus,
      updatePoQuickField,
      convertPenawaranToSalesOrder,
      deleteCustomerPo,
      createPurchasingOrder,
      createPurchasingOrdersBatch,
      updatePurchasingSubconStage,
      updatePurchasingOrderPrice,
      receivePurchasingOrder,
      deletePurchasingOrder,
      createDeliveryOrder,
      updateDeliveryStatus,
      confirmDeliveryWithProof,
      deleteDeliveryOrder,
      recordStockMovement,
      receiveCustomerMakloonMaterial,
      uploadPraCetakMockupImage,
      deletePraCetakMockupImage,
      updatePraCetakStage,
      updateFilmAfdukStatus,
      createProductionOrder,
      updateProductionProgress,
      completeProductionOrder,
      recordOperatorProductionOutput,
      recordManualProductionLog,
      failProductionQc,
      deleteProductionLog,
      createFinanceTransaction,
      toggleTransactionStatus,
      deleteFinanceTransaction,
    }),
    [
      user,
      profile,
      isSuperAdmin,
      isOwner,
      isAccountSuspended,
      allowedModules,
      authReady,
      dataLoading,
      purging,
      lastSyncedAt,
      selectedMonth,
      selectedYear,
      supabaseTableMissing,
      availableYears,
      resetPeriodFilter,
      toasts,
      dismissToast,
      pushToast,
      signInWithEmail,
      signUpWithEmail,
      resendConfirmationEmail,
      signInWithGoogle,
      signOut,
      refreshCloudData,
      purgeAllDatabaseData,
      updateMemberRules,
      memberUsers,
      items,
      masterItemEditRequests,
      partners,
      employees,
      machines,
      boms,
      customerPos,
      poDesignImages,
      purchasingOrders,
      deliveryOrders,
      movements,
      orders,
      productionLogs,
      transactions,
      itemsById,
      partnersById,
      employeesById,
      machinesById,
      bomsByProductId,
      posById,
      designImagesByPoId,
      stagedProducts,
      stagedCustomers,
      savingStagedProducts,
      savingStagedCustomers,
      saveProgressProducts,
      saveProgressCustomers,
      saveErrorProducts,
      saveErrorCustomers,
      commitStagedProducts,
      commitStagedCustomers,
      saveMasterItem,
      requestMasterItemEdit,
      approveMasterItemEdit,
      rejectMasterItemEdit,
      cancelMasterItemEditRequest,
      bulkImportMasterItems,
      deleteMasterItem,
      saveMasterPartner,
      bulkImportMasterPartners,
      deleteMasterPartner,
      saveMasterEmployee,
      deleteMasterEmployee,
      saveMasterMachine,
      updateMachineStatus,
      deleteMasterMachine,
      saveMasterBom,
      deleteMasterBom,
      saveCustomerPo,
      updatePoStatus,
      updatePoQuickField,
      convertPenawaranToSalesOrder,
      deleteCustomerPo,
      createPurchasingOrder,
      createPurchasingOrdersBatch,
      updatePurchasingSubconStage,
      updatePurchasingOrderPrice,
      receivePurchasingOrder,
      deletePurchasingOrder,
      createDeliveryOrder,
      updateDeliveryStatus,
      confirmDeliveryWithProof,
      deleteDeliveryOrder,
      recordStockMovement,
      receiveCustomerMakloonMaterial,
      uploadPraCetakMockupImage,
      deletePraCetakMockupImage,
      updatePraCetakStage,
      updateFilmAfdukStatus,
      createProductionOrder,
      updateProductionProgress,
      completeProductionOrder,
      recordOperatorProductionOutput,
      recordManualProductionLog,
      failProductionQc,
      deleteProductionLog,
      createFinanceTransaction,
      toggleTransactionStatus,
      deleteFinanceTransaction,
    ]
  );

  return <ErpContext.Provider value={value}>{children}</ErpContext.Provider>;
}

export function useErp(): ErpContextValue {
  const ctx = useContext(ErpContext);
  if (!ctx) throw new Error('useErp harus digunakan di dalam ErpProvider');
  return ctx;
}
