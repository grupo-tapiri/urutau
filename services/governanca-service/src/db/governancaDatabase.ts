import fs from 'node:fs';
import path from 'node:path';
import type { ServiceName } from '../../../../packages/shared-events/src/index.ts';

export interface GovernancaAuditLogRecord {
  id: string;
  tenantId: number;
  ator: string;
  acao: string;
  detalhes: string;
  origemServico: ServiceName;
  origemEventoId?: string;
  criadoEm: string;
  hashAnterior: string;
  hashAtual: string;
}

export interface GovernancaPerimeterRecord {
  tenantId: number;
  unidadeId: number;
  latitude: number;
  longitude: number;
  allowedRadiusMeters: number;
  allowedIps: string[];
  atualizadoPorUsuarioId: number;
  atualizadoEm: string;
}

export interface GovernancaAccessRequestRecord {
  id: string;
  tenantId: number;
  solicitanteId: number;
  recurso: string;
  acaoSolicitada: string;
  status: 'pending_approval' | 'approved' | 'rejected';
  decididoPorUsuarioId?: number;
  motivoDecisao?: string;
  criadoEm: string;
  decididoEm?: string;
}

export interface GovernancaRevokedSessionRecord {
  tenantId: number;
  usuarioId: number;
  sessionVersion: number;
  motivo: string;
  revogadoPorUsuarioId: number;
  revogadoEm: string;
}

export interface GovernancaBackupRecord {
  backupId: string;
  tenantId: number;
  tamanhoBytes: number;
  criptografado: boolean;
  registradoEm: string;
}

export interface GovernancaOutboxRecord {
  id: string;
  event: any;
  status: 'pending' | 'published' | 'failed';
  attempts: number;
  lastError?: string;
  createdAt: string;
  publishedAt?: string;
}

interface GovernancaDbSchema {
  /** Trilha imutavel (append-only) com hash SHA-256 encadeado — zero UPDATE, zero DELETE */
  auditLogs: GovernancaAuditLogRecord[];
  perimetros: GovernancaPerimeterRecord[];
  solicitacoesAcesso: GovernancaAccessRequestRecord[];
  sessoesRevogadas: GovernancaRevokedSessionRecord[];
  backups: GovernancaBackupRecord[];
  processedEventIds: string[];
  outbox: GovernancaOutboxRecord[];
}

/**
 * Database-per-Service de Governanca, Auditoria Imutavel & Compliance (governanca-service).
 * 100% isolado: nenhum outro microsservico acessa este banco diretamente.
 * A trilha de auditoria e estritamente APPEND-ONLY (Art. 1o e Art. 20o).
 */
export class GovernancaDatabase {
  private readonly dbFilePath: string;
  private state: GovernancaDbSchema;

  constructor(dbFilePath: string) {
    this.dbFilePath = dbFilePath;
    fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
    this.state = this.load();
  }

  private load(): GovernancaDbSchema {
    if (!fs.existsSync(this.dbFilePath)) {
      return {
        auditLogs: [],
        perimetros: [],
        solicitacoesAcesso: [],
        sessoesRevogadas: [],
        backups: [],
        processedEventIds: [],
        outbox: []
      };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.dbFilePath, 'utf-8')) as Partial<GovernancaDbSchema>;
      return {
        auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
        perimetros: Array.isArray(parsed.perimetros) ? parsed.perimetros : [],
        solicitacoesAcesso: Array.isArray(parsed.solicitacoesAcesso) ? parsed.solicitacoesAcesso : [],
        sessoesRevogadas: Array.isArray(parsed.sessoesRevogadas) ? parsed.sessoesRevogadas : [],
        backups: Array.isArray(parsed.backups) ? parsed.backups : [],
        processedEventIds: Array.isArray(parsed.processedEventIds) ? parsed.processedEventIds : [],
        outbox: Array.isArray(parsed.outbox) ? parsed.outbox : []
      };
    } catch {
      return {
        auditLogs: [],
        perimetros: [],
        solicitacoesAcesso: [],
        sessoesRevogadas: [],
        backups: [],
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

  getLastAuditHash(tenantId: number): string {
    const tenantLogs = this.state.auditLogs.filter((l) => l.tenantId === tenantId);
    if (tenantLogs.length === 0) return 'GENESIS';
    return tenantLogs[tenantLogs.length - 1].hashAtual;
  }

  listAuditLogs(tenantId: number): GovernancaAuditLogRecord[] {
    return this.state.auditLogs.filter((l) => l.tenantId === tenantId);
  }

  appendAuditLog(
    record: GovernancaAuditLogRecord,
    events: any[] = [],
    inboundEventId?: string
  ): boolean {
    if (inboundEventId && this.state.processedEventIds.includes(inboundEventId)) {
      return false;
    }

    // Estritamente append-only: nunca altera nem remove registros anteriores
    this.state.auditLogs.push(record);

    if (inboundEventId) {
      this.state.processedEventIds.push(inboundEventId);
    }

    this.enqueueOutbox(events);
    this.persist();
    return true;
  }

  savePerimeterWithOutbox(
    perimeter: GovernancaPerimeterRecord,
    events: any[]
  ): GovernancaPerimeterRecord {
    const idx = this.state.perimetros.findIndex(
      (p) => p.tenantId === perimeter.tenantId && p.unidadeId === perimeter.unidadeId
    );
    if (idx >= 0) this.state.perimetros[idx] = perimeter;
    else this.state.perimetros.push(perimeter);

    this.enqueueOutbox(events);
    this.persist();
    return perimeter;
  }

  listPerimeters(tenantId: number): GovernancaPerimeterRecord[] {
    return this.state.perimetros.filter((p) => p.tenantId === tenantId);
  }

  commitAccessRequestWithOutbox(
    request: GovernancaAccessRequestRecord,
    events: any[]
  ): GovernancaAccessRequestRecord {
    const idx = this.state.solicitacoesAcesso.findIndex(
      (r) => r.tenantId === request.tenantId && r.id === request.id
    );
    if (idx >= 0) this.state.solicitacoesAcesso[idx] = request;
    else this.state.solicitacoesAcesso.unshift(request);

    this.enqueueOutbox(events);
    this.persist();
    return request;
  }

  getAccessRequest(tenantId: number, requestId: string): GovernancaAccessRequestRecord | undefined {
    return this.state.solicitacoesAcesso.find(
      (r) => r.tenantId === tenantId && r.id === requestId
    );
  }

  listAccessRequests(tenantId: number): GovernancaAccessRequestRecord[] {
    return this.state.solicitacoesAcesso.filter((r) => r.tenantId === tenantId);
  }

  commitSessionRevocationWithOutbox(
    revocation: GovernancaRevokedSessionRecord,
    events: any[],
    inboundEventId?: string
  ): boolean {
    if (inboundEventId && this.state.processedEventIds.includes(inboundEventId)) {
      return false;
    }

    const idx = this.state.sessoesRevogadas.findIndex(
      (s) => s.tenantId === revocation.tenantId && s.usuarioId === revocation.usuarioId
    );
    if (idx >= 0) this.state.sessoesRevogadas[idx] = revocation;
    else this.state.sessoesRevogadas.push(revocation);

    if (inboundEventId) {
      this.state.processedEventIds.push(inboundEventId);
    }

    this.enqueueOutbox(events);
    this.persist();
    return true;
  }

  listRevokedSessions(tenantId: number): GovernancaRevokedSessionRecord[] {
    return this.state.sessoesRevogadas.filter((s) => s.tenantId === tenantId);
  }

  recordBackupIdempotent(backup: GovernancaBackupRecord, inboundEventId?: string): boolean {
    if (inboundEventId && this.state.processedEventIds.includes(inboundEventId)) {
      return false;
    }
    this.state.backups.unshift(backup);
    if (inboundEventId) {
      this.state.processedEventIds.push(inboundEventId);
    }
    this.persist();
    return true;
  }

  listBackups(tenantId: number): GovernancaBackupRecord[] {
    return this.state.backups.filter((b) => b.tenantId === tenantId);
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

  getPendingOutbox(): GovernancaOutboxRecord[] {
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
