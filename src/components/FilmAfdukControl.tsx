import { CheckCircle2, Clock, Film, Loader2 } from 'lucide-react';
import { FilmAfdukStatus } from '../types/erp';
import { FILM_AFDUK_ORDER, FILM_AFDUK_STATUS_META } from '../utils/praCetak';

interface FilmAfdukControlProps {
  status: FilmAfdukStatus;
  onChange: (next: FilmAfdukStatus) => void | Promise<void>;
  disabled?: boolean;
  busy?: boolean;
  size?: 'xs' | 'sm' | 'md';
  showHeader?: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export function FilmAfdukControl({
  status,
  onChange,
  disabled = false,
  busy = false,
  size = 'sm',
  showHeader = false,
  updatedAt,
  updatedBy,
}: FilmAfdukControlProps) {
  const currentMeta = FILM_AFDUK_STATUS_META[status];

  const renderIcon = (step: FilmAfdukStatus, cls: string) => {
    if (step === 'waiting_film') return <Clock className={cls} />;
    if (step === 'processing_film') return <Film className={cls} />;
    return <CheckCircle2 className={cls} />;
  };

  const btnPadding =
    size === 'md'
      ? 'px-2.5 py-2 text-[11px]'
      : size === 'sm'
      ? 'px-2 py-1 text-[10px]'
      : 'px-1.5 py-0.5 text-[10px]';

  const iconCls = size === 'md' ? 'w-3.5 h-3.5 shrink-0' : 'w-3 h-3 shrink-0';

  return (
    <div className="space-y-1.5">
      {showHeader && (
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold ${currentMeta.badgeClass}`}
          >
            {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : renderIcon(status, 'w-3 h-3')}
            {currentMeta.label}
          </span>
          {(updatedAt || updatedBy) && (
            <span className="text-[10px] text-slate-500 truncate">
              {updatedBy ? `${updatedBy}` : ''}
              {updatedBy && updatedAt ? ' · ' : ''}
              {updatedAt || ''}
            </span>
          )}
        </div>
      )}

      <div
        role="group"
        aria-label="Kontrol status pembuatan film / afduk"
        className={`grid grid-cols-3 gap-1 ${size === 'md' ? 'w-full' : ''}`}
      >
        {FILM_AFDUK_ORDER.map((step) => {
          const stepMeta = FILM_AFDUK_STATUS_META[step];
          const isActive = status === step;
          return (
            <button
              key={step}
              type="button"
              disabled={disabled || busy || isActive}
              onClick={() => void onChange(step)}
              title={stepMeta.label}
              className={`inline-flex items-center justify-center gap-1 rounded-lg border font-semibold transition-colors whitespace-nowrap truncate ${btnPadding} ${
                isActive
                  ? `${stepMeta.activeBtnClass} cursor-default`
                  : `${stepMeta.idleBtnClass} cursor-pointer disabled:opacity-50`
              }`}
            >
              {busy && isActive ? (
                <Loader2 className={`${iconCls} animate-spin`} />
              ) : (
                renderIcon(step, iconCls)
              )}
              <span className="truncate">{stepMeta.shortLabel}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
