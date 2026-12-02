import React, { useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Clock,
  Handshake,
  History,
  Plus,
  Search,
  Star,
  Truck
} from 'lucide-react';
import type { B2BPartnerRelationshipView } from './index';

interface ParceirosMotorViewProps {
  companyId: number;
  companyName?: string;
}

const STORAGE_KEY = 'urutau_parceiros_b2b_v1';

function loadInitialPartners(companyId: number): B2BPartnerRelationshipView[] {
  try {
    const raw = localStorage.getItem(`${STORAGE_KEY}_${companyId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}

  return [
    {
      id: 'b2b_seed_1',
      parceiroCnpj: '12.345.678/0001-90',
      parceiroNomeFantasia: 'Expresso Veloz Entregas Urbanas',
      tipoRelacionamento: 'PARCEIRO_OPERACIONAL',
      categoriaServico: 'Logística & Motoboys',
      status: 'VINCULO_ATIVO',
      reivindicadoRetroativamente: true,
      direcao: 'contratante',
      historico: [
        {
          id: 'int_1',
          tipo: 'entrega',
          descricao: '48 entregas executadas no turno de sexta-feira sem atrasos.',
          valorCentavos: 62000,
          notaAvaliacao: 5,
          dataReferencia: '2026-11-28'
        }
      ]
    },
    {
      id: 'b2b_seed_2',
      parceiroCnpj: '98.765.432/0001-10',
      parceiroNomeFantasia: 'BioAlcool & Insumos Clínicos Ltda',
      tipoRelacionamento: 'FORNECEDOR',
      categoriaServico: 'Insumos & Higienização',
      status: 'AGUARDANDO_CADASTRO',
      reivindicadoRetroativamente: false,
      direcao: 'contratante',
      historico: [
        {
          id: 'int_2',
          tipo: 'fornecimento',
          descricao: 'Lote de 20 galões de álcool 70% e luvas nitrílicas entregue no prazo.',
          valorCentavos: 145000,
          dataReferencia: '2026-11-25'
        }
      ]
    }
  ];
}

function formatMoney(centavos?: number): string {
  if (!centavos) return '—';
  return (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export const ParceirosMotorView: React.FC<ParceirosMotorViewProps> = ({
  companyId,
  companyName = 'Empresa Ativa'
}) => {
  const [relationships, setRelationships] = useState<B2BPartnerRelationshipView[]>(() =>
    loadInitialPartners(companyId)
  );
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('todos');
  const [showNewForm, setShowNewForm] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [cnpj, setCnpj] = useState('');
  const [nomeFantasia, setNomeFantasia] = useState('');
  const [tipoRelacionamento, setTipoRelacionamento] = useState<
    'FORNECEDOR' | 'PARCEIRO_OPERACIONAL'
  >('FORNECEDOR');
  const [categoriaServico, setCategoriaServico] = useState('');
  const [observacaoInicial, setObservacaoInicial] = useState('');

  const [logTipo, setLogTipo] = useState<'fornecimento' | 'entrega' | 'avaliacao' | 'observacao'>(
    'fornecimento'
  );
  const [logDescricao, setLogDescricao] = useState('');
  const [logValorReais, setLogValorReais] = useState('');
  const [logNota, setLogNota] = useState('5');

  const persist = (next: B2BPartnerRelationshipView[]) => {
    setRelationships(next);
    try {
      localStorage.setItem(`${STORAGE_KEY}_${companyId}`, JSON.stringify(next));
    } catch {}
  };

  const handleCreatePartner = (e: React.FormEvent) => {
    e.preventDefault();
    const digits = cnpj.replace(/\D/g, '');
    if (digits.length !== 14 || !nomeFantasia.trim() || !categoriaServico.trim()) return;

    const formattedCnpj = digits.replace(
      /^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,
      '$1.$2.$3/$4-$5'
    );

    const novo: B2BPartnerRelationshipView = {
      id: `b2b_${Date.now()}`,
      parceiroCnpj: formattedCnpj,
      parceiroNomeFantasia: nomeFantasia.trim(),
      tipoRelacionamento,
      categoriaServico: categoriaServico.trim(),
      status: 'AGUARDANDO_CADASTRO',
      reivindicadoRetroativamente: false,
      direcao: 'contratante',
      historico: observacaoInicial.trim()
        ? [
            {
              id: `int_${Date.now()}`,
              tipo: 'observacao',
              descricao: observacaoInicial.trim(),
              dataReferencia: new Date().toISOString().slice(0, 10)
            }
          ]
        : []
    };

    persist([novo, ...relationships]);
    setCnpj('');
    setNomeFantasia('');
    setCategoriaServico('');
    setObservacaoInicial('');
    setShowNewForm(false);
    setSelectedId(novo.id);
  };

  const handleAddInteraction = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !logDescricao.trim()) return;
    const valorCentavos = logValorReais.trim()
      ? Math.max(0, Math.round(Number(logValorReais.replace(',', '.') || 0) * 100))
      : undefined;

    const next = relationships.map((rel) =>
      rel.id === selectedId
        ? {
            ...rel,
            historico: [
              {
                id: `int_${Date.now()}`,
                tipo: logTipo,
                descricao: logDescricao.trim(),
                valorCentavos,
                notaAvaliacao: logTipo === 'avaliacao' ? Number(logNota || 5) : undefined,
                dataReferencia: new Date().toISOString().slice(0, 10)
              },
              ...rel.historico
            ]
          }
        : rel
    );
    persist(next);
    setLogDescricao('');
    setLogValorReais('');
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return relationships.filter((r) => {
      if (statusFilter !== 'todos' && r.status !== statusFilter) return false;
      if (!q) return true;
      return `${r.parceiroNomeFantasia} ${r.parceiroCnpj} ${r.categoriaServico}`
        .toLowerCase()
        .includes(q);
    });
  }, [relationships, search, statusFilter]);

  const selectedRel = useMemo(
    () => relationships.find((r) => r.id === selectedId) || filtered[0] || null,
    [relationships, selectedId, filtered]
  );

  const timelineItems = useMemo(() => {
    return relationships
      .flatMap((rel) =>
        rel.historico.map((h) => ({
          id: `${rel.id}_${h.id}`,
          parceiro: rel.parceiroNomeFantasia,
          status: rel.status,
          retroativo: rel.reivindicadoRetroativamente,
          tipo: h.tipo,
          descricao: h.descricao,
          valorCentavos: h.valorCentavos,
          dataReferencia: h.dataReferencia
        }))
      )
      .sort((a, b) => b.dataReferencia.localeCompare(a.dataReferencia));
  }, [relationships]);

  const ativosCount = relationships.filter((r) => r.status === 'VINCULO_ATIVO').length;
  const aguardandoCount = relationships.filter((r) => r.status === 'AGUARDANDO_CADASTRO').length;

  return (
    <div className="space-y-5 text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800">
        <div>
          <h2 className="text-lg font-bold text-slate-100">
            Rede de Fornecedores & Parceiros B2B
          </h2>
          <p className="text-xs text-slate-400">
            {companyName} • Cadastre fornecedores e parceiros operacionais por CNPJ mesmo antes de possuírem conta no Urutau. Ao se cadastrarem, todo o histórico é reivindicado automaticamente com visibilidade mútua.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowNewForm((v) => !v)}
          className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>{showNewForm ? 'Fechar Cadastro' : 'Novo Parceiro / Fornecedor B2B'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-xl bg-[#0B1218] border border-slate-800">
          <div className="text-xs text-slate-400">Conexões Mútuas Ativas (VINCULO_ATIVO)</div>
          <div className="text-2xl font-bold text-emerald-400 mt-1 tabular-nums">{ativosCount}</div>
        </div>
        <div className="p-4 rounded-xl bg-[#0B1218] border border-slate-800">
          <div className="text-xs text-slate-400">Perfis Prévios (AGUARDANDO_CADASTRO)</div>
          <div className="text-2xl font-bold text-amber-300 mt-1 tabular-nums">
            {aguardandoCount}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#0B1218] border border-slate-800">
          <div className="text-xs text-slate-400">Fornecimentos & Entregas Registrados</div>
          <div className="text-2xl font-bold text-slate-100 mt-1 tabular-nums">
            {timelineItems.length}
          </div>
        </div>
      </div>

      {showNewForm && (
        <form
          onSubmit={handleCreatePartner}
          className="p-5 rounded-xl bg-[#0B1218] border border-slate-800 space-y-4"
        >
          <div className="text-sm font-semibold text-slate-100">
            Cadastrar Fornecedor ou Parceiro Operacional (Shadow Profile por CNPJ)
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">CNPJ (14 dígitos) *</label>
              <input
                required
                type="text"
                value={cnpj}
                onChange={(e) => setCnpj(e.target.value)}
                placeholder="00.000.000/0001-00"
                className="w-full px-3 py-2 rounded-lg bg-[#101A22] border border-slate-700 text-xs font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Nome Fantasia *</label>
              <input
                required
                type="text"
                value={nomeFantasia}
                onChange={(e) => setNomeFantasia(e.target.value)}
                placeholder="Ex: Distribuidora Norte"
                className="w-full px-3 py-2 rounded-lg bg-[#101A22] border border-slate-700 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Tipo de Vínculo</label>
              <select
                value={tipoRelacionamento}
                onChange={(e) =>
                  setTipoRelacionamento(e.target.value as 'FORNECEDOR' | 'PARCEIRO_OPERACIONAL')
                }
                className="w-full px-3 py-2 rounded-lg bg-[#101A22] border border-slate-700 text-xs text-slate-100"
              >
                <option value="FORNECEDOR">Fornecedor de Insumos/Produtos</option>
                <option value="PARCEIRO_OPERACIONAL">Parceiro Operacional (Entregas/Serviços)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Categoria de Serviço *</label>
              <input
                required
                type="text"
                value={categoriaServico}
                onChange={(e) => setCategoriaServico(e.target.value)}
                placeholder="Ex: Bebidas, Entregas, Insumos"
                className="w-full px-3 py-2 rounded-lg bg-[#101A22] border border-slate-700 text-xs text-slate-100"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[240px]">
              <label className="block text-xs text-slate-400 mb-1">Observação Inicial</label>
              <input
                type="text"
                value={observacaoInicial}
                onChange={(e) => setObservacaoInicial(e.target.value)}
                placeholder="Condições de entrega, prazo ou contato principal"
                className="w-full px-3 py-2 rounded-lg bg-[#101A22] border border-slate-700 text-xs text-slate-100"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
            >
              Salvar Vínculo B2B
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por nome fantasia, CNPJ ou categoria..."
                className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#0B1218] border border-slate-800 text-xs text-slate-100"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 rounded-lg bg-[#0B1218] border border-slate-800 text-xs text-slate-200"
            >
              <option value="todos">Todos os status</option>
              <option value="VINCULO_ATIVO">Vínculo Ativo na Rede</option>
              <option value="AGUARDANDO_CADASTRO">Aguardando Cadastro (Shadow)</option>
            </select>
          </div>

          <div className="space-y-2.5">
            {filtered.map((rel) => {
              const isSelected = selectedRel?.id === rel.id;
              return (
                <button
                  key={rel.id}
                  type="button"
                  onClick={() => setSelectedId(rel.id)}
                  className={`w-full text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#101A22] border-emerald-500/50'
                      : 'bg-[#0B1218] border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-300 shrink-0">
                        {rel.tipoRelacionamento === 'PARCEIRO_OPERACIONAL' ? (
                          <Truck className="w-4 h-4" />
                        ) : (
                          <Building2 className="w-4 h-4" />
                        )}
                      </div>
                      <div>
                        <div className="text-sm font-semibold text-slate-100">
                          {rel.parceiroNomeFantasia}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400">
                          CNPJ: {rel.parceiroCnpj} • {rel.categoriaServico}
                        </div>
                      </div>
                    </div>

                    <div className="text-right">
                      <div
                        className={`text-xs font-semibold inline-flex items-center gap-1 ${
                          rel.status === 'VINCULO_ATIVO' ? 'text-emerald-400' : 'text-amber-300'
                        }`}
                      >
                        {rel.status === 'VINCULO_ATIVO' ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <Clock className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {rel.status === 'VINCULO_ATIVO' ? 'Vínculo Ativo' : 'Aguardando Cadastro'}
                        </span>
                      </div>
                      {rel.reivindicadoRetroativamente && (
                        <div className="text-[11px] text-emerald-300/80 mt-0.5">
                          Histórico reivindicado via CNPJ
                        </div>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 space-y-4">
          {selectedRel && (
            <div className="p-5 rounded-xl bg-[#0B1218] border border-slate-800 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">
                    {selectedRel.parceiroNomeFantasia}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {selectedRel.status === 'VINCULO_ATIVO'
                      ? 'Visibilidade mútua ativa entre as duas empresas.'
                      : 'Os registros abaixo serão vinculados automaticamente quando este CNPJ se cadastrar no Urutau.'}
                  </p>
                </div>
                <Handshake className="w-4 h-4 text-emerald-400 shrink-0" />
              </div>

              <form onSubmit={handleAddInteraction} className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={logTipo}
                    onChange={(e) => setLogTipo(e.target.value as any)}
                    className="px-2.5 py-2 rounded-lg bg-[#101A22] border border-slate-700 text-xs text-slate-100"
                  >
                    <option value="fornecimento">Fornecimento</option>
                    <option value="entrega">Entrega Operacional</option>
                    <option value="avaliacao">Avaliação (1 a 5)</option>
                    <option value="observacao">Observação</option>
                  </select>
                  {logTipo === 'avaliacao' ? (
                    <select
                      value={logNota}
                      onChange={(e) => setLogNota(e.target.value)}
                      className="px-2.5 py-2 rounded-lg bg-[#101A22] border border-slate-700 text-xs text-slate-100"
                    >
                      <option value="5">5 estrelas</option>
                      <option value="4">4 estrelas</option>
                      <option value="3">3 estrelas</option>
                      <option value="2">2 estrelas</option>
                      <option value="1">1 estrela</option>
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={logValorReais}
                      onChange={(e) => setLogValorReais(e.target.value)}
                      placeholder="Valor R$ (opcional)"
                      className="px-2.5 py-2 rounded-lg bg-[#101A22] border border-slate-700 text-xs font-mono text-slate-100 tabular-nums"
                    />
                  )}
                </div>
                <div className="flex gap-2">
                  <input
                    required
                    type="text"
                    value={logDescricao}
                    onChange={(e) => setLogDescricao(e.target.value)}
                    placeholder="Descreva o fornecimento, entrega ou observação..."
                    className="flex-1 px-3 py-2 rounded-lg bg-[#101A22] border border-slate-700 text-xs text-slate-100"
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Registrar
                  </button>
                </div>
              </form>

              <div className="space-y-2 pt-2 border-t border-slate-800">
                <div className="text-xs font-semibold text-slate-300">Histórico deste Vínculo</div>
                {selectedRel.historico.map((h) => (
                  <div
                    key={h.id}
                    className="p-3 rounded-lg bg-[#101A22] border border-slate-800 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span className="uppercase font-semibold text-slate-300">{h.tipo}</span>
                      <span className="font-mono tabular-nums">{h.dataReferencia}</span>
                    </div>
                    <div className="text-slate-200">{h.descricao}</div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                      <span>{h.valorCentavos ? formatMoney(h.valorCentavos) : ''}</span>
                      {h.notaAvaliacao && (
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          <Star className="w-3 h-3 fill-amber-300" />
                          <span>{h.notaAvaliacao}/5</span>
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="p-5 rounded-xl bg-[#0B1218] border border-slate-800 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <History className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Linha do Tempo de Vínculos e Histórico Verificado</span>
            </div>
            <div className="divide-y divide-slate-800">
              {timelineItems.slice(0, 6).map((item) => (
                <div key={item.id} className="py-2.5 text-xs space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-100">{item.parceiro}</span>
                    <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                      {item.dataReferencia}
                    </span>
                  </div>
                  <div className="text-slate-400">{item.descricao}</div>
                  {item.retroativo && (
                    <div className="text-[11px] text-emerald-400">
                      Reivindicado retroativamente na rede B2B
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
