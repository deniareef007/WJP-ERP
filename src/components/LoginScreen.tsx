import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  RefreshCw,
  User,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { fetchSupabaseAuthSettings } from '../lib/supabase';
import { CompanyLogo } from './CompanyLogo';

export function LoginScreen() {
  const { signInWithEmail, signUpWithEmail, resendConfirmationEmail, signInWithGoogle } = useErp();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [showResendAction, setShowResendAction] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [emailConfirmRequired, setEmailConfirmRequired] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchSupabaseAuthSettings().then((settings) => {
      if (!active) return;
      setGoogleEnabled(settings.googleEnabled);
      setEmailConfirmRequired(settings.emailConfirmRequired);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setShowResendAction(false);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        const res = await signInWithEmail(email, password);
        if (!res.ok && res.error) {
          setErrorMsg(res.error);
          if (res.unconfirmedEmail) {
            setShowResendAction(true);
          }
        }
      } else {
        const res = await signUpWithEmail(email, password, displayName);
        if (!res.ok && res.error) {
          setErrorMsg(res.error);
        } else if (res.needsEmailConfirmation) {
          setInfoMsg(
            'Akun berhasil didaftarkan, tetapi Supabase masih menunggu konfirmasi email. Cek inbox/folder Spam Anda — atau matikan "Confirm email" di Supabase Dashboard → Authentication → Providers → Email agar bisa langsung masuk.'
          );
          setShowResendAction(true);
          setMode('login');
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (!email.trim() || resending) return;
    setResending(true);
    setErrorMsg(null);
    try {
      const res = await resendConfirmationEmail(email);
      if (res.ok) {
        setInfoMsg(
          `Email verifikasi dikirim ulang ke ${email.trim().toLowerCase()}. Periksa inbox atau folder Spam Anda.`
        );
      } else if (res.error) {
        setErrorMsg(res.error);
      }
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm space-y-6">
        <div className="flex flex-col items-center gap-2 text-center">
          <CompanyLogo variant="light" crop="full" className="w-40 h-auto mx-auto" />
          <div className="text-xs font-semibold text-cyan-700 mt-1">
            WinataERP · erp.wjp.co.id
          </div>
          <p className="text-[11px] text-slate-500">
            Sistem Manajemen Produksi &amp; Kemasan
          </p>
        </div>

        {/* Tab Masuk / Daftar Akun */}
        <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-xl text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setErrorMsg(null);
            }}
            className={`py-2 rounded-lg transition-colors cursor-pointer ${
              mode === 'login'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Masuk
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setErrorMsg(null);
              setInfoMsg(null);
              setShowResendAction(false);
            }}
            className={`py-2 rounded-lg transition-colors cursor-pointer ${
              mode === 'register'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Daftar Akun
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 leading-snug space-y-2">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
            {showResendAction && email.trim() && (
              <button
                type="button"
                onClick={() => void handleResend()}
                disabled={resending}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-700 text-[11px] font-semibold hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${resending ? 'animate-spin' : ''}`} />
                {resending ? 'Mengirim ulang...' : 'Kirim Ulang Email Verifikasi'}
              </button>
            )}
          </div>
        )}

        {infoMsg && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 leading-snug space-y-2">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{infoMsg}</span>
            </div>
            {showResendAction && email.trim() && (
              <button
                type="button"
                onClick={() => void handleResend()}
                disabled={resending}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-emerald-200 text-emerald-800 text-[11px] font-semibold hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${resending ? 'animate-spin' : ''}`} />
                {resending ? 'Mengirim ulang...' : 'Kirim Ulang Email Verifikasi'}
              </button>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'register' && (
            <div className="space-y-1">
              <label htmlFor="erp-name" className="block text-xs font-semibold text-slate-700">
                Nama Lengkap
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="erp-name"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Contoh: Deni / Topan"
                  maxLength={120}
                  required
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="erp-email" className="block text-xs font-semibold text-slate-700">
              Email
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="erp-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nama@gmail.com"
                required
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="erp-password" className="block text-xs font-semibold text-slate-700">
              Kata Sandi
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="erp-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimal 6 karakter"
                minLength={6}
                required
                className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 disabled:opacity-60 transition-colors cursor-pointer"
          >
            {submitting
              ? mode === 'login'
                ? 'Memeriksa akun...'
                : 'Mendaftarkan akun...'
              : mode === 'login'
              ? 'Masuk ke WinataERP'
              : 'Buat Akun Baru'}
          </button>
        </form>

        {googleEnabled && (
          <>
            <div className="relative flex items-center py-0.5">
              <div className="flex-1 border-t border-slate-200" />
              <span className="px-3 text-[11px] font-medium text-slate-400">atau</span>
              <div className="flex-1 border-t border-slate-200" />
            </div>

            <button
              type="button"
              onClick={signInWithGoogle}
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-60"
            >
              <Mail className="w-4 h-4 text-slate-500" />
              Login dengan Google
            </button>
          </>
        )}

        <p className="text-[11px] text-center text-slate-400 leading-relaxed">
          {mode === 'register' && emailConfirmRequired
            ? 'Setelah mendaftar, cek email konfirmasi (termasuk Spam), atau nonaktifkan "Confirm email" di Supabase Dashboard → Authentication → Providers → Email agar bisa langsung login.'
            : 'Baru migrasi ke Supabase? Gunakan tab Daftar Akun sekali dengan email yang sama agar role & akses Superadmin otomatis aktif.'}
        </p>
      </div>
    </div>
  );
}
