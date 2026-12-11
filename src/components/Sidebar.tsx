import { useState } from 'react';
import {
  BadgeCheck,
  Building2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Database,
  DollarSign,
  Factory,
  Layers,
  LayoutGrid,
  LogOut,
  Package,
  ShieldCheck,
  ShoppingCart,
  Smartphone,
  Truck,
  Users,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { ModuleKey } from '../types/erp';
import { ROLE_PRESETS } from '../utils/rbac';
import { CompanyLogo } from './CompanyLogo';

interface SidebarProps {
  activeModule: ModuleKey;
  onSelectModule: (mod: ModuleKey) => void;
}

export function Sidebar({ activeModule, onSelectModule }: SidebarProps) {
  const {
    user,
    profile,
    isSuperAdmin,
    allowedModules,
    memberUsers,
    masterItemEditRequests,
    deliveryOrders,
    signOut,
  } = useErp();

  const canAccess = (mod: ModuleKey) => allowedModules.includes(mod);
  const canOps = (
    [
      'po',
      'sales_order',
      'purchasing',
      'inventory',
      'production_spk',
      'production_recap',
      'delivery',
      'finance_ar',
      'finance_cash',
    ] as ModuleKey[]
  ).some(canAccess);
  const canMaster = (
    [
      'master_products',
      'master_customers',
      'master_suppliers',
      'master_employees',
    ] as ModuleKey[]
  ).some(canAccess);
  const canProd = canAccess('production_spk') || canAccess('production_recap');
  const canFinance = canAccess('finance_ar') || canAccess('finance_cash');

  const pendingProductApprovalCount = masterItemEditRequests.filter(
    (r) => r.status === 'pending'
  ).length;
  const activeShippedDoCount = deliveryOrders.filter((d) => d.status === 'shipped').length;

  const [opsOpen, setOpsOpen] = useState(true);
  const [masterOpen, setMasterOpen] = useState(true);
  const [prodSubOpen, setProdSubOpen] = useState(
    activeModule === 'production_spk' || activeModule === 'production_recap'
  );
  const [arSubOpen, setArSubOpen] = useState(activeModule.startsWith('finance_'));

  const go = (mod: ModuleKey) => {
    onSelectModule(mod);
  };

  const navItemClass = (isActive: boolean) =>
    `w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
      isActive
        ? 'bg-gradient-to-r from-cyan-500 to-blue-600 text-white font-semibold shadow-sm'
        : 'text-slate-300 hover:bg-white/5 hover:text-white'
    }`;

  const subItemClass = (isActive: boolean) =>
    `w-full flex items-center gap-2 pl-9 pr-3 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
      isActive
        ? 'text-cyan-300 font-semibold bg-white/5'
        : 'text-slate-400 hover:text-white hover:bg-white/5'
    }`;

  return (
    <aside className="flex shrink-0 h-screen w-52 sm:w-60 xl:w-64 flex-col bg-[#0B1324] text-slate-200 select-none border-r border-slate-800/80 print:hidden">
      {/* Brand Header */}
      <div className="px-3.5 sm:px-4 py-3.5 border-b border-slate-800/80 flex items-center gap-2.5 shrink-0">
        <CompanyLogo
          variant="dark"
          crop="emblem"
          className="h-9 sm:h-10 w-auto shrink-0"
        />
        <div className="min-w-0">
          <div className="text-xs font-bold tracking-wide text-white truncate">
            WINATA JAYA PACKINDO
          </div>
          <div className="text-[11px] font-medium text-cyan-400 truncate">
            erp.wjp.co.id
          </div>
        </div>
      </div>

      {/* Navigation Tree */}
      <nav className="flex-1 min-h-0 px-3 py-3 space-y-4 overflow-y-auto">
        {/* Dashboard Ringkasan & Mode HP */}
        {(canAccess('dashboard') || canAccess('mobile_mode')) && (
          <div className="space-y-1">
            {canAccess('dashboard') && (
              <button
                type="button"
                onClick={() => go('dashboard')}
                className={navItemClass(activeModule === 'dashboard')}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <LayoutGrid className="w-4 h-4 shrink-0" />
                  <span className="truncate">Dashboard Ringkasan</span>
                </span>
              </button>
            )}

            {canAccess('mobile_mode') && (
              <button
                type="button"
                onClick={() => go('mobile_mode')}
                className={navItemClass(activeModule === 'mobile_mode')}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Smartphone className="w-4 h-4 shrink-0 text-cyan-300" />
                  <span className="truncate">Mode HP (Operator &amp; Driver)</span>
                </span>
                {activeShippedDoCount > 0 && (
                  <span
                    title={`${activeShippedDoCount} DO sedang Dalam Pengiriman`}
                    className="px-1.5 py-0.5 rounded-full bg-emerald-400 text-slate-950 font-mono text-[10px] font-bold shrink-0"
                  >
                    {activeShippedDoCount}
                  </span>
                )}
              </button>
            )}
          </div>
        )}

        {/* OPERASIONAL UTAMA */}
        {canOps && (
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setOpsOpen((v) => !v)}
              className="w-full flex items-center justify-between px-2 py-1.5 text-[11px] font-bold tracking-wider text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Layers className="w-3.5 h-3.5" />
                OPERASIONAL UTAMA
              </span>
              {opsOpen ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>

            {opsOpen && (
              <div className="space-y-1 pt-0.5">
                {canAccess('po') && (
                  <button
                    type="button"
                    onClick={() => go('po')}
                    className={navItemClass(activeModule === 'po')}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <ClipboardList className="w-4 h-4 shrink-0" />
                      <span className="truncate">Buat Penawaran</span>
                    </span>
                  </button>
                )}

                {canAccess('sales_order') && (
                  <button
                    type="button"
                    onClick={() => go('sales_order')}
                    className={navItemClass(activeModule === 'sales_order')}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <ClipboardCheck className="w-4 h-4 shrink-0" />
                      <span className="truncate">Sales Order</span>
                    </span>
                  </button>
                )}

                {canAccess('purchasing') && (
                  <button
                    type="button"
                    onClick={() => go('purchasing')}
                    className={navItemClass(activeModule === 'purchasing')}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <ShoppingCart className="w-4 h-4 shrink-0" />
                      <span className="truncate">Input Purchasing</span>
                    </span>
                  </button>
                )}

                {canAccess('inventory') && (
                  <button
                    type="button"
                    onClick={() => go('inventory')}
                    className={navItemClass(activeModule === 'inventory')}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Package className="w-4 h-4 shrink-0" />
                      <span className="truncate">Inventory Gudang</span>
                    </span>
                  </button>
                )}

                {/* Produksi > */}
                {canProd && (
                  <div className="space-y-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setProdSubOpen((v) => !v);
                        if (activeModule !== 'production_spk' && activeModule !== 'production_recap') {
                          go(canAccess('production_spk') ? 'production_spk' : 'production_recap');
                        }
                      }}
                      className={navItemClass(
                        activeModule === 'production_spk' || activeModule === 'production_recap'
                      )}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <Factory className="w-4 h-4 shrink-0" />
                        <span className="truncate">Produksi</span>
                      </span>
                      {prodSubOpen ? (
                        <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-70" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-70" />
                      )}
                    </button>
                    {prodSubOpen && (
                      <div className="space-y-0.5 py-0.5">
                        {canAccess('production_spk') && (
                          <button
                            type="button"
                            onClick={() => go('production_spk')}
                            className={subItemClass(activeModule === 'production_spk')}
                          >
                            SPK
                          </button>
                        )}
                        {canAccess('production_recap') && (
                          <button
                            type="button"
                            onClick={() => go('production_recap')}
                            className={subItemClass(activeModule === 'production_recap')}
                          >
                            Rekap Produksi
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Delivery Order > */}
                {canAccess('delivery') && (
                  <button
                    type="button"
                    onClick={() => go('delivery')}
                    className={navItemClass(activeModule === 'delivery')}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Truck className="w-4 h-4 shrink-0" />
                      <span className="truncate">Delivery Order</span>
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-70" />
                  </button>
                )}

                {/* Monitoring AR > */}
                {canFinance && (
                  <div className="space-y-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setArSubOpen((v) => !v);
                        if (!activeModule.startsWith('finance_')) {
                          go(canAccess('finance_ar') ? 'finance_ar' : 'finance_cash');
                        }
                      }}
                      className={navItemClass(activeModule.startsWith('finance_'))}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <DollarSign className="w-4 h-4 shrink-0" />
                        <span className="truncate">Monitoring AR</span>
                      </span>
                      {arSubOpen ? (
                        <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-70" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-70" />
                      )}
                    </button>
                    {arSubOpen && (
                      <div className="space-y-0.5 py-0.5">
                        {canAccess('finance_ar') && (
                          <button
                            type="button"
                            onClick={() => go('finance_ar')}
                            className={subItemClass(activeModule === 'finance_ar')}
                          >
                            Piutang &amp; Tagihan
                          </button>
                        )}
                        {canAccess('finance_cash') && (
                          <button
                            type="button"
                            onClick={() => go('finance_cash')}
                            className={subItemClass(activeModule === 'finance_cash')}
                          >
                            Arus Kas &amp; Biaya
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* MASTER & TIM */}
        {canMaster && (
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setMasterOpen((v) => !v)}
              className="w-full flex items-center justify-between px-2 py-1.5 text-[11px] font-bold tracking-wider text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Database className="w-3.5 h-3.5" />
                MASTER &amp; TIM
              </span>
              {masterOpen ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>

            {masterOpen && (
              <div className="space-y-1 pt-0.5">
                {canAccess('master_products') && (
                  <button
                    type="button"
                    onClick={() => go('master_products')}
                    className={navItemClass(activeModule === 'master_products')}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Package className="w-4 h-4 shrink-0" />
                      <span className="truncate">Master Produk</span>
                    </span>
                    {pendingProductApprovalCount > 0 && (
                      <span
                        title={`${pendingProductApprovalCount} edit Master Produk menunggu Approval Owner`}
                        className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 font-mono text-[10px] font-bold shrink-0"
                      >
                        {pendingProductApprovalCount}
                      </span>
                    )}
                  </button>
                )}

                {canAccess('master_customers') && (
                  <button
                    type="button"
                    onClick={() => go('master_customers')}
                    className={navItemClass(activeModule === 'master_customers')}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Users className="w-4 h-4 shrink-0" />
                      <span className="truncate">Master Konsumen</span>
                    </span>
                  </button>
                )}

                {canAccess('master_suppliers') && (
                  <button
                    type="button"
                    onClick={() => go('master_suppliers')}
                    className={navItemClass(activeModule === 'master_suppliers')}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Building2 className="w-4 h-4 shrink-0" />
                      <span className="truncate">Master Supplier</span>
                    </span>
                  </button>
                )}

                {canAccess('master_employees') && (
                  <button
                    type="button"
                    onClick={() => go('master_employees')}
                    className={navItemClass(activeModule === 'master_employees')}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <BadgeCheck className="w-4 h-4 shrink-0" />
                      <span className="truncate">Master Karyawan</span>
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* SISTEM & AKSES (KHUSUS SUPERADMIN) */}
        {isSuperAdmin && canAccess('user_management') && (
          <div className="space-y-1">
            <div className="px-2 py-1 text-[11px] font-bold tracking-wider text-purple-300/90 flex items-center gap-2">
              <ShieldCheck className="w-3.5 h-3.5" />
              SISTEM &amp; AKSES
            </div>
            <button
              type="button"
              onClick={() => go('user_management')}
              className={navItemClass(activeModule === 'user_management')}
            >
              <span className="flex items-center gap-2.5 truncate">
                <ShieldCheck className="w-4 h-4 shrink-0 text-purple-300" />
                <span className="truncate">User Management</span>
              </span>
              {memberUsers.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-purple-500/30 text-purple-100 font-mono text-[10px] font-bold shrink-0">
                  {memberUsers.length}
                </span>
              )}
            </button>
          </div>
        )}
      </nav>

      {/* Bottom User Footer */}
      <div className="p-3 border-t border-slate-800/80 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          {user?.photoURL ? (
            <img
              src={user.photoURL}
              alt={profile?.displayName || 'Profil'}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-full object-cover border border-slate-700 shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded-full bg-cyan-500/20 text-cyan-300 font-bold text-xs flex items-center justify-center shrink-0">
              {(profile?.displayName || 'W').slice(0, 2).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate">
              {profile?.displayName || user?.displayName || 'Pengguna'}
            </div>
            <div
              className={`text-[11px] truncate ${
                isSuperAdmin ? 'text-purple-300 font-bold' : 'text-cyan-400'
              }`}
            >
              {isSuperAdmin
                ? 'Superadmin'
                : ROLE_PRESETS[profile?.role || 'staff']?.label || 'Staf Operasional'}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={signOut}
          title="Keluar Akun"
          className="p-2 rounded-lg text-slate-400 hover:bg-white/10 hover:text-white transition-colors cursor-pointer shrink-0"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </aside>
  );
}
