import fs from 'node:fs';
import path from 'node:path';
import type {
  AdaptiveModuleId,
  ShadowAccountStatus,
  WorkerContractType
} from '../../../../packages/shared-events/src/index.ts';

export interface WorkerCourseCertificate {
  certificadoId: string;
  cursoId: string;
  cursoTitulo: string;
  cargaHorariaHoras: number;
  codigoVerificacao: string;
  emitidoEm: string;
}

export interface VerifiedExperienceBadge {
  seloId: string;
  companyId?: number;
  companyName: string;
  cargo: string;
  contractType: WorkerContractType | 'HISTORICO_VERIFICADO';
  descricao: string;
  retroativo: boolean;
  origemServico: string;
  verificadoEm: string;
}

export interface VerifiedTimelineEntry {
  id: string;
  workerId: string;
  cpf?: string;
  titulo: string;
  subtitulo: string;
  categoria: 'vinculo' | 'turno_retroativo' | 'certificado' | 'avaliacao';
  companyId?: number;
  companyName?: string;
  retroativo: boolean;
  origemServico: string;
  ocorridoEm: string;
}

export interface WorkerResumeRecord {
  workerId: string;
  cpf?: string;
  nome: string;
  email?: string;
  telefone?: string;
  cidadeRegiao: string;
  areaPrincipal: string;
  bio: string;
  habilidades: string[];
  disponivelFreelancer: boolean;
  pretensaoDiariaCentavos: number;
  experienciasManuais: Array<{
    id: string;
    empresa: string;
    cargo: string;
    periodo: string;
    descricao: string;
  }>;
  certificadosConcluidos: WorkerCourseCertificate[];
  selosExperienciaVerificados: VerifiedExperienceBadge[];
  atualizadoEm: string;
}

export interface TalentCourseRecord {
  cursoId: string;
  titulo: string;
  categoria: string;
  cargaHorariaHoras: number;
  descricao: string;
  aulas: Array<{
    aulaId: string;
    titulo: string;
    duracaoMinutos: number;
  }>;
}

export interface WorkerCourseProgressRecord {
  workerId: string;
  cursoId: string;
  aulasConcluidasIds: string[];
  progressoPercentual: number;
  concluido: boolean;
  certificadoId?: string;
  atualizadoEm: string;
}

export interface TalentJobPostingRecord {
  vagaId: string;
  companyId: number;
  companyName: string;
  unidadeId: number;
  titulo: string;
  descricao: string;
  area: string;
  regiao: string;
  contractType: WorkerContractType;
  cargo: string;
  valorCentavos: number;
  periodoReferencia: string;
  allowedModulesSugeridos: AdaptiveModuleId[];
  ativa: boolean;
  arquivadoLegal: boolean;
  publicadaEm: string;
}

export interface TalentApplicationRecord {
  candidaturaId: string;
  vagaId: string;
  companyId: number;
  companyName: string;
  workerId: string;
  workerNome: string;
  mensagem?: string;
  status: 'enviada' | 'aprovada' | 'recusada' | 'arquivada';
  enviadaEm: string;
  atualizadaEm: string;
}

export interface TalentOrientationGuideRecord {
  guiaId: string;
  categoria: 'direitos_freelancer' | 'postura_operacional' | 'entrevistas' | 'financeiro_autonomo';
  titulo: string;
  resumo: string;
  pontosChave: string[];
  tempoLeituraMinutos: number;
}

export interface ShadowWorkerHistoryRecord {
  id: string;
  cpf: string;
  workerId?: string;
  statusConta: ShadowAccountStatus;
  companyId: number;
  companyName: string;
  cargo: string;
  descricao: string;
  dataReferencia: string;
  avaliacaoNota?: number;
  criadoEm: string;
  reivindicadoEm?: string;
}

export interface TalentosOutboxRecord {
  id: string;
  event: any;
  status: 'pending' | 'published' | 'failed';
  attempts: number;
  lastError?: string;
  createdAt: string;
  publishedAt?: string;
}

interface TalentosDbSchema {
  curriculos: WorkerResumeRecord[];
  cursos: TalentCourseRecord[];
  progressoCursos: WorkerCourseProgressRecord[];
  vagas: TalentJobPostingRecord[];
  candidaturas: TalentApplicationRecord[];
  orientacoes: TalentOrientationGuideRecord[];
  shadowHistoricos: ShadowWorkerHistoryRecord[];
  linhaDoTempo: VerifiedTimelineEntry[];
  processedEventIds: string[];
  outbox: TalentosOutboxRecord[];
}

export const DEFAULT_COURSES: TalentCourseRecord[] = [
  {
    cursoId: 'crs_boas_praticas_alimentos',
    titulo: 'Boas Praticas em Manipulacao de Alimentos (ANVISA)',
    categoria: 'Gastronomia & Cozinha',
    cargaHorariaHoras: 4,
    descricao: 'Higiene operacional, controle de temperatura, validade PVPS e seguranca alimentar em cozinhas profissionais.',
    aulas: [
      { aulaId: 'a1', titulo: 'Higiene Pessoal e Paramentacao', duracaoMinutos: 15 },
      { aulaId: 'a2', titulo: 'Cadeia Fria e Validade PVPS', duracaoMinutos: 20 },
      { aulaId: 'a3', titulo: 'Prevencao de Contaminacao Cruzada', duracaoMinutos: 25 }
    ]
  },
  {
    cursoId: 'crs_atendimento_salao',
    titulo: 'Excelencia em Atendimento de Salao e PDV Agil',
    categoria: 'Atendimento & Vendas',
    cargaHorariaHoras: 3,
    descricao: 'Recepcao acolhedora, fechamento de comandas sem erros, gestao de gorjetas e comunicacao com cozinha/bar.',
    aulas: [
      { aulaId: 'b1', titulo: 'Recepcao e Leitura de Mesa', duracaoMinutos: 15 },
      { aulaId: 'b2', titulo: 'Lancamento Agil de Comandas', duracaoMinutos: 20 },
      { aulaId: 'b3', titulo: 'Resolucao de Conflitos e Fidelizacao', duracaoMinutos: 15 }
    ]
  },
  {
    cursoId: 'crs_caixa_pdv_varejo',
    titulo: 'Operacao de Caixa Rapido, Sangria e Fechamento',
    categoria: 'Varejo & Caixa',
    cargaHorariaHoras: 3,
    descricao: 'Abertura, recebimento PIX/Cartao/Dinheiro, emissao de NFC-e sob demanda e fechamento cego sem quebras.',
    aulas: [
      { aulaId: 'c1', titulo: 'Conferencia de Fundo de Troco e Sangrias', duracaoMinutos: 20 },
      { aulaId: 'c2', titulo: 'Boas Praticas em Meios de Pagamento', duracaoMinutos: 20 }
    ]
  },
  {
    cursoId: 'crs_recepcao_clinica_lgpd',
    titulo: 'Recepcao Clinica, Agendamento e Privacidade LGPD',
    categoria: 'Saude & Servicos',
    cargaHorariaHoras: 4,
    descricao: 'Confirmacao de consultas, gestao de encaixes, sigilo de dados de pacientes e organizacao de agenda.',
    aulas: [
      { aulaId: 'd1', titulo: 'Triagem e Confirmacao de Agenda', duracaoMinutos: 20 },
      { aulaId: 'd2', titulo: 'Sigilo Profissional e LGPD na Recepcao', duracaoMinutos: 25 }
    ]
  }
];

export const DEFAULT_ORIENTATIONS: TalentOrientationGuideRecord[] = [
  {
    guiaId: 'ori_freelancer_direitos',
    categoria: 'direitos_freelancer',
    titulo: 'Direitos, Deveres e Acordo Claro para Freelancers',
    resumo: 'Como combinar valor de diaria, horario de inicio/fim, alimentacao e forma de pagamento antes de iniciar o turno.',
    pontosChave: [
      'Confirme por escrito valor da diaria, horario de chegada e estimativa de encerramento.',
      'Mantenha sua chave PIX e CPF atualizados no perfil para receber sem atrasos e acumular selos verificados.',
      'Avise com no minimo 4 horas de antecedencia em caso de imprevisto grave para preservar sua reputacao na rede.'
    ],
    tempoLeituraMinutos: 4
  },
  {
    guiaId: 'ori_postura_profissional',
    categoria: 'postura_operacional',
    titulo: 'Postura Profissional que Gera Reconvocacao Imediata',
    resumo: 'Habitos simples de pontualidade, comunicacao e organizacao que colocam voce no topo da lista das empresas.',
    pontosChave: [
      'Chegue 10 minutos antes do inicio do turno ja uniformizado conforme combinado.',
      'Evite uso de celular pessoal durante o atendimento ao publico ou manipulacao de alimentos.',
      'Ao encerrar a diaria, valide o check-out com a lideranca para registrar seu historico verificado.'
    ],
    tempoLeituraMinutos: 3
  },
  {
    guiaId: 'ori_preparo_entrevista',
    categoria: 'entrevistas',
    titulo: 'Como se Destacar em Entrevistas para Vagas CLT e Temporarias',
    resumo: 'Use seus certificados e selos de diarias ja realizadas dentro da rede como prova concreta de experiencia.',
    pontosChave: [
      'Complete pelo menos 2 cursos gratuitos na aba Cursos para exibir certificados no topo do seu curriculo.',
      'Destaque turnos anteriores verificados e disponibilidade real de horarios (noturno, fins de semana, feriados).',
      'Prepare exemplos curtos de problemas resolvidos sob pressao em horarios de pico.'
    ],
    tempoLeituraMinutos: 5
  },
  {
    guiaId: 'ori_financeiro_autonomo',
    categoria: 'financeiro_autonomo',
    titulo: 'Organizacao Financeira para Prestadores e Autonomos',
    resumo: 'Separe ganhos de diarias, reserve impostos do MEI/autonomo e acompanhe seus recebimentos.',
    pontosChave: [
      'Mantenha uma reserva de 10% a 15% de cada diaria para imprevistos e contribuicao previdenciaria (DAS-MEI).',
      'Registre todas as diarias concluidas para comprovar renda e historico profissional.'
    ],
    tempoLeituraMinutos: 4
  }
];

export function normalizeCpfDigits(raw: unknown): string {
  return String(raw || '').replace(/\D/g, '');
}

/**
 * Database-per-Service do talentos-service (100% isolado).
 * Regra Inegociavel (Art. 1o): Zero DELETE fisico.
 */
export class TalentosDatabase {
  private readonly dbFilePath: string;
  private state: TalentosDbSchema;

  constructor(dbFilePath: string) {
    this.dbFilePath = dbFilePath;
    fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
    this.state = this.load();
  }

  private load(): TalentosDbSchema {
    if (!fs.existsSync(this.dbFilePath)) {
      return {
        curriculos: [],
        cursos: DEFAULT_COURSES,
        progressoCursos: [],
        vagas: [],
        candidaturas: [],
        orientacoes: DEFAULT_ORIENTATIONS,
        shadowHistoricos: [],
        linhaDoTempo: [],
        processedEventIds: [],
        outbox: []
      };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.dbFilePath, 'utf-8')) as Partial<TalentosDbSchema>;
      return {
        curriculos: Array.isArray(parsed.curriculos) ? parsed.curriculos : [],
        cursos: Array.isArray(parsed.cursos) && parsed.cursos.length > 0 ? parsed.cursos : DEFAULT_COURSES,
        progressoCursos: Array.isArray(parsed.progressoCursos) ? parsed.progressoCursos : [],
        vagas: Array.isArray(parsed.vagas) ? parsed.vagas : [],
        candidaturas: Array.isArray(parsed.candidaturas) ? parsed.candidaturas : [],
        orientacoes:
          Array.isArray(parsed.orientacoes) && parsed.orientacoes.length > 0
            ? parsed.orientacoes
            : DEFAULT_ORIENTATIONS,
        shadowHistoricos: Array.isArray(parsed.shadowHistoricos) ? parsed.shadowHistoricos : [],
        linhaDoTempo: Array.isArray(parsed.linhaDoTempo) ? parsed.linhaDoTempo : [],
        processedEventIds: Array.isArray(parsed.processedEventIds) ? parsed.processedEventIds : [],
        outbox: Array.isArray(parsed.outbox) ? parsed.outbox : []
      };
    } catch {
      return {
        curriculos: [],
        cursos: DEFAULT_COURSES,
        progressoCursos: [],
        vagas: [],
        candidaturas: [],
        orientacoes: DEFAULT_ORIENTATIONS,
        shadowHistoricos: [],
        linhaDoTempo: [],
        processedEventIds: [],
        outbox: []
      };
    }
  }

  private persist(): void {
    const tmpPath = `${this.dbFilePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), 'utf-8');
    fs.renameSync(tmpPath, this.dbFilePath);
  }

  hasProcessedEvent(eventId: string): boolean {
    return this.state.processedEventIds.includes(eventId);
  }

  markEventProcessed(eventId: string): void {
    if (!this.state.processedEventIds.includes(eventId)) {
      this.state.processedEventIds.push(eventId);
      this.persist();
    }
  }

  // --- Curriculo ---
  getResume(workerId: string): WorkerResumeRecord | undefined {
    return this.state.curriculos.find((c) => c.workerId === workerId);
  }

  findResumeByCpf(cpfDigits: string): WorkerResumeRecord | undefined {
    const clean = normalizeCpfDigits(cpfDigits);
    if (!clean) return undefined;
    return this.state.curriculos.find((c) => c.cpf === clean);
  }

  upsertResume(resume: WorkerResumeRecord): WorkerResumeRecord {
    const idx = this.state.curriculos.findIndex((c) => c.workerId === resume.workerId);
    if (idx >= 0) {
      this.state.curriculos[idx] = { ...this.state.curriculos[idx], ...resume };
    } else {
      this.state.curriculos.push(resume);
    }
    this.persist();
    return idx >= 0 ? this.state.curriculos[idx] : resume;
  }

  appendVerifiedBadgeAndTimeline(
    workerId: string,
    workerNome: string,
    badge: VerifiedExperienceBadge,
    timeline: VerifiedTimelineEntry,
    cpf?: string
  ): WorkerResumeRecord {
    const now = new Date().toISOString();
    let resume = this.getResume(workerId);
    if (!resume) {
      resume = {
        workerId,
        cpf: cpf ? normalizeCpfDigits(cpf) : undefined,
        nome: workerNome || 'Profissional Urutau',
        cidadeRegiao: 'Nao informada',
        areaPrincipal: badge.cargo || 'Operacoes',
        bio: '',
        habilidades: [],
        disponivelFreelancer: true,
        pretensaoDiariaCentavos: 0,
        experienciasManuais: [],
        certificadosConcluidos: [],
        selosExperienciaVerificados: [],
        atualizadoEm: now
      };
      this.state.curriculos.push(resume);
    }
    if (cpf && !resume.cpf) {
      resume.cpf = normalizeCpfDigits(cpf);
    }
    if (!resume.selosExperienciaVerificados.some((s) => s.seloId === badge.seloId)) {
      resume.selosExperienciaVerificados.unshift(badge);
    }
    if (!this.state.linhaDoTempo.some((t) => t.id === timeline.id)) {
      this.state.linhaDoTempo.unshift(timeline);
    }
    resume.atualizadoEm = now;
    this.persist();
    return resume;
  }

  // --- Cursos ---
  listCourses(): TalentCourseRecord[] {
    return this.state.cursos;
  }

  getCourseById(cursoId: string): TalentCourseRecord | undefined {
    return this.state.cursos.find((c) => c.cursoId === cursoId);
  }

  listCourseProgress(workerId: string): WorkerCourseProgressRecord[] {
    return this.state.progressoCursos.filter((p) => p.workerId === workerId);
  }

  upsertCourseProgress(
    progress: WorkerCourseProgressRecord,
    certificate?: WorkerCourseCertificate,
    timelineEntry?: VerifiedTimelineEntry
  ): WorkerCourseProgressRecord {
    const idx = this.state.progressoCursos.findIndex(
      (p) => p.workerId === progress.workerId && p.cursoId === progress.cursoId
    );
    if (idx >= 0) this.state.progressoCursos[idx] = progress;
    else this.state.progressoCursos.push(progress);

    if (certificate) {
      const now = new Date().toISOString();
      let resume = this.getResume(progress.workerId);
      if (!resume) {
        resume = {
          workerId: progress.workerId,
          nome: 'Profissional Urutau',
          cidadeRegiao: 'Nao informada',
          areaPrincipal: 'Operacoes',
          bio: '',
          habilidades: [],
          disponivelFreelancer: true,
          pretensaoDiariaCentavos: 0,
          experienciasManuais: [],
          certificadosConcluidos: [],
          selosExperienciaVerificados: [],
          atualizadoEm: now
        };
        this.state.curriculos.push(resume);
      }
      if (!resume.certificadosConcluidos.some((c) => c.cursoId === certificate.cursoId)) {
        resume.certificadosConcluidos.unshift(certificate);
        resume.atualizadoEm = now;
      }
    }

    if (timelineEntry && !this.state.linhaDoTempo.some((t) => t.id === timelineEntry.id)) {
      this.state.linhaDoTempo.unshift(timelineEntry);
    }

    this.persist();
    return progress;
  }

  // --- Vagas & Candidaturas ---
  upsertJobFromEvent(eventId: string, job: TalentJobPostingRecord): boolean {
    if (this.state.processedEventIds.includes(eventId)) return false;
    this.state.processedEventIds.push(eventId);
    const idx = this.state.vagas.findIndex((v) => v.vagaId === job.vagaId);
    if (idx >= 0) this.state.vagas[idx] = { ...this.state.vagas[idx], ...job };
    else this.state.vagas.unshift(job);
    this.persist();
    return true;
  }

  listJobs(filters?: {
    regiao?: string;
    area?: string;
    contractType?: string;
    busca?: string;
  }): TalentJobPostingRecord[] {
    const regiao = String(filters?.regiao || '').trim().toLowerCase();
    const area = String(filters?.area || '').trim().toLowerCase();
    const contractType = String(filters?.contractType || '').trim().toUpperCase();
    const busca = String(filters?.busca || '').trim().toLowerCase();

    return this.state.vagas.filter((v) => {
      if (!v.ativa || v.arquivadoLegal) return false;
      if (regiao && !v.regiao.toLowerCase().includes(regiao)) return false;
      if (area && !v.area.toLowerCase().includes(area)) return false;
      if (contractType && v.contractType !== contractType) return false;
      if (
        busca &&
        !`${v.titulo} ${v.descricao} ${v.companyName} ${v.cargo} ${v.regiao}`
          .toLowerCase()
          .includes(busca)
      ) {
        return false;
      }
      return true;
    });
  }

  getJobById(vagaId: string): TalentJobPostingRecord | undefined {
    return this.state.vagas.find((v) => v.vagaId === vagaId && !v.arquivadoLegal);
  }

  findApplication(workerId: string, vagaId: string): TalentApplicationRecord | undefined {
    return this.state.candidaturas.find(
      (c) => c.workerId === workerId && c.vagaId === vagaId && c.status !== 'arquivada'
    );
  }

  listApplications(workerId: string): TalentApplicationRecord[] {
    return this.state.candidaturas.filter((c) => c.workerId === workerId);
  }

  commitApplicationWithOutbox(
    application: TalentApplicationRecord,
    events: any[]
  ): TalentApplicationRecord {
    this.state.candidaturas.unshift(application);
    this.enqueueOutbox(events);
    this.persist();
    return application;
  }

  markApplicationApproved(
    candidaturaId: string | undefined,
    workerId: string,
    vagaId: string | undefined
  ): TalentApplicationRecord | null {
    const idx = this.state.candidaturas.findIndex(
      (c) =>
        (candidaturaId && c.candidaturaId === candidaturaId) ||
        (vagaId && c.workerId === workerId && c.vagaId === vagaId)
    );
    if (idx < 0) return null;
    this.state.candidaturas[idx] = {
      ...this.state.candidaturas[idx],
      status: 'aprovada',
      atualizadaEm: new Date().toISOString()
    };
    this.persist();
    return this.state.candidaturas[idx];
  }

  // --- Orientacoes ---
  listOrientations(): TalentOrientationGuideRecord[] {
    return this.state.orientacoes;
  }

  // --- Shadow Profiles & Linha do Tempo Verificada ---
  recordShadowHistory(record: ShadowWorkerHistoryRecord): ShadowWorkerHistoryRecord {
    this.state.shadowHistoricos.unshift(record);
    this.persist();
    return record;
  }

  listTimeline(workerId: string): VerifiedTimelineEntry[] {
    return this.state.linhaDoTempo
      .filter((t) => t.workerId === workerId)
      .sort((a, b) => b.ocorridoEm.localeCompare(a.ocorridoEm));
  }

  reconcileShadowByCpfWithOutbox(
    inboundEventId: string,
    cpfDigits: string,
    workerId: string,
    workerNome: string,
    reivindicadoEm: string,
    outboxFactory: (reconciled: ShadowWorkerHistoryRecord[]) => any[]
  ): { alreadyProcessed: boolean; reconciledCount: number } {
    if (this.state.processedEventIds.includes(inboundEventId)) {
      return { alreadyProcessed: true, reconciledCount: 0 };
    }
    this.state.processedEventIds.push(inboundEventId);

    const matched: ShadowWorkerHistoryRecord[] = [];
    for (const item of this.state.shadowHistoricos) {
      if (item.cpf === cpfDigits && item.statusConta === 'SHADOW_NAO_REGISTRADO') {
        item.workerId = workerId;
        item.statusConta = 'VINCULO_ATIVO';
        item.reivindicadoEm = reivindicadoEm;
        matched.push(item);

        const badge: VerifiedExperienceBadge = {
          seloId: `selo_retro_${item.id}`,
          companyId: item.companyId,
          companyName: item.companyName,
          cargo: item.cargo,
          contractType: 'HISTORICO_VERIFICADO',
          descricao: `Historico recuperado retroativamente: ${item.descricao}`,
          retroativo: true,
          origemServico: 'talentos-service',
          verificadoEm: reivindicadoEm
        };

        const timeline: VerifiedTimelineEntry = {
          id: `tl_retro_${item.id}`,
          workerId,
          cpf: cpfDigits,
          titulo: `Historico recuperado: ${item.cargo} em ${item.companyName}`,
          subtitulo: item.descricao,
          categoria: 'turno_retroativo',
          companyId: item.companyId,
          companyName: item.companyName,
          retroativo: true,
          origemServico: 'talentos-service',
          ocorridoEm: item.dataReferencia || reivindicadoEm
        };

        this.appendVerifiedBadgeAndTimeline(workerId, workerNome, badge, timeline, cpfDigits);
      }
    }

    const events = outboxFactory(matched);
    this.enqueueOutbox(events);
    this.persist();
    return { alreadyProcessed: false, reconciledCount: matched.length };
  }

  recordExternalRetroactiveSync(
    eventId: string,
    workerId: string,
    cpfDigits: string,
    origemServico: string,
    resumoItens: string[],
    sincronizadoEm: string
  ): boolean {
    if (this.state.processedEventIds.includes(eventId)) return false;
    this.state.processedEventIds.push(eventId);

    const resume = this.getResume(workerId);
    const workerNome = resume?.nome || 'Profissional Urutau';

    resumoItens.forEach((resumo, index) => {
      const badge: VerifiedExperienceBadge = {
        seloId: `selo_ext_${eventId}_${index}`,
        companyName: origemServico === 'escala-service' ? 'Escala Operacional Urutau' : 'RH Urutau',
        cargo: 'Experiencia Verificada',
        contractType: 'HISTORICO_VERIFICADO',
        descricao: resumo,
        retroativo: true,
        origemServico,
        verificadoEm: sincronizadoEm
      };

      const timeline: VerifiedTimelineEntry = {
        id: `tl_ext_${eventId}_${index}`,
        workerId,
        cpf: cpfDigits,
        titulo: `Registro recuperado (${origemServico})`,
        subtitulo: resumo,
        categoria: 'turno_retroativo',
        retroativo: true,
        origemServico,
        ocorridoEm: sincronizadoEm
      };

      this.appendVerifiedBadgeAndTimeline(workerId, workerNome, badge, timeline, cpfDigits);
    });

    this.persist();
    return true;
  }

  private enqueueOutbox(events: any[]): void {
    const now = new Date().toISOString();
    for (const ev of events) {
      this.state.outbox.push({
        id: ev.eventId,
        event: ev,
        status: 'pending',
        attempts: 0,
        createdAt: now
      });
    }
  }

  getPendingOutbox(): TalentosOutboxRecord[] {
    return this.state.outbox.filter((o) => o.status === 'pending' || o.status === 'failed');
  }

  markOutboxPublished(id: string): void {
    const rec = this.state.outbox.find((o) => o.id === id);
    if (!rec) return;
    rec.status = 'published';
    rec.publishedAt = new Date().toISOString();
    this.persist();
  }

  markOutboxFailed(id: string, errorMessage: string): void {
    const rec = this.state.outbox.find((o) => o.id === id);
    if (!rec) return;
    rec.status = 'failed';
    rec.attempts += 1;
    rec.lastError = errorMessage;
    this.persist();
  }
}
