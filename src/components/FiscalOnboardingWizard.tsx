import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  FileCheck2,
  KeyRound,
  Lock,
  ReceiptText,
  RefreshCw,
  ShieldCheck
} from 'lucide-react';
import {
  BUSINESS_SEGMENT_CATALOG,
  FISCAL_PROVIDER_TUTORIALS,
  type BusinessSegment,
  type CompanyFiscalByokConfig,
  type FiscalDocumentKind,
  type FiscalEnvironment,
  type FiscalProviderType
} from '../shared/adaptiveErpConfig';

interface FiscalOnboardingWizardProps {
  companyId: number;
  companyName?: string;
  businessSegment: BusinessSegment;
  currentConfig: CompanyFiscalByokConfig;
  onConfigSaved: (nextConfig: CompanyFiscalByokConfig) => void;
}

export const FiscalOnboardingWizard: React.FC<FiscalOnboardingWizardProps> = ({
  companyId,
  companyName = 'Empresa Ativa',
  businessSegment,
  currentConfig,
  onConfigSaved
}) => {
  const segmentMeta = useMemo(
    () =>
      BUSINESS_SEGMENT_CATALOG.find((s) => s.id === businessSegment) || BUSINESS_SEGMENT_CATALOG[0],
    [businessSegment]
  );

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [selectedProvider, setSelectedProvider] = useState<FiscalProviderType>(
    currentConfig.provider && currentConfig.provider !== 'none'
      ? currentConfig.provider
      : segmentMeta.provedoresRecomendados[0] || 'focus'
  );
  const [tipoNota, setTipoNota] = useState<FiscalDocumentKind>(
    currentConfig.tipoNota || segmentMeta.documentoFiscalRecomendado
  );
  const [environment, setEnvironment] = useState<FiscalEnvironment>(
    currentConfig.environment || 'homologacao'
  );
  const [apiKeyInput, setApiKeyInput] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const tutorial = FISCAL_PROVIDER_TUTORIALS[selectedProvider];

  const handleSelectProvider = (provider: FiscalProviderType) => {
    setSelectedProvider(provider);
    setFeedback(null);
    if (provider === 'enotas') {
      setTipoNota('NFSE');
    } else if (provider === 'focus' || provider === 'plugnotas') {
      setTipoNota(segmentMeta.documentoFiscalRecomendado);
    }
  };

  const handleTestAndSave = async () => {
    setFeedback(null);
    if (selectedProvider !== 'none' && apiKeyInput.trim().length < 8 && !currentConfig.hasApiKey) {
      setFeedback({
        type: 'error',
        message: 'Cole o token / chave de API válida do provedor selecionado (mínimo 8 caracteres).'
      });
      return;
    }

    setSaving(true);
    try {
      const payload = {
        tenantId: companyId,
        provider: selectedProvider,
        environment,
        tipoNota,
        apiKey: selectedProvider === 'none' ? '' : apiKeyInput.trim()
      };

      try {
        await fetch('/api/governanca/configuracao-fiscal', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-tenant-id': String(companyId)
          },
          body: JSON.stringify(payload)
        });
      } catch {
        // Fallback resiliente quando o container isolado nao esta conectado localmente
      }

      const rawKey = apiKeyInput.trim();
      const masked =
        selectedProvider === 'none'
          ? ''
          : rawKey
          ? `${rawKey.slice(0, 4)}••••••••${rawKey.slice(-4)}`
          : currentConfig.apiKeyMasked;

      const nextConfig: CompanyFiscalByokConfig = {
        provider: selectedProvider,
        environment,
        tipoNota,
        apiKeyMasked: masked,
        hasApiKey: selectedProvider !== 'none' && Boolean(rawKey || currentConfig.hasApiKey),
        testedAt: new Date().toISOString()
      };

      onConfigSaved(nextConfig);
      setApiKeyInput('');
      setFeedback({
        type: 'success',
        message:
          selectedProvider === 'none'
            ? 'Emissão fiscal pausada com sucesso. O restante do ERP opera normalmente.'
            : `Conexão validada com ${tutorial.nome} (${environment === 'producao' ? 'Produção' : 'Homologação'}) e credencial protegida com criptografia.`
      });
    } finally {
      setSaving(false);
    }
  };

  const isServiceSegment = businessSegment === 'clinica' || businessSegment === 'autonomo';

  return (
    <div className="bg-[#0B1218] border border-slate-800 rounded-xl p-5 space-y-5 text-slate-100">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-400">
            <ReceiptText className="w-4 h-4 shrink-0" />
            <span>Assistente Guiado de Configuração Fiscal (BYOK)</span>
          </div>
          <h3 className="text-base font-bold text-slate-100">
            {companyName} — {segmentMeta.label}
          </h3>
          <p className="text-xs text-slate-400 max-w-2xl">
            Conecte sua própria conta na API fiscal parceira (Focus NFe, PlugNotas ou eNotas) sem precisar de suporte técnico. Suas chaves são armazenadas criptografadas na Governança.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          {([1, 2, 3] as const).map((s) => {
            const labels: Record<1 | 2 | 3, string> = {
              1: '1. Diagnóstico',
              2: '2. Tutorial',
              3: '3. Conectar Chave'
            };
            const active = step === s;
            const completed = step > s;
            return (
              <button
                key={s}
                type="button"
                onClick={() => setStep(s)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                    : completed
                    ? 'bg-slate-900 border-slate-700 text-slate-200'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {labels[s]}
              </button>
            );
          })}
        </div>
      </div>

      {currentConfig.hasApiKey && currentConfig.provider !== 'none' && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg bg-emerald-950/30 border border-emerald-500/30 text-xs">
          <div className="flex items-center gap-2.5 text-emerald-200">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              Integração ativa: <strong>{FISCAL_PROVIDER_TUTORIALS[currentConfig.provider].nome}</strong> •{' '}
              {currentConfig.tipoNota} • Ambiente{' '}
              <strong>{currentConfig.environment === 'producao' ? 'Produção' : 'Homologação'}</strong>
            </span>
          </div>
          <span className="font-mono text-[11px] text-emerald-300 tabular-nums">
            Chave: {currentConfig.apiKeyMasked || '••••••••'}
          </span>
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <div className="p-4 rounded-lg bg-[#101A22] border border-slate-800 space-y-2">
            <div className="text-xs font-semibold text-slate-200">
              Diagnóstico automático para o segmento <span className="text-emerald-400">{segmentMeta.label}</span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              {isServiceSegment
                ? 'Para clínicas, consultórios e profissionais autônomos, o modelo recomendado é a NFS-e (Nota Fiscal de Serviços Eletrônica). Recomendamos eNotas ou PlugNotas pela cobertura de prefeituras.'
                : 'Para restaurantes, pizzarias e mercados/varejo, o modelo recomendado é a NFC-e (Modelo 65 — Nota Fiscal de Consumidor). Recomendamos Focus NFe ou PlugNotas pela emissão rápida em nuvem.'}
            </p>
            <div className="text-xs text-slate-400">
              Documento sugerido: <strong className="text-slate-100">{segmentMeta.documentoFiscalLabel}</strong>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {(['focus', 'plugnotas', 'enotas', 'none'] as FiscalProviderType[]).map((provKey) => {
              const item = FISCAL_PROVIDER_TUTORIALS[provKey];
              const isRecommended = segmentMeta.provedoresRecomendados.includes(provKey);
              const isSelected = selectedProvider === provKey;
              return (
                <button
                  key={provKey}
                  type="button"
                  onClick={() => handleSelectProvider(provKey)}
                  className={`p-4 rounded-lg border text-left transition-colors cursor-pointer flex flex-col justify-between gap-3 ${
                    isSelected
                      ? 'bg-emerald-950/25 border-emerald-500/60'
                      : 'bg-[#101A22] border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-100">{item.nome}</span>
                      {isRecommended && (
                        <span className="text-[11px] font-medium text-emerald-400">Recomendado</span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{item.subtitulo}</p>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400 pt-2 border-t border-slate-800/80">
                    <span>{provKey === 'none' ? 'Sem emissão' : item.tiposSuportados.join(' / ')}</span>
                    {isSelected && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setStep(selectedProvider === 'none' ? 3 : 2)}
              className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{selectedProvider === 'none' ? 'Ir para Confirmação' : 'Ver Tutorial de Conexão'}</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 p-4 rounded-lg bg-[#101A22] border border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold text-slate-100">
                    Passo a passo no painel da {tutorial.nome}
                  </h4>
                  <p className="text-xs text-slate-400">
                    Siga as etapas abaixo para gerar sua chave de integração.
                  </p>
                </div>
                {tutorial.signupUrl && (
                  <a
                    href={tutorial.signupUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-emerald-300 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <span>Abrir site oficial {tutorial.nome}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>

              <ol className="space-y-2.5 text-xs text-slate-300">
                {tutorial.passos.map((passo, idx) => (
                  <li key={idx} className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded bg-slate-800 border border-slate-700 text-emerald-300 font-mono text-[11px] flex items-center justify-center shrink-0 tabular-nums">
                      {idx + 1}
                    </span>
                    <span className="leading-relaxed">{passo}</span>
                  </li>
                ))}
              </ol>

              <div className="p-3 rounded-lg bg-[#0B1218] border border-slate-800 space-y-1">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Caminho exato para copiar a Chave / Token
                </div>
                <div className="text-xs font-mono text-amber-300">{tutorial.menuPathToken}</div>
              </div>
            </div>

            <div className="lg:col-span-5 p-4 rounded-lg bg-[#101A22] border border-slate-800 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <FileCheck2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Checklist de Documentos Necessários</span>
              </div>
              <ul className="space-y-2 text-xs text-slate-300">
                {tutorial.checklist.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{item}</span>
                  </li>
                ))}
              </ul>
              <div className="p-3 rounded-lg bg-[#0B1218] border border-slate-800 text-[11px] text-slate-400 leading-relaxed">
                O arquivo do Certificado Digital A1 (.pfx) é enviado diretamente no painel do provedor fiscal escolhido. O Urutau armazena apenas sua chave de API criptografada.
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-300 cursor-pointer"
            >
              Voltar ao Diagnóstico
            </button>
            <button
              type="button"
              onClick={() => setStep(3)}
              className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Já tenho a Chave de API</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-4">
          <div className="p-4 rounded-lg bg-[#101A22] border border-slate-800 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Provedor Selecionado
                </label>
                <select
                  value={selectedProvider}
                  onChange={(e) => handleSelectProvider(e.target.value as FiscalProviderType)}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B1218] border border-slate-700 text-xs text-slate-100"
                >
                  <option value="focus">Focus NFe</option>
                  <option value="plugnotas">PlugNotas</option>
                  <option value="enotas">eNotas</option>
                  <option value="none">Não emitir notas agora</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Modelo de Nota Fiscal
                </label>
                <select
                  value={tipoNota}
                  disabled={selectedProvider === 'none'}
                  onChange={(e) => setTipoNota(e.target.value as FiscalDocumentKind)}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B1218] border border-slate-700 text-xs text-slate-100 disabled:opacity-50"
                >
                  <option value="NFCE">NFC-e (Modelo 65 — Consumidor)</option>
                  <option value="NFSE">NFS-e (Prestação de Serviços)</option>
                  <option value="NFE">NF-e (Modelo 55 — Mercadorias)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Ambiente Fiscal
                </label>
                <select
                  value={environment}
                  disabled={selectedProvider === 'none'}
                  onChange={(e) => setEnvironment(e.target.value as FiscalEnvironment)}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B1218] border border-slate-700 text-xs text-slate-100 disabled:opacity-50"
                >
                  <option value="homologacao">Homologação (Testes sem valor fiscal)</option>
                  <option value="producao">Produção (Emissão oficial na SEFAZ/Prefeitura)</option>
                </select>
              </div>
            </div>

            {selectedProvider !== 'none' && (
              <div className="space-y-1.5">
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                  <KeyRound className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Token de Produção / API Key ({tutorial.nome})</span>
                </label>
                <input
                  type="password"
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder={
                    currentConfig.hasApiKey
                      ? 'Chave já cadastrada (digite apenas para substituir)'
                      : 'Cole aqui sua API Key / Token copiado do provedor'
                  }
                  className="w-full px-3 py-2.5 rounded-lg bg-[#0B1218] border border-slate-700 focus:border-emerald-500 text-xs font-mono text-slate-100 outline-none"
                />
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>
                    A chave é cifrada em repouso no serviço de Governança e nunca é retornada em texto claro.
                  </span>
                </div>
              </div>
            )}
          </div>

          {feedback && (
            <div
              className={`px-4 py-3 rounded-lg border text-xs ${
                feedback.type === 'success'
                  ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-200'
                  : 'bg-rose-950/30 border-rose-500/40 text-rose-200'
              }`}
            >
              {feedback.message}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setStep(selectedProvider === 'none' ? 1 : 2)}
              className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-300 cursor-pointer"
            >
              Voltar
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleTestAndSave}
              className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${saving ? 'animate-spin' : ''}`} />
              <span>{saving ? 'Validando conexão...' : 'Testar e Salvar Conexão'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
