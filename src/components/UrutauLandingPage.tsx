import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  MessageSquare,
  Palette,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Users
} from 'lucide-react';
import {
  BrandIdentityConfig,
  TabId
} from '../types/erp';
import {
  blendCompanyWithUrutau,
  useUrutauNightFactor
} from './UrutauShared';

interface UrutauLandingPageProps {
  companyName?: string;
  empresasCount: number;
  usuariosCount: number;
  brandConfig: BrandIdentityConfig;
  isAuthenticated: boolean;
  currentUser: any;
  scrollToPersonalizacaoSignal?: number;
  onUpdateBrandConfig: (nextBrand: BrandIdentityConfig, persistServer?: boolean) => void;
  onRestoreSavedBrandConfig: () => void;
  onToggleAuthenticatedSimulation?: (simulateVisitor: boolean) => void;
  onEnterErp: (targetTab?: TabId) => void;
  onOpenLoginModal: () => void;
  onCompleteOnboarding?: (novoUsuario: any, novaEmpresaId: number, sessaoToken?: string) => void;
}

export function UrutauLandingPage({
  companyName = 'URUTAU',
  brandConfig,
  isAuthenticated,
  currentUser,
  scrollToPersonalizacaoSignal = 0,
  onUpdateBrandConfig,
  onRestoreSavedBrandConfig,
  onEnterErp,
  onOpenLoginModal
}: UrutauLandingPageProps) {
  const [activeNavSection, setActiveNavSection] = useState<
    'personalizacao-aparencia' | 'historia-urutau' | 'sobre-operacao'
  >('personalizacao-aparencia');
  const [forceSimulationVisitorMode, setForceSimulationVisitorMode] = useState<boolean>(false);
  const [showLgpdModal, setShowLgpdModal] = useState<boolean>(false);
  const personalizacaoSectionRef = useRef<HTMLElement | null>(null);

  const effectiveCanPersist = isAuthenticated && !forceSimulationVisitorMode;

  useEffect(() => {
    const sectionIds: Array<
      'personalizacao-aparencia' | 'historia-urutau' | 'sobre-operacao'
    > = [
      'personalizacao-aparencia',
      'historia-urutau',
      'sobre-operacao'
    ];
    const handleScroll = () => {
      let current: typeof sectionIds[number] = 'personalizacao-aparencia';
      for (const id of sectionIds) {
        const el = document.getElementById(id);
        if (el) {
          const rect = el.getBoundingClientRect();
          if (rect.top <= 180) {
            current = id;
          }
        }
      }
      setActiveNavSection(current);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    if (scrollToPersonalizacaoSignal > 0 && personalizacaoSectionRef.current) {
      setActiveNavSection('personalizacao-aparencia');
      personalizacaoSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [scrollToPersonalizacaoSignal]);

  const scrollToPersonalizacao = () => {
    setActiveNavSection('personalizacao-aparencia');
    if (personalizacaoSectionRef.current) {
      personalizacaoSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const applyBrandChange = (nextBrand: BrandIdentityConfig) => {
    onUpdateBrandConfig(nextBrand, effectiveCanPersist);
  };

  const { nightFactor, isManual: isManualNight, setManualFactor } = useUrutauNightFactor();
  const liveBlended = blendCompanyWithUrutau(
    brandConfig.companyColorHex || '#10B981',
    brandConfig.urutauBaseHex || '#10B981',
    brandConfig.blendRatio ?? 0.7,
    nightFactor
  );
  const currentAccentHex = liveBlended.effectiveHex;
  const currentSecondaryHex = brandConfig.effectiveSecondaryHex || brandConfig.companySecondaryHex || '#F59E0B';
  const currentTertiaryHex = brandConfig.effectiveTertiaryHex || brandConfig.companyTertiaryHex || '#06B6D4';

  return (
    <div className="min-h-screen w-full bg-black text-[#F8FAFC] flex flex-col selection:bg-[#10B981] selection:text-[#04120C]">
      <header className="sticky top-0 z-50 w-full bg-gray-900/95 backdrop-blur-xl border-b border-slate-800 px-4 sm:px-8 py-3 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={scrollToPersonalizacao}
          className="flex items-center gap-2.5 text-left cursor-pointer group shrink-0"
          title="Clique no nome para personalizar ou simular a aparência da sua empresa"
        >
          <div className="flex flex-col">
            <span className="text-base sm:text-lg font-black tracking-wider text-white uppercase leading-none">
              {brandConfig.companyName || companyName || 'URUTAU'}
            </span>
            <span
              className="text-[10px] font-semibold"
              style={{ color: currentSecondaryHex }}
            >
              {effectiveCanPersist ? 'Personalizar Aparência' : 'Testar Cores do Sistema'}
            </span>
          </div>
        </button>

        <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-300">
          {[
            { id: 'personalizacao-aparencia' as const, label: 'Personalizar Aparência' },
            { id: 'historia-urutau' as const, label: 'Sobre o Sistema' },
            { id: 'sobre-operacao' as const, label: 'Recursos Operacionais' }
          ].map((navItem) => {
            const isActive = activeNavSection === navItem.id;
            return (
              <a
                key={navItem.id}
                href={`#${navItem.id}`}
                onClick={() => setActiveNavSection(navItem.id)}
                style={isActive ? { color: currentAccentHex } : undefined}
                className={`hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${
                  isActive ? 'font-bold' : 'text-slate-300'
                }`}
              >
                {navItem.label}
              </a>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          {isAuthenticated && (
            <button
              type="button"
              onClick={() => onEnterErp()}
              style={{
                borderColor: `${currentTertiaryHex}80`,
                color: currentTertiaryHex
              }}
              className="px-3.5 py-2 rounded-lg bg-[#0D3836]/70 hover:bg-[#0D3836] border font-bold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Painel
            </button>
          )}
          <button
            type="button"
            onClick={onOpenLoginModal}
            style={{ backgroundColor: currentAccentHex }}
            className="px-4 py-2 rounded-lg text-[#04120C] font-black text-xs sm:text-sm transition-transform hover:scale-[1.02] whitespace-nowrap shrink-0 cursor-pointer shadow-md"
          >
            {isAuthenticated ? `Olá, ${String(currentUser?.nome || 'Operador').split(' ')[0]}` : 'Entrar'}
          </button>
        </div>
      </header>

      <main id="topo" className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-8 py-8 sm:py-12 space-y-12 sm:space-y-16">
        <section
          id="personalizacao-aparencia"
          ref={personalizacaoSectionRef}
          className="bg-[#061D21]/95 border-2 rounded-2xl p-5 sm:p-8 space-y-6 shadow-2xl scroll-mt-20"
          style={{ borderColor: `${currentAccentHex}66` }}
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-white/10">
            <div className="flex items-center gap-3.5">
              <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight">
                Personalize as Cores e Identidade
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {isAuthenticated && (
                <button
                  type="button"
                  onClick={() => {
                    if (!forceSimulationVisitorMode) {
                      setForceSimulationVisitorMode(true);
                    } else {
                      setForceSimulationVisitorMode(false);
                      onRestoreSavedBrandConfig();
                    }
                  }}
                  className={`px-3.5 py-2 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                    forceSimulationVisitorMode
                      ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                      : 'bg-black/40 border-white/15 text-slate-300 hover:text-white'
                  }`}
                >
                  {forceSimulationVisitorMode
                    ? 'Voltar ao Modo Logado'
                    : 'Testar sem Salvar'}
                </button>
              )}

              {!effectiveCanPersist && (
                <>
                  <button
                    type="button"
                    onClick={onRestoreSavedBrandConfig}
                    className="px-3.5 py-2 rounded-xl bg-black/45 hover:bg-black/65 border border-white/15 text-xs font-bold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Restaurar</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenLoginModal}
                    style={{ backgroundColor: currentAccentHex }}
                    className="px-4 py-2 rounded-xl text-[#04120C] text-xs font-black cursor-pointer shadow-md"
                  >
                    Entrar para Salvar
                  </button>
                </>
              )}

              {effectiveCanPersist && (
                <button
                  type="button"
                  onClick={() => onEnterErp()}
                  style={{ backgroundColor: currentAccentHex }}
                  className="px-4 py-2 rounded-xl text-[#04120C] text-xs font-black cursor-pointer shadow-md inline-flex items-center gap-1.5"
                >
                  <span>Ir ao Painel</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            <div className="lg:col-span-5 p-4 rounded-xl bg-[#041215] border border-white/10 flex flex-col justify-center gap-3.5">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-200">
                    Nome da Empresa
                  </label>
                  <span
                    className="text-[11px] font-mono font-bold truncate max-w-[180px]"
                    style={{ color: currentAccentHex }}
                  >
                    {brandConfig.companyName || 'URUTAU'}
                  </span>
                </div>
                <input
                  type="text"
                  value={brandConfig.companyName || ''}
                  onChange={(e) =>
                    applyBrandChange({
                      ...brandConfig,
                      companyName: e.target.value
                    })
                  }
                  placeholder="Ex: Minha Empresa"
                  className="w-full px-3 py-2 bg-[#081F22] border border-slate-700 rounded-lg text-xs text-white placeholder-slate-500 font-medium focus:outline-none focus:border-[#10B981]"
                />
              </div>
            </div>

            <div className="lg:col-span-7 p-4 rounded-xl bg-[#041215] border border-white/10 flex flex-col justify-center gap-3">
              <div className="flex items-center justify-between text-xs font-bold text-slate-200">
                <span>Cores de Destaque e Transição Solar</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-center">
                <div className="md:col-span-6 space-y-2.5">
                  <div className="grid grid-cols-3 gap-2">
                    <label className="p-2 rounded-lg bg-[#081F22] border border-white/10 hover:border-white/25 flex flex-col gap-1 cursor-pointer">
                      <span className="text-[10px] font-bold text-slate-300 truncate">Cor Principal</span>
                      <div className="flex items-center gap-1.5">
                        <span
                          className="w-4 h-4 rounded border border-white/20 shrink-0"
                          style={{ backgroundColor: currentAccentHex }}
                        />
                        <span className="font-mono text-[10px] text-slate-200 truncate">
                          {currentAccentHex}
                        </span>
                      </div>
                      <input
                        type="color"
                        value={brandConfig.companyColorHex || '#10B981'}
                        onChange={(e) => {
                          const newHex = e.target.value.toUpperCase();
                          const blended = blendCompanyWithUrutau(
                            newHex,
                            brandConfig.urutauBaseHex || '#10B981',
                            brandConfig.blendRatio ?? 0.7,
                            nightFactor
                          );
                          applyBrandChange({
                            ...brandConfig,
                            companyColorHex: newHex,
                            effectivePrimaryHex: blended.effectiveHex,
                            effectivePrimaryRgb: blended.rgb
                          });
                        }}
                        className="sr-only"
                      />
                    </label>

                    <label className="p-2 rounded-lg bg-[#081F22] border border-white/10 hover:border-white/25 flex flex-col gap-1 cursor-pointer">
                      <span className="text-[10px] font-bold text-slate-300 truncate">Secundária 1</span>
                      <div className="flex items-center gap-1.5">
                        <span
                          className="w-4 h-4 rounded border border-white/20 shrink-0"
                          style={{ backgroundColor: currentSecondaryHex }}
                        />
                        <span className="font-mono text-[10px] text-amber-300 truncate">
                          {currentSecondaryHex}
                        </span>
                      </div>
                      <input
                        type="color"
                        value={currentSecondaryHex}
                        onChange={(e) => {
                          const newSec = e.target.value.toUpperCase();
                          applyBrandChange({
                            ...brandConfig,
                            companySecondaryHex: newSec,
                            effectiveSecondaryHex: newSec
                          });
                        }}
                        className="sr-only"
                      />
                    </label>

                    <label className="p-2 rounded-lg bg-[#081F22] border border-white/10 hover:border-white/25 flex flex-col gap-1 cursor-pointer">
                      <span className="text-[10px] font-bold text-slate-300 truncate">Secundária 2</span>
                      <div className="flex items-center gap-1.5">
                        <span
                          className="w-4 h-4 rounded border border-white/20 shrink-0"
                          style={{ backgroundColor: currentTertiaryHex }}
                        />
                        <span className="font-mono text-[10px] text-cyan-300 truncate">
                          {currentTertiaryHex}
                        </span>
                      </div>
                      <input
                        type="color"
                        value={currentTertiaryHex}
                        onChange={(e) => {
                          const newTert = e.target.value.toUpperCase();
                          applyBrandChange({
                            ...brandConfig,
                            companyTertiaryHex: newTert,
                            effectiveTertiaryHex: newTert
                          });
                        }}
                        className="sr-only"
                      />
                    </label>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    {[
                      { hex: '#10B981', sec1: '#F59E0B', sec2: '#06B6D4', nome: 'Ciclo Urutau' },
                      { hex: '#F59E0B', sec1: '#10B981', sec2: '#F43F5E', nome: 'Ouro Solar' },
                      { hex: '#22C55E', sec1: '#EAB308', sec2: '#10B981', nome: 'Verde Mata' },
                      { hex: '#06B6D4', sec1: '#10B981', sec2: '#38BDF8', nome: 'Turquesa' },
                      { hex: '#F43F5E', sec1: '#F59E0B', sec2: '#8B5CF6', nome: 'Urucum' },
                      { hex: '#8B5CF6', sec1: '#06B6D4', sec2: '#F59E0B', nome: 'Açaí' }
                    ].map((sw) => {
                      const isSelected = brandConfig.companyColorHex.toUpperCase() === sw.hex.toUpperCase();
                      return (
                        <button
                          key={sw.hex}
                          type="button"
                          onClick={() => {
                            const blended = blendCompanyWithUrutau(
                              sw.hex,
                              brandConfig.urutauBaseHex || '#10B981',
                              brandConfig.blendRatio ?? 0.7,
                              nightFactor
                            );
                            applyBrandChange({
                              ...brandConfig,
                              companyColorHex: sw.hex,
                              companySecondaryHex: sw.sec1,
                              companyTertiaryHex: sw.sec2,
                              effectivePrimaryHex: blended.effectiveHex,
                              effectivePrimaryRgb: blended.rgb,
                              effectiveSecondaryHex: sw.sec1,
                              effectiveTertiaryHex: sw.sec2
                            });
                          }}
                          style={{ backgroundColor: sw.hex }}
                          className={`w-6 h-6 rounded-md border cursor-pointer transition-transform hover:scale-110 flex items-center justify-center ${
                            isSelected ? 'ring-2 ring-white border-white scale-105' : 'border-black/30'
                          }`}
                          title={sw.nome}
                        >
                          {isSelected && <Check className="w-3 h-3 text-black stroke-[3]" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="md:col-span-6 space-y-3 md:pl-3.5 md:border-l border-white/10">
                  <div>
                    <div className="flex items-center justify-between text-[10px] text-slate-300 mb-1">
                      <span>Intensidade da Cor</span>
                      <span className="font-mono font-bold" style={{ color: currentSecondaryHex }}>
                        {Math.round((brandConfig.blendRatio ?? 0.7) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={Math.round((brandConfig.blendRatio ?? 0.7) * 100)}
                      onChange={(e) => {
                        const ratio = Number(e.target.value) / 100;
                        const blended = blendCompanyWithUrutau(
                          brandConfig.companyColorHex || '#10B981',
                          brandConfig.urutauBaseHex || '#10B981',
                          ratio,
                          nightFactor
                        );
                        applyBrandChange({
                          ...brandConfig,
                          blendRatio: ratio,
                          effectivePrimaryHex: blended.effectiveHex,
                          effectivePrimaryRgb: blended.rgb
                        });
                      }}
                      style={{ accentColor: currentAccentHex }}
                      className="w-full cursor-pointer h-1.5"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-[10px] text-slate-300 mb-1">
                      <span>Transição Ao Anoitecer</span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold" style={{ color: currentAccentHex }}>
                          {Math.round(nightFactor * 100)}% Noite
                        </span>
                        {isManualNight && (
                          <button
                            type="button"
                            onClick={() => setManualFactor(null)}
                            className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[9px] text-white cursor-pointer"
                          >
                            Auto
                          </button>
                        )}
                      </div>
                    </div>
                    <div
                      className="relative h-2.5 rounded-full flex items-center px-0.5 border border-white/15"
                      style={{
                        background:
                          'linear-gradient(90deg, #F59E0B 0%, #EAB308 30%, #22C55E 68%, #10B981 100%)'
                      }}
                    >
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={2}
                        value={Math.round(nightFactor * 100)}
                        onChange={(e) => {
                          const val = Number(e.target.value) / 100;
                          setManualFactor(val);
                        }}
                        style={{ accentColor: currentAccentHex }}
                        className="w-full cursor-pointer h-2.5 bg-transparent appearance-none"
                      />
                    </div>
                    <div className="flex items-center justify-between text-[9px] text-slate-400 mt-1">
                      <span>Dia (Ouro Solar)</span>
                      <span>Entardecer Vivo</span>
                      <span>Noite (Esmeralda)</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section
          id="historia-urutau"
          className="bg-[#062024]/90 border rounded-2xl p-6 sm:p-9 space-y-6"
          style={{ borderColor: `${currentSecondaryHex}55` }}
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-7 space-y-5">
              <h1
                style={{ fontSize: 'clamp(1.85rem, 3.1vw, 2.85rem)', textWrap: 'balance' }}
                className="font-black tracking-tight text-white leading-[1.1]"
              >
                Gestão operacional completa e segura para sua empresa.
              </h1>

              <p className="text-sm sm:text-base text-slate-200 leading-relaxed max-w-[68ch]">
                O <strong>{brandConfig.companyName || companyName || 'URUTAU'}</strong> centraliza caixa, estoque, reservas, escalas, comunicação interna e governança em um ambiente isolado, auditável e com acesso restrito a usuários previamente cadastrados pela administração.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={onOpenLoginModal}
                  style={{ backgroundColor: currentAccentHex }}
                  className="px-6 py-3.5 rounded-xl text-[#04120C] font-black text-sm inline-flex items-center gap-2 shadow-lg transition-transform hover:scale-[1.02] whitespace-nowrap cursor-pointer"
                >
                  <span>Entrar no Sistema</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={scrollToPersonalizacao}
                  style={{
                    borderColor: `${currentTertiaryHex}77`,
                    color: currentTertiaryHex
                  }}
                  className="px-5 py-3.5 rounded-xl bg-[#072226] hover:bg-[#0A2E33] border font-bold text-sm inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Palette className="w-4 h-4" style={{ color: currentTertiaryHex }} />
                  <span>Personalizar Cores</span>
                </button>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="rounded-xl overflow-hidden border border-slate-800 bg-gray-900 p-6 space-y-4 shadow-xl">
                <div className="min-w-0">
                  <div className="text-base font-bold text-white truncate">
                    {brandConfig.companyName || companyName || 'URUTAU'}
                  </div>
                  <div className="text-xs text-slate-400">
                    Ambiente corporativo de acesso controlado
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-2.5 text-xs text-slate-300">
                  <div className="p-3 rounded-lg bg-black/60 border border-slate-800">
                    <span className="font-semibold text-white">1. Acesso Restrito:</span>{' '}
                    Contas criadas exclusivamente por administradores autenticados.
                  </div>
                  <div className="p-3 rounded-lg bg-black/60 border border-slate-800">
                    <span className="font-semibold text-white">2. Governança Zero-Trust:</span>{' '}
                    Trilha de auditoria imutável e isolamento multi-tenant.
                  </div>
                  <div className="p-3 rounded-lg bg-black/60 border border-slate-800">
                    <span className="font-semibold text-white">3. Interface Limpa:</span>{' '}
                    Superfície neutra escura focada em leitura rápida e produtividade.
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="sobre-operacao" className="space-y-6">
          <div className="bg-[#07262A]/95 border border-[#10B981]/35 rounded-2xl p-6 sm:p-8 space-y-6 shadow-2xl">
            <div className="space-y-3">
              <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white leading-tight">
                Comunicação interna em tempo real, gestão operacional completa e modo offline contínuo.
              </h2>
              <p className="text-xs sm:text-sm text-slate-200 leading-relaxed max-w-4xl">
                Centralize a rotina da empresa em um único ambiente rápido e auditável, mantendo a equipe alinhada em cada turno sem ruídos ou perda de informações.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs sm:text-sm text-slate-200">
              <div className="flex items-start gap-3 p-4 rounded-xl bg-[#041417] border border-white/10">
                <MessageSquare className="w-4 h-4 text-[#10B981] shrink-0 mt-1" />
                <div>
                  <strong className="text-[#6EE7B7]">Comunicação Interna e Alinhamento de Equipe:</strong>{' '}
                  Canal interno estruturado por setor e unidade para avisos de turno, repasse de ocorrências e checklists.
                </div>
              </div>

              <div className="flex items-start gap-3 p-4 rounded-xl bg-[#041417] border border-white/10">
                <Smartphone className="w-4 h-4 text-[#10B981] shrink-0 mt-1" />
                <div>
                  <strong className="text-[#6EE7B7]">Operação Integrada pelo WhatsApp:</strong>{' '}
                  Códigos de acesso, avisos de escalas, registro de faltas, baixas rápidas de estoque e alertas de fechamento de caixa.
                </div>
              </div>

              <div className="flex items-start gap-3 p-4 rounded-xl bg-[#041417] border border-white/10">
                <ShieldCheck className="w-4 h-4 text-[#10B981] shrink-0 mt-1" />
                <div>
                  <strong className="text-[#6EE7B7]">Modo Offline Contínuo e Armazenamento Gerenciado:</strong>{' '}
                  Operação contínua mesmo sem internet com sincronização automática e portabilidade completa sob a LGPD.
                </div>
              </div>

              <div className="flex items-start gap-3 p-4 rounded-xl bg-[#041417] border border-white/10">
                <Users className="w-4 h-4 text-[#10B981] shrink-0 mt-1" />
                <div>
                  <strong className="text-[#6EE7B7]">Funções Operacionais do Sistema:</strong>{' '}
                  Mapa de Salão e Reservas, Escalas de Equipe, Fechamento de Caixa, Rateio, Estoque, Compras, RH e Permissões por Cargo.
                </div>
              </div>
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-white/10">
              <p className="text-xs text-slate-300">
                Acesso exclusivo para colaboradores e gestores já cadastrados pela administração.
              </p>
              <button
                type="button"
                onClick={onOpenLoginModal}
                style={{ backgroundColor: currentAccentHex }}
                className="py-2.5 px-5 rounded-xl text-[#04120C] font-black text-xs sm:text-sm inline-flex items-center gap-2 cursor-pointer shadow-lg whitespace-nowrap"
              >
                <span>Acessar Minha Conta</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="w-full border-t border-[#10B981]/20 bg-[#031215] px-4 sm:px-8 py-6 mt-12">
        <div className="max-w-[1280px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-400">
          <button
            type="button"
            onClick={scrollToPersonalizacao}
            className="flex items-center gap-3 cursor-pointer hover:text-white transition-colors"
          >
            <span className="font-bold text-white">{brandConfig.companyName || companyName || 'URUTAU'}</span>
          </button>
          <div className="flex flex-wrap items-center gap-5">
            <a href="#personalizacao-aparencia" className="hover:text-white transition-colors">
              Aparência
            </a>
            <a href="#historia-urutau" className="hover:text-white transition-colors">
              Sobre
            </a>
            <button
              type="button"
              onClick={() => setShowLgpdModal(true)}
              className="hover:text-white transition-colors cursor-pointer"
            >
              LGPD &amp; Guarda de Dados
            </button>
            <button
              type="button"
              onClick={onOpenLoginModal}
              className="text-[#10B981] hover:underline font-bold cursor-pointer"
            >
              Entrar
            </button>
          </div>
        </div>
      </footer>

      {showLgpdModal && (
        <div
          className="fixed inset-0 z-[150] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setShowLgpdModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[88vh] overflow-y-auto p-5 sm:p-6 rounded-2xl bg-[#041417] border border-[#10B981]/50 shadow-2xl space-y-4 text-slate-200"
          >
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/10">
              <div>
                <h3 className="text-base sm:text-lg font-black text-white">
                  Arquitetura LGPD, Infraestrutura Híbrida Gerenciada &amp; Portabilidade
                </h3>
                <p className="text-xs text-[#6EE7B7]">
                  Lei Geral de Proteção de Dados Pessoais (Lei nº 13.709/2018)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLgpdModal(false)}
                className="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-bold text-white cursor-pointer"
              >
                Fechar
              </button>
            </div>

            <div className="space-y-3 text-xs leading-relaxed">
              <div className="p-3.5 rounded-xl bg-black/40 border border-white/10 space-y-1.5">
                <div className="font-bold text-[#6EE7B7]">
                  1. Controladora dos Dados (Art. 5º, VI) &amp; Isolamento Multi-Tenant
                </div>
                <p>
                  Cada empresa cadastrada atua como única <strong>Controladora dos Dados</strong> de sua operação, colaboradores, fornecedores e clientes. Todos os registros ficam estritamente isolados por empresa em banco PostgreSQL gerenciado, com controle de acesso Zero-Trust.
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-black/40 border border-white/10 space-y-1.5">
                <div className="font-bold text-[#6EE7B7]">
                  2. Infraestrutura Híbrida Gerenciada &amp; Backups Automáticos
                </div>
                <p>
                  O Urutau gerencia 100% da infraestrutura de armazenamento híbrido com rotinas automatizadas de backup, sem exigir que o empresário configure servidores ou contas de nuvem próprias.
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-black/40 border border-white/10 space-y-1.5">
                <div className="font-bold text-[#6EE7B7]">
                  3. Portabilidade Integral de Dados (Art. 18, V da LGPD)
                </div>
                <p>
                  A qualquer momento, o proprietário da empresa pode baixar um pacote estruturado completo contendo todos os dados cadastrais, operacionais, financeiros e o índice de arquivos da sua empresa diretamente pelo painel.
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-black/40 border border-white/10 space-y-1.5">
                <div className="font-bold text-[#6EE7B7]">
                  4. Segurança Técnica e Direitos do Titular (Art. 18 e Art. 46)
                </div>
                <p>
                  As senhas são protegidas com hash criptográfico Argon2id irreversível. O painel da empresa dispõe de ferramenta própria para atender solicitações de titulares (clientes ou ex-colaboradores), permitindo anonimizar dados pessoais preservando apenas os totais financeiros anônimos.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
