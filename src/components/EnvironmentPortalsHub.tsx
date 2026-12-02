import React from 'react';
import {
  Briefcase,
  Building2,
  Check,
  ReceiptText,
  SlidersHorizontal,
  UserCheck
} from 'lucide-react';
import {
  ADAPTIVE_MODULE_METADATA,
  BUSINESS_SEGMENT_CATALOG,
  DEFAULT_MODULES_BY_SEGMENT,
  type AdaptiveModuleId,
  type AdaptiveTenantProfileState,
  type BusinessSegment,
  type WorkerCompanyMembershipView,
  type WorkspacePortalContext
} from '../shared/adaptiveErpConfig';

interface TopContextSwitcherProps {
  portalContext: WorkspacePortalContext;
  onChangePortalContext: (ctx: WorkspacePortalContext) => void;
  memberships: WorkerCompanyMembershipView[];
  activeCompanyId: number | null;
  onSelectCompany: (companyId: number) => void;
  businessSegment: BusinessSegment;
}

/**
 * Seletor de Contexto no topo da aplicacao:
 * Alterna de forma clara entre "Meu Espaco Profissional (Trabalhador)"
 * e "Ambientes das Empresas" (0, 1 ou N empresas vinculadas).
 */
export const TopContextSwitcher: React.FC<TopContextSwitcherProps> = ({
  portalContext,
  onChangePortalContext,
  memberships,
  activeCompanyId,
  onSelectCompany,
  businessSegment
}) => {
  const activeMemberships = memberships.filter((m) => m.ativo);
  const segLabel =
    BUSINESS_SEGMENT_CATALOG.find((s) => s.id === businessSegment)?.label || 'Restaurante';

  return (
    <div className="w-full bg-[#091016] border-b border-slate-800 px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-1.5 bg-[#0E1720] p-1 rounded-lg border border-slate-800">
        <button
          type="button"
          onClick={() => onChangePortalContext('personal')}
          className={`px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            portalContext === 'personal'
              ? 'bg-emerald-500 text-slate-950'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          <UserCheck className="w-3.5 h-3.5" />
          <span>Meu Espaço Profissional</span>
        </button>

        <button
          type="button"
          disabled={activeMemberships.length === 0}
          onClick={() => onChangePortalContext('company')}
          className={`px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
            portalContext === 'company'
              ? 'bg-emerald-500 text-slate-950'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          <Building2 className="w-3.5 h-3.5" />
          <span>
            Ambientes das Empresas ({activeMemberships.length})
          </span>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        {portalContext === 'company' && activeMemberships.length > 0 ? (
          <>
            <select
              value={activeCompanyId || activeMemberships[0].companyId}
              onChange={(e) => onSelectCompany(Number(e.target.value))}
              className="px-2.5 py-1.5 rounded-lg bg-[#0E1720] border border-slate-700 text-xs text-slate-100 font-medium"
            >
              {activeMemberships.map((m) => (
                <option key={m.vinculoId} value={m.companyId}>
                  {m.companyName} — {m.cargo} ({m.contractType})
                </option>
              ))}
            </select>
            <span className="text-[11px] text-slate-400 hidden md:inline">
              Perfil: <strong className="text-slate-200">{segLabel}</strong>
            </span>
          </>
        ) : (
          <span className="text-[11px] text-slate-400 inline-flex items-center gap-1.5">
            <Briefcase className="w-3.5 h-3.5 text-emerald-400" />
            <span>
              {activeMemberships.length === 0
                ? 'Sem vínculo empresarial ativo • Portal Pessoal liberado'
                : 'Modo Pessoal ativo • Currículo, Cursos, Vagas e Orientações'}
            </span>
          </span>
        )}
      </div>
    </div>
  );
};

interface EnvironmentPortalsHubProps {
  profile: AdaptiveTenantProfileState;
  companyName?: string;
  onUpdateProfile: (next: AdaptiveTenantProfileState) => void;
  onOpenFiscalWizard?: () => void;
}

/**
 * Hub de Perfil de Negocio Adaptativo & Matriz Livre de Modulos (Feature Flags).
 * Permite trocar o segmento (Restaurante, Mercado, Clinica, Autonomo) e ativar ou
 * desativar qualquer modulo manualmente a qualquer momento.
 */
export const EnvironmentPortalsHub: React.FC<EnvironmentPortalsHubProps> = ({
  profile,
  companyName = 'Empresa Ativa',
  onUpdateProfile,
  onOpenFiscalWizard
}) => {
  const handleSelectSegment = (segment: BusinessSegment) => {
    const segMeta =
      BUSINESS_SEGMENT_CATALOG.find((s) => s.id === segment) || BUSINESS_SEGMENT_CATALOG[0];
    onUpdateProfile({
      ...profile,
      businessSegment: segment,
      enabledModules: { ...DEFAULT_MODULES_BY_SEGMENT[segment] },
      fiscalConfig: {
        ...profile.fiscalConfig,
        tipoNota: segMeta.documentoFiscalRecomendado
      },
      updatedAt: new Date().toISOString()
    });
  };

  const handleToggleModule = (modId: AdaptiveModuleId) => {
    onUpdateProfile({
      ...profile,
      enabledModules: {
        ...profile.enabledModules,
        [modId]: !profile.enabledModules[modId]
      },
      updatedAt: new Date().toISOString()
    });
  };

  return (
    <div className="bg-[#0B1218] border border-slate-800 rounded-xl p-5 space-y-5 text-slate-100">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-400">
            <SlidersHorizontal className="w-4 h-4 shrink-0" />
            <span>ERP Multi-Segmento Adaptativo & Módulos Livres</span>
          </div>
          <h3 className="text-base font-bold text-slate-100">{companyName}</h3>
          <p className="text-xs text-slate-400 max-w-2xl">
            Escolha o segmento para aplicar o padrão inicial de módulos. Você continua livre para ativar ou desativar qualquer módulo manualmente a qualquer momento.
          </p>
        </div>

        {onOpenFiscalWizard && (
          <button
            type="button"
            onClick={onOpenFiscalWizard}
            className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-emerald-300 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ReceiptText className="w-3.5 h-3.5" />
            <span>Abrir Assistente Fiscal (BYOK)</span>
          </button>
        )}
      </div>

      <div className="space-y-2.5">
        <div className="text-xs font-semibold text-slate-300">1. Segmento de Negócio</div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          {BUSINESS_SEGMENT_CATALOG.map((seg) => {
            const active = profile.businessSegment === seg.id;
            return (
              <button
                key={seg.id}
                type="button"
                onClick={() => handleSelectSegment(seg.id)}
                className={`p-4 rounded-xl border text-left transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                  active
                    ? 'bg-emerald-950/25 border-emerald-500/60'
                    : 'bg-[#101A22] border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-100">{seg.label}</span>
                    {active && <Check className="w-4 h-4 text-emerald-400 shrink-0" />}
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">{seg.resumo}</p>
                </div>
                <div className="text-[11px] font-mono text-slate-400 pt-2 border-t border-slate-800">
                  Fiscal sugerido: {seg.documentoFiscalRecomendado}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold text-slate-300">
            2. Matriz de Módulos Ativos (Feature Flags Livres)
          </div>
          <span className="text-[11px] text-slate-400">
            Alterações aplicadas imediatamente no menu da empresa
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {ADAPTIVE_MODULE_METADATA.map((mod) => {
            const enabled = Boolean(profile.enabledModules[mod.id]);
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => handleToggleModule(mod.id)}
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                  enabled
                    ? 'bg-[#101A22] border-emerald-500/40'
                    : 'bg-[#091016] border-slate-800/80 opacity-75 hover:opacity-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-100">{mod.label}</span>
                  <span
                    className={`w-8 h-4 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                      enabled ? 'bg-emerald-500 justify-end' : 'bg-slate-700 justify-start'
                    }`}
                  >
                    <span className="w-3 h-3 rounded-full bg-slate-950 block" />
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-snug">{mod.descricao}</p>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
