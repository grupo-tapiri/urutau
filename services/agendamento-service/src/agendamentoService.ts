import crypto from 'node:crypto';
import type {
  DomainEvent,
  DurableBrokerPort
} from '../../../packages/shared-events/src/index.ts';
import {
  AgendamentoDatabase,
  type AgendamentoRecord,
  type AgendamentoStatus
} from './db/agendamentoDatabase.ts';

export interface CreateAgendamentoInput {
  opUuid?: string;
  tenantId: number;
  unidadeId?: number;
  clienteNome: string;
  clienteTelefone?: string;
  documentoCliente?: string;
  profissionalNome: string;
  procedimento: string;
  dataHoraInicio: string;
  duracaoMinutos?: number;
  valorCentavos?: number;
  observacoes?: string;
  correlationId?: string;
}

/**
 * Servico autonomo de Agendamento de Consultas, Pacientes & Servicos (agendamento-service).
 * Completamente separado do reservas-service (focado em salao e mesas de restaurante).
 */
export class AgendamentoService {
  private readonly db: AgendamentoDatabase;
  private readonly broker: DurableBrokerPort;
  private outboxTimer: ReturnType<typeof setInterval> | null = null;

  constructor(db: AgendamentoDatabase, broker: DurableBrokerPort) {
    this.db = db;
    this.broker = broker;
  }

  async start(outboxIntervalMs = 250): Promise<void> {
    await this.flushOutbox();
    this.outboxTimer = setInterval(() => void this.flushOutbox(), outboxIntervalMs);
  }

  async stop(): Promise<void> {
    if (this.outboxTimer) {
      clearInterval(this.outboxTimer);
      this.outboxTimer = null;
    }
    await this.broker.close();
  }

  async flushOutbox(): Promise<number> {
    const pending = this.db.getPendingOutbox();
    let count = 0;
    for (const item of pending) {
      try {
        await this.broker.publish(item.event);
        this.db.markOutboxPublished(item.id);
        count += 1;
      } catch (err) {
        this.db.markOutboxFailed(item.id, err instanceof Error ? err.message : String(err));
      }
    }
    return count;
  }

  async createAppointment(
    input: CreateAgendamentoInput
  ): Promise<{ agendamento: AgendamentoRecord; idempotentReplay: boolean }> {
    const opUuid = input.opUuid || `ag_${crypto.randomUUID()}`;
    const existing = this.db.findByOpUuid(input.tenantId, opUuid);
    if (existing) return { agendamento: existing, idempotentReplay: true };

    const clienteNome = String(input.clienteNome || '').trim();
    const profissionalNome = String(input.profissionalNome || '').trim();
    const procedimento = String(input.procedimento || '').trim();
    if (!clienteNome || !profissionalNome || !procedimento) {
      throw new Error('clienteNome, profissionalNome e procedimento sao obrigatorios.');
    }

    const now = new Date().toISOString();
    const record: AgendamentoRecord = {
      id: `agd_${crypto.randomUUID()}`,
      opUuid,
      tenantId: input.tenantId,
      unidadeId: Math.max(1, Math.trunc(Number(input.unidadeId || 1))),
      clienteNome: clienteNome.slice(0, 120),
      clienteTelefone: input.clienteTelefone ? String(input.clienteTelefone).trim().slice(0, 24) : undefined,
      documentoCliente: input.documentoCliente
        ? String(input.documentoCliente).replace(/\D/g, '').slice(0, 14)
        : undefined,
      profissionalNome: profissionalNome.slice(0, 120),
      procedimento: procedimento.slice(0, 140),
      dataHoraInicio: String(input.dataHoraInicio || now),
      duracaoMinutos: Math.max(10, Math.min(480, Math.round(Number(input.duracaoMinutos || 45)))),
      valorCentavos: Math.max(0, Math.round(Number(input.valorCentavos || 0))),
      observacoes: input.observacoes ? String(input.observacoes).trim().slice(0, 400) : undefined,
      status: 'confirmado',
      arquivadoLegal: false,
      criadoEm: now,
      atualizadoEm: now
    };

    const event: DomainEvent<'agendamento.consulta.confirmada'> = {
      eventId: crypto.randomUUID(),
      eventType: 'agendamento.consulta.confirmada',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: record.tenantId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'agendamento-service',
      payload: {
        agendamentoId: record.id,
        unidadeId: record.unidadeId,
        clienteNome: record.clienteNome,
        clienteTelefone: record.clienteTelefone,
        documentoCliente: record.documentoCliente,
        profissionalNome: record.profissionalNome,
        procedimento: record.procedimento,
        dataHoraInicio: record.dataHoraInicio,
        duracaoMinutos: record.duracaoMinutos,
        valorCentavos: record.valorCentavos
      }
    };

    const saved = this.db.commitWithOutbox(record, [event]);
    await this.flushOutbox();
    return { agendamento: saved, idempotentReplay: false };
  }

  async completeAppointment(
    tenantId: number,
    agendamentoId: string,
    correlationId: string = crypto.randomUUID()
  ): Promise<AgendamentoRecord> {
    const existing = this.db.getById(tenantId, agendamentoId);
    if (!existing) throw new Error(`Agendamento ${agendamentoId} nao encontrado.`);

    const now = new Date().toISOString();
    const updated: AgendamentoRecord = {
      ...existing,
      status: 'concluido',
      concluidoEm: now,
      atualizadoEm: now
    };

    const event: DomainEvent<'agendamento.consulta.concluida'> = {
      eventId: crypto.randomUUID(),
      eventType: 'agendamento.consulta.concluida',
      schemaVersion: 1,
      occurredAt: now,
      tenantId,
      correlationId,
      producer: 'agendamento-service',
      payload: {
        agendamentoId: updated.id,
        unidadeId: updated.unidadeId,
        clienteNome: updated.clienteNome,
        documentoCliente: updated.documentoCliente,
        procedimento: updated.procedimento,
        valorCentavos: updated.valorCentavos,
        concluidoEm: now
      }
    };

    const saved = this.db.commitWithOutbox(updated, [event]);
    await this.flushOutbox();
    return saved;
  }

  async cancelAppointment(
    tenantId: number,
    agendamentoId: string,
    motivo = 'Cancelado pelo paciente/profissional',
    correlationId: string = crypto.randomUUID()
  ): Promise<AgendamentoRecord> {
    const existing = this.db.getById(tenantId, agendamentoId);
    if (!existing) throw new Error(`Agendamento ${agendamentoId} nao encontrado.`);

    const now = new Date().toISOString();
    const updated: AgendamentoRecord = {
      ...existing,
      status: 'cancelado',
      motivoCancelamento: String(motivo).trim().slice(0, 200),
      atualizadoEm: now
    };

    const event: DomainEvent<'agendamento.consulta.cancelada'> = {
      eventId: crypto.randomUUID(),
      eventType: 'agendamento.consulta.cancelada',
      schemaVersion: 1,
      occurredAt: now,
      tenantId,
      correlationId,
      producer: 'agendamento-service',
      payload: {
        agendamentoId: updated.id,
        unidadeId: updated.unidadeId,
        motivo: updated.motivoCancelamento || '',
        canceladoEm: now
      }
    };

    const saved = this.db.commitWithOutbox(updated, [event]);
    await this.flushOutbox();
    return saved;
  }

  listAppointments(
    tenantId: number,
    filters?: { unidadeId?: number; dataPrefix?: string; status?: AgendamentoStatus }
  ): AgendamentoRecord[] {
    return this.db.list(tenantId, filters);
  }
}
