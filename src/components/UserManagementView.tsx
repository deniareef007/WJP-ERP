import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Crown,
  KeyRound,
  Loader2,
  Lock,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { ModuleKey, UserAccountStatus, UserProfile, UserRole } from '../types/erp';
import {
  ALL_MODULE_DEFS,
  ALL_MODULE_KEYS,
  NON_SUPERADMIN_MODULE_KEYS,
  ROLE_ORDER,
  ROLE_PRESETS,
  SUPERADMIN_EMAIL,
  isBootstrappedSuperAdminEmail,
  resolveEffectiveModules,
} from '../utils/rbac';

const MODULE_GROUPS: Array<'Utama' | 'Operasional' | 'Keuangan' | 'Master Data' | 'Sistem'> = [
  'Utama',
  'Operasional',
  'Keuangan',
  'Master Data',
  'Sistem',
];

export function UserManagementView() {
  const {
    user,
    isSuperAdmin,
    memberUsers,
    updateMemberRules,
  } = useErp();

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | UserRole>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | UserAccountStatus>('ALL');

  const [editingMember, setEditingMember] = useState<UserProfile | null>(null);
  const [draftRole, setDraftRole] = useState<UserRole>('staff');
  const [draftStatus, setDraftStatus] = useState<UserAccountStatus>('active');
  const [draftModules, setDraftModules] = useState<ModuleKey[]>([]);
  const [draftCanApprove, setDraftCanApprove] = useState(false);
  const [draftCanDelete, setDraftCanDelete] = useState(false);
  const [draftNote, setDraftNote] = useState('');
  const [saving, setSaving] = useState(false);

  const stats = useMemo(() => {
    const total = memberUsers.length;
    const active = memberUsers.filter((m) => m.status !== 'suspended').length;
    const suspended = memberUsers.filter((m) => m.status === 'suspended').length;
    const privileged = memberUsers.filter(
      (m) => m.role === 'superadmin' || m.role === 'admin'
    ).length;
    return { total, active, suspended, privileged };
  }, [memberUsers]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return memberUsers.filter((m) => {
      const mStatus: UserAccountStatus = m.status === 'suspended' ? 'suspended' : 'active';
      if (roleFilter !== 'ALL' && m.role !== roleFilter) return false;
      if (statusFilter !== 'ALL' && mStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        (m.displayName || '').toLowerCase().includes(q) ||
        (m.email || '').toLowerCase().includes(q) ||
        (m.departmentNote || '').toLowerCase().includes(q) ||
        (ROLE_PRESETS[m.role]?.label || m.role).toLowerCase().includes(q)
      );
    });
  }, [memberUsers, search, roleFilter, statusFilter]);

  if (!isSuperAdmin) {
    return (
      <div className="bg-white border border-rose-200 rounded-2xl p-10 text-center space-y-3 max-w-lg mx-auto my-8">
        <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-base font-bold text-slate-900">Akses Khusus Superadmin</h2>
        <p className="text-xs text-slate-600 leading-relaxed">
          Menu User Management dan pengaturan rule akses member hanya dapat dibuka oleh akun
          Superadmin.
        </p>
      </div>
    );
  }

  const openRuleModal = (member: UserProfile) => {
    const isBootstrapped = isBootstrappedSuperAdminEmail(member.email);
    const effectiveRole: UserRole = isBootstrapped ? 'superadmin' : member.role || 'staff';
    const effectiveModules = resolveEffectiveModules(member, member.email);

    setEditingMember(member);
    setDraftRole(effectiveRole);
    setDraftStatus(isBootstrapped ? 'active' : member.status || 'active');
    setDraftModules(effectiveModules);
    setDraftCanApprove(
      isBootstrapped ? true : Boolean(member.canApprove ?? ROLE_PRESETS[effectiveRole]?.defaultCanApprove)
    );
    setDraftCanDelete(
      isBootstrapped ? true : Boolean(member.canDelete ?? ROLE_PRESETS[effectiveRole]?.defaultCanDelete)
    );
    setDraftNote(member.departmentNote || '');
  };

  const applyRolePreset = (nextRole: UserRole) => {
    setDraftRole(nextRole);
    const preset = ROLE_PRESETS[nextRole];
    setDraftModules([...preset.defaultModules]);
    setDraftCanApprove(preset.defaultCanApprove);
    setDraftCanDelete(preset.defaultCanDelete);
  };

  const toggleModule = (mod: ModuleKey) => {
    if (draftRole === 'superadmin') return;
    if (mod === 'user_management') return;
    setDraftModules((prev) =>
      prev.includes(mod) ? prev.filter((k) => k !== mod) : [...prev, mod]
    );
  };

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember) return;
    setSaving(true);
    try {
      await updateMemberRules(editingMember.uid, {
        role: draftRole,
        status: draftStatus,
        allowedModules: draftModules,
        canApprove: draftCanApprove,
        canDelete: draftCanDelete,
        departmentNote: draftNote,
      });
      setEditingMember(null);
    } finally {
      setSaving(false);
    }
  };

  const handleQuickToggleStatus = async (member: UserProfile) => {
    if (isBootstrappedSuperAdminEmail(member.email)) return;
    const nextStatus: UserAccountStatus =
      member.status === 'suspended' ? 'active' : 'suspended';
    await updateMemberRules(member.uid, {
      role: member.role,
      status: nextStatus,
      allowedModules: resolveEffectiveModules(member, member.email),
      canApprove: Boolean(member.canApprove),
      canDelete: Boolean(member.canDelete),
      departmentNote: member.departmentNote || '',
    });
  };

  const isEditingBootstrapped = Boolean(
    editingMember && isBootstrappedSuperAdminEmail(editingMember.email)
  );

  return (
    <div className="space-y-5">
      {/* Superadmin Status Banner */}
      <div className="bg-slate-950 text-white rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-purple-500/20 border border-purple-400/30 text-purple-300 flex items-center justify-center shrink-0">
            <Crown className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold">Kontrol Superadmin &amp; Rule Member</h2>
              <span className="px-2.5 py-0.5 rounded-full bg-purple-500 text-white text-[10px] font-extrabold uppercase tracking-wider">
                Superadmin Aktif
              </span>
            </div>
            <p className="text-xs text-slate-300 mt-1">
              Login sebagai <strong className="text-cyan-300">{user?.email || SUPERADMIN_EMAIL}</strong>.
              Atur role jabatan, modul yang boleh dibuka, hak approval, hak hapus, dan status aktif
              setiap member yang login.
            </p>
          </div>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Total Member Login</span>
            <Users className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1.5">
            {stats.total}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Terdaftar via Google Auth</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Akun Aktif</span>
            <UserCheck className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-extrabold font-mono text-emerald-700 mt-1.5">
            {stats.active}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Dapat mengakses sistem ERP</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Superadmin / Owner</span>
            <ShieldCheck className="w-4 h-4 text-purple-500" />
          </div>
          <div className="text-2xl font-extrabold font-mono text-purple-700 mt-1.5">
            {stats.privileged}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Hak kontrol &amp; approval</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Dinonaktifkan</span>
            <UserX className="w-4 h-4 text-rose-500" />
          </div>
          <div className="text-2xl font-extrabold font-mono text-rose-600 mt-1.5">
            {stats.suspended}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Akses ERP dibekukan</div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama member, email login, role, atau catatan divisi..."
            className="w-full pl-10 pr-4 py-2 bg-white border border-slate-200 rounded-full text-xs"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'ALL' | UserRole)}
            className="px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-700"
          >
            <option value="ALL">Semua Role</option>
            {ROLE_ORDER.map((r) => (
              <option key={r} value={r}>
                {ROLE_PRESETS[r].label}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | UserAccountStatus)}
            className="px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-700"
          >
            <option value="ALL">Semua Status</option>
            <option value="active">Aktif</option>
            <option value="suspended">Dinonaktifkan</option>
          </select>
        </div>
      </div>

      {/* Member Directory Table */}
      {filteredMembers.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-xs text-slate-500">
          Belum ada data member login yang sesuai filter. Setiap pengguna yang login via Google
          Sign-In akan otomatis tercatat di daftar ini untuk diatur rule aksesnya oleh Superadmin.
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Member Login</th>
                  <th className="px-4 py-3 font-semibold">Role</th>
                  <th className="px-4 py-3 font-semibold">Rule Akses &amp; Wewenang</th>
                  <th className="px-4 py-3 font-semibold">Login Terakhir</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Pengaturan Rule</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMembers.map((m) => {
                  const isSelf = m.uid === user?.uid;
                  const isBootstrapped = isBootstrappedSuperAdminEmail(m.email);
                  const roleMeta = ROLE_PRESETS[m.role] || ROLE_PRESETS.staff;
                  const effectiveModules = resolveEffectiveModules(m, m.email);
                  const isSuspended = !isBootstrapped && m.status === 'suspended';

                  return (
                    <tr key={m.uid} className="hover:bg-slate-50/80 align-top">
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-3">
                          {m.photoUrl ? (
                            <img
                              src={m.photoUrl}
                              alt={m.displayName}
                              referrerPolicy="no-referrer"
                              className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-slate-900 text-cyan-300 font-bold text-xs flex items-center justify-center shrink-0">
                              {(m.displayName || m.email || 'U').slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-slate-900 truncate">
                                {m.displayName || 'Pengguna ERP'}
                              </span>
                              {isSelf && (
                                <span className="px-1.5 py-0.5 rounded bg-cyan-50 border border-cyan-200 text-cyan-800 text-[10px] font-bold">
                                  Anda
                                </span>
                              )}
                              {isBootstrapped && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 text-[10px] font-bold">
                                  <Crown className="w-2.5 h-2.5" />
                                  Utama
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-slate-600 truncate">
                              {m.email}
                            </div>
                            {m.departmentNote && (
                              <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-xs">
                                Divisi/Catatan: {m.departmentNote}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold ${roleMeta.badgeClass}`}
                        >
                          {m.role === 'superadmin' && <Crown className="w-3 h-3" />}
                          {roleMeta.label}
                        </span>
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-mono text-[11px] font-bold">
                            {effectiveModules.length} / {ALL_MODULE_KEYS.length} Menu
                          </span>
                          {(m.role === 'superadmin' || m.canApprove) && (
                            <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                              Approval ✓
                            </span>
                          )}
                          {(m.role === 'superadmin' || m.canDelete) && (
                            <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
                              Hapus Data ✓
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1 max-w-xs truncate">
                          {effectiveModules.length === ALL_MODULE_KEYS.length
                            ? 'Akses penuh seluruh modul ERP'
                            : effectiveModules.length === 0
                            ? 'Tidak ada akses modul'
                            : effectiveModules
                                .slice(0, 4)
                                .map(
                                  (key) =>
                                    ALL_MODULE_DEFS.find((d) => d.key === key)?.label || key
                                )
                                .join(', ') +
                              (effectiveModules.length > 4
                                ? ` +${effectiveModules.length - 4} lainnya`
                                : '')}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap text-slate-600">
                        <div className="flex items-center gap-1 font-mono text-[11px]">
                          <Clock className="w-3 h-3 text-slate-400" />
                          {m.lastLoginAt
                            ? new Date(m.lastLoginAt).toLocaleString('id-ID', {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })
                            : '-'}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                          Total sesi: {m.loginCount ?? 1}x login
                        </div>
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {isSuspended ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold">
                            <UserX className="w-3 h-3" />
                            Dinonaktifkan
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                            <CheckCircle2 className="w-3 h-3" />
                            Aktif
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openRuleModal(m)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-950 text-white font-semibold hover:bg-slate-800 cursor-pointer"
                          >
                            <Settings2 className="w-3.5 h-3.5 text-cyan-300" />
                            Atur Rule
                          </button>

                          {!isBootstrapped && (
                            <button
                              type="button"
                              onClick={() => handleQuickToggleStatus(m)}
                              title={
                                isSuspended
                                  ? 'Aktifkan kembali akun member'
                                  : 'Nonaktifkan akses member'
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold cursor-pointer ${
                                isSuspended
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                  : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                              }`}
                            >
                              {isSuspended ? 'Aktifkan' : 'Nonaktifkan'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Editor Rule Member */}
      {editingMember && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center shrink-0">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                    Atur Rule Member — {editingMember.displayName}
                  </h3>
                  <p className="text-[11px] font-mono text-slate-500 truncate">
                    {editingMember.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                aria-label="Tutup editor rule"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleSaveRules}
              className="flex-1 overflow-y-auto p-5 space-y-5 text-xs"
            >
              {isEditingBootstrapped && (
                <div className="bg-purple-50 border border-purple-200 rounded-xl p-3 flex items-start gap-2.5 text-purple-900">
                  <ShieldAlert className="w-4 h-4 text-purple-700 shrink-0 mt-0.5" />
                  <div className="text-[11px] leading-relaxed">
                    <strong>Akun Superadmin Utama ({SUPERADMIN_EMAIL})</strong> terkunci pada
                    level Superadmin Aktif dengan akses penuh agar tidak dapat terkunci keluar
                    dari sistem. Anda tetap dapat memperbarui catatan divisi.
                  </div>
                </div>
              )}

              {/* Role & Status */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-slate-800 mb-1.5">
                    Role / Jabatan Sistem
                  </label>
                  <select
                    disabled={isEditingBootstrapped}
                    value={draftRole}
                    onChange={(e) => applyRolePreset(e.target.value as UserRole)}
                    className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl bg-white font-semibold disabled:bg-slate-100"
                  >
                    {ROLE_ORDER.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_PRESETS[r].label}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                    {ROLE_PRESETS[draftRole].description}
                  </p>
                </div>

                <div>
                  <label className="block font-bold text-slate-800 mb-1.5">Status Akun</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={isEditingBootstrapped}
                      onClick={() => setDraftStatus('active')}
                      className={`py-2.5 px-3 rounded-xl border font-bold cursor-pointer disabled:opacity-60 ${
                        draftStatus === 'active'
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                          : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      ✓ Aktif
                    </button>
                    <button
                      type="button"
                      disabled={isEditingBootstrapped}
                      onClick={() => setDraftStatus('suspended')}
                      className={`py-2.5 px-3 rounded-xl border font-bold cursor-pointer disabled:opacity-60 ${
                        draftStatus === 'suspended'
                          ? 'bg-rose-50 border-rose-400 text-rose-800'
                          : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      ✕ Nonaktif
                    </button>
                  </div>
                </div>
              </div>

              {/* Catatan Divisi */}
              <div>
                <label className="block font-bold text-slate-800 mb-1.5">
                  Catatan Divisi / Shift / Penugasan
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={draftNote}
                  onChange={(e) => setDraftNote(e.target.value)}
                  placeholder="Contoh: Tim Sablon Cup Shift Pagi / Admin Purchasing Bahan Baku"
                  className="w-full px-3.5 py-2 border border-slate-200 rounded-xl"
                />
              </div>

              {/* Izin Aksi Khusus */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                <div className="font-bold text-slate-800">Izin Aksi Khusus (Rule Level Data)</div>
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    disabled={isEditingBootstrapped || draftRole === 'superadmin'}
                    checked={draftRole === 'superadmin' ? true : draftCanApprove}
                    onChange={(e) => setDraftCanApprove(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-emerald-600"
                  />
                  <div>
                    <div className="font-semibold text-slate-900">
                      Boleh Melakukan Approval (Owner / Finance / Edit Master Produk)
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Mengaktifkan tombol Approval DP &lt; 50% dan persetujuan perubahan Master
                      Produk.
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    disabled={isEditingBootstrapped || draftRole === 'superadmin'}
                    checked={draftRole === 'superadmin' ? true : draftCanDelete}
                    onChange={(e) => setDraftCanDelete(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-amber-600"
                  />
                  <div>
                    <div className="font-semibold text-slate-900">
                      Boleh Menghapus Data (PO, Purchasing, DO, Transaksi, Master Data)
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Jika dimatikan, member tetap dapat menginput dan memproses namun tidak bisa
                      menghapus catatan.
                    </div>
                  </div>
                </label>
              </div>

              {/* Akses Menu / Modul */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-800">
                      Rule Menu &amp; Modul yang Boleh Diakses ({draftModules.length} terpilih)
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Menu yang tidak dicentang akan disembunyikan dan diblokir untuk member ini.
                    </div>
                  </div>
                  {draftRole !== 'superadmin' && !isEditingBootstrapped && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDraftModules([...NON_SUPERADMIN_MODULE_KEYS])}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px] cursor-pointer"
                      >
                        Pilih Semua
                      </button>
                      <button
                        type="button"
                        onClick={() => setDraftModules([...ROLE_PRESETS[draftRole].defaultModules])}
                        className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 font-semibold text-[11px] cursor-pointer"
                      >
                        Reset Preset
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {MODULE_GROUPS.map((group) => {
                    const mods = ALL_MODULE_DEFS.filter((m) => m.group === group);
                    return (
                      <div
                        key={group}
                        className="border border-slate-200 rounded-xl p-3 space-y-2 bg-white"
                      >
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          {group}
                        </div>
                        <div className="space-y-1.5">
                          {mods.map((mod) => {
                            const isSuperOnly = mod.key === 'user_management';
                            const checked =
                              draftRole === 'superadmin'
                                ? true
                                : !isSuperOnly && draftModules.includes(mod.key);
                            const disabled =
                              isEditingBootstrapped ||
                              draftRole === 'superadmin' ||
                              isSuperOnly;
                            return (
                              <label
                                key={mod.key}
                                className={`flex items-center gap-2 select-none ${
                                  disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  disabled={disabled}
                                  checked={checked}
                                  onChange={() => toggleModule(mod.key)}
                                  className="rounded border-slate-300 text-cyan-600"
                                />
                                <span className="text-xs font-medium text-slate-800">
                                  {mod.label}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingMember(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-slate-950 text-white font-bold hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {saving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  )}
                  Simpan Rule Member
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
