import crypto from 'node:crypto';
import type {
  DomainEvent,
  DurableBrokerPort,
  EscalaMovementType
} from '../../../packages/shared-events/src/index.ts';
import {
  EscalaDatabase,
  normalizeEscalaCpfDigits,
  type EscalaCoverageAlertRecord,
  type EscalaFixedScheduleRecord,
  type EscalaMovementRecord
} from './db/escalaDatabase.ts';

const VALID_MOVEMENT_TYPES = new Set<EscalaMovementType>([
  'reforco',
  'excecao',
  'folga',
  'transferencia_temporaria',
  'troca_turno'
]);

function normalizeMovementType(raw: unknown): EscalaMovementType {
  const normalized = String(raw || 'excecao')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (normalized === 'reforco') return 'reforco';
  if (normalized === 'folga') return 'folga';
  if (normalized === 'transferencia_temporaria' || normalized === 'transferencia') {
    return 'transferencia_temporaria';
  }
  if (normalized === 'troca_turno' || normalized === 'troca') return 'troca_turno';
  return VALID_MOVEMENT_TYPES.has(normalized as EscalaMovementType)
    ? (normalized as EscalaMovementType)
    : 'excecao';
}

function getTodayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

function getDayOfWeekFromIso(dateIso: string): number {
  const parsed = new Date(`${dateIso.slice(0, 10)}T12:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? new Date().getUTCDay() : parsed.getUTCDay();
}

export interface SaveFixedScheduleInput {
  tenantId: number;
  colaboradorId: number;
  unidadeId?: number;
  diasSemana: number[];
  atualizadoPorUsuarioId: number;
  correlationId?: string;
}

export interface SaveEscalaMovementsInput {
  id?: string;
  opUuid?: string;
  tenantId: number;
  tipo: string;
  usuarioId?: number;
  usuariosLote?: number[];
  dataReferencia?: string;
  motivo?: string;
  unidadeId?: number;
  setorId?: number;
  correlationId?: string;
}

export interface ScheduleShadowWorkerInput {
  opUuid?: string;
  tenantId: number;
  unidadeId?: number;
  setorId?: number;
  nome: string;
  cpf: string;
  telefone?: string;
  chavePix?: string;
  dataReferencia?: string;
  tipo?: string;
  motivo?: string;
  correlationId?: string;
}

/**
 * Servico autonomo de Escalas, Turnos & Cobertura Operacional (escala-service).
 *
 * - Banco proprio 100% isolado (EscalaDatabase).
 * - Escuta `identity.user.provisioned` (inicializa escala fixa padrao do novo colaborador),
 *   `workforce.freelancer.hired` (registra reforco automatico na data da diaria) e
 *   `reservations.booking.confirmed` (avalia demanda do salao e emite `escala.turno.alerta_cobertura`).
 * - Emite `escala.movimento.registrado`, `escala.movimento.arquivado`, `escala.fixa.atualizada`,
 *   `escala.turno.alerta_cobertura` e `workforce.schedule.updated` via Transactional Outbox.
 */
export class EscalaService {
  private readonly db: EscalaDatabase;
  private readonly broker: DurableBrokerPort;
  private outboxTimer: ReturnType<typeof setInterval> | null = null;
  private unsubscribers: Array<() => Promise<void>> = [];

  constructor(db: EscalaDatabase, broker: DurableBrokerPort) {
    this.db = db;
    this.broker = broker;
  }

  async start(outboxIntervalMs = 250): Promise<void> {
    const unsubUser = await this.broker.subscribe(
      'identity.user.provisioned',
      'escala-service.identity-user-provisioned',
      async (event) => {
        await this.handleUserProvisioned(event);
      }
    );

    const unsubFreelancer = await this.broker.subscribe(
      'workforce.freelancer.hired',
      'escala-service.workforce-freelancer-hired',
      async (event) => {
        await this.handleFreelancerHired(event);
      }
    );

    const unsubReservation = await this.broker.subscribe(
      'reservations.booking.confirmed',
      'escala-service.reservations-booking-confirmed',
      async (event) => {
        await this.handleBookingConfirmed(event);
      }
    );

    const unsubDocClaimed = await this.broker.subscribe(
      'DocumentoReivindicadoNaRede',
      'escala-service.documento-reivindicado',
      async (event) => {
        await this.handleDocumentClaimed(event);
      }
    );

    this.unsubscribers.push(unsubUser, unsubFreelancer, unsubReservation, unsubDocClaimed);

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

  async saveFixedSchedule(input: SaveFixedScheduleInput): Promise<EscalaFixedScheduleRecord> {
    if (input.colaboradorId <= 0) {
      throw new Error('colaboradorId obrigatorio para salvar escala fixa.');
    }

    const diasLimpos = Array.from(
      new Set(
        (Array.isArray(input.diasSemana) ? input.diasSemana : [])
          .map((d) => Math.trunc(Number(d)))
          .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      )
    ).sort((a, b) => a - b);

    const now = new Date().toISOString();
    const record: EscalaFixedScheduleRecord = {
      tenantId: input.tenantId,
      colaboradorId: input.colaboradorId,
      unidadeId: Math.max(1, Math.trunc(Number(input.unidadeId || 1))),
      diasSemana: diasLimpos,
      atualizadoPorUsuarioId: Math.max(1, Math.trunc(Number(input.atualizadoPorUsuarioId || 1))),
      arquivadoLegal: false,
      atualizadoEm: now
    };

    const event: DomainEvent<'escala.fixa.atualizada'> = {
      eventId: crypto.randomUUID(),
      eventType: 'escala.fixa.atualizada',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'escala-service',
      payload: {
        colaboradorId: record.colaboradorId,
        unidadeId: record.unidadeId,
        diasSemana: record.diasSemana,
        atualizadoPorUsuarioId: record.atualizadoPorUsuarioId
      }
    };

    this.db.commitFixedScheduleWithOutbox(record, [event]);
    await this.flushOutbox();
    return record;
  }

  async saveMovements(input: SaveEscalaMovementsInput): Promise<{
    ids: string[];
    movements: EscalaMovementRecord[];
    idempotentReplay: boolean;
  }> {
    const opUuid = String(input.opUuid || `esc_${crypto.randomUUID()}`).trim();
    const existingByOp = this.db.findMovementsByOpUuid(input.tenantId, opUuid);
    if (existingByOp.length > 0) {
      return {
        ids: existingByOp.map((m) => m.id),
        movements: existingByOp,
        idempotentReplay: true
      };
    }

    const listaUsuarios =
      Array.isArray(input.usuariosLote) && input.usuariosLote.length > 0
        ? input.usuariosLote.map((u) => Math.trunc(Number(u))).filter((u) => u > 0)
        : input.usuarioId && Number(input.usuarioId) > 0
        ? [Math.trunc(Number(input.usuarioId))]
        : [];

    if (listaUsuarios.length === 0) {
      throw new Error('Informe ao menos um colaborador valido para o movimento de escala.');
    }

    const now = new Date().toISOString();
    const tipo = normalizeMovementType(input.tipo);
    const dataReferencia = String(input.dataReferencia || getTodayISO()).slice(0, 10);
    const motivo = String(input.motivo || '').trim();
    const unidadeId = Math.max(0, Math.trunc(Number(input.unidadeId || 0)));
    const setorId = Math.max(0, Math.trunc(Number(input.setorId || 0)));
    const correlationId = input.correlationId || crypto.randomUUID();

    const records: EscalaMovementRecord[] = [];
    const outboxEvents: DomainEvent[] = [];

    for (const uid of listaUsuarios) {
      const movId =
        input.id && listaUsuarios.length === 1 ? String(input.id) : `mov_${crypto.randomUUID()}`;

      const record: EscalaMovementRecord = {
        id: movId,
        opUuid,
        tenantId: input.tenantId,
        colaboradorId: uid,
        unidadeId,
        setorId,
        dataReferencia,
        tipo,
        motivo,
        arquivadoLegal: false,
        criadoEm: now
      };
      records.push(record);

      outboxEvents.push({
        eventId: crypto.randomUUID(),
        eventType: 'escala.movimento.registrado',
        schemaVersion: 1,
        occurredAt: now,
        tenantId: input.tenantId,
        correlationId,
        producer: 'escala-service',
        payload: {
          movimentoId: record.id,
          opUuid: record.opUuid,
          colaboradorId: record.colaboradorId,
          unidadeId: record.unidadeId,
          setorId: record.setorId,
          dataReferencia: record.dataReferencia,
          tipo: record.tipo,
          motivo: record.motivo
        }
      });

      const workforceType =
        record.tipo === 'troca_turno' ? 'excecao' : record.tipo;
      outboxEvents.push({
        eventId: crypto.randomUUID(),
        eventType: 'workforce.schedule.updated',
        schemaVersion: 1,
        occurredAt: now,
        tenantId: input.tenantId,
        correlationId,
        producer: 'escala-service',
        payload: {
          colaboradorId: record.colaboradorId,
          unidadeId: record.unidadeId,
          dataReferencia: record.dataReferencia,
          tipoMovimento: workforceType
        }
      });
    }

    const saved = this.db.commitMovementsWithOutbox(records, outboxEvents, {
      updateExistingId: input.id && listaUsuarios.length === 1 ? String(input.id) : undefined,
      opUuid
    });
    await this.flushOutbox();

    return {
      ids: saved.map((m) => m.id),
      movements: saved,
      idempotentReplay: false
    };
  }

  async archiveMovement(
    tenantId: number,
    movementId: string,
    motivoArquivamento = 'Arquivamento operacional',
    correlationId: string = crypto.randomUUID()
  ): Promise<EscalaMovementRecord | null> {
    const now = new Date().toISOString();
    const archived = this.db.archiveMovementWithOutbox(tenantId, movementId, (mov) => {
      const ev: DomainEvent<'escala.movimento.arquivado'> = {
        eventId: crypto.randomUUID(),
        eventType: 'escala.movimento.arquivado',
        schemaVersion: 1,
        occurredAt: now,
        tenantId,
        correlationId,
        producer: 'escala-service',
        payload: {
          movimentoId: mov.id,
          colaboradorId: mov.colaboradorId,
          unidadeId: mov.unidadeId,
          dataReferencia: mov.dataReferencia,
          motivoArquivamento
        }
      };
      return ev;
    });

    if (archived) {
      await this.flushOutbox();
    }
    return archived;
  }

  /**
   * Calcula quantos colaboradores estao escalados para uma unidade em uma data especifica,
   * combinando escala fixa semanal + reforcos - folgas.
   */
  countScheduledStaff(tenantId: number, unidadeId: number, dataReferencia: string): number {
    const dow = getDayOfWeekFromIso(dataReferencia);
    const fixedSchedules = this.db.listFixedSchedules(tenantId, unidadeId);
    const dayMovements = this.db.listMovements(tenantId, unidadeId, dataReferencia);

    const activeSet = new Set<number>();
    for (const fs of fixedSchedules) {
      if (fs.diasSemana.includes(dow)) {
        activeSet.add(fs.colaboradorId);
      }
    }

    for (const mov of dayMovements) {
      if (mov.tipo === 'folga') {
        activeSet.delete(mov.colaboradorId);
      } else if (mov.tipo === 'reforco' || mov.tipo === 'transferencia_temporaria') {
        activeSet.add(mov.colaboradorId);
      }
    }

    return activeSet.size;
  }

  /**
   * Consumidor Event-Driven: inicializa escala fixa padrao quando um novo usuario e provisionado.
   */
  async handleUserProvisioned(event: DomainEvent<'identity.user.provisioned'>): Promise<void> {
    if (this.db.hasProcessedEvent(event.eventId)) return;

    const now = new Date().toISOString();
    const isFreelancer = event.payload.cargo.toLowerCase().includes('freelancer');
    const diasPadrao = isFreelancer ? [4, 5, 6, 0] : [1, 2, 3, 4, 5, 6];

    const record: EscalaFixedScheduleRecord = {
      tenantId: event.tenantId,
      colaboradorId: event.payload.userId,
      unidadeId: 1,
      diasSemana: diasPadrao,
      atualizadoPorUsuarioId: event.payload.userId,
      arquivadoLegal: false,
      atualizadoEm: now
    };

    const fixedEvent: DomainEvent<'escala.fixa.atualizada'> = {
      eventId: crypto.randomUUID(),
      eventType: 'escala.fixa.atualizada',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: event.tenantId,
      correlationId: event.correlationId,
      producer: 'escala-service',
      payload: {
        colaboradorId: record.colaboradorId,
        unidadeId: record.unidadeId,
        diasSemana: record.diasSemana,
        atualizadoPorUsuarioId: record.atualizadoPorUsuarioId
      }
    };

    const saved = this.db.commitFixedScheduleWithOutbox(record, [fixedEvent], event.eventId);
    if (saved) {
      await this.flushOutbox();
    }
  }

  /**
   * Consumidor Event-Driven: registra reforco automatico na escala quando um freelancer e contratado.
   */
  async handleFreelancerHired(event: DomainEvent<'workforce.freelancer.hired'>): Promise<void> {
    if (this.db.hasProcessedEvent(event.eventId)) return;

    const now = new Date().toISOString();
    const record: EscalaMovementRecord = {
      id: `mov_freela_${crypto.randomUUID()}`,
      opUuid: `EVT-FREELA-${event.eventId}`,
      tenantId: event.tenantId,
      colaboradorId: event.payload.freelancerId,
      unidadeId: event.payload.unidadeId,
      setorId: 0,
      dataReferencia: event.payload.dataDiaria,
      tipo: 'reforco',
      motivo: `Freelancer contratado (${event.payload.contratoId})`,
      origemEventoId: event.eventId,
      arquivadoLegal: false,
      criadoEm: now
    };

    const recordedEvent: DomainEvent<'escala.movimento.registrado'> = {
      eventId: crypto.randomUUID(),
      eventType: 'escala.movimento.registrado',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: event.tenantId,
      correlationId: event.correlationId,
      producer: 'escala-service',
      payload: {
        movimentoId: record.id,
        opUuid: record.opUuid,
        colaboradorId: record.colaboradorId,
        unidadeId: record.unidadeId,
        setorId: record.setorId,
        dataReferencia: record.dataReferencia,
        tipo: record.tipo,
        motivo: record.motivo,
        origemEventoId: event.eventId
      }
    };

    const saved = this.db.commitMovementsWithOutbox([record], [recordedEvent], {
      opUuid: record.opUuid,
      inboundEventId: event.eventId
    });
    if (saved.length > 0) {
      await this.flushOutbox();
    }
  }

  /**
   * Consumidor Event-Driven: quando uma reserva grande e confirmada, valida a cobertura da escala
   * (meta: 1 colaborador a cada 12 pessoas) e emite `escala.turno.alerta_cobertura` se houver deficit.
   */
  async handleBookingConfirmed(event: DomainEvent<'reservations.booking.confirmed'>): Promise<void> {
    if (this.db.hasProcessedEvent(event.eventId)) return;

    const now = new Date().toISOString();
    const dataReferencia = String(event.payload.dataHora || now).slice(0, 10);
    const pessoasPrevistas = Math.max(1, Math.trunc(Number(event.payload.pessoas || 1)));
    const colaboradoresEscalados = this.countScheduledStaff(
      event.tenantId,
      event.payload.unidadeId,
      dataReferencia
    );

    const equipeMinima = Math.ceil(pessoasPrevistas / 12);
    let alert: EscalaCoverageAlertRecord | null = null;
    const events: DomainEvent[] = [];

    if (colaboradoresEscalados < equipeMinima) {
      const nivelAlerta: 'atencao' | 'critico' =
        colaboradoresEscalados === 0 || equipeMinima - colaboradoresEscalados >= 2
          ? 'critico'
          : 'atencao';

      alert = {
        id: `alrt_${crypto.randomUUID()}`,
        tenantId: event.tenantId,
        unidadeId: event.payload.unidadeId,
        dataReferencia,
        origemReservaId: event.payload.reservaId,
        pessoasPrevistas,
        colaboradoresEscalados,
        nivelAlerta,
        criadoEm: now
      };

      events.push({
        eventId: crypto.randomUUID(),
        eventType: 'escala.turno.alerta_cobertura',
        schemaVersion: 1,
        occurredAt: now,
        tenantId: event.tenantId,
        correlationId: event.correlationId,
        producer: 'escala-service',
        payload: {
          unidadeId: alert.unidadeId,
          dataReferencia: alert.dataReferencia,
          origemReservaId: alert.origemReservaId,
          pessoasPrevistas: alert.pessoasPrevistas,
          colaboradoresEscalados: alert.colaboradoresEscalados,
          nivelAlerta: alert.nivelAlerta
        }
      });
    }

    const committed = this.db.commitCoverageAlertWithOutbox(event.eventId, alert, events);
    if (committed && events.length > 0) {
      await this.flushOutbox();
    }
  }

  /**
   * Cadastro previo e escalacao de trabalhador sem conta no Urutau (Shadow Profile por CPF).
   */
  async scheduleShadowWorker(input: ScheduleShadowWorkerInput): Promise<{
    movement: EscalaMovementRecord;
    idempotentReplay: boolean;
  }> {
    const nome = String(input.nome || '').trim();
    const cpfDigits = normalizeEscalaCpfDigits(input.cpf);
    if (!nome || cpfDigits.length !== 11) {
      throw new Error('Nome e CPF valido (11 digitos) sao obrigatorios para escalar trabalhador previo.');
    }

    const opUuid = String(input.opUuid || `shw_esc_${crypto.randomUUID()}`).trim();
    const existing = this.db.findMovementsByOpUuid(input.tenantId, opUuid);
    if (existing.length > 0) {
      return { movement: existing[0], idempotentReplay: true };
    }

    const now = new Date().toISOString();
    const deterministicShadowId = Number(cpfDigits.slice(-6)) + 900000;
    const tipo = normalizeMovementType(input.tipo || 'reforco');
    const dataReferencia = String(input.dataReferencia || getTodayISO()).slice(0, 10);
    const unidadeId = Math.max(1, Math.trunc(Number(input.unidadeId || 1)));
    const setorId = Math.max(0, Math.trunc(Number(input.setorId || 0)));
    const motivo = String(input.motivo || `Turno previo agendado para ${nome}`).trim();
    const correlationId: string = input.correlationId || crypto.randomUUID();

    const record: EscalaMovementRecord = {
      id: `mov_shw_${crypto.randomUUID()}`,
      opUuid,
      tenantId: input.tenantId,
      colaboradorId: deterministicShadowId,
      nomeColaborador: nome,
      cpf: cpfDigits,
      telefone: input.telefone ? String(input.telefone).trim() : undefined,
      chavePix: input.chavePix ? String(input.chavePix).trim() : undefined,
      statusConta: 'SHADOW_NAO_REGISTRADO',
      unidadeId,
      setorId,
      dataReferencia,
      tipo,
      motivo,
      arquivadoLegal: false,
      criadoEm: now
    };

    const event: DomainEvent<'escala.movimento.registrado'> = {
      eventId: crypto.randomUUID(),
      eventType: 'escala.movimento.registrado',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId,
      producer: 'escala-service',
      payload: {
        movimentoId: record.id,
        opUuid: record.opUuid,
        colaboradorId: record.colaboradorId,
        unidadeId: record.unidadeId,
        setorId: record.setorId,
        dataReferencia: record.dataReferencia,
        tipo: record.tipo,
        motivo: record.motivo
      }
    };

    const saved = this.db.commitMovementsWithOutbox([record], [event], { opUuid });
    await this.flushOutbox();
    return { movement: saved[0], idempotentReplay: false };
  }

  async handleDocumentClaimed(event: DomainEvent<'DocumentoReivindicadoNaRede'>): Promise<void> {
    if (event.payload.tipo !== 'CPF') return;
    const cpfDigits = normalizeEscalaCpfDigits(event.payload.documento);
    if (cpfDigits.length !== 11) return;

    const now = new Date().toISOString();
    const { alreadyProcessed, reconciledCount } = this.db.reconcileShadowMovementsByCpfWithOutbox(
      event.eventId,
      cpfDigits,
      event.payload.entityId,
      event.payload.reivindicadoEm || now,
      (reconciled) => {
        const syncEvent: DomainEvent<'HistoricoRetroativoSincronizado'> = {
          eventId: crypto.randomUUID(),
          eventType: 'HistoricoRetroativoSincronizado',
          schemaVersion: 1,
          occurredAt: now,
          tenantId: event.tenantId,
          correlationId: event.correlationId,
          producer: 'escala-service',
          payload: {
            origemServico: 'escala-service',
            tipo: 'CPF',
            documento: cpfDigits,
            entityId: event.payload.entityId,
            registrosReconciliados: reconciled.length,
            resumoItens: reconciled.map(
              (m) => `Turno ${m.tipo} em ${m.dataReferencia} (Empresa #${m.tenantId}): ${m.motivo}`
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

  getSnapshot(tenantId: number, unidadeId?: number) {
    const escalasFixas = this.db.listFixedSchedules(tenantId, unidadeId);
    const movimentosEscala = this.db.listMovements(tenantId, unidadeId);
    const alertasCobertura = this.db.listCoverageAlerts(tenantId, unidadeId);

    return {
      ok: true,
      service: 'escala-service',
      motor: 'escala',
      degraded: false,
      escalaFixa: escalasFixas,
      movimentosEscala,
      alertasCobertura
    };
  }

  listFixedSchedules(tenantId: number, unidadeId?: number) {
    return this.db.listFixedSchedules(tenantId, unidadeId);
  }

  listMovements(tenantId: number, unidadeId?: number, dataReferencia?: string) {
    return this.db.listMovements(tenantId, unidadeId, dataReferencia);
  }

  listCoverageAlerts(tenantId: number, unidadeId?: number) {
    return this.db.listCoverageAlerts(tenantId, unidadeId);
  }
}
