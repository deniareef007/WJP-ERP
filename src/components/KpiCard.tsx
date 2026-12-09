import { ReactNode } from 'react';

export type KpiTone =
  | 'slate'
  | 'blue'
  | 'indigo'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'purple'
  | 'cyan';

interface KpiCardProps {
  label: string;
  value: string;
  tone?: KpiTone;
  icon?: ReactNode;
}

const TONE_STYLES: Record<
  KpiTone,
  { card: string; label: string; value: string; icon: string }
> = {
  slate: {
    card: 'bg-slate-50 border-slate-200 hover:border-slate-300',
    label: 'text-slate-600',
    value: 'text-slate-900',
    icon: 'bg-white text-slate-600 border border-slate-200/80',
  },
  blue: {
    card: 'bg-blue-50/75 border-blue-200/80 hover:border-blue-300',
    label: 'text-blue-700',
    value: 'text-blue-950',
    icon: 'bg-blue-100/90 text-blue-700',
  },
  indigo: {
    card: 'bg-indigo-50/75 border-indigo-200/80 hover:border-indigo-300',
    label: 'text-indigo-700',
    value: 'text-indigo-950',
    icon: 'bg-indigo-100/90 text-indigo-700',
  },
  emerald: {
    card: 'bg-emerald-50/75 border-emerald-200/80 hover:border-emerald-300',
    label: 'text-emerald-700',
    value: 'text-emerald-950',
    icon: 'bg-emerald-100/90 text-emerald-700',
  },
  amber: {
    card: 'bg-amber-50/75 border-amber-200/80 hover:border-amber-300',
    label: 'text-amber-800',
    value: 'text-amber-950',
    icon: 'bg-amber-100/90 text-amber-700',
  },
  rose: {
    card: 'bg-rose-50/75 border-rose-200/80 hover:border-rose-300',
    label: 'text-rose-700',
    value: 'text-rose-950',
    icon: 'bg-rose-100/90 text-rose-700',
  },
  purple: {
    card: 'bg-purple-50/75 border-purple-200/80 hover:border-purple-300',
    label: 'text-purple-700',
    value: 'text-purple-950',
    icon: 'bg-purple-100/90 text-purple-700',
  },
  cyan: {
    card: 'bg-cyan-50/75 border-cyan-200/80 hover:border-cyan-300',
    label: 'text-cyan-800',
    value: 'text-cyan-950',
    icon: 'bg-cyan-100/90 text-cyan-700',
  },
};

export function KpiCard({ label, value, tone = 'slate', icon }: KpiCardProps) {
  const style = TONE_STYLES[tone];

  return (
    <div
      className={`font-penawaran rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-2.5 transition-colors duration-150 ${style.card}`}
    >
      <div className="min-w-0 flex-1">
        <div
          title={label}
          className={`text-[11px] font-semibold leading-tight truncate ${style.label}`}
        >
          {label}
        </div>
        <div
          title={value}
          className={`text-sm font-bold font-mono tabular-nums tracking-tight leading-snug mt-0.5 truncate ${style.value}`}
        >
          {value}
        </div>
      </div>
      {icon && (
        <div
          aria-hidden="true"
          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${style.icon}`}
        >
          {icon}
        </div>
      )}
    </div>
  );
}
