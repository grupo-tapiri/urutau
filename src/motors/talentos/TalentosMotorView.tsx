import React, { useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  Briefcase,
  CheckCircle2,
  Compass,
  FileText,
  History,
  MapPin,
  Search,
  Send,
  ShieldCheck
} from 'lucide-react';
import type { WorkerCompanyMembershipView } from '../../shared/adaptiveErpConfig';

interface TalentosMotorViewProps {
  workerId: string;
  workerName: string;
  workerCpf?: string;
  memberships: WorkerCompanyMembershipView[];
}

interface LocalCourse {
  cursoId: string;
  titulo: string;
  categoria: string;
  cargaHorariaHoras: number;
  descricao: string;
  aulas: Array<{ aulaId: string; titulo: string; duracaoMinutos: number }>;
}

interface LocalJob {
  vagaId: string;
  companyId: number;
  companyName: string;
  titulo: string;
  descricao: string;
  area: string;
  regiao: string;
  contractType: 'CLT' | 'FREELANCER' | 'TEMPORARIO';
  cargo: string;
  valorCentavos: number;
  periodoReferencia: string;
}

interface LocalTimelineItem {
  id: string;
  titulo: string;
  subtitulo: string;
  categoria: 'vinculo' | 'turno_retroativo' | 'certificado';
  retroativo: boolean;
  origemServico: string;
  ocorridoEm: string;
}

const INITIAL_COURSES: LocalCourse[] = [
  {
    cursoId: 'crs_boas_praticas_alimentos',
    titulo: 'Boas Práticas em Manipulação de Alimentos (ANVISA)',
    categoria: 'Gastronomia & Cozinha',
    cargaHorariaHoras: 4,
    descricao: 'Higiene operacional, cadeia fria, validade PVPS e segurança alimentar.',
    aulas: [
      { aulaId: 'a1', titulo: 'Higiene Pessoal e Paramentação', duracaoMinutos: 15 },
      { aulaId: 'a2', titulo: 'Cadeia Fria e Validade PVPS', duracaoMinutos: 20 },
      { aulaId: 'a3', titulo: 'Prevenção de Contaminação Cruzada', duracaoMinutos: 25 }
    ]
  },
  {
    cursoId: 'crs_atendimento_salao',
    titulo: 'Excelência em Atendimento de Salão e PDV Ágil',
    categoria: 'Atendimento & Vendas',
    cargaHorariaHoras: 3,
    descricao: 'Recepção acolhedora, comandas sem erros e comunicação com cozinha/bar.',
    aulas: [
      { aulaId: 'b1', titulo: 'Recepção e Leitura de Mesa', duracaoMinutos: 15 },
      { aulaId: 'b2', titulo: 'Lançamento Ágil de Comandas', duracaoMinutos: 20 }
    ]
  },
  {
    cursoId: 'crs_recepcao_clinica_lgpd',
    titulo: 'Recepção Clínica, Agendamento e Privacidade LGPD',
    categoria: 'Saúde & Serviços',
    cargaHorariaHoras: 4,
    descricao: 'Triagem de pacientes, gestão de encaixes e proteção de dados sensíveis.',
    aulas: [
      { aulaId: 'd1', titulo: 'Triagem e Confirmação de Agenda', duracaoMinutos: 20 },
      { aulaId: 'd2', titulo: 'Sigilo Profissional e LGPD', duracaoMinutos: 25 }
    ]
  }
];

const INITIAL_JOBS: LocalJob[] = [
  {
    vagaId: 'vag_demo_1',
    companyId: 1,
    companyName: 'Pizzaria & Forneria Cumaru',
    titulo: 'Garçom / Atendente de Salão — Diária Sexta e Sábado',
    descricao: 'Atendimento de salão em horário de pico com lançamento de comandas no PDV.',
    area: 'Atendimento',
    regiao: 'Belém - PA',
    contractType: 'FREELANCER',
    cargo: 'Garçom Freelancer',
    valorCentavos: 18000,
    periodoReferencia: 'Sex/Sáb 18h às 23h30'
  },
  {
    vagaId: 'vag_demo_2',
    companyId: 2,
    companyName: 'Clínica Vida Integrada',
    titulo: 'Recepcionista de Consultório (CLT)',
    descricao: 'Agendamento de pacientes, confirmação de consultas e apoio administrativo.',
    area: 'Saúde & Recepção',
    regiao: 'São Paulo - SP',
    contractType: 'CLT',
    cargo: 'Recepcionista Clínica',
    valorCentavos: 245000,
    periodoReferencia: 'Seg a Sex 08h às 17h'
  },
  {
    vagaId: 'vag_demo_3',
    companyId: 3,
    companyName: 'Empório & Mercado Igarapé',
    titulo: 'Operador de Caixa Rápido — Cobertura Temporária',
    descricao: 'Operação de caixa balcão (PIX/Cartão), conferência de troco e emissão de NFC-e.',
    area: 'Varejo & Caixa',
    regiao: 'Belém - PA',
    contractType: 'TEMPORARIO',
    cargo: 'Operador de Caixa',
    valorCentavos: 195000,
    periodoReferencia: '30 dias • Turno Tarde'
  }
];

const ORIENTATION_GUIDES = [
  {
    id: 'ori_1',
    categoria: 'Direitos & Deveres do Freelancer',
    titulo: 'Como combinar diárias com clareza e segurança',
    pontos: [
      'Confirme antes do turno o valor da diária, horário de chegada/saída e forma de pagamento (PIX ou transferência).',
      'Mantenha seu CPF vinculado à conta para que turnos prévios realizados fora da plataforma sejam resgatados automaticamente no seu histórico verificado.',
      'Em imprevistos graves, avise a empresa com mínimo de 4 horas de antecedência para manter sua avaliação alta na rede.'
    ]
  },
  {
    id: 'ori_2',
    categoria: 'Postura Profissional',
    titulo: 'Boas práticas que geram reconvocação imediata',
    pontos: [
      'Chegue 10 minutos antes do início do turno já pronto para a operação.',
      'Evite uso de celular pessoal durante o atendimento ao cliente ou preparo de alimentos.',
      'Valide o encerramento do turno com o gestor para emitir seu Selo de Experiência Verificada.'
    ]
  },
  {
    id: 'ori_3',
    categoria: 'Preparação para Entrevistas',
    titulo: 'Como transformar certificados e selos em contratação CLT',
    pontos: [
      'Conclua cursos gratuitos na aba Cursos: cada certificado entra automaticamente no topo do seu Currículo Digital.',
      'Apresente sua Linha do Tempo Verificada mostrando pontualidade e turnos anteriores executados em empresas da rede.'
    ]
  }
];

function formatMoney(centavos: number): string {
  return (Number(centavos || 0) / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  });
}

export const TalentosMotorView: React.FC<TalentosMotorViewProps> = ({
  workerId,
  workerName,
  workerCpf,
  memberships
}) => {
  const [activeTab, setActiveTab] = useState<
    'curriculo' | 'cursos' | 'vagas' | 'orientacoes' | 'timeline'
  >('curriculo');

  const [areaPrincipal, setAreaPrincipal] = useState('Atendimento, Salão & Caixa');
  const [cidadeRegiao, setCidadeRegiao] = useState('Belém - PA');
  const [bio, setBio] = useState(
    'Profissional versátil com experiência em atendimento ágil, operação de PDV e rotina de equipe.'
  );
  const [habilidadesInput, setHabilidadesInput] = useState(
    'Atendimento ao Cliente, PDV, Fechamento de Caixa, Organização'
  );
  const [disponivelFreelancer, setDisponivelFreelancer] = useState(true);
  const [pretensaoDiariaReais, setPretensaoDiariaReais] = useState('180');
  const [resumeSavedToast, setResumeSavedToast] = useState(false);

  const [completedLessons, setCompletedLessons] = useState<Record<string, string[]>>({
    crs_atendimento_salao: ['b1', 'b2']
  });

  const [appliedJobIds, setAppliedJobIds] = useState<string[]>([]);
  const [filterRegiao, setFilterRegiao] = useState('');
  const [filterArea, setFilterArea] = useState('');
  const [filterContract, setFilterContract] = useState('');

  const [timeline, setTimeline] = useState<LocalTimelineItem[]>([
    {
      id: 'tl_retro_1',
      titulo: 'Diária recuperada retroativamente — Pizzaria & Forneria Cumaru',
      subtitulo:
        'Turno de reforço em 2026-11-18 registrado previamente via CPF antes do seu cadastro no Urutau e reconciliado automaticamente.',
      categoria: 'turno_retroativo',
      retroativo: true,
      origemServico: 'escala-service',
      ocorridoEm: '2026-11-18'
    },
    {
      id: 'tl_retro_2',
      titulo: 'Avaliação 5/5 recuperada — RH Operacional',
      subtitulo:
        'Cadastro prévio (Shadow Profile) vinculado ao seu CPF foi unificado à sua conta oficial com status VINCULO_ATIVO.',
      categoria: 'turno_retroativo',
      retroativo: true,
      origemServico: 'rh-service',
      ocorridoEm: '2026-11-19'
    }
  ]);

  const certificados = useMemo(() => {
    return INITIAL_COURSES.filter((c) => {
      const done = completedLessons[c.cursoId] || [];
      return done.length >= c.aulas.length;
    }).map((c) => ({
      cursoId: c.cursoId,
      titulo: c.titulo,
      cargaHorariaHoras: c.cargaHorariaHoras,
      codigo: `URU-${c.cursoId.slice(4, 8).toUpperCase()}-VERIF`
    }));
  }, [completedLessons]);

  const filteredJobs = useMemo(() => {
    return INITIAL_JOBS.filter((j) => {
      if (filterRegiao && !j.regiao.toLowerCase().includes(filterRegiao.toLowerCase())) {
        return false;
      }
      if (filterArea && !j.area.toLowerCase().includes(filterArea.toLowerCase())) {
        return false;
      }
      if (filterContract && j.contractType !== filterContract) {
        return false;
      }
      return true;
    });
  }, [filterRegiao, filterArea, filterContract]);

  const handleToggleLesson = (curso: LocalCourse, aulaId: string) => {
    const current = new Set(completedLessons[curso.cursoId] || []);
    if (current.has(aulaId)) current.delete(aulaId);
    else current.add(aulaId);
    const nextList = Array.from(current);
    setCompletedLessons((prev) => ({ ...prev, [curso.cursoId]: nextList }));

    if (nextList.length === curso.aulas.length) {
      const certEntryId = `tl_cert_${curso.cursoId}`;
      setTimeline((prev) =>
        prev.some((t) => t.id === certEntryId)
          ? prev
          : [
              {
                id: certEntryId,
                titulo: `Certificado emitido: ${curso.titulo}`,
                subtitulo: `Carga horária de ${curso.cargaHorariaHoras}h adicionada automaticamente ao seu Currículo Digital.`,
                categoria: 'certificado',
                retroativo: false,
                origemServico: 'talentos-service',
                ocorridoEm: new Date().toISOString().slice(0, 10)
              },
              ...prev
            ]
      );
    }
  };

  const handleApplyJob = (job: LocalJob) => {
    if (appliedJobIds.includes(job.vagaId)) return;
    setAppliedJobIds((prev) => [...prev, job.vagaId]);
  };

  const handleSaveResume = (e: React.FormEvent) => {
    e.preventDefault();
    setResumeSavedToast(true);
    setTimeout(() => setResumeSavedToast(false), 3000);
  };

  return (
    <div className="space-y-5 text-slate-100">
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-800">
        <div>
          <h2 className="text-lg font-bold text-slate-100">
            Meu Espaço Profissional — {workerName}
          </h2>
          <p className="text-xs text-slate-400">
            Conta pessoal independente (ID: {workerId}
            {workerCpf ? ` • CPF: ${workerCpf}` : ''}). Seu currículo, certificados e histórico verificado pertencem a você mesmo sem vínculo ativo com nenhuma empresa.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {[
            { id: 'curriculo', label: 'Currículo Digital', icon: FileText },
            { id: 'cursos', label: 'Cursos & Certificados', icon: Award },
            { id: 'vagas', label: 'Mural de Vagas & Diárias', icon: Briefcase },
            { id: 'orientacoes', label: 'Orientações', icon: Compass },
            { id: 'timeline', label: 'Histórico Verificado', icon: History }
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as any)}
                className={`px-3 py-2 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                    : 'bg-[#0B1218] border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl bg-[#0B1218] border border-slate-800">
          <div className="text-xs text-slate-400">Empresas Vinculadas</div>
          <div className="text-xl font-bold text-slate-100 mt-1 tabular-nums">
            {memberships.filter((m) => m.ativo).length}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#0B1218] border border-slate-800">
          <div className="text-xs text-slate-400">Certificados Concluídos</div>
          <div className="text-xl font-bold text-emerald-400 mt-1 tabular-nums">
            {certificados.length}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#0B1218] border border-slate-800">
          <div className="text-xs text-slate-400">Registros Recuperados (CPF)</div>
          <div className="text-xl font-bold text-amber-300 mt-1 tabular-nums">
            {timeline.filter((t) => t.retroativo).length}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#0B1218] border border-slate-800">
          <div className="text-xs text-slate-400">Candidaturas Enviadas</div>
          <div className="text-xl font-bold text-slate-100 mt-1 tabular-nums">
            {appliedJobIds.length}
          </div>
        </div>
      </div>

      {activeTab === 'curriculo' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleSaveResume}
            className="lg:col-span-7 p-5 rounded-xl bg-[#0B1218] border border-slate-800 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">Dados Profissionais</h3>
              {resumeSavedToast && (
                <span className="text-xs text-emerald-400 font-medium">Currículo salvo</span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Área Principal</label>
                <input
                  type="text"
                  value={areaPrincipal}
                  onChange={(e) => setAreaPrincipal(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#101A22] border border-slate-700 text-xs text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Cidade / Região</label>
                <input
                  type="text"
                  value={cidadeRegiao}
                  onChange={(e) => setCidadeRegiao(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#101A22] border border-slate-700 text-xs text-slate-100"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Resumo Profissional</label>
              <textarea
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#101A22] border border-slate-700 text-xs text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Habilidades (separadas por vírgula)
              </label>
              <input
                type="text"
                value={habilidadesInput}
                onChange={(e) => setHabilidadesInput(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#101A22] border border-slate-700 text-xs text-slate-100"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={disponivelFreelancer}
                  onChange={(e) => setDisponivelFreelancer(e.target.checked)}
                  className="accent-emerald-500"
                />
                <span>Disponível para diárias Freelancer</span>
              </label>

              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Pretensão diária (R$):</span>
                <input
                  type="text"
                  value={pretensaoDiariaReais}
                  onChange={(e) => setPretensaoDiariaReais(e.target.value)}
                  className="w-24 px-2.5 py-1.5 rounded-lg bg-[#101A22] border border-slate-700 text-xs font-mono text-slate-100 tabular-nums"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Salvar Currículo
                </button>
              </div>
            </div>
          </form>

          <div className="lg:col-span-5 space-y-4">
            <div className="p-5 rounded-xl bg-[#0B1218] border border-slate-800 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                <ShieldCheck className="w-4 h-4" />
                <span>Selos de Experiência Verificada na Rede</span>
              </div>
              {memberships.length > 0 ? (
                <div className="space-y-2">
                  {memberships.map((m) => (
                    <div
                      key={m.vinculoId}
                      className="p-3 rounded-lg bg-[#101A22] border border-slate-800 text-xs"
                    >
                      <div className="font-semibold text-slate-100">{m.companyName}</div>
                      <div className="text-slate-400 mt-0.5">
                        {m.cargo} • {m.contractType} • Módulos: {m.allowedModules.join(', ')}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-slate-400 leading-relaxed">
                  Você ainda não possui vínculos ativos com empresas. Candidate-se no Mural de Vagas ou aguarde o resgate automático de diárias registradas no seu CPF.
                </div>
              )}
            </div>

            <div className="p-5 rounded-xl bg-[#0B1218] border border-slate-800 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <Award className="w-4 h-4 text-amber-400" />
                <span>Certificados Emitidos no Currículo</span>
              </div>
              {certificados.length > 0 ? (
                <div className="space-y-2">
                  {certificados.map((cert) => (
                    <div
                      key={cert.cursoId}
                      className="p-3 rounded-lg bg-[#101A22] border border-slate-800 text-xs flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-medium text-slate-100">{cert.titulo}</div>
                        <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                          {cert.cargaHorariaHoras}h • Código {cert.codigo}
                        </div>
                      </div>
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-slate-400">
                  Conclua as aulas na aba Cursos para emitir seu primeiro certificado verificado.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'cursos' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {INITIAL_COURSES.map((curso) => {
            const done = completedLessons[curso.cursoId] || [];
            const pct = Math.round((done.length / curso.aulas.length) * 100);
            const finished = pct >= 100;
            return (
              <div
                key={curso.cursoId}
                className="p-5 rounded-xl bg-[#0B1218] border border-slate-800 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                    <span>{curso.categoria}</span>
                    <span className="font-mono tabular-nums">{curso.cargaHorariaHoras}h</span>
                  </div>
                  <h3 className="text-sm font-semibold text-slate-100">{curso.titulo}</h3>
                  <p className="text-xs text-slate-400 leading-relaxed">{curso.descricao}</p>

                  <div className="pt-2 space-y-1.5">
                    {curso.aulas.map((aula) => {
                      const isChecked = done.includes(aula.aulaId);
                      return (
                        <label
                          key={aula.aulaId}
                          className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#101A22] border border-slate-800 text-xs cursor-pointer"
                        >
                          <span className="flex items-center gap-2 text-slate-200">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => handleToggleLesson(curso, aula.aulaId)}
                              className="accent-emerald-500"
                            />
                            <span>{aula.titulo}</span>
                          </span>
                          <span className="text-[11px] font-mono text-slate-500 tabular-nums shrink-0">
                            {aula.duracaoMinutos}m
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-800 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400">Progresso</span>
                    <span className="font-mono font-semibold text-emerald-400 tabular-nums">
                      {pct}%
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {finished
                      ? 'Certificado emitido e anexado automaticamente ao seu Currículo.'
                      : 'Conclua todas as aulas para gerar o certificado no seu Currículo.'}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {activeTab === 'vagas' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="relative">
              <MapPin className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={filterRegiao}
                onChange={(e) => setFilterRegiao(e.target.value)}
                placeholder="Filtrar por cidade / região..."
                className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#0B1218] border border-slate-800 text-xs text-slate-100"
              />
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={filterArea}
                onChange={(e) => setFilterArea(e.target.value)}
                placeholder="Filtrar por área (Atendimento, Saúde, Caixa)..."
                className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#0B1218] border border-slate-800 text-xs text-slate-100"
              />
            </div>
            <select
              value={filterContract}
              onChange={(e) => setFilterContract(e.target.value)}
              className="px-3 py-2 rounded-lg bg-[#0B1218] border border-slate-800 text-xs text-slate-200"
            >
              <option value="">Todos os tipos de contrato</option>
              <option value="FREELANCER">Diária Freelancer</option>
              <option value="CLT">Vaga CLT</option>
              <option value="TEMPORARIO">Contrato Temporário</option>
            </select>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {filteredJobs.map((job) => {
              const applied = appliedJobIds.includes(job.vagaId);
              return (
                <div
                  key={job.vagaId}
                  className="p-5 rounded-xl bg-[#0B1218] border border-slate-800 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-emerald-400">{job.contractType}</span>
                      <span className="text-slate-400">{job.regiao}</span>
                    </div>
                    <h3 className="text-sm font-semibold text-slate-100">{job.titulo}</h3>
                    <div className="text-xs text-slate-300 font-medium">{job.companyName}</div>
                    <p className="text-xs text-slate-400 leading-relaxed">{job.descricao}</p>
                    <div className="text-xs text-slate-300 pt-1 tabular-nums">
                      <strong>{formatMoney(job.valorCentavos)}</strong> • {job.periodoReferencia}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={applied}
                    onClick={() => handleApplyJob(job)}
                    className={`w-full py-2 px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                      applied
                        ? 'bg-slate-800 text-emerald-400 cursor-default'
                        : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                    }`}
                  >
                    {applied ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Candidatura Enviada ao RH</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-3.5 h-3.5" />
                        <span>Candidatar-se em 1 Clique</span>
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {activeTab === 'orientacoes' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {ORIENTATION_GUIDES.map((guia) => (
            <div
              key={guia.id}
              className="p-5 rounded-xl bg-[#0B1218] border border-slate-800 space-y-3"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                <BookOpen className="w-4 h-4 shrink-0" />
                <span>{guia.categoria}</span>
              </div>
              <h3 className="text-sm font-semibold text-slate-100">{guia.titulo}</h3>
              <ul className="space-y-2 text-xs text-slate-300 leading-relaxed">
                {guia.pontos.map((p, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="text-emerald-400 font-bold">•</span>
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {activeTab === 'timeline' && (
        <div className="p-5 rounded-xl bg-[#0B1218] border border-slate-800 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Linha do Tempo de Vínculos e Histórico Verificado
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Consolida vínculos aprovados, certificados e turnos/avaliações recuperados retroativamente quando seu CPF foi reivindicado na rede.
            </p>
          </div>

          <div className="divide-y divide-slate-800">
            {timeline.map((item) => (
              <div
                key={item.id}
                className="py-3.5 flex flex-wrap items-start justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-slate-100">{item.titulo}</span>
                    {item.retroativo && (
                      <span className="text-[11px] font-medium text-amber-300">
                        Recuperado retroativamente via CPF
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400">{item.subtitulo}</p>
                </div>
                <div className="text-right text-[11px] font-mono text-slate-500 tabular-nums shrink-0">
                  <div>{item.ocorridoEm}</div>
                  <div>{item.origemServico}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
