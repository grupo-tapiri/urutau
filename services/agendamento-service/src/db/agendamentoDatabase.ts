import fs from 'node:fs';
import path from 'node:path';

export type AgendamentoStatus =
  | 'agendado'
  | 'confirmado'
  | 'em_atendimento'
  | 'concluido'
  | 'cancelado'
  | 'faltou';

export interface AgendamentoRecord {
  id: string;
  opUuid: string;
  tenantId: number;
  unidadeId: number;
  clienteNome: string;
  clienteTelefone?: string;
  documentoCliente?: string;
  profissionalNome: string;
  procedimento: string;
  dataHoraInicio: string;
  duracaoMinutos: number;
  valorCentavos: number;
  observacoes?: string;
  status: AgendamentoStatus;
  motivoCancelamento?: string;
  arquivadoLegal: boolean;
  criadoEm: string;
  atualizadoEm: string;
  concluidoEm?: string;
}

export interface AgendamentoOutboxRecord {
  id: string;
  event: any;
  status: 'pending' | 'published' | 'failed';
  attempts: number;
  lastError?: string;
  createdAt: string;
  publishedAt?: string;
}

interface AgendamentoDbSchema {
  agendamentos: AgendamentoRecord[];
  processedOpUuids: string[];
  outbox: AgendamentoOutboxRecord[];
}

/**
 * Database-per-Service de Agendamento de Consultas & Servicos (agendamento-service).
 * Totalmente isolado do reservas-service (salao/mesas).
 */
export class AgendamentoDatabase {
  private readonly dbFilePath: string;
  private state: AgendamentoDbSchema;

  constructor(dbFilePath: string) {
    this.dbFilePath = dbFilePath;
    fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
    this.state = this.load();
  }

  private emptyState(): AgendamentoDbSchema {
    return {
      agendamentos: [],
      processedOpUuids: [],
      outbox: []
    };
  }

  private load(): AgendamentoDbSchema {
    if (!fs.existsSync(this.dbFilePath)) return this.emptyState();
    try {
      const parsed = JSON.parse(fs.readFileSync(this.dbFilePath, 'utf-8')) as Partial<AgendamentoDbSchema>;
      return {
        agendamentos: Array.isArray(parsed.agendamentos) ? parsed.agendamentos : [],
        processedOpUuids: Array.isArray(parsed.processedOpUuids) ? parsed.processedOpUuids : [],
        outbox: Array.isArray(parsed.outbox) ? parsed.outbox : []
      };
    } catch {
      return this.emptyState();
    }
  }

  private persist(): void {
    const tmpPath = `${this.dbFilePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), 'utf-8');
    fs.renameSync(tmpPath, this.dbFilePath);
  }

  findByOpUuid(tenantId: number, opUuid: string): AgendamentoRecord | undefined {
    return this.state.agendamentos.find((a) => a.tenantId === tenantId && a.opUuid === opUuid);
  }

  getById(tenantId: number, id: string): AgendamentoRecord | undefined {
    return this.state.agendamentos.find(
      (a) => a.tenantId === tenantId && a.id === id && !a.arquivadoLegal
    );
  }

  list(
    tenantId: number,
    filters?: { unidadeId?: number; dataPrefix?: string; status?: AgendamentoStatus }
  ): AgendamentoRecord[] {
    return this.state.agendamentos.filter((a) => {
      if (a.tenantId !== tenantId || a.arquivadoLegal) return false;
      if (filters?.unidadeId && a.unidadeId !== filters.unidadeId) return false;
      if (filters?.status && a.status !== filters.status) return false;
      if (filters?.dataPrefix && !a.dataHoraInicio.startsWith(filters.dataPrefix)) return false;
      return true;
    });
  }

  commitWithOutbox(record: AgendamentoRecord, events: any[]): AgendamentoRecord {
    const idx = this.state.agendamentos.findIndex(
      (a) => a.tenantId === record.tenantId && a.id === record.id
    );
    if (idx >= 0) this.state.agendamentos[idx] = { ...this.state.agendamentos[idx], ...record };
    else this.state.agendamentos.unshift(record);

    if (!this.state.processedOpUuids.includes(record.opUuid)) {
      this.state.processedOpUuids.push(record.opUuid);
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
    return record;
  }

  getPendingOutbox(): AgendamentoOutboxRecord[] {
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
