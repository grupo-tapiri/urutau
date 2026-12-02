import crypto from 'node:crypto';
import type {
  AdaptiveModuleId,
  DomainEvent,
  DurableBrokerPort,
  ShadowAccountStatus,
  WorkerContractType
} from '../../../packages/shared-events/src/index.ts';
import {
  RhDatabase,
  normalizeRhCpfDigits,
  type RhAttendanceRecord,
  type RhCandidateApplicationRecord,
  type RhEmployeeRecord,
  type RhFreelancerContractRecord,
  type RhJobPostingRecord,
  type RhRoleRecord
} from './db/rhDatabase.ts';

export interface SaveRoleInput {
  id?: string;
  tenantId: number;
  setorId?: number;
  nome: string;
  nivelHierarquia?: number;
  salarioBaseCentavos?: number;
  correlationId?: string;
}

export interface SaveEmployeeInput {
  id?: number;
  tenantId: number;
  unidadeId?: number;
  nome: string;
  cargo: string;
  cpf?: string;
  chavePix?: string;
  statusConta?: ShadowAccountStatus;
  workerId?: string;
  email?: string;
  telefone?: string;
  ativo?: boolean;
  correlationId?: string;
}

export interface HireFreelancerInput {
  opUuid?: string;
  tenantId: number;
  freelancerId: number;
  nome: string;
  cpf?: string;
  chavePix?: string;
  statusConta?: ShadowAccountStatus;
  workerId?: string;
  unidadeId?: number;
  dataDiaria: string;
  valorDiariaCentavos: number;
  correlationId?: string;
}

export interface PublishJobOrShiftInput {
  vagaId?: string;
  tenantId: number;
  companyName: string;
  unidadeId?: number;
  titulo: string;
  descricao: string;
  area: string;
  regiao: string;
  contractType: WorkerContractType;
  cargo: string;
  valorCentavos: number;
  periodoReferencia: string;
  allowedModulesSugeridos?: AdaptiveModuleId[];
  correlationId?: string;
}

export interface ApproveCandidateInput {
  tenantId: number;
  companyName: string;
  candidaturaId: string;
  cargo?: string;
  contractType?: WorkerContractType;
  allowedModules?: AdaptiveModuleId[];
  aprovadoPorUsuarioId: number;
  correlationId?: string;
}

export interface RecordAttendanceInput {
  opUuid?: string;
  tenantId: number;
  colaboradorId: number;
  unidadeId?: number;
  tipo: 'entrada' | 'saida' | 'intervalo_inicio' | 'intervalo_fim';
  validadoPorGeofence?: boolean;
  correlationId?: string;
}

/**
 * Servico autonomo de RH, Cargos, Colaboradores, Freelancers & Ponto (rh-service).
 *
 * - Zero chamadas HTTP para Escala, Caixa ou Governanca.
 * - Ao cadastrar colaborador, emite `rh.employee.saved` e `identity.user.provisioned`
 *   (para `escala-service` provisionar escala fixa automaticamente).
 * - Ao contratar freelancer, emite `workforce.freelancer.hired`
 *   (para `escala-service` agendar reforco E `caixa-service` provisionar a diaria).
 * - Ao arquivar colaborador, emite `rh.employee.archived` e `governanca.session.revoked`
 *   (para derrubar sessoes imediatamente, Art. 13o).
 */
export class RhService {
  private readonly db: RhDatabase;
  private readonly broker: DurableBrokerPort;
  private outboxTimer: ReturnType<typeof setInterval> | null = null;
  private unsubscribers: Array<() => Promise<void>> = [];

  constructor(db: RhDatabase, broker: DurableBrokerPort) {
    this.db = db;
    this.broker = broker;
  }

  async start(outboxIntervalMs = 250): Promise<void> {
    const unsubScale = await this.broker.subscribe(
      'escala.movimento.registrado',
      'rh-service.escala-movimento-registrado',
      async (event) => {
        this.db.recordScaleMirrorIdempotent(event.eventId, {
          tenantId: event.tenantId,
          colaboradorId: event.payload.colaboradorId,
          dataReferencia: event.payload.dataReferencia,
          tipo: event.payload.tipo
        });
      }
    );

    const unsubCandidate = await this.broker.subscribe(
      'CandidaturaTrabalhadorEnviada',
      'rh-service.candidatura-trabalhador-enviada',
      async (event) => {
        await this.handleCandidateApplicationReceived(event);
      }
    );

    const unsubDocClaimed = await this.broker.subscribe(
      'DocumentoReivindicadoNaRede',
      'rh-service.documento-reivindicado',
      async (event) => {
        await this.handleDocumentClaimed(event);
      }
    );

    this.unsubscribers.push(unsubScale, unsubCandidate, unsubDocClaimed);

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
    let publishedCount = 0;

    for (const record of pending) {
      try {
        await this.broker.publish(record.event);
        this.db.markOutboxPublished(record.id);
        publishedCount += 1;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        this.db.markOutboxFailed(record.id, msg);
      }
    }

    return publishedCount;
  }

  async saveRole(input: SaveRoleInput): Promise<RhRoleRecord> {
    const nome = String(input.nome || '').trim();
    if (!nome) throw new Error('Informe o nome do cargo operacional.');

    const now = new Date().toISOString();
    const isUpdate = Boolean(
      input.id && this.db.listRoles(input.tenantId).some((r) => r.id === input.id)
    );

    const role: RhRoleRecord = {
      id: input.id ? String(input.id) : `crg_${crypto.randomUUID()}`,
      tenantId: input.tenantId,
      setorId: Math.max(0, Math.trunc(Number(input.setorId || 0))),
      nome,
      nivelHierarquia: Math.max(1, Math.trunc(Number(input.nivelHierarquia || 1))),
      salarioBaseCentavos: Math.max(0, Math.round(Number(input.salarioBaseCentavos || 0))),
      arquivadoLegal: false,
      criadoEm: now,
      atualizadoEm: now
    };

    const event: DomainEvent<'rh.role.saved'> = {
      eventId: crypto.randomUUID(),
      eventType: 'rh.role.saved',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'rh-service',
      payload: {
        cargoId: role.id,
        nome: role.nome,
        setorId: role.setorId,
        nivelHierarquia: role.nivelHierarquia,
        salarioBaseCentavos: role.salarioBaseCentavos,
        acao: isUpdate ? 'atualizado' : 'criado'
      }
    };

    const saved = this.db.commitRoleWithOutbox(role, [event]);
    await this.flushOutbox();
    return saved;
  }

  async archiveRole(
    tenantId: number,
    roleId: string,
    motivo = 'Arquivamento de cargo',
    correlationId: string = crypto.randomUUID()
  ): Promise<RhRoleRecord | null> {
    const now = new Date().toISOString();
    const archived = this.db.archiveRoleWithOutbox(tenantId, roleId, (role) => [
      {
        eventId: crypto.randomUUID(),
        eventType: 'rh.role.archived',
        schemaVersion: 1,
        occurredAt: now,
        tenantId,
        correlationId,
        producer: 'rh-service',
        payload: {
          cargoId: role.id,
          nome: role.nome,
          motivo
        }
      } satisfies DomainEvent<'rh.role.archived'>
    ]);
    if (archived) await this.flushOutbox();
    return archived;
  }

  async saveEmployee(input: SaveEmployeeInput): Promise<RhEmployeeRecord> {
    const nome = String(input.nome || '').trim();
    const cargo = String(input.cargo || 'Colaborador').trim();
    if (!nome) throw new Error('Informe o nome do colaborador.');

    const now = new Date().toISOString();
    const existingList = this.db.listEmployees(input.tenantId);
    const isUpdate = Boolean(input.id && existingList.some((e) => e.id === input.id));
    const empId = input.id && input.id > 0 ? Math.trunc(input.id) : this.db.nextEmployeeId();
    const correlationId = input.correlationId || crypto.randomUUID();

    const cpfDigits = input.cpf ? normalizeRhCpfDigits(input.cpf) : undefined;
    const resolvedStatusConta: ShadowAccountStatus | undefined =
      input.statusConta || (cpfDigits && !input.workerId ? 'SHADOW_NAO_REGISTRADO' : undefined);

    const employee: RhEmployeeRecord = {
      id: empId,
      tenantId: input.tenantId,
      unidadeId: Math.max(1, Math.trunc(Number(input.unidadeId || 1))),
      nome,
      cargo,
      cpf: cpfDigits && cpfDigits.length === 11 ? cpfDigits : undefined,
      chavePix: input.chavePix ? String(input.chavePix).trim() : undefined,
      statusConta: resolvedStatusConta,
      workerId: input.workerId ? String(input.workerId).trim() : undefined,
      email: input.email ? String(input.email).trim().toLowerCase() : undefined,
      telefone: input.telefone ? String(input.telefone).trim() : undefined,
      ativo: input.ativo !== false,
      arquivadoLegal: false,
      criadoEm: now,
      atualizadoEm: now
    };

    const events: DomainEvent[] = [
      {
        eventId: crypto.randomUUID(),
        eventType: 'rh.employee.saved',
        schemaVersion: 1,
        occurredAt: now,
        tenantId: input.tenantId,
        correlationId,
        producer: 'rh-service',
        payload: {
          colaboradorId: employee.id,
          nome: employee.nome,
          cargo: employee.cargo,
          unidadeId: employee.unidadeId,
          ativo: employee.ativo,
          acao: isUpdate ? 'atualizado' : 'criado'
        }
      }
    ];

    if (!isUpdate) {
      events.push({
        eventId: crypto.randomUUID(),
        eventType: 'identity.user.provisioned',
        schemaVersion: 1,
        occurredAt: now,
        tenantId: input.tenantId,
        correlationId,
        producer: 'rh-service',
        payload: {
          userId: employee.id,
          nome: employee.nome,
          cargo: employee.cargo,
          empresasIds: [input.tenantId]
        }
      });
    }

    const saved = this.db.commitEmployeeWithOutbox(employee, events);
    await this.flushOutbox();
    return saved;
  }

  async archiveEmployee(
    tenantId: number,
    employeeId: number,
    revogadoPorUsuarioId: number,
    motivo = 'Desligamento / arquivamento legal',
    correlationId: string = crypto.randomUUID()
  ): Promise<RhEmployeeRecord | null> {
    const now = new Date().toISOString();
    const archived = this.db.archiveEmployeeWithOutbox(tenantId, employeeId, (emp) => [
      {
        eventId: crypto.randomUUID(),
        eventType: 'rh.employee.archived',
        schemaVersion: 1,
        occurredAt: now,
        tenantId,
        correlationId,
        producer: 'rh-service',
        payload: {
          colaboradorId: emp.id,
          nome: emp.nome,
          motivo
        }
      } satisfies DomainEvent<'rh.employee.archived'>,
      {
        eventId: crypto.randomUUID(),
        eventType: 'governanca.session.revoked',
        schemaVersion: 1,
        occurredAt: now,
        tenantId,
        correlationId,
        producer: 'rh-service',
        payload: {
          usuarioId: emp.id,
          motivo,
          revogadoPorUsuarioId,
          novaSessionVersion: Date.now()
        }
      } satisfies DomainEvent<'governanca.session.revoked'>
    ]);

    if (archived) await this.flushOutbox();
    return archived;
  }

  async hireFreelancer(
    input: HireFreelancerInput
  ): Promise<{ contract: RhFreelancerContractRecord; idempotentReplay: boolean }> {
    if (input.freelancerId <= 0 || !String(input.nome || '').trim()) {
      throw new Error('Informe freelancerId e nome do freelancer.');
    }
    const opUuid = String(input.opUuid || `frl_${crypto.randomUUID()}`).trim();
    const existing = this.db.findFreelancerByOpUuid(input.tenantId, opUuid);
    if (existing) {
      return { contract: existing, idempotentReplay: true };
    }

    const now = new Date().toISOString();
    const cpfDigits = input.cpf ? normalizeRhCpfDigits(input.cpf) : undefined;
    const contract: RhFreelancerContractRecord = {
      contratoId: `ctr_${crypto.randomUUID()}`,
      opUuid,
      tenantId: input.tenantId,
      freelancerId: Math.trunc(input.freelancerId),
      nome: String(input.nome).trim(),
      cpf: cpfDigits && cpfDigits.length === 11 ? cpfDigits : undefined,
      chavePix: input.chavePix ? String(input.chavePix).trim() : undefined,
      statusConta:
        input.statusConta || (cpfDigits && !input.workerId ? 'SHADOW_NAO_REGISTRADO' : undefined),
      workerId: input.workerId ? String(input.workerId).trim() : undefined,
      unidadeId: Math.max(1, Math.trunc(Number(input.unidadeId || 1))),
      dataDiaria: String(input.dataDiaria || now.slice(0, 10)).slice(0, 10),
      valorDiariaCentavos: Math.max(0, Math.round(Number(input.valorDiariaCentavos || 0))),
      arquivadoLegal: false,
      criadoEm: now
    };

    const event: DomainEvent<'workforce.freelancer.hired'> = {
      eventId: crypto.randomUUID(),
      eventType: 'workforce.freelancer.hired',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'rh-service',
      payload: {
        contratoId: contract.contratoId,
        freelancerId: contract.freelancerId,
        unidadeId: contract.unidadeId,
        dataDiaria: contract.dataDiaria,
        valorDiariaCentavos: contract.valorDiariaCentavos
      }
    };

    const saved = this.db.commitFreelancerWithOutbox(contract, [event]);
    await this.flushOutbox();
    return { contract: saved, idempotentReplay: false };
  }

  async recordAttendance(
    input: RecordAttendanceInput
  ): Promise<{ record: RhAttendanceRecord; idempotentReplay: boolean }> {
    if (input.colaboradorId <= 0) {
      throw new Error('colaboradorId obrigatorio para registro de ponto.');
    }
    const opUuid = String(input.opUuid || `pnt_${crypto.randomUUID()}`).trim();
    const existing = this.db.findAttendanceByOpUuid(input.tenantId, opUuid);
    if (existing) {
      return { record: existing, idempotentReplay: true };
    }

    const now = new Date().toISOString();
    const record: RhAttendanceRecord = {
      id: `pnt_${crypto.randomUUID()}`,
      opUuid,
      tenantId: input.tenantId,
      colaboradorId: Math.trunc(input.colaboradorId),
      unidadeId: Math.max(1, Math.trunc(Number(input.unidadeId || 1))),
      tipo: input.tipo,
      validadoPorGeofence: Boolean(input.validadoPorGeofence),
      registradoEm: now
    };

    const event: DomainEvent<'rh.attendance.recorded'> = {
      eventId: crypto.randomUUID(),
      eventType: 'rh.attendance.recorded',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'rh-service',
      payload: {
        registroId: record.id,
        colaboradorId: record.colaboradorId,
        unidadeId: record.unidadeId,
        tipo: record.tipo,
        registradoEm: record.registradoEm,
        validadoPorGeofence: record.validadoPorGeofence
      }
    };

    const saved = this.db.commitAttendanceWithOutbox(record, [event]);
    await this.flushOutbox();
    return { record: saved, idempotentReplay: false };
  }

  // ============================================================================
  // VAGAS, CANDIDATURAS & SHADOW PROFILES (COREOGRAFIA DE TALENTOS & REDE)
  // ============================================================================
  async publishJobOrShift(input: PublishJobOrShiftInput): Promise<RhJobPostingRecord> {
    const titulo = String(input.titulo || '').trim();
    const cargo = String(input.cargo || '').trim();
    if (!titulo || !cargo) {
      throw new Error('Titulo e cargo sao obrigatorios para publicar vaga ou diaria.');
    }

    const now = new Date().toISOString();
    const correlationId: string = input.correlationId || crypto.randomUUID();
    const job: RhJobPostingRecord = {
      vagaId: input.vagaId ? String(input.vagaId) : `vag_${crypto.randomUUID()}`,
      tenantId: input.tenantId,
      companyName: String(input.companyName || `Empresa #${input.tenantId}`).trim(),
      unidadeId: Math.max(1, Math.trunc(Number(input.unidadeId || 1))),
      titulo,
      descricao: String(input.descricao || '').trim(),
      area: String(input.area || 'Operacoes').trim(),
      regiao: String(input.regiao || 'Regiao Metropolitana').trim(),
      contractType: input.contractType || 'FREELANCER',
      cargo,
      valorCentavos: Math.max(0, Math.round(Number(input.valorCentavos || 0))),
      periodoReferencia: String(input.periodoReferencia || 'A combinar').trim(),
      allowedModulesSugeridos:
        Array.isArray(input.allowedModulesSugeridos) && input.allowedModulesSugeridos.length > 0
          ? input.allowedModulesSugeridos
          : ['escala'],
      ativa: true,
      arquivadoLegal: false,
      publicadaEm: now
    };

    const event: DomainEvent<'VagaOuDiariaPublicada'> = {
      eventId: crypto.randomUUID(),
      eventType: 'VagaOuDiariaPublicada',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId,
      producer: 'rh-service',
      payload: {
        vagaId: job.vagaId,
        companyId: job.tenantId,
        companyName: job.companyName,
        unidadeId: job.unidadeId,
        titulo: job.titulo,
        descricao: job.descricao,
        area: job.area,
        regiao: job.regiao,
        contractType: job.contractType,
        cargo: job.cargo,
        valorCentavos: job.valorCentavos,
        periodoReferencia: job.periodoReferencia,
        allowedModulesSugeridos: job.allowedModulesSugeridos,
        publicadaEm: job.publicadaEm
      }
    };

    const saved = this.db.commitJobWithOutbox(job, [event]);
    await this.flushOutbox();
    return saved;
  }

  async approveCandidate(input: ApproveCandidateInput): Promise<{
    candidatura: RhCandidateApplicationRecord;
    vinculoId: string;
  }> {
    const app = this.db.getCandidateApplicationById(input.tenantId, input.candidaturaId);
    if (!app) {
      throw new Error('Candidatura nao encontrada para esta empresa.');
    }

    const job = this.db.getJobById(input.tenantId, app.vagaId);
    const now = new Date().toISOString();
    const vinculoId = `vinc_${crypto.randomUUID()}`;
    const correlationId: string = input.correlationId || crypto.randomUUID();

    const event: DomainEvent<'VinculoTrabalhadorAprovado'> = {
      eventId: crypto.randomUUID(),
      eventType: 'VinculoTrabalhadorAprovado',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId,
      producer: 'rh-service',
      payload: {
        vinculoId,
        candidaturaId: app.candidaturaId,
        vagaId: app.vagaId,
        companyId: input.tenantId,
        companyName: String(input.companyName || job?.companyName || `Empresa #${input.tenantId}`),
        workerId: app.workerId,
        workerNome: app.workerNome,
        contractType: input.contractType || job?.contractType || 'FREELANCER',
        cargo: String(input.cargo || job?.cargo || 'Colaborador'),
        allowedModules:
          Array.isArray(input.allowedModules) && input.allowedModules.length > 0
            ? input.allowedModules
            : job?.allowedModulesSugeridos || ['escala'],
        aprovadoPorUsuarioId: Math.max(1, Math.trunc(Number(input.aprovadoPorUsuarioId || 1))),
        aprovadoEm: now
      }
    };

    const approved = this.db.approveApplicationWithOutbox(input.tenantId, app.candidaturaId, [
      event
    ]);
    if (!approved) throw new Error('Falha ao aprovar candidatura.');
    await this.flushOutbox();
    return { candidatura: approved, vinculoId };
  }

  async registerShadowWorker(input: {
    tenantId: number;
    unidadeId?: number;
    nome: string;
    cpf: string;
    cargo?: string;
    telefone?: string;
    chavePix?: string;
    correlationId?: string;
  }): Promise<RhEmployeeRecord> {
    const cpfDigits = normalizeRhCpfDigits(input.cpf);
    if (cpfDigits.length !== 11) {
      throw new Error('CPF obrigatorio com 11 digitos para cadastro previo (Shadow Profile).');
    }
    return this.saveEmployee({
      tenantId: input.tenantId,
      unidadeId: input.unidadeId || 1,
      nome: input.nome,
      cargo: input.cargo || 'Freelancer',
      cpf: cpfDigits,
      telefone: input.telefone,
      chavePix: input.chavePix,
      statusConta: 'SHADOW_NAO_REGISTRADO',
      correlationId: input.correlationId
    });
  }

  rateEmployee(tenantId: number, employeeId: number, nota: number, comentario: string) {
    const safeNota = Math.min(5, Math.max(1, Math.round(Number(nota || 5))));
    return this.db.rateEmployee(tenantId, employeeId, {
      id: `avl_${crypto.randomUUID()}`,
      nota: safeNota,
      comentario: String(comentario || '').trim(),
      registradoEm: new Date().toISOString()
    });
  }

  async handleCandidateApplicationReceived(
    event: DomainEvent<'CandidaturaTrabalhadorEnviada'>
  ): Promise<void> {
    const p = event.payload;
    this.db.recordCandidateApplicationIdempotent(event.eventId, {
      candidaturaId: p.candidaturaId,
      vagaId: p.vagaId,
      tenantId: p.companyId,
      workerId: p.workerId,
      workerNome: p.workerNome,
      workerEmail: p.workerEmail,
      workerTelefone: p.workerTelefone,
      areaPrincipal: p.areaPrincipal,
      habilidades: Array.isArray(p.habilidades) ? p.habilidades : [],
      certificadosCount: Number(p.certificadosCount || 0),
      selosVerificadosCount: Number(p.selosVerificadosCount || 0),
      mensagem: p.mensagem,
      status: 'pendente',
      enviadaEm: p.enviadaEm || event.occurredAt
    });
  }

  async handleDocumentClaimed(event: DomainEvent<'DocumentoReivindicadoNaRede'>): Promise<void> {
    if (event.payload.tipo !== 'CPF') return;
    const cpfDigits = normalizeRhCpfDigits(event.payload.documento);
    if (cpfDigits.length !== 11) return;

    const now = new Date().toISOString();
    const { alreadyProcessed, reconciledCount } = this.db.reconcileShadowWorkersByCpfWithOutbox(
      event.eventId,
      cpfDigits,
      event.payload.entityId,
      event.payload.reivindicadoEm || now,
      (summary) => {
        const syncEvent: DomainEvent<'HistoricoRetroativoSincronizado'> = {
          eventId: crypto.randomUUID(),
          eventType: 'HistoricoRetroativoSincronizado',
          schemaVersion: 1,
          occurredAt: now,
          tenantId: event.tenantId,
          correlationId: event.correlationId,
          producer: 'rh-service',
          payload: {
            origemServico: 'rh-service',
            tipo: 'CPF',
            documento: cpfDigits,
            entityId: event.payload.entityId,
            registrosReconciliados: summary.length,
            resumoItens: summary,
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

  getSnapshot(tenantId: number, unidadeId?: number) {
    return {
      ok: true,
      service: 'rh-service',
      degraded: false,
      cargos: this.db.listRoles(tenantId),
      colaboradores: this.db.listEmployees(tenantId, unidadeId),
      freelancers: this.db.listFreelancers(tenantId, unidadeId),
      registrosPonto: this.db.listAttendance(tenantId),
      vagasPublicadas: this.db.listJobs(tenantId),
      candidaturasRecebidas: this.db.listCandidateApplications(tenantId)
    };
  }

  listRoles(tenantId: number) {
    return this.db.listRoles(tenantId);
  }

  listEmployees(tenantId: number, unidadeId?: number) {
    return this.db.listEmployees(tenantId, unidadeId);
  }

  listFreelancers(tenantId: number, unidadeId?: number) {
    return this.db.listFreelancers(tenantId, unidadeId);
  }

  listAttendance(tenantId: number, colaboradorId?: number) {
    return this.db.listAttendance(tenantId, colaboradorId);
  }

  listJobs(tenantId: number) {
    return this.db.listJobs(tenantId);
  }

  listCandidateApplications(tenantId: number, vagaId?: string) {
    return this.db.listCandidateApplications(tenantId, vagaId);
  }
}
