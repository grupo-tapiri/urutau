import crypto from 'node:crypto';
import type {
  DomainEvent,
  DurableBrokerPort
} from '../../../packages/shared-events/src/index.ts';
import {
  TalentosDatabase,
  normalizeCpfDigits,
  type ShadowWorkerHistoryRecord,
  type TalentApplicationRecord,
  type TalentJobPostingRecord,
  type VerifiedExperienceBadge,
  type VerifiedTimelineEntry,
  type WorkerCourseCertificate,
  type WorkerCourseProgressRecord,
  type WorkerResumeRecord
} from './db/talentosDatabase.ts';

export interface UpsertResumeInput {
  workerId: string;
  cpf?: string;
  nome: string;
  email?: string;
  telefone?: string;
  cidadeRegiao?: string;
  areaPrincipal?: string;
  bio?: string;
  habilidades?: string[];
  disponivelFreelancer?: boolean;
  pretensaoDiariaCentavos?: number;
  experienciasManuais?: WorkerResumeRecord['experienciasManuais'];
}

export interface ApplyJobInput {
  workerId: string;
  workerNome?: string;
  vagaId: string;
  mensagem?: string;
  correlationId?: string;
}

/**
 * Servico autonomo de Talentos, Curriculo Digital, Cursos, Vagas & Orientacoes (talentos-service).
 *
 * - 100% independente, com banco exclusivo e comunicacao exclusiva via Message Broker.
 * - Escuta:
 *   1. `VagaOuDiariaPublicada` (alimenta o Mural de Vagas e Diarias em tempo real)
 *   2. `VinculoTrabalhadorAprovado` (atualiza candidatura e grava Selo de Experiencia Verificada)
 *   3. `DocumentoReivindicadoNaRede` (tipo CPF -> reconcilia historico previo e emite `HistoricoRetroativoSincronizado`)
 *   4. `HistoricoRetroativoSincronizado` (tipo CPF vindo de rh-service/escala-service -> enriquece Linha do Tempo Verificada)
 * - Emite:
 *   - `CandidaturaTrabalhadorEnviada`
 *   - `HistoricoRetroativoSincronizado`
 */
export class TalentosService {
  private readonly db: TalentosDatabase;
  private readonly broker: DurableBrokerPort;
  private outboxTimer: ReturnType<typeof setInterval> | null = null;
  private unsubscribers: Array<() => Promise<void>> = [];

  constructor(db: TalentosDatabase, broker: DurableBrokerPort) {
    this.db = db;
    this.broker = broker;
  }

  async start(outboxIntervalMs = 250): Promise<void> {
    const unsubJob = await this.broker.subscribe(
      'VagaOuDiariaPublicada',
      'talentos-service.vaga-ou-diaria-publicada',
      async (event) => {
        await this.handleJobPublished(event);
      }
    );

    const unsubApproved = await this.broker.subscribe(
      'VinculoTrabalhadorAprovado',
      'talentos-service.vinculo-trabalhador-aprovado',
      async (event) => {
        await this.handleMembershipApproved(event);
      }
    );

    const unsubDocClaimed = await this.broker.subscribe(
      'DocumentoReivindicadoNaRede',
      'talentos-service.documento-reivindicado',
      async (event) => {
        await this.handleDocumentClaimed(event);
      }
    );

    const unsubRetroSync = await this.broker.subscribe(
      'HistoricoRetroativoSincronizado',
      'talentos-service.historico-retroativo-sincronizado',
      async (event) => {
        await this.handleExternalRetroactiveSync(event);
      }
    );

    this.unsubscribers.push(unsubJob, unsubApproved, unsubDocClaimed, unsubRetroSync);

    await this.flushOutbox();
    this.outboxTimer = setInterval(() => {
      void this.flushOutbox();
    }, outboxIntervalMs);
  }

  async stop(): Promise<void> {
    if (this.outboxTimer) {
      clearInterval(this.outboxTimer);
      this.outboxTimer = null;
    }
    for (const unsub of this.unsubscribers) {
      await unsub();
    }
    this.unsubscribers = [];
    await this.broker.close();
  }

  async flushOutbox(): Promise<number> {
    const pending = this.db.getPendingOutbox();
    let count = 0;
    for (const record of pending) {
      try {
        await this.broker.publish(record.event);
        this.db.markOutboxPublished(record.id);
        count += 1;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        this.db.markOutboxFailed(record.id, msg);
      }
    }
    return count;
  }

  // ============================================================================
  // 1. CURRICULO DIGITAL
  // ============================================================================
  getOrCreateResume(workerId: string, fallbackNome = 'Profissional Urutau'): WorkerResumeRecord {
    const existing = this.db.getResume(workerId);
    if (existing) return existing;
    const now = new Date().toISOString();
    return this.db.upsertResume({
      workerId,
      nome: fallbackNome,
      cidadeRegiao: 'Sao Paulo - SP',
      areaPrincipal: 'Atendimento & Operacoes',
      bio: '',
      habilidades: [],
      disponivelFreelancer: true,
      pretensaoDiariaCentavos: 18000,
      experienciasManuais: [],
      certificadosConcluidos: [],
      selosExperienciaVerificados: [],
      atualizadoEm: now
    });
  }

  saveResume(input: UpsertResumeInput): WorkerResumeRecord {
    const workerId = String(input.workerId || '').trim();
    if (!workerId) throw new Error('workerId obrigatorio para atualizar curriculo.');
    const existing = this.db.getResume(workerId);
    const now = new Date().toISOString();
    const cpfClean = input.cpf ? normalizeCpfDigits(input.cpf) : existing?.cpf;

    const resume: WorkerResumeRecord = {
      workerId,
      cpf: cpfClean && cpfClean.length === 11 ? cpfClean : existing?.cpf,
      nome: String(input.nome || existing?.nome || 'Profissional Urutau').trim(),
      email: input.email ? String(input.email).trim().toLowerCase() : existing?.email,
      telefone: input.telefone ? String(input.telefone).trim() : existing?.telefone,
      cidadeRegiao: String(input.cidadeRegiao ?? existing?.cidadeRegiao ?? 'Nao informada').trim(),
      areaPrincipal: String(input.areaPrincipal ?? existing?.areaPrincipal ?? 'Operacoes').trim(),
      bio: String(input.bio ?? existing?.bio ?? '').trim(),
      habilidades: Array.isArray(input.habilidades)
        ? input.habilidades.map((h) => String(h).trim()).filter(Boolean)
        : existing?.habilidades || [],
      disponivelFreelancer:
        input.disponivelFreelancer !== undefined
          ? Boolean(input.disponivelFreelancer)
          : existing?.disponivelFreelancer ?? true,
      pretensaoDiariaCentavos:
        typeof input.pretensaoDiariaCentavos === 'number'
          ? Math.max(0, Math.round(input.pretensaoDiariaCentavos))
          : existing?.pretensaoDiariaCentavos ?? 0,
      experienciasManuais: Array.isArray(input.experienciasManuais)
        ? input.experienciasManuais
        : existing?.experienciasManuais || [],
      certificadosConcluidos: existing?.certificadosConcluidos || [],
      selosExperienciaVerificados: existing?.selosExperienciaVerificados || [],
      atualizadoEm: now
    };

    return this.db.upsertResume(resume);
  }

  // ============================================================================
  // 2. CURSOS & CERTIFICADOS AUTOMATICOS NO CURRICULO
  // ============================================================================
  listCoursesWithProgress(workerId?: string) {
    const courses = this.db.listCourses();
    if (!workerId) return courses.map((c) => ({ ...c, progresso: null }));
    const progressList = this.db.listCourseProgress(workerId);
    return courses.map((c) => ({
      ...c,
      progresso: progressList.find((p) => p.cursoId === c.cursoId) || null
    }));
  }

  completeCourseLesson(
    workerId: string,
    cursoId: string,
    aulaId: string
  ): { progress: WorkerCourseProgressRecord; certificadoEmitido?: WorkerCourseCertificate } {
    const course = this.db.getCourseById(cursoId);
    if (!course) throw new Error('Curso nao encontrado no catalogo.');
    if (!course.aulas.some((a) => a.aulaId === aulaId)) {
      throw new Error('Aula nao pertence ao curso selecionado.');
    }

    const current = this.db
      .listCourseProgress(workerId)
      .find((p) => p.cursoId === cursoId);
    const doneSet = new Set<string>(current?.aulasConcluidasIds || []);
    doneSet.add(aulaId);

    const aulasConcluidasIds = Array.from(doneSet);
    const progressoPercentual = Math.round((aulasConcluidasIds.length / course.aulas.length) * 100);
    const concluido = aulasConcluidasIds.length >= course.aulas.length;
    const now = new Date().toISOString();

    let certificado: WorkerCourseCertificate | undefined;
    let timelineEntry: VerifiedTimelineEntry | undefined;

    if (concluido) {
      const certId = current?.certificadoId || `cert_${crypto.randomUUID()}`;
      certificado = {
        certificadoId: certId,
        cursoId: course.cursoId,
        cursoTitulo: course.titulo,
        cargaHorariaHoras: course.cargaHorariaHoras,
        codigoVerificacao: `URU-${course.cursoId.slice(4, 8).toUpperCase()}-${certId.slice(5, 11).toUpperCase()}`,
        emitidoEm: now
      };
      timelineEntry = {
        id: `tl_cert_${certId}`,
        workerId,
        titulo: `Certificado concluido: ${course.titulo}`,
        subtitulo: `Carga horaria de ${course.cargaHorariaHoras}h - Codigo ${certificado.codigoVerificacao}`,
        categoria: 'certificado',
        retroativo: false,
        origemServico: 'talentos-service',
        ocorridoEm: now
      };
    }

    const progress: WorkerCourseProgressRecord = {
      workerId,
      cursoId,
      aulasConcluidasIds,
      progressoPercentual,
      concluido,
      certificadoId: certificado?.certificadoId || current?.certificadoId,
      atualizadoEm: now
    };

    const saved = this.db.upsertCourseProgress(progress, certificado, timelineEntry);
    return { progress: saved, certificadoEmitido: certificado };
  }

  completeFullCourse(workerId: string, cursoId: string) {
    const course = this.db.getCourseById(cursoId);
    if (!course) throw new Error('Curso nao encontrado.');
    let lastResult: { progress: WorkerCourseProgressRecord; certificadoEmitido?: WorkerCourseCertificate } | null = null;
    for (const aula of course.aulas) {
      lastResult = this.completeCourseLesson(workerId, cursoId, aula.aulaId);
    }
    return lastResult!;
  }

  // ============================================================================
  // 3. MURAL DE VAGAS & CANDIDATURA EM 1 CLIQUE
  // ============================================================================
  listJobs(filters?: { regiao?: string; area?: string; contractType?: string; busca?: string }) {
    return this.db.listJobs(filters);
  }

  listApplications(workerId: string) {
    return this.db.listApplications(workerId);
  }

  async applyToJob(
    input: ApplyJobInput
  ): Promise<{ application: TalentApplicationRecord; alreadyApplied: boolean }> {
    const workerId = String(input.workerId || '').trim();
    const vagaId = String(input.vagaId || '').trim();
    if (!workerId || !vagaId) {
      throw new Error('workerId e vagaId sao obrigatorios para candidatura.');
    }

    const job = this.db.getJobById(vagaId);
    if (!job || !job.ativa) {
      throw new Error('Vaga ou diaria nao encontrada ou encerrada.');
    }

    const existing = this.db.findApplication(workerId, vagaId);
    if (existing) {
      return { application: existing, alreadyApplied: true };
    }

    const resume = this.getOrCreateResume(workerId, input.workerNome || 'Profissional Urutau');
    const now = new Date().toISOString();
    const correlationId: string = input.correlationId || crypto.randomUUID();

    const application: TalentApplicationRecord = {
      candidaturaId: `cand_${crypto.randomUUID()}`,
      vagaId: job.vagaId,
      companyId: job.companyId,
      companyName: job.companyName,
      workerId,
      workerNome: input.workerNome || resume.nome,
      mensagem: input.mensagem ? String(input.mensagem).trim() : undefined,
      status: 'enviada',
      enviadaEm: now,
      atualizadaEm: now
    };

    const event: DomainEvent<'CandidaturaTrabalhadorEnviada'> = {
      eventId: crypto.randomUUID(),
      eventType: 'CandidaturaTrabalhadorEnviada',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: job.companyId,
      correlationId,
      producer: 'talentos-service',
      payload: {
        candidaturaId: application.candidaturaId,
        vagaId: job.vagaId,
        companyId: job.companyId,
        workerId,
        workerNome: application.workerNome,
        workerEmail: resume.email,
        workerTelefone: resume.telefone,
        areaPrincipal: resume.areaPrincipal,
        habilidades: resume.habilidades,
        certificadosCount: resume.certificadosConcluidos.length,
        selosVerificadosCount: resume.selosExperienciaVerificados.length,
        mensagem: application.mensagem,
        enviadaEm: now
      }
    };

    const saved = this.db.commitApplicationWithOutbox(application, [event]);
    await this.flushOutbox();
    return { application: saved, alreadyApplied: false };
  }

  // ============================================================================
  // 4. ORIENTACOES & HISTORICO / SHADOW PROFILES
  // ============================================================================
  listOrientations() {
    return this.db.listOrientations();
  }

  recordShadowExperience(input: {
    cpf: string;
    companyId: number;
    companyName: string;
    cargo: string;
    descricao: string;
    dataReferencia?: string;
    avaliacaoNota?: number;
  }): ShadowWorkerHistoryRecord {
    const cpf = normalizeCpfDigits(input.cpf);
    if (cpf.length !== 11) throw new Error('CPF invalido (11 digitos).');
    const now = new Date().toISOString();
    const record: ShadowWorkerHistoryRecord = {
      id: `shw_${crypto.randomUUID()}`,
      cpf,
      statusConta: 'SHADOW_NAO_REGISTRADO',
      companyId: input.companyId,
      companyName: String(input.companyName || `Empresa #${input.companyId}`).trim(),
      cargo: String(input.cargo || 'Freelancer').trim(),
      descricao: String(input.descricao || 'Diaria executada').trim(),
      dataReferencia: String(input.dataReferencia || now.slice(0, 10)).slice(0, 10),
      avaliacaoNota: input.avaliacaoNota,
      criadoEm: now
    };
    return this.db.recordShadowHistory(record);
  }

  getVerifiedTimeline(workerId: string) {
    return this.db.listTimeline(workerId);
  }

  getWorkerPortalSnapshot(workerId: string, fallbackNome?: string) {
    const curriculo = this.getOrCreateResume(workerId, fallbackNome);
    return {
      ok: true,
      service: 'talentos-service',
      curriculo,
      cursos: this.listCoursesWithProgress(workerId),
      vagas: this.listJobs(),
      candidaturas: this.listApplications(workerId),
      orientacoes: this.listOrientations(),
      linhaDoTempoVerificada: this.getVerifiedTimeline(workerId)
    };
  }

  // ============================================================================
  // CONSUMIDORES EVENT-DRIVEN
  // ============================================================================
  async handleJobPublished(event: DomainEvent<'VagaOuDiariaPublicada'>): Promise<void> {
    const p = event.payload;
    const job: TalentJobPostingRecord = {
      vagaId: p.vagaId,
      companyId: p.companyId,
      companyName: p.companyName,
      unidadeId: p.unidadeId,
      titulo: p.titulo,
      descricao: p.descricao,
      area: p.area,
      regiao: p.regiao,
      contractType: p.contractType,
      cargo: p.cargo,
      valorCentavos: p.valorCentavos,
      periodoReferencia: p.periodoReferencia,
      allowedModulesSugeridos: p.allowedModulesSugeridos || ['escala'],
      ativa: true,
      arquivadoLegal: false,
      publicadaEm: p.publicadaEm || event.occurredAt
    };
    this.db.upsertJobFromEvent(event.eventId, job);
  }

  async handleMembershipApproved(event: DomainEvent<'VinculoTrabalhadorAprovado'>): Promise<void> {
    if (this.db.hasProcessedEvent(event.eventId)) return;
    const p = event.payload;

    this.db.markApplicationApproved(p.candidaturaId, p.workerId, p.vagaId);

    const badge: VerifiedExperienceBadge = {
      seloId: `selo_vinc_${p.vinculoId}`,
      companyId: p.companyId,
      companyName: p.companyName,
      cargo: p.cargo,
      contractType: p.contractType,
      descricao: `Vinculo ${p.contractType} aprovado pela empresa ${p.companyName} (${p.cargo}).`,
      retroativo: false,
      origemServico: event.producer,
      verificadoEm: p.aprovadoEm || event.occurredAt
    };

    const timeline: VerifiedTimelineEntry = {
      id: `tl_vinc_${p.vinculoId}`,
      workerId: p.workerId,
      titulo: `Vinculo ${p.contractType} aprovado em ${p.companyName}`,
      subtitulo: `Cargo: ${p.cargo} • Modulos liberados: ${(p.allowedModules || []).join(', ') || 'escala'}`,
      categoria: 'vinculo',
      companyId: p.companyId,
      companyName: p.companyName,
      retroativo: false,
      origemServico: event.producer,
      ocorridoEm: p.aprovadoEm || event.occurredAt
    };

    this.db.appendVerifiedBadgeAndTimeline(p.workerId, p.workerNome, badge, timeline);
    this.db.markEventProcessed(event.eventId);
  }

  async handleDocumentClaimed(event: DomainEvent<'DocumentoReivindicadoNaRede'>): Promise<void> {
    if (event.payload.tipo !== 'CPF') return;
    const cpfDigits = normalizeCpfDigits(event.payload.documento);
    if (cpfDigits.length !== 11) return;

    const now = new Date().toISOString();
    const { alreadyProcessed, reconciledCount } = this.db.reconcileShadowByCpfWithOutbox(
      event.eventId,
      cpfDigits,
      event.payload.entityId,
      event.payload.nome,
      event.payload.reivindicadoEm || now,
      (reconciled) => {
        if (reconciled.length === 0) return [];
        const syncEvent: DomainEvent<'HistoricoRetroativoSincronizado'> = {
          eventId: crypto.randomUUID(),
          eventType: 'HistoricoRetroativoSincronizado',
          schemaVersion: 1,
          occurredAt: now,
          tenantId: event.tenantId,
          correlationId: event.correlationId,
          producer: 'talentos-service',
          payload: {
            origemServico: 'talentos-service',
            tipo: 'CPF',
            documento: cpfDigits,
            entityId: event.payload.entityId,
            registrosReconciliados: reconciled.length,
            resumoItens: reconciled.map(
              (r) => `${r.cargo} em ${r.companyName} (${r.dataReferencia}): ${r.descricao}`
            ),
            sincronizadoEm: now
          }
        };
        return [syncEvent];
      }
    );

    if (!alreadyProcessed && reconciledCount > 0) {
      await this.flushOutbox();
    }
  }

  async handleExternalRetroactiveSync(
    event: DomainEvent<'HistoricoRetroativoSincronizado'>
  ): Promise<void> {
    if (event.payload.tipo !== 'CPF') return;
    if (event.payload.origemServico === 'talentos-service') return;
    if (event.payload.registrosReconciliados <= 0) return;

    this.db.recordExternalRetroactiveSync(
      event.eventId,
      event.payload.entityId,
      normalizeCpfDigits(event.payload.documento),
      event.payload.origemServico,
      event.payload.resumoItens || [],
      event.payload.sincronizadoEm || event.occurredAt
    );
  }
}
