import React, { useRef, useState } from 'react';
import { AlertTriangle, Check, Image as ImageIcon, Trash2, Upload } from 'lucide-react';
import {
  broadcastDynamicBrandingUpdate,
  uploadBrandingAssetToHotStorage,
  useDynamicBranding
} from '../shared/hooks/useDynamicBranding';

interface DynamicBrandingUploadPanelProps {
  mode: 'global' | 'company';
  companyId?: number | null;
  companyName?: string;
}

export function DynamicBrandingUploadPanel({
  mode,
  companyId,
  companyName
}: DynamicBrandingUploadPanelProps) {
  const effectiveCompanyId =
    companyId && Number.isInteger(Number(companyId)) && Number(companyId) > 0
      ? Number(companyId)
      : 1;

  const branding = useDynamicBranding({
    companyId: mode === 'company' ? effectiveCompanyId : null
  });

  const [uploadingField, setUploadingField] = useState<'logo' | 'background' | null>(null);
  const [clearingField, setClearingField] = useState<'logo' | 'background' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const bgInputRef = useRef<HTMLInputElement | null>(null);

  const currentLogoUrl =
    mode === 'global' ? branding.globalLogoUrl : branding.companyLogoUrl;
  const currentBgUrl =
    mode === 'global' ? branding.globalBackgroundUrl : branding.companyBackgroundUrl;

  const persistBrandingField = async (
    field: 'logo' | 'background',
    relativeUrl: string
  ) => {
    const endpoint =
      mode === 'global'
        ? '/api/branding/global'
        : `/api/branding/company/${encodeURIComponent(String(effectiveCompanyId))}`;

    const body =
      mode === 'global'
        ? field === 'logo'
          ? { global_logo_url: relativeUrl }
          : { global_background_url: relativeUrl }
        : field === 'logo'
        ? { company_logo_url: relativeUrl }
        : { company_background_url: relativeUrl };

    const res = await fetch(endpoint, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.ok) {
      throw new Error(json?.erro || 'Nao foi possivel salvar a configuracao de branding.');
    }
    await branding.refresh();
    broadcastDynamicBrandingUpdate({
      mode,
      companyId: mode === 'company' ? effectiveCompanyId : null,
      field
    });
  };

  const handleUploadFile = async (
    field: 'logo' | 'background',
    file: File | undefined
  ) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setFeedback({
        type: 'error',
        text: 'Selecione um arquivo de imagem valido (PNG, JPG, WebP ou SVG).'
      });
      return;
    }

    setUploadingField(field);
    setFeedback(null);
    try {
      const uploaded = await uploadBrandingAssetToHotStorage(file, {
        uploadType: field === 'logo' ? 'brand_logo' : 'brand_background',
        companyId: effectiveCompanyId
      });
      await persistBrandingField(field, uploaded.relativePath);
      setFeedback({
        type: 'success',
        text:
          field === 'logo'
            ? `Logo otimizada no Hot Storage (${uploaded.relativePath}) e salva com sucesso.`
            : `Plano de fundo otimizado no Hot Storage (${uploaded.relativePath}) e salvo com sucesso.`
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Erro ao enviar imagem para o Hot Storage.'
      });
    } finally {
      setUploadingField(null);
      if (field === 'logo' && logoInputRef.current) logoInputRef.current.value = '';
      if (field === 'background' && bgInputRef.current) bgInputRef.current.value = '';
    }
  };

  const handleClearField = async (field: 'logo' | 'background') => {
    setClearingField(field);
    setFeedback(null);
    try {
      await persistBrandingField(field, '');
      setFeedback({
        type: 'success',
        text:
          field === 'logo'
            ? mode === 'global'
              ? 'Logo global removida. O sistema exibira superficie neutra transparente.'
              : 'Logo da empresa removida. Aplicando fallback automatico (Global -> Transparente).'
            : mode === 'global'
            ? 'Plano de fundo global removido. O sistema exibira fundo escuro padrao.'
            : 'Plano de fundo da empresa removido. Aplicando fallback automatico (Global -> Fundo escuro).'
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Erro ao remover imagem.'
      });
    } finally {
      setClearingField(null);
    }
  };

  return (
    <div className="rounded-xl border border-slate-800 bg-gray-900 p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-[#10B981] shrink-0" />
            <h4 className="text-sm font-semibold text-white">
              {mode === 'global'
                ? 'Branding Global do Sistema (Admin Master)'
                : `Identidade Visual da Empresa${companyName ? ` · ${companyName}` : ''}`}
            </h4>
          </div>
          <p className="text-xs text-slate-400">
            {mode === 'global'
              ? 'Define a logo e o plano de fundo padrao de todo o sistema quando uma empresa nao enviar arte propria. Arquivos sao otimizados em WebP no Hot Storage local da VPS.'
              : 'Envie a logo e o plano de fundo exclusivos da sua empresa (Hot Storage local em WebP). Regra White-Label ativa: Empresa -> Padrao Global -> Fundo escuro/transparente.'}
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border text-xs ${
            feedback.type === 'success'
              ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
              : 'border-rose-500/40 bg-rose-950/30 text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {feedback.type === 'success' ? (
              <Check className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span className="truncate">{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[11px] text-slate-400 hover:text-white shrink-0 cursor-pointer"
          >
            Fechar
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-lg border border-slate-800 bg-black p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-100 uppercase tracking-wider">
              {mode === 'global' ? 'Logo Global' : 'Logo da Empresa'}
            </span>
            <span className="text-[10px] font-mono text-slate-400">
              {currentLogoUrl
                ? 'Hot Storage Ativo'
                : mode === 'company' && branding.globalLogoUrl
                ? 'Herdando Global'
                : 'Transparente'}
            </span>
          </div>

          <div className="h-28 rounded-lg border border-slate-800 bg-gray-900/70 flex items-center justify-center p-3 overflow-hidden">
            {currentLogoUrl ? (
              <img
                src={currentLogoUrl}
                alt={mode === 'global' ? 'Logo Global' : 'Logo da Empresa'}
                referrerPolicy="no-referrer"
                className="max-h-full max-w-full object-contain"
              />
            ) : mode === 'company' && branding.globalLogoUrl ? (
              <div className="flex flex-col items-center gap-1.5 opacity-80">
                <img
                  src={branding.globalLogoUrl}
                  alt="Logo Global Herdada"
                  referrerPolicy="no-referrer"
                  className="max-h-14 max-w-[140px] object-contain"
                />
                <span className="text-[10px] text-slate-400">Fallback Global Ativo</span>
              </div>
            ) : (
              <span className="text-xs text-slate-500">Nenhuma logo configurada</span>
            )}
          </div>

          {currentLogoUrl && (
            <div className="text-[10px] font-mono text-slate-400 truncate" title={currentLogoUrl}>
              {currentLogoUrl}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={logoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleUploadFile('logo', e.target.files?.[0])}
            />
            <button
              type="button"
              disabled={uploadingField !== null || clearingField !== null}
              onClick={() => logoInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#10B981] hover:bg-[#34D399] text-[#05100C] text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>
                {uploadingField === 'logo' ? 'Enviando WebP...' : 'Enviar Logo (Hot Storage)'}
              </span>
            </button>
            {currentLogoUrl && (
              <button
                type="button"
                disabled={uploadingField !== null || clearingField !== null}
                onClick={() => handleClearField('logo')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-500/40 bg-rose-950/25 hover:bg-rose-950/45 text-rose-200 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{clearingField === 'logo' ? 'Removendo...' : 'Remover'}</span>
              </button>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-black p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-100 uppercase tracking-wider">
              {mode === 'global' ? 'Background Global' : 'Background da Empresa'}
            </span>
            <span className="text-[10px] font-mono text-slate-400">
              {currentBgUrl
                ? 'Hot Storage Ativo'
                : mode === 'company' && branding.globalBackgroundUrl
                ? 'Herdando Global'
                : 'Fundo Escuro Padrao'}
            </span>
          </div>

          <div
            className="h-28 rounded-lg border border-slate-800 bg-gray-900 flex items-center justify-center p-3 overflow-hidden relative"
            style={
              currentBgUrl || (mode === 'company' && branding.globalBackgroundUrl)
                ? {
                    backgroundImage: `linear-gradient(180deg, rgba(0,0,0,0.45), rgba(0,0,0,0.65)), url(${
                      currentBgUrl || branding.globalBackgroundUrl
                    })`,
                    backgroundSize: 'cover',
                    backgroundPosition: 'center'
                  }
                : undefined
            }
          >
            {currentBgUrl ? (
              <span className="px-2.5 py-1 rounded bg-black/75 border border-slate-700 text-[11px] font-medium text-slate-100">
                Imagem de Fundo Ativa
              </span>
            ) : mode === 'company' && branding.globalBackgroundUrl ? (
              <span className="px-2.5 py-1 rounded bg-black/75 border border-slate-700 text-[11px] font-medium text-slate-300">
                Herdando Background Global
              </span>
            ) : (
              <span className="text-xs text-slate-500">Fundo escuro neutro (sem imagem)</span>
            )}
          </div>

          {currentBgUrl && (
            <div className="text-[10px] font-mono text-slate-400 truncate" title={currentBgUrl}>
              {currentBgUrl}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={bgInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleUploadFile('background', e.target.files?.[0])}
            />
            <button
              type="button"
              disabled={uploadingField !== null || clearingField !== null}
              onClick={() => bgInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#10B981] hover:bg-[#34D399] text-[#05100C] text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>
                {uploadingField === 'background'
                  ? 'Enviando WebP...'
                  : 'Enviar Background (Hot Storage)'}
              </span>
            </button>
            {currentBgUrl && (
              <button
                type="button"
                disabled={uploadingField !== null || clearingField !== null}
                onClick={() => handleClearField('background')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-500/40 bg-rose-950/25 hover:bg-rose-950/45 text-rose-200 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{clearingField === 'background' ? 'Removendo...' : 'Remover'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
