import fs from 'node:fs';
import path from 'node:path';
import type {
  EscalaMovementType,
  ShadowAccountStatus
} from '../../../../packages/shared-events/src/index.ts';

export function normalizeEscalaCpfDigits(raw: unknown): string {
  return String(raw || '').replace(/\D/g, '');
}

export interface EscalaFixedScheduleRecord {
  tenantId: number;
  colaboradorId: number;
  unidadeId: number;
  /** Dias da semana ativos (0 = Domingo ... 6 = Sabado) */
  diasSemana: number[];
  atualizadoPorUsuarioId: number;
  arquivadoLegal: boolean;
  atualizadoEm: string;
}

export interface EscalaMovementRecord {
  id: string;
  opUuid: string;
  tenantId: number;
  colaboradorId: number;
  nomeColaborador?: string;
  cpf?: string;
  telefone?: string;
  chavePix?: string;
  statusConta?: ShadowAccountStatus;
  workerId?: string;
  reivindicadoEm?: string;
  unidadeId: number;
  setorId: number;
  dataReferencia: string;
  tipo: EscalaMovementType;
  motivo: string;
  origemEventoId?: string;
  arquivadoLegal: boolean;
  criadoEm: string;
  atualizadoEm?: string;
}

export interface EscalaCoverageAlertRecord {
  id: string;
  tenantId: number;
  unidadeId: number;
  dataReferencia: string;
  origemReservaId?: string;
  pessoasPrevistas: number;
  colaboradoresEscalados: number;
  nivelAlerta: 'atencao' | 'critico';
  criadoEm: string;
}

export interface EscalaOutboxRecord {
  id: string;
  event: any;
  status: 'pending' | 'published' | 'failed';
  attempts: number;
  lastError?: string;
  createdAt: string;
  publishedAt?: string;
}

interface EscalaDbSchema {
  escalasFixas: EscalaFixedScheduleRecord[];
  movimentos: EscalaMovementRecord[];
  alertasCobertura: EscalaCoverageAlertRecord[];
  /** Inbox Idempotente: garante que o mesmo eventId nunca duplique turnos/reforcos */
  processedEventIds: string[];
  /** Idempotencia de comandos HTTP via op_uuid (Art. 9o) */
  processedOpUuids: string[];
  /** Transactional Outbox para entrega at-least-once */
  outbox: EscalaOutboxRecord[];
}

/**
 * Database-per-Service de Escalas & Turnos (escala-service).
 * 100% isolado: nenhum outro microsservico acessa este banco diretamente.
 * Em producao, aponta para um banco PostgreSQL exclusivo (ESCALA_DATABASE_URL).
 * Regra Inegociavel (Art. 1o): Zero DELETE fisico — apenas arquivamento legal (arquivadoLegal = true).
 */
export class EscalaDatabase {
  private readonly dbFilePath: string;
  private state: EscalaDbSchema;

  constructor(dbFilePath: string) {
    this.dbFilePath = dbFilePath;
    fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
    this.state = this.load();
  }

  private load(): EscalaDbSchema {
    if (!fs.existsSync(this.dbFilePath)) {
      return {
        escalasFixas: [],
        movimentos: [],
        alertasCobertura: [],
        processedEventIds: [],
        processedOpUuids: [],
        outbox: []
      };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.dbFilePath, 'utf-8')) as Partial<EscalaDbSchema>;
      return {
        escalasFixas: Array.isArray(parsed.escalasFixas) ? parsed.escalasFixas : [],
        movimentos: Array.isArray(parsed.movimentos) ? parsed.movimentos : [],
        alertasCobertura: Array.isArray(parsed.alertasCobertura) ? parsed.alertasCobertura : [],
        processedEventIds: Array.isArray(parsed.processedEventIds) ? parsed.processedEventIds : [],
        processedOpUuids: Array.isArray(parsed.processedOpUuids) ? parsed.processedOpUuids : [],
        outbox: Array.isArray(parsed.outbox) ? parsed.outbox : []
      };
    } catch {
      return {
        escalasFixas: [],
        movimentos: [],
        alertasCobertura: [],
        processedEventIds: [],
        processedOpUuids: [],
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

  hasProcessedOpUuid(opUuid: string): boolean {
    return this.state.processedOpUuids.includes(opUuid);
  }

  findMovementsByOpUuid(tenantId: number, opUuid: string): EscalaMovementRecord[] {
    return this.state.movimentos.filter(
      (m) => m.tenantId === tenantId && !m.arquivadoLegal && m.opUuid === opUuid
    );
  }

  listFixedSchedules(tenantId: number, unidadeId?: number): EscalaFixedScheduleRecord[] {
    return this.state.escalasFixas.filter(
      (e) =>
        e.tenantId === tenantId &&
        !e.arquivadoLegal &&
        (!unidadeId || e.unidadeId === unidadeId)
    );
  }

  listMovements(tenantId: number, unidadeId?: number, dataReferencia?: string): EscalaMovementRecord[] {
    return this.state.movimentos.filter(
      (m) =>
        m.tenantId === tenantId &&
        !m.arquivadoLegal &&
        (!unidadeId || m.unidadeId === unidadeId) &&
        (!dataReferencia || m.dataReferencia === dataReferencia)
    );
  }

  listCoverageAlerts(tenantId: number, unidadeId?: number): EscalaCoverageAlertRecord[] {
    return this.state.alertasCobertura.filter(
      (a) => a.tenantId === tenantId && (!unidadeId || a.unidadeId === unidadeId)
    );
  }

  commitFixedScheduleWithOutbox(
    schedule: EscalaFixedScheduleRecord,
    events: any[],
    inboundEventId?: string
  ): EscalaFixedScheduleRecord | null {
    if (inboundEventId && this.state.processedEventIds.includes(inboundEventId)) {
      return null;
    }

    const idx = this.state.escalasFixas.findIndex(
      (e) => e.tenantId === schedule.tenantId && e.colaboradorId === schedule.colaboradorId
    );
    if (idx >= 0) {
      this.state.escalasFixas[idx] = { ...this.state.escalasFixas[idx], ...schedule };
    } else {
      this.state.escalasFixas.push(schedule);
    }

    if (inboundEventId) {
      this.state.processedEventIds.push(inboundEventId);
    }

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

    this.persist();
    return schedule;
  }

  commitMovementsWithOutbox(
    newMovements: EscalaMovementRecord[],
    events: any[],
    options?: {
      updateExistingId?: string;
      opUuid?: string;
      inboundEventId?: string;
    }
  ): EscalaMovementRecord[] {
    if (options?.inboundEventId && this.state.processedEventIds.includes(options.inboundEventId)) {
      return [];
    }

    const saved: EscalaMovementRecord[] = [];
    for (const mov of newMovements) {
      if (options?.updateExistingId && newMovements.length === 1) {
        const idx = this.state.movimentos.findIndex(
          (m) => m.tenantId === mov.tenantId && m.id === options.updateExistingId
        );
        if (idx >= 0) {
          this.state.movimentos[idx] = {
            ...this.state.movimentos[idx],
            ...mov,
            id: this.state.movimentos[idx].id,
            atualizadoEm: new Date().toISOString()
          };
          saved.push(this.state.movimentos[idx]);
          continue;
        }
      }

      // Soft-delete legal de movimentos duplicados para o mesmo colaborador/data/tipo (Art. 1o)
      for (const existing of this.state.movimentos) {
        if (
          existing.tenantId === mov.tenantId &&
          !existing.arquivadoLegal &&
          existing.colaboradorId === mov.colaboradorId &&
          existing.dataReferencia === mov.dataReferencia &&
          existing.tipo === mov.tipo
        ) {
          existing.arquivadoLegal = true;
          existing.atualizadoEm = new Date().toISOString();
        }
      }

      this.state.movimentos.push(mov);
      saved.push(mov);
    }

    if (options?.opUuid && !this.state.processedOpUuids.includes(options.opUuid)) {
      this.state.processedOpUuids.push(options.opUuid);
    }
    if (options?.inboundEventId) {
      this.state.processedEventIds.push(options.inboundEventId);
    }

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

    this.persist();
    return saved;
  }

  /**
   * Soft-delete legal de movimento de escala (Art. 1o): nunca executa DELETE fisico.
   */
  archiveMovementWithOutbox(
    tenantId: number,
    movementId: string,
    eventFactory: (archived: EscalaMovementRecord) => any
  ): EscalaMovementRecord | null {
    const idx = this.state.movimentos.findIndex(
      (m) => m.tenantId === tenantId && m.id === movementId && !m.arquivadoLegal
    );
    if (idx < 0) return null;

    const now = new Date().toISOString();
    this.state.movimentos[idx] = {
      ...this.state.movimentos[idx],
      arquivadoLegal: true,
      atualizadoEm: now
    };
    const archived = this.state.movimentos[idx];
    const ev = eventFactory(archived);
    this.state.outbox.push({
      id: ev.eventId,
      event: ev,
      status: 'pending',
      attempts: 0,
      createdAt: now
    });
    this.persist();
    return archived;
  }

  commitCoverageAlertWithOutbox(
    inboundEventId: string,
    alert: EscalaCoverageAlertRecord | null,
    events: any[]
  ): boolean {
    if (this.state.processedEventIds.includes(inboundEventId)) {
      return false;
    }

    if (alert) {
      this.state.alertasCobertura.unshift(alert);
    }
    this.state.processedEventIds.push(inboundEventId);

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

    this.persist();
    return true;
  }

  reconcileShadowMovementsByCpfWithOutbox(
    inboundEventId: string,
    cpfDigits: string,
    workerId: string,
    reivindicadoEm: string,
    outboxFactory: (reconciled: EscalaMovementRecord[]) => any[]
  ): { alreadyProcessed: boolean; reconciledCount: number } {
    if (this.state.processedEventIds.includes(inboundEventId)) {
      return { alreadyProcessed: true, reconciledCount: 0 };
    }
    this.state.processedEventIds.push(inboundEventId);

    const reconciled: EscalaMovementRecord[] = [];
    for (const mov of this.state.movimentos) {
      if (
        !mov.arquivadoLegal &&
        mov.cpf === cpfDigits &&
        mov.statusConta === 'SHADOW_NAO_REGISTRADO'
      ) {
        mov.statusConta = 'VINCULO_ATIVO';
        mov.workerId = workerId;
        mov.reivindicadoEm = reivindicadoEm;
        mov.atualizadoEm = reivindicadoEm;
        reconciled.push(mov);
      }
    }

    if (reconciled.length > 0) {
      const now = new Date().toISOString();
      for (const ev of outboxFactory(reconciled)) {
        this.state.outbox.push({
          id: ev.eventId,
          event: ev,
          status: 'pending',
          attempts: 0,
          createdAt: now
        });
      }
    }

    this.persist();
    return { alreadyProcessed: false, reconciledCount: reconciled.length };
  }

  getPendingOutbox(): EscalaOutboxRecord[] {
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
