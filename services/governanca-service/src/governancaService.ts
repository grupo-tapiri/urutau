import crypto from 'node:crypto';
import type {
  DomainEvent,
  DurableBrokerPort,
  ServiceName
} from '../../../packages/shared-events/src/index.ts';
import {
  GovernancaDatabase,
  type GovernancaAccessRequestRecord,
  type GovernancaAuditLogRecord,
  type GovernancaPerimeterRecord
} from './db/governancaDatabase.ts';

export function computeAuditChainHash(
  entry: Omit<GovernancaAuditLogRecord, 'hashAtual'>
): string {
  const payload = JSON.stringify({
    id: entry.id,
    tenantId: entry.tenantId,
    ator: entry.ator,
    acao: entry.acao,
    detalhes: entry.detalhes,
    origemServico: entry.origemServico,
    origemEventoId: entry.origemEventoId || '',
    criadoEm: entry.criadoEm,
    hashAnterior: entry.hashAnterior
  });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

export interface AuditChainVerificationResult {
  valido: boolean;
  totalVerificados: number;
  primeiroIndiceCorrompido: number | null;
  motivo?: string;
}

export interface SavePerimeterInput {
  tenantId: number;
  unidadeId?: number;
  latitude: number;
  longitude: number;
  allowedRadiusMeters: number;
  allowedIps?: string[];
  atualizadoPorUsuarioId: number;
  correlationId?: string;
}

export interface CreateAccessRequestInput {
  tenantId: number;
  solicitanteId: number;
  recurso: string;
  acaoSolicitada: string;
  correlationId?: string;
}

/**
 * Servico autonomo de Governanca, Auditoria Imutavel SHA-256 & Perimetro (governanca-service).
 *
 * - Trilha de auditoria estritamente APPEND-ONLY com hash SHA-256 encadeado (Art. 1o e Art. 20o).
 * - Assina eventos de PDV, Caixa, Escala, Reservas, RH e Backups de forma 100% assincrona.
 * - Se este servico cair, nenhum outro dominio para; ao voltar, drena sua fila com Inbox Idempotente.
 */
export class GovernancaService {
  private readonly db: GovernancaDatabase;
  private readonly broker: DurableBrokerPort;
  private outboxTimer: ReturnType<typeof setInterval> | null = null;
  private unsubscribers: Array<() => Promise<void>> = [];

  constructor(db: GovernancaDatabase, broker: DurableBrokerPort) {
    this.db = db;
    this.broker = broker;
  }

  async start(outboxIntervalMs = 250): Promise<void> {
    const subs = await Promise.all([
      this.broker.subscribe(
        'pdv.order.paid',
        'governanca-service.audit.pdv-order-paid',
        async (event) => {
          await this.recordAuditLog({
            tenantId: event.tenantId,
            ator: `PDV Operador #${event.payload.operadorId}`,
            acao: 'PDV_VENDA_PAGA',
            detalhes: `Comanda ${event.payload.comandaId} (${event.payload.numeroMesaOuComanda}) paga em ${event.payload.formaPagamento} — ${event.payload.totalCentavos} centavos`,
            origemServico: event.producer,
            origemEventoId: event.eventId,
            correlationId: event.correlationId,
            emitBroadcast: false
          });
        }
      ),
      this.broker.subscribe(
        'caixa.lancamento.registrado',
        'governanca-service.audit.caixa-lancamento',
        async (event) => {
          await this.recordAuditLog({
            tenantId: event.tenantId,
            ator: event.payload.responsavel,
            acao: 'CAIXA_LANCAMENTO',
            detalhes: `${event.payload.tipo}: ${event.payload.descricao} (${event.payload.valorCentavos} centavos)`,
            origemServico: event.producer,
            origemEventoId: event.eventId,
            correlationId: event.correlationId,
            emitBroadcast: false
          });
        }
      ),
      this.broker.subscribe(
        'caixa.fechamento_diario.concluido',
        'governanca-service.audit.caixa-fechamento',
        async (event) => {
          await this.recordAuditLog({
            tenantId: event.tenantId,
            ator: event.payload.operadorNome,
            acao: 'CAIXA_FECHAMENTO_DIARIO',
            detalhes: `Fechamento ${event.payload.dataReferencia} (Unidade #${event.payload.unidadeId}) — Saldo ${event.payload.saldoLiquidoCentavos} centavos`,
            origemServico: event.producer,
            origemEventoId: event.eventId,
            correlationId: event.correlationId,
            emitBroadcast: false
          });
        }
      ),
      this.broker.subscribe(
        'escala.movimento.registrado',
        'governanca-service.audit.escala-movimento',
        async (event) => {
          await this.recordAuditLog({
            tenantId: event.tenantId,
            ator: 'escala-service',
            acao: 'ESCALA_MOVIMENTO',
            detalhes: `Movimento ${event.payload.tipo} para colaborador #${event.payload.colaboradorId} em ${event.payload.dataReferencia}`,
            origemServico: event.producer,
            origemEventoId: event.eventId,
            correlationId: event.correlationId,
            emitBroadcast: false
          });
        }
      ),
      this.broker.subscribe(
        'reservations.booking.confirmed',
        'governanca-service.audit.reservas-confirmada',
        async (event) => {
          await this.recordAuditLog({
            tenantId: event.tenantId,
            ator: 'reservas-service',
            acao: 'RESERVA_CONFIRMADA',
            detalhes: `Reserva ${event.payload.reservaId} de ${event.payload.clienteNome} (${event.payload.pessoas} pessoas) em ${event.payload.dataHora}`,
            origemServico: event.producer,
            origemEventoId: event.eventId,
            correlationId: event.correlationId,
            emitBroadcast: false
          });
        }
      ),
      this.broker.subscribe(
        'rh.employee.archived',
        'governanca-service.audit.rh-employee-archived',
        async (event) => {
          await this.recordAuditLog({
            tenantId: event.tenantId,
            ator: 'rh-service',
            acao: 'RH_COLABORADOR_ARQUIVADO',
            detalhes: `Colaborador #${event.payload.colaboradorId} (${event.payload.nome}) arquivado legalmente: ${event.payload.motivo}`,
            origemServico: event.producer,
            origemEventoId: event.eventId,
            correlationId: event.correlationId,
            emitBroadcast: false
          });
        }
      ),
      this.broker.subscribe(
        'governanca.session.revoked',
        'governanca-service.session-revoked',
        async (event) => {
          this.db.commitSessionRevocationWithOutbox(
            {
              tenantId: event.tenantId,
              usuarioId: event.payload.usuarioId,
              sessionVersion: event.payload.novaSessionVersion,
              motivo: event.payload.motivo,
              revogadoPorUsuarioId: event.payload.revogadoPorUsuarioId,
              revogadoEm: event.occurredAt
            },
            [],
            event.eventId
          );
        }
      ),
      this.broker.subscribe(
        'compliance.backup.completed',
        'governanca-service.backup-completed',
        async (event) => {
          this.db.recordBackupIdempotent(
            {
              backupId: event.payload.backupId,
              tenantId: event.tenantId,
              tamanhoBytes: event.payload.tamanhoBytes,
              criptografado: event.payload.criptografado,
              registradoEm: event.occurredAt
            },
            event.eventId
          );
        }
      )
    ]);

    this.unsubscribers.push(...subs);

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

  async recordAuditLog(input: {
    tenantId: number;
    ator: string;
    acao: string;
    detalhes: string;
    origemServico?: ServiceName;
    origemEventoId?: string;
    correlationId?: string;
    emitBroadcast?: boolean;
  }): Promise<GovernancaAuditLogRecord | null> {
    const now = new Date().toISOString();
    const hashAnterior = this.db.getLastAuditHash(input.tenantId);
    const baseEntry: Omit<GovernancaAuditLogRecord, 'hashAtual'> = {
      id: `aud_${crypto.randomUUID()}`,
      tenantId: input.tenantId,
      ator: String(input.ator || 'Sistema').trim(),
      acao: String(input.acao || 'EVENTO_AUDITORIA').trim(),
      detalhes: String(input.detalhes || '').trim(),
      origemServico: input.origemServico || 'governanca-service',
      origemEventoId: input.origemEventoId,
      criadoEm: now,
      hashAnterior
    };
    const hashAtual = computeAuditChainHash(baseEntry);
    const fullRecord: GovernancaAuditLogRecord = { ...baseEntry, hashAtual };

    const outboxEvents: DomainEvent[] = [];
    if (input.emitBroadcast !== false) {
      outboxEvents.push({
        eventId: crypto.randomUUID(),
        eventType: 'governanca.audit.recorded',
        schemaVersion: 1,
        occurredAt: now,
        tenantId: input.tenantId,
        correlationId: input.correlationId || crypto.randomUUID(),
        producer: 'governanca-service',
        payload: {
          auditId: fullRecord.id,
          ator: fullRecord.ator,
          acao: fullRecord.acao,
          detalhes: fullRecord.detalhes,
          origemServico: fullRecord.origemServico,
          hashAnterior: fullRecord.hashAnterior,
          hashAtual: fullRecord.hashAtual
        }
      });
    }

    const appended = this.db.appendAuditLog(fullRecord, outboxEvents, input.origemEventoId);
    if (!appended) return null;

    if (outboxEvents.length > 0) {
      await this.flushOutbox();
    }
    return fullRecord;
  }

  verifyAuditChain(tenantId: number): AuditChainVerificationResult {
    const logs = this.db.listAuditLogs(tenantId);
    let expectedPrevious = 'GENESIS';

    for (let i = 0; i < logs.length; i++) {
      const log = logs[i];
      if (log.hashAnterior !== expectedPrevious) {
        return {
          valido: false,
          totalVerificados: i + 1,
          primeiroIndiceCorrompido: i,
          motivo: `Quebra de encadeamento no registro #${i} (${log.id}): hashAnterior divergente.`
        };
      }
      const recomputed = computeAuditChainHash({
        id: log.id,
        tenantId: log.tenantId,
        ator: log.ator,
        acao: log.acao,
        detalhes: log.detalhes,
        origemServico: log.origemServico,
        origemEventoId: log.origemEventoId,
        criadoEm: log.criadoEm,
        hashAnterior: log.hashAnterior
      });
      if (recomputed !== log.hashAtual) {
        return {
          valido: false,
          totalVerificados: i + 1,
          primeiroIndiceCorrompido: i,
          motivo: `Violacao de integridade SHA-256 detectada no registro #${i} (${log.id}).`
        };
      }
      expectedPrevious = log.hashAtual;
    }

    return {
      valido: true,
      totalVerificados: logs.length,
      primeiroIndiceCorrompido: null
    };
  }

  async savePerimeter(input: SavePerimeterInput): Promise<GovernancaPerimeterRecord> {
    if (!Number.isFinite(input.latitude) || !Number.isFinite(input.longitude)) {
      throw new Error('Coordenadas latitude/longitude invalidas.');
    }
    const radius = Math.max(20, Math.min(5000, Math.round(Number(input.allowedRadiusMeters || 150))));
    const allowedIps = Array.isArray(input.allowedIps)
      ? input.allowedIps.map((ip) => String(ip).trim()).filter(Boolean)
      : [];

    const now = new Date().toISOString();
    const record: GovernancaPerimeterRecord = {
      tenantId: input.tenantId,
      unidadeId: Math.max(1, Math.trunc(Number(input.unidadeId || 1))),
      latitude: input.latitude,
      longitude: input.longitude,
      allowedRadiusMeters: radius,
      allowedIps,
      atualizadoPorUsuarioId: Math.max(1, Math.trunc(Number(input.atualizadoPorUsuarioId || 1))),
      atualizadoEm: now
    };

    const event: DomainEvent<'governanca.perimeter.updated'> = {
      eventId: crypto.randomUUID(),
      eventType: 'governanca.perimeter.updated',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'governanca-service',
      payload: {
        unidadeId: record.unidadeId,
        latitude: record.latitude,
        longitude: record.longitude,
        allowedRadiusMeters: record.allowedRadiusMeters,
        allowedIps: record.allowedIps,
        atualizadoPorUsuarioId: record.atualizadoPorUsuarioId
      }
    };

    const saved = this.db.savePerimeterWithOutbox(record, [event]);
    await this.recordAuditLog({
      tenantId: input.tenantId,
      ator: `Usuario #${record.atualizadoPorUsuarioId}`,
      acao: 'PERIMETRO_ATUALIZADO',
      detalhes: `Unidade #${record.unidadeId}: (${record.latitude}, ${record.longitude}) raio ${record.allowedRadiusMeters}m`,
      emitBroadcast: false
    });
    await this.flushOutbox();
    return saved;
  }

  async createAccessRequest(input: CreateAccessRequestInput): Promise<GovernancaAccessRequestRecord> {
    const now = new Date().toISOString();
    const request: GovernancaAccessRequestRecord = {
      id: `req_${crypto.randomUUID()}`,
      tenantId: input.tenantId,
      solicitanteId: Math.max(1, Math.trunc(Number(input.solicitanteId || 1))),
      recurso: String(input.recurso || '').trim(),
      acaoSolicitada: String(input.acaoSolicitada || '').trim(),
      status: 'pending_approval',
      criadoEm: now
    };

    const event: DomainEvent<'governanca.access_request.created'> = {
      eventId: crypto.randomUUID(),
      eventType: 'governanca.access_request.created',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'governanca-service',
      payload: {
        requestId: request.id,
        solicitanteId: request.solicitanteId,
        recurso: request.recurso,
        acaoSolicitada: request.acaoSolicitada
      }
    };

    const saved = this.db.commitAccessRequestWithOutbox(request, [event]);
    await this.flushOutbox();
    return saved;
  }

  async decideAccessRequest(input: {
    tenantId: number;
    requestId: string;
    aprovado: boolean;
    decididoPorUsuarioId: number;
    motivo?: string;
    correlationId?: string;
  }): Promise<GovernancaAccessRequestRecord> {
    const existing = this.db.getAccessRequest(input.tenantId, input.requestId);
    if (!existing) {
      throw new Error(`Solicitacao ${input.requestId} nao encontrada.`);
    }
    const now = new Date().toISOString();
    const decided: GovernancaAccessRequestRecord = {
      ...existing,
      status: input.aprovado ? 'approved' : 'rejected',
      decididoPorUsuarioId: input.decididoPorUsuarioId,
      motivoDecisao: String(input.motivo || '').trim(),
      decididoEm: now
    };

    const event: DomainEvent<'governanca.access_request.decided'> = {
      eventId: crypto.randomUUID(),
      eventType: 'governanca.access_request.decided',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'governanca-service',
      payload: {
        requestId: decided.id,
        aprovado: input.aprovado,
        decididoPorUsuarioId: input.decididoPorUsuarioId,
        motivo: decided.motivoDecisao || ''
      }
    };

    const saved = this.db.commitAccessRequestWithOutbox(decided, [event]);
    await this.flushOutbox();
    return saved;
  }

  async revokeUserSessions(input: {
    tenantId: number;
    usuarioId: number;
    revogadoPorUsuarioId: number;
    motivo: string;
    correlationId?: string;
  }) {
    const now = new Date().toISOString();
    const novaSessionVersion = Date.now();
    const revocation = {
      tenantId: input.tenantId,
      usuarioId: input.usuarioId,
      sessionVersion: novaSessionVersion,
      motivo: String(input.motivo || 'Revogacao administrativa').trim(),
      revogadoPorUsuarioId: input.revogadoPorUsuarioId,
      revogadoEm: now
    };

    const event: DomainEvent<'governanca.session.revoked'> = {
      eventId: crypto.randomUUID(),
      eventType: 'governanca.session.revoked',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'governanca-service',
      payload: {
        usuarioId: revocation.usuarioId,
        motivo: revocation.motivo,
        revogadoPorUsuarioId: revocation.revogadoPorUsuarioId,
        novaSessionVersion
      }
    };

    this.db.commitSessionRevocationWithOutbox(revocation, [event]);
    await this.recordAuditLog({
      tenantId: input.tenantId,
      ator: `Admin #${input.revogadoPorUsuarioId}`,
      acao: 'SESSAO_REVOGADA',
      detalhes: `Sessoes do usuario #${input.usuarioId} invalidadas imediatamente: ${revocation.motivo}`,
      emitBroadcast: false
    });
    await this.flushOutbox();
    return revocation;
  }

  getSnapshot(tenantId: number) {
    return {
      ok: true,
      service: 'governanca-service',
      degraded: false,
      integridadeAuditoria: this.verifyAuditChain(tenantId),
      auditLogs: this.db.listAuditLogs(tenantId).slice(-60),
      perimetros: this.db.listPerimeters(tenantId),
      solicitacoesAcesso: this.db.listAccessRequests(tenantId),
      sessoesRevogadas: this.db.listRevokedSessions(tenantId),
      backupsHorarios: this.db.listBackups(tenantId).slice(0, 20)
    };
  }

  listAuditLogs(tenantId: number) {
    return this.db.listAuditLogs(tenantId);
  }

  listPerimeters(tenantId: number) {
    return this.db.listPerimeters(tenantId);
  }

  listRevokedSessions(tenantId: number) {
    return this.db.listRevokedSessions(tenantId);
  }
}
