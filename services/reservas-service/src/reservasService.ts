import crypto from 'node:crypto';
import type {
  DomainEvent,
  DurableBrokerPort
} from '../../../packages/shared-events/src/index.ts';
import {
  ReservasDatabase,
  type FloorMapConfigRecord,
  type ReservaRecord,
  type SalonSectorRecord
} from './db/reservasDatabase.ts';

export interface SaveBookingInput {
  id?: string;
  opUuid?: string;
  tenantId: number;
  unidadeId?: number;
  setorId?: number;
  clienteNome: string;
  clienteTelefone?: string;
  dataHora: string;
  pessoas: number;
  mesa?: string;
  observacoes?: string;
  correlationId?: string;
}

export interface SaveFloorMapInput {
  tenantId: number;
  unidadeId?: number;
  mesas: Array<{ id: string; nome: string; lugares: number; x: number; y: number; setorId?: string }>;
  atualizadoPorUsuarioId: number;
  correlationId?: string;
}

/**
 * Servico autonomo de Reservas & Salao (reservas-service).
 *
 * - Zero chamadas HTTP para PDV, Escala ou Governanca.
 * - Emite `reservations.booking.confirmed`, `reservations.booking.seated`,
 *   `reservations.booking.canceled` e `reservations.floor_map.updated` via Outbox.
 * - Escuta `escala.turno.alerta_cobertura` de forma assincrona para exibir alertas no salao.
 */
export class ReservasService {
  private readonly db: ReservasDatabase;
  private readonly broker: DurableBrokerPort;
  private outboxTimer: ReturnType<typeof setInterval> | null = null;
  private unsubscribers: Array<() => Promise<void>> = [];

  constructor(db: ReservasDatabase, broker: DurableBrokerPort) {
    this.db = db;
    this.broker = broker;
  }

  async start(outboxIntervalMs = 250): Promise<void> {
    const unsubAlert = await this.broker.subscribe(
      'escala.turno.alerta_cobertura',
      'reservas-service.escala-coverage-alert',
      async (event) => {
        this.db.recordCoverageAlertIdempotent(event.eventId, {
          id: crypto.randomUUID(),
          tenantId: event.tenantId,
          unidadeId: event.payload.unidadeId,
          dataReferencia: event.payload.dataReferencia,
          origemReservaId: event.payload.origemReservaId,
          pessoasPrevistas: event.payload.pessoasPrevistas,
          colaboradoresEscalados: event.payload.colaboradoresEscalados,
          nivelAlerta: event.payload.nivelAlerta,
          recebidoEm: new Date().toISOString()
        });
      }
    );

    this.unsubscribers.push(unsubAlert);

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

  async confirmBooking(input: SaveBookingInput): Promise<{ booking: ReservaRecord; idempotentReplay: boolean }> {
    const clienteNome = String(input.clienteNome || '').trim();
    if (!clienteNome) {
      throw new Error('Informe o nome do cliente para a reserva.');
    }
    const pessoas = Math.max(1, Math.trunc(Number(input.pessoas || 1)));
    const opUuid = String(input.opUuid || `res_${crypto.randomUUID()}`).trim();
    const existing = this.db.findBookingByOpUuid(input.tenantId, opUuid);
    if (existing) {
      return { booking: existing, idempotentReplay: true };
    }

    const now = new Date().toISOString();
    const unidadeId = Math.max(1, Math.trunc(Number(input.unidadeId || 1)));
    const booking: ReservaRecord = {
      id: input.id ? String(input.id) : `rsv_${crypto.randomUUID()}`,
      opUuid,
      tenantId: input.tenantId,
      unidadeId,
      setorId: Math.max(0, Math.trunc(Number(input.setorId || 0))),
      clienteNome,
      clienteTelefone: String(input.clienteTelefone || '').trim(),
      dataHora: String(input.dataHora || now),
      pessoas,
      mesa: input.mesa ? String(input.mesa).trim() : undefined,
      observacoes: String(input.observacoes || '').trim(),
      status: 'confirmada',
      arquivadoLegal: false,
      criadoEm: now,
      atualizadoEm: now
    };

    const event: DomainEvent<'reservations.booking.confirmed'> = {
      eventId: crypto.randomUUID(),
      eventType: 'reservations.booking.confirmed',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'reservas-service',
      payload: {
        reservaId: booking.id,
        unidadeId: booking.unidadeId,
        clienteNome: booking.clienteNome,
        clienteTelefone: booking.clienteTelefone,
        dataHora: booking.dataHora,
        pessoas: booking.pessoas,
        mesa: booking.mesa,
        setorId: booking.setorId || undefined
      }
    };

    const saved = this.db.commitBookingWithOutbox(booking, [event]);
    await this.flushOutbox();
    return { booking: saved, idempotentReplay: false };
  }

  async seatBooking(
    tenantId: number,
    bookingId: string,
    mesa: string,
    correlationId: string = crypto.randomUUID()
  ): Promise<ReservaRecord> {
    const existing = this.db.getBookingById(tenantId, bookingId);
    if (!existing) {
      throw new Error(`Reserva ${bookingId} nao encontrada para o tenant ${tenantId}.`);
    }
    const now = new Date().toISOString();
    const updated: ReservaRecord = {
      ...existing,
      mesa: String(mesa || existing.mesa || 'Mesa 01').trim(),
      status: 'sentada',
      atualizadoEm: now
    };

    const event: DomainEvent<'reservations.booking.seated'> = {
      eventId: crypto.randomUUID(),
      eventType: 'reservations.booking.seated',
      schemaVersion: 1,
      occurredAt: now,
      tenantId,
      correlationId,
      producer: 'reservas-service',
      payload: {
        reservaId: updated.id,
        unidadeId: updated.unidadeId,
        mesa: updated.mesa || 'Mesa 01',
        pessoas: updated.pessoas,
        sentadoEm: now
      }
    };

    const saved = this.db.commitBookingWithOutbox(updated, [event]);
    await this.flushOutbox();
    return saved;
  }

  async cancelBooking(
    tenantId: number,
    bookingId: string,
    motivo = 'Cancelamento solicitado',
    correlationId: string = crypto.randomUUID()
  ): Promise<ReservaRecord> {
    const existing = this.db.getBookingById(tenantId, bookingId);
    if (!existing) {
      throw new Error(`Reserva ${bookingId} nao encontrada para o tenant ${tenantId}.`);
    }
    const now = new Date().toISOString();
    const updated: ReservaRecord = {
      ...existing,
      status: 'cancelada',
      motivoCancelamento: String(motivo || 'Cancelamento solicitado').trim(),
      arquivadoLegal: true,
      atualizadoEm: now
    };

    const event: DomainEvent<'reservations.booking.canceled'> = {
      eventId: crypto.randomUUID(),
      eventType: 'reservations.booking.canceled',
      schemaVersion: 1,
      occurredAt: now,
      tenantId,
      correlationId,
      producer: 'reservas-service',
      payload: {
        reservaId: updated.id,
        unidadeId: updated.unidadeId,
        dataHora: updated.dataHora,
        motivo: updated.motivoCancelamento || 'Cancelamento solicitado'
      }
    };

    const saved = this.db.commitBookingWithOutbox(updated, [event]);
    await this.flushOutbox();
    return saved;
  }

  async saveFloorMap(input: SaveFloorMapInput): Promise<FloorMapConfigRecord> {
    const now = new Date().toISOString();
    const unidadeId = Math.max(1, Math.trunc(Number(input.unidadeId || 1)));
    const floorMap: FloorMapConfigRecord = {
      tenantId: input.tenantId,
      unidadeId,
      mesas: Array.isArray(input.mesas) ? input.mesas : [],
      atualizadoPorUsuarioId: Math.max(1, Math.trunc(Number(input.atualizadoPorUsuarioId || 1))),
      atualizadoEm: now
    };

    const event: DomainEvent<'reservations.floor_map.updated'> = {
      eventId: crypto.randomUUID(),
      eventType: 'reservations.floor_map.updated',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'reservas-service',
      payload: {
        unidadeId,
        totalMesas: floorMap.mesas.length,
        atualizadoPorUsuarioId: floorMap.atualizadoPorUsuarioId
      }
    };

    const saved = this.db.commitFloorMapWithOutbox(floorMap, [event]);
    await this.flushOutbox();
    return saved;
  }

  saveSector(input: {
    id?: string;
    tenantId: number;
    unidadeId?: number;
    nome: string;
    capacidadePessoas?: number;
  }): SalonSectorRecord {
    const nome = String(input.nome || '').trim();
    if (!nome) throw new Error('Informe o nome do setor de salao.');
    const sector: SalonSectorRecord = {
      id: input.id ? String(input.id) : `sec_${crypto.randomUUID()}`,
      tenantId: input.tenantId,
      unidadeId: Math.max(1, Math.trunc(Number(input.unidadeId || 1))),
      nome,
      capacidadePessoas: Math.max(1, Math.trunc(Number(input.capacidadePessoas || 20))),
      arquivadoLegal: false,
      atualizadoEm: new Date().toISOString()
    };
    return this.db.saveSector(sector);
  }

  getSnapshot(tenantId: number, unidadeId?: number) {
    return {
      ok: true,
      service: 'reservas-service',
      degraded: false,
      reservas: this.db.listBookings(tenantId, unidadeId),
      setoresSalao: this.db.listSectors(tenantId, unidadeId),
      mapaSalaoConfig: this.db.getFloorMap(tenantId, unidadeId || 1),
      alertasCobertura: this.db.listCoverageAlerts(tenantId, unidadeId)
    };
  }

  listBookings(tenantId: number, unidadeId?: number) {
    return this.db.listBookings(tenantId, unidadeId);
  }

  listCoverageAlerts(tenantId: number, unidadeId?: number) {
    return this.db.listCoverageAlerts(tenantId, unidadeId);
  }
}
