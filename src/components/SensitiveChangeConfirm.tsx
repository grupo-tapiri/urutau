import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, ShieldAlert, ShieldCheck, X } from 'lucide-react';

export interface SensitiveChangeDiffItem {
  label: string;
  before: string;
  after: string;
  tone?: 'neutral' | 'grant' | 'revoke' | 'danger';
}

export interface SensitiveChangeConfirmOptions {
  title: string;
  targetName?: string;
  summary?: string;
  severity?: 'normal' | 'warning' | 'danger';
  changes: SensitiveChangeDiffItem[];
  confirmLabel?: string;
  cancelLabel?: string;
  requirePhrase?: string;
}

interface PendingConfirmation {
  options: SensitiveChangeConfirmOptions;
  resolve: (confirmed: boolean) => void;
}

type ConfirmListener = (pending: PendingConfirmation | null) => void;

let currentPending: PendingConfirmation | null = null;
const listeners = new Set<ConfirmListener>();

function notifyListeners() {
  listeners.forEach((fn) => fn(currentPending));
}

export function requestSensitiveChangeConfirm(
  options: SensitiveChangeConfirmOptions
): Promise<boolean> {
  if (currentPending) {
    currentPending.resolve(false);
    currentPending = null;
  }
  return new Promise<boolean>((resolve) => {
    currentPending = { options, resolve };
    notifyListeners();
  });
}

function settleCurrent(result: boolean) {
  if (!currentPending) return;
  const resolver = currentPending.resolve;
  currentPending = null;
  notifyListeners();
  resolver(result);
}

export function formatCurrencyBR(value: any): string {
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return 'R$ 0,00';
  return num.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function formatDisplayValue(value: any, fallback = 'Não definido'): string {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  if (Array.isArray(value)) {
    const cleaned = value.map((v) => String(v ?? '').trim()).filter(Boolean);
    return cleaned.length > 0 ? cleaned.join(', ') : fallback;
  }
  const str = String(value).trim();
  return str.length > 0 ? str : fallback;
}

export interface DiffFieldSpec<T = any> {
  label: string;
  getValue: (obj: T) => any;
  format?: (val: any) => string;
  tone?: 'neutral' | 'grant' | 'revoke' | 'danger';
}

export function buildFieldDiffs<T = any>(
  beforeObj: T | null | undefined,
  afterObj: T,
  fields: DiffFieldSpec<T>[],
  options?: { isNewRecord?: boolean }
): SensitiveChangeDiffItem[] {
  const isNew = options?.isNewRecord ?? !beforeObj;
  const diffs: SensitiveChangeDiffItem[] = [];

  for (const field of fields) {
    const fmt = field.format || ((v: any) => formatDisplayValue(v));
    const afterRaw = field.getValue(afterObj);
    const afterText = fmt(afterRaw);

    if (isNew) {
      if (afterText && afterText !== 'Não definido') {
        diffs.push({
          label: field.label,
          before: 'Novo registro',
          after: afterText,
          tone: field.tone || 'grant'
        });
      }
      continue;
    }

    const beforeRaw = beforeObj ? field.getValue(beforeObj) : undefined;
    const beforeText = fmt(beforeRaw);

    if (beforeText !== afterText) {
      diffs.push({
        label: field.label,
        before: beforeText,
        after: afterText,
        tone: field.tone || 'neutral'
      });
    }
  }

  return diffs;
}

export const SensitiveChangeConfirmHost: React.FC = () => {
  const [pending, setPending] = useState<PendingConfirmation | null>(currentPending);
  const [typedPhrase, setTypedPhrase] = useState('');

  useEffect(() => {
    const listener: ConfirmListener = (next) => {
      setPending(next);
      setTypedPhrase('');
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!pending) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        settleCurrent(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pending]);

  if (!pending) return null;

  const {
    title,
    targetName,
    summary,
    severity = 'normal',
    changes,
    confirmLabel = 'Confirmar alteração',
    cancelLabel = 'Cancelar',
    requirePhrase
  } = pending.options;

  const phraseNormalized = requirePhrase ? requirePhrase.trim().toUpperCase() : '';
  const phraseMatches = !phraseNormalized || typedPhrase.trim().toUpperCase() === phraseNormalized;

  const HeaderIcon = severity === 'danger' ? ShieldAlert : severity === 'warning' ? AlertTriangle : ShieldCheck;

  const iconColorClass =
    severity === 'danger'
      ? 'text-rose-400'
      : severity === 'warning'
      ? 'text-amber-400'
      : 'text-emerald-400';

  const confirmBtnClass =
    severity === 'danger'
      ? 'bg-rose-600 hover:bg-rose-500 text-white border-rose-500/60'
      : severity === 'warning'
      ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 border-amber-400/60'
      : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 border-emerald-400/60';

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={() => settleCurrent(false)}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="w-full max-w-xl bg-[#10131A] border border-slate-800 rounded-xl shadow-2xl flex flex-col max-h-[86vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-800/90 flex items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <HeaderIcon className={`w-4 h-4 shrink-0 ${iconColorClass}`} />
              <h2 className="text-sm font-semibold text-slate-100 truncate">{title}</h2>
            </div>
            {targetName && (
              <p className="text-xs text-slate-400 truncate">{targetName}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => settleCurrent(false)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] transition-colors shrink-0 cursor-pointer"
            aria-label="Cancelar e fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-4 overflow-y-auto">
          {summary && (
            <p className="text-xs text-slate-300 leading-relaxed">{summary}</p>
          )}

          <div className="border border-slate-800/90 rounded-lg overflow-hidden bg-[#0B0D12]">
            <div className="grid grid-cols-[minmax(110px,1.1fr)_1fr_1fr] gap-3 px-3.5 py-2 border-b border-slate-800/90 text-[11px] font-medium text-slate-400">
              <span>Campo</span>
              <span>Antes</span>
              <span>Depois</span>
            </div>

            {changes.length === 0 ? (
              <div className="px-3.5 py-5 text-xs text-slate-400 text-center">
                Nenhuma diferença nos campos principais foi detectada. Confirme apenas se deseja regravar o registro.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/70">
                {changes.map((item, idx) => {
                  const afterColorClass =
                    item.tone === 'danger'
                      ? 'text-rose-300 font-medium'
                      : item.tone === 'revoke'
                      ? 'text-amber-300 font-medium'
                      : item.tone === 'grant'
                      ? 'text-emerald-300 font-medium'
                      : 'text-slate-100 font-medium';

                  return (
                    <div
                      key={`${item.label}-${idx}`}
                      className="grid grid-cols-[minmax(110px,1.1fr)_1fr_1fr] gap-3 px-3.5 py-2.5 text-xs items-start"
                    >
                      <span className="text-slate-300 font-medium break-words">
                        {item.label}
                      </span>
                      <span className="text-slate-400 font-mono tabular-nums break-words line-through decoration-slate-600/80">
                        {item.before}
                      </span>
                      <span className={`font-mono tabular-nums break-words inline-flex items-start gap-1.5 ${afterColorClass}`}>
                        <ArrowRight className="w-3.5 h-3.5 shrink-0 mt-0.5 opacity-70" />
                        <span>{item.after}</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {requirePhrase && (
            <div className="space-y-2 pt-1">
              <label className="block text-xs text-slate-300">
                Para confirmar esta ação crítica, digite{' '}
                <span className="font-mono font-semibold text-rose-300">{phraseNormalized}</span>{' '}
                abaixo:
              </label>
              <input
                type="text"
                value={typedPhrase}
                onChange={(e) => setTypedPhrase(e.target.value)}
                placeholder={phraseNormalized}
                autoFocus
                className="w-full px-3 py-2 rounded-lg bg-[#0B0D12] border border-slate-700 text-xs font-mono text-white placeholder:text-slate-600 focus:outline-none focus:border-rose-400"
              />
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-800/90 bg-[#0D1017] flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={() => settleCurrent(false)}
            className="px-4 py-2 rounded-lg border border-slate-700 text-xs font-medium text-slate-300 hover:text-white hover:bg-white/[0.04] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={!phraseMatches}
            onClick={() => settleCurrent(true)}
            className={`px-4 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              phraseMatches
                ? `${confirmBtnClass} cursor-pointer`
                : 'bg-slate-800 border-slate-700 text-slate-500 cursor-not-allowed'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
