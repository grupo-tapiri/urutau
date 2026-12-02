import React, { useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Clock, Plus, Search, User, XCircle } from 'lucide-react';
import type { IsolatedAgendamentoItem } from './index';

interface AgendamentoMotorViewProps {
  companyId: number;
  companyName?: string;
  businessSegment?: string;
}

const STORAGE_KEY = 'urutau_agendamentos_motor_v1';

function loadInitialAppointments(companyId: number): IsolatedAgendamentoItem[] {
  try {
    const raw = localStorage.getItem(`${STORAGE_KEY}_${companyId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}

  const today = new Date().toISOString().slice(0, 10);
  return [
    {
      id: 'agd_seed_1',
      clienteNome: 'Mariana Costa',
      clienteTelefone: '(11) 98842-1120',
      documentoCliente: '349.120.448-01',
      profissionalNome: 'Dra. Camila Nogueira',
      procedimento: 'Consulta Clínica de Avaliação',
      dataHoraInicio: `${today}T09:30`,
      duracaoMinutos: 45,
      valorCentavos: 24000,
      status: 'confirmado',
      observacoes: 'Retorno com exames laboratoriais'
    },
    {
      id: 'agd_seed_2',
      clienteNome: 'Rafael Oliveira',
      clienteTelefone: '(11) 97410-5503',
      profissionalNome: 'Dr. Henrique Prado',
      procedimento: 'Atendimento Especializado / Procedimento',
      dataHoraInicio: `${today}T11:00`,
      duracaoMinutos: 60,
      valorCentavos: 32000,
      status: 'agendado'
    }
  ];
}

function formatMoney(centavos: number): string {
  return (Number(centavos || 0) / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  });
}

export const AgendamentoMotorView: React.FC<AgendamentoMotorViewProps> = ({
  companyId,
  companyName = 'Unidade Ativa'
}) => {
  const [items, setItems] = useState<IsolatedAgendamentoItem[]>(() =>
    loadInitialAppointments(companyId)
  );
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('todos');
  const [showForm, setShowForm] = useState(false);

  const [clienteNome, setClienteNome] = useState('');
  const [clienteTelefone, setClienteTelefone] = useState('');
  const [documentoCliente, setDocumentoCliente] = useState('');
  const [profissionalNome, setProfissionalNome] = useState('');
  const [procedimento, setProcedimento] = useState('');
  const [dataHoraInicio, setDataHoraInicio] = useState(
    `${new Date().toISOString().slice(0, 10)}T14:00`
  );
  const [duracaoMinutos, setDuracaoMinutos] = useState('45');
  const [valorReais, setValorReais] = useState('180');
  const [observacoes, setObservacoes] = useState('');

  const persist = (next: IsolatedAgendamentoItem[]) => {
    setItems(next);
    try {
      localStorage.setItem(`${STORAGE_KEY}_${companyId}`, JSON.stringify(next));
    } catch {}
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!clienteNome.trim() || !procedimento.trim()) return;
    const valorCentavos = Math.max(0, Math.round(Number(valorReais.replace(',', '.') || 0) * 100));
    const novo: IsolatedAgendamentoItem = {
      id: `agd_${Date.now()}`,
      clienteNome: clienteNome.trim(),
      clienteTelefone: clienteTelefone.trim() || undefined,
      documentoCliente: documentoCliente.trim() || undefined,
      profissionalNome: profissionalNome.trim() || 'Profissional Responsável',
      procedimento: procedimento.trim(),
      dataHoraInicio,
      duracaoMinutos: Math.max(15, Number(duracaoMinutos || 30)),
      valorCentavos,
      status: 'confirmado',
      observacoes: observacoes.trim() || undefined
    };
    persist([novo, ...items]);
    setClienteNome('');
    setClienteTelefone('');
    setDocumentoCliente('');
    setProcedimento('');
    setObservacoes('');
    setShowForm(false);
  };

  const handleUpdateStatus = (id: string, status: IsolatedAgendamentoItem['status']) => {
    persist(items.map((item) => (item.id === id ? { ...item, status } : item)));
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== 'todos' && item.status !== statusFilter) return false;
      if (!q) return true;
      return `${item.clienteNome} ${item.profissionalNome} ${item.procedimento}`
        .toLowerCase()
        .includes(q);
    });
  }, [items, search, statusFilter]);

  const metrics = useMemo(() => {
    const ativos = items.filter((i) => i.status !== 'cancelado');
    const concluidos = items.filter((i) => i.status === 'concluido');
    const receitaPrevista = ativos.reduce((acc, i) => acc + i.valorCentavos, 0);
    return {
      totalAtivos: ativos.length,
      concluidos: concluidos.length,
      receitaPrevista
    };
  }, [items]);

  return (
    <div className="space-y-5 text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800">
        <div>
          <h2 className="text-lg font-bold text-slate-100">
            Agendamento de Consultas & Serviços
          </h2>
          <p className="text-xs text-slate-400">
            {companyName} • Motor isolado de agenda clínica e atendimentos sob horário marcado (independente de Reservas de Mesas).
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>{showForm ? 'Fechar Formulário' : 'Novo Agendamento'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-xl bg-[#0B1218] border border-slate-800">
          <div className="text-xs text-slate-400">Atendimentos Agendados</div>
          <div className="text-2xl font-bold text-slate-100 mt-1 tabular-nums">
            {metrics.totalAtivos}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#0B1218] border border-slate-800">
          <div className="text-xs text-slate-400">Concluídos (Prontos p/ NFS-e)</div>
          <div className="text-2xl font-bold text-emerald-400 mt-1 tabular-nums">
            {metrics.concluidos}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#0B1218] border border-slate-800">
          <div className="text-xs text-slate-400">Receita Prevista na Agenda</div>
          <div className="text-2xl font-bold text-slate-100 mt-1 tabular-nums">
            {formatMoney(metrics.receitaPrevista)}
          </div>
        </div>
      </div>

      {showForm && (
        <form
          onSubmit={handleCreate}
          className="p-5 rounded-xl bg-[#0B1218] border border-slate-800 space-y-4"
        >
          <div className="text-sm font-semibold text-slate-100">Cadastrar Novo Horário</div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Paciente / Cliente *</label>
              <input
                required
                type="text"
                value={clienteNome}
                onChange={(e) => setClienteNome(e.target.value)}
                placeholder="Nome completo"
                className="w-full px-3 py-2 rounded-lg bg-[#101A22] border border-slate-700 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">CPF / CNPJ (opcional p/ NFS-e)</label>
              <input
                type="text"
                value={documentoCliente}
                onChange={(e) => setDocumentoCliente(e.target.value)}
                placeholder="000.000.000-00"
                className="w-full px-3 py-2 rounded-lg bg-[#101A22] border border-slate-700 text-xs font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">WhatsApp / Telefone</label>
              <input
                type="text"
                value={clienteTelefone}
                onChange={(e) => setClienteTelefone(e.target.value)}
                placeholder="(11) 99999-0000"
                className="w-full px-3 py-2 rounded-lg bg-[#101A22] border border-slate-700 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Procedimento / Serviço *</label>
              <input
                required
                type="text"
                value={procedimento}
                onChange={(e) => setProcedimento(e.target.value)}
                placeholder="Ex: Consulta Dermatológica / Sessão"
                className="w-full px-3 py-2 rounded-lg bg-[#101A22] border border-slate-700 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Profissional</label>
              <input
                type="text"
                value={profissionalNome}
                onChange={(e) => setProfissionalNome(e.target.value)}
                placeholder="Nome do profissional"
                className="w-full px-3 py-2 rounded-lg bg-[#101A22] border border-slate-700 text-xs text-slate-100"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Data e Hora</label>
                <input
                  type="datetime-local"
                  value={dataHoraInicio}
                  onChange={(e) => setDataHoraInicio(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg bg-[#101A22] border border-slate-700 text-xs text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Valor (R$)</label>
                <input
                  type="text"
                  value={valorReais}
                  onChange={(e) => setValorReais(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg bg-[#101A22] border border-slate-700 text-xs font-mono text-slate-100 tabular-nums"
                />
              </div>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <div className="md:col-span-3">
              <label className="block text-xs text-slate-400 mb-1">Observações Clínicas / Serviço</label>
              <input
                type="text"
                value={observacoes}
                onChange={(e) => setObservacoes(e.target.value)}
                placeholder="Notas rápidas para o atendimento"
                className="w-full px-3 py-2 rounded-lg bg-[#101A22] border border-slate-700 text-xs text-slate-100"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <input
                type="number"
                min={15}
                step={5}
                value={duracaoMinutos}
                onChange={(e) => setDuracaoMinutos(e.target.value)}
                className="w-20 px-2.5 py-2 rounded-lg bg-[#101A22] border border-slate-700 text-xs font-mono text-slate-100 tabular-nums"
                title="Duração em minutos"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
              >
                Confirmar Horário
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar paciente, cliente, profissional ou procedimento..."
            className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#0B1218] border border-slate-800 text-xs text-slate-100"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-lg bg-[#0B1218] border border-slate-800 text-xs text-slate-200"
        >
          <option value="todos">Todos os status</option>
          <option value="agendado">Agendado</option>
          <option value="confirmado">Confirmado</option>
          <option value="concluido">Concluído</option>
          <option value="cancelado">Cancelado</option>
        </select>
      </div>

      <div className="rounded-xl bg-[#0B1218] border border-slate-800 overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="py-3 px-4 font-medium">Horário</th>
              <th className="py-3 px-4 font-medium">Paciente / Cliente</th>
              <th className="py-3 px-4 font-medium">Procedimento & Profissional</th>
              <th className="py-3 px-4 font-medium text-right">Valor</th>
              <th className="py-3 px-4 font-medium">Status</th>
              <th className="py-3 px-4 font-medium text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {filtered.map((item) => (
              <tr key={item.id} className="hover:bg-slate-900/40">
                <td className="py-3 px-4 whitespace-nowrap font-mono text-slate-200 tabular-nums">
                  <div className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-slate-500" />
                    <span>{item.dataHoraInicio.replace('T', ' ')}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                    <Clock className="w-3 h-3" />
                    <span>{item.duracaoMinutos} min</span>
                  </div>
                </td>
                <td className="py-3 px-4">
                  <div className="font-medium text-slate-100">{item.clienteNome}</div>
                  <div className="text-[11px] text-slate-400">
                    {item.clienteTelefone || 'Sem telefone'}
                    {item.documentoCliente ? ` • ${item.documentoCliente}` : ''}
                  </div>
                </td>
                <td className="py-3 px-4">
                  <div className="text-slate-100">{item.procedimento}</div>
                  <div className="text-[11px] text-slate-400 flex items-center gap-1 mt-0.5">
                    <User className="w-3 h-3" />
                    <span>{item.profissionalNome}</span>
                  </div>
                </td>
                <td className="py-3 px-4 text-right font-mono text-slate-100 tabular-nums whitespace-nowrap">
                  {formatMoney(item.valorCentavos)}
                </td>
                <td className="py-3 px-4 whitespace-nowrap">
                  <span
                    className={`text-xs font-medium ${
                      item.status === 'concluido'
                        ? 'text-emerald-400'
                        : item.status === 'cancelado'
                        ? 'text-rose-400'
                        : 'text-amber-300'
                    }`}
                  >
                    {item.status === 'concluido'
                      ? 'Concluído'
                      : item.status === 'cancelado'
                      ? 'Cancelado'
                      : item.status === 'confirmado'
                      ? 'Confirmado'
                      : 'Agendado'}
                  </span>
                </td>
                <td className="py-3 px-4 text-right whitespace-nowrap">
                  {item.status !== 'concluido' && item.status !== 'cancelado' && (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleUpdateStatus(item.id, 'concluido')}
                        className="px-2.5 py-1 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Concluir</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUpdateStatus(item.id, 'cancelado')}
                        className="px-2.5 py-1 rounded bg-slate-900 hover:bg-rose-950/40 border border-slate-700 text-slate-300 hover:text-rose-300 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                      >
                        <XCircle className="w-3 h-3" />
                        <span>Cancelar</span>
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-500">
                  Nenhum agendamento encontrado para o filtro atual.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
