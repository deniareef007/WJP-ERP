import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Info, AlertTriangle, X } from 'lucide-react';
import { ErpProvider, useErp } from './context/ErpContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { CompanyLogo } from './components/CompanyLogo';
import { DashboardView } from './components/DashboardView';
import { PurchaseOrderView } from './components/PurchaseOrderView';
import { PurchasingView } from './components/PurchasingView';
import { InventoryView } from './components/InventoryView';
import { ProductionView } from './components/ProductionView';
import { ProductionRecapView } from './components/ProductionRecapView';
import { DeliveryOrderView } from './components/DeliveryOrderView';
import { FinanceView } from './components/FinanceView';
import { MasterDataView } from './components/MasterDataView';
import { MobileShopFloorView } from './components/MobileShopFloorView';
import { UserManagementView } from './components/UserManagementView';
import { ModuleKey } from './types/erp';

function ToastStack() {
  const { toasts, dismissToast } = useErp();
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
      {toasts.map((toast) => {
        const icon =
          toast.variant === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          ) : toast.variant === 'warning' || toast.variant === 'error' ? (
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          ) : (
            <Info className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
          );

        return (
          <div
            key={toast.id}
            className="pointer-events-auto bg-white border border-slate-200 rounded-xl p-3.5 shadow-lg flex items-start gap-3"
          >
            {icon}
            <div className="flex-1 min-w-0">
              <div className="text-xs font-bold text-slate-900">{toast.title}</div>
              {toast.description && (
                <div className="text-xs text-slate-600 mt-0.5 leading-snug">
                  {toast.description}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
              aria-label="Tutup notifikasi"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

function ErpShell() {
  const {
    user,
    authReady,
    isAccountSuspended,
    allowedModules,
    supabaseTableMissing,
    refreshCloudData,
    signOut,
  } = useErp();
  const [activeModule, setActiveModule] = useState<ModuleKey>('dashboard');
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (mainRef.current) {
      mainRef.current.scrollTop = 0;
    }
  }, [activeModule]);

  useEffect(() => {
    if (!user || isAccountSuspended) return;
    if (allowedModules.length > 0 && !allowedModules.includes(activeModule)) {
      setActiveModule(allowedModules[0]);
    }
  }, [user, isAccountSuspended, allowedModules, activeModule]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="flex flex-col items-center text-center gap-3">
          <CompanyLogo variant="light" crop="full" className="w-32 h-auto" />
          <div className="text-sm font-semibold text-slate-600">
            Memeriksa sesi PT Winata Jaya Packindo ERP...
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <LoginScreen />
        <ToastStack />
      </>
    );
  }

  if (isAccountSuspended) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-6">
        <div className="bg-white border border-rose-200 rounded-2xl max-w-md w-full p-6 text-center space-y-4 shadow-2xl">
          <CompanyLogo variant="light" crop="full" className="w-28 h-auto mx-auto" />
          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-slate-900">
              Akses Akun Dinonaktifkan
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Akun <strong>{user.email}</strong> saat ini dinonaktifkan oleh Superadmin. Hubungi
              Superadmin PT Winata Jaya Packindo untuk mengaktifkan kembali rule akses Anda.
            </p>
          </div>
          <button
            type="button"
            onClick={signOut}
            className="w-full py-2.5 px-4 rounded-xl bg-slate-950 text-white text-xs font-bold hover:bg-slate-800 cursor-pointer"
          >
            Keluar Akun
          </button>
        </div>
        <ToastStack />
      </div>
    );
  }

  return (
    <div className="h-screen w-full overflow-hidden bg-slate-50 flex print:h-auto print:overflow-visible">
      <Sidebar activeModule={activeModule} onSelectModule={setActiveModule} />

      <div className="flex-1 min-w-0 h-screen flex flex-col overflow-hidden print:h-auto print:overflow-visible">
        <TopBar activeModule={activeModule} onSelectModule={setActiveModule} />

        <main
          ref={mainRef}
          className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-4 sm:p-6 lg:p-8 print:overflow-visible print:p-0"
        >
          <div className="max-w-[1440px] w-full mx-auto">
            {supabaseTableMissing && (
              <div className="mb-4 p-3.5 rounded-2xl bg-amber-50 border border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs print:hidden">
                <div className="flex items-start gap-2.5 text-amber-900">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">Tabel Supabase belum dibuat: </span>
                    Jalankan SQL <code className="font-mono bg-amber-100 px-1 rounded">CREATE TABLE public.erp_collections</code> 1 kali di SQL Editor Supabase agar data dapat disimpan.
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void refreshCloudData()}
                    className="px-3 py-1.5 rounded-xl border border-amber-300 bg-white text-amber-900 font-semibold hover:bg-amber-100 cursor-pointer whitespace-nowrap"
                  >
                    Muat Ulang
                  </button>
                </div>
              </div>
            )}
            {activeModule === 'dashboard' && (
              <DashboardView onNavigate={setActiveModule} />
            )}
            {activeModule === 'po' && (
              <PurchaseOrderView viewMode="penawaran" createSignal={0} />
            )}
            {activeModule === 'sales_order' && (
              <PurchaseOrderView viewMode="sales_order" createSignal={0} />
            )}
            {activeModule === 'purchasing' && (
              <PurchasingView createSignal={0} />
            )}
            {activeModule === 'inventory' && (
              <InventoryView createSignal={0} />
            )}
            {activeModule === 'production_spk' && (
              <ProductionView subView="spk" createSignal={0} />
            )}
            {activeModule === 'production_recap' && (
              <ProductionRecapView />
            )}
            {activeModule === 'delivery' && (
              <DeliveryOrderView createSignal={0} />
            )}
            {activeModule === 'finance_ar' && (
              <FinanceView subView="ar" createSignal={0} />
            )}
            {activeModule === 'finance_cash' && (
              <FinanceView subView="cash" createSignal={0} />
            )}
            {activeModule === 'master_products' && (
              <MasterDataView mode="products" createSignal={0} />
            )}
            {activeModule === 'master_customers' && (
              <MasterDataView mode="customers" createSignal={0} />
            )}
            {activeModule === 'master_suppliers' && (
              <MasterDataView mode="suppliers" createSignal={0} />
            )}
            {activeModule === 'master_employees' && (
              <MasterDataView mode="employees" createSignal={0} />
            )}
            {activeModule === 'mobile_mode' && (
              <MobileShopFloorView
                onExitMobileMode={() =>
                  setActiveModule(
                    allowedModules.includes('delivery')
                      ? 'delivery'
                      : allowedModules[0] || 'dashboard'
                  )
                }
              />
            )}
            {activeModule === 'user_management' && <UserManagementView />}
          </div>
        </main>
      </div>

      <ToastStack />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ErpProvider>
        <ErpShell />
      </ErpProvider>
    </ErrorBoundary>
  );
}
