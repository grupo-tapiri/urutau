import crypto from 'node:crypto';
import type {
  DomainEvent,
  DurableBrokerPort
} from '../../../packages/shared-events/src/index.ts';
import {
  RhDatabase,
  type RhAttendanceRecord,
  type RhEmployeeRecord,
  type RhFreelancerContractRecord,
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
  unidadeId?: number;
  dataDiaria: string;
  valorDiariaCentavos: number;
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

    this.unsubscribers.push(unsubScale);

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

    const employee: RhEmployeeRecord = {
      id: empId,
      tenantId: input.tenantId,
      unidadeId: Math.max(1, Math.trunc(Number(input.unidadeId || 1))),
      nome,
      cargo,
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
    const contract: RhFreelancerContractRecord = {
      contratoId: `ctr_${crypto.randomUUID()}`,
      opUuid,
      tenantId: input.tenantId,
      freelancerId: Math.trunc(input.freelancerId),
      nome: String(input.nome).trim(),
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

  getSnapshot(tenantId: number, unidadeId?: number) {
    return {
      ok: true,
      service: 'rh-service',
      degraded: false,
      cargos: this.db.listRoles(tenantId),
      colaboradores: this.db.listEmployees(tenantId, unidadeId),
      freelancers: this.db.listFreelancers(tenantId, unidadeId),
      registrosPonto: this.db.listAttendance(tenantId)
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
}
