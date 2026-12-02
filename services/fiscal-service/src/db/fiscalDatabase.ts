import fs from 'node:fs';
import path from 'node:path';
import type {
  FiscalCloudProvider,
  FiscalDocumentKind,
  FiscalEnvironment,
  FiscalItemNotaContract,
  FiscalNotaStatusInterno,
  FiscalProviderType,
  LoteFiscalNotaResultado
} from '../../../../packages/shared-events/src/index.ts';

export interface NotaFiscalRecord {
  id: string;
  opUuid: string;
  tenantId: number;
  unidadeId: number;
  loteId?: string;
  origemSolicitacao: 'avulsa' | 'lote';
  comandaId: string;
  numeroMesaOuComanda: string;
  solicitanteId: number;
  provedor: FiscalCloudProvider | FiscalProviderType;
  provedorEstrategia?: FiscalProviderType;
  tipoNota?: FiscalDocumentKind;
  ambienteFiscal?: FiscalEnvironment;
  formaPagamento: 'pix' | 'credito' | 'debito' | 'dinheiro' | 'misto';
  valorTotalCentavos: number;
  itens: FiscalItemNotaContract[];
  documentoCliente?: string;
  tipoDocumentoCliente?: 'CPF' | 'CNPJ';
  nomeCliente?: string;
  status: FiscalNotaStatusInterno;
  chaveAcesso?: string;
  protocoloAutorizacao?: string;
  urlDanfe?: string;
  urlXml?: string;
  tentativasEnvio: number;
  ultimoErro?: string;
  proximaTentativaEm?: string;
  arquivadoLegal: boolean;
  criadoEm: string;
  atualizadoEm: string;
  emitidaEm?: string;
}

export interface LoteFiscalRecord {
  id: string;
  opUuid: string;
  tenantId: number;
  unidadeId: number;
  gerenteId: number;
  provedor: FiscalCloudProvider | FiscalProviderType;
  tipoNota?: FiscalDocumentKind;
  ambienteFiscal?: FiscalEnvironment;
  status: 'Em_Processamento' | 'Concluido' | 'Concluido_Com_Falhas';
  totalSolicitadas: number;
  totalSucesso: number;
  totalFalha: number;
  totalContingenciaPendente: number;
  resultados: LoteFiscalNotaResultado[];
  arquivadoLegal: boolean;
  criadoEm: string;
  atualizadoEm: string;
  concluidoEm?: string;
}

export interface FiscalOutboxRecord {
  id: string;
  event: any;
  status: 'pending' | 'published' | 'failed';
  attempts: number;
  lastError?: string;
  createdAt: string;
  publishedAt?: string;
}

interface FiscalDbSchema {
  notasFiscais: NotaFiscalRecord[];
  lotesFiscais: LoteFiscalRecord[];
  processedEventIds: string[];
  processedOpUuids: string[];
  outbox: FiscalOutboxRecord[];
}

/**
 * Database-per-Service do motor fiscal NFC-e (fiscal-service).
 * Totalmente isolado: armazena notas emitidas, lotes assincronos, fila de contingencia
 * (Contingencia_Pendente), idempotencia e outbox transacional sem depender de nenhum outro servico.
 */
export class FiscalDatabase {
  private readonly dbFilePath: string;
  private state: FiscalDbSchema;

  constructor(dbFilePath: string) {
    this.dbFilePath = dbFilePath;
    fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
    this.state = this.load();
  }

  private emptyState(): FiscalDbSchema {
    return {
      notasFiscais: [],
      lotesFiscais: [],
      processedEventIds: [],
      processedOpUuids: [],
      outbox: []
    };
  }

  private load(): FiscalDbSchema {
    if (!fs.existsSync(this.dbFilePath)) {
      return this.emptyState();
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.dbFilePath, 'utf-8')) as Partial<FiscalDbSchema>;
      return {
        notasFiscais: Array.isArray(parsed.notasFiscais) ? parsed.notasFiscais : [],
        lotesFiscais: Array.isArray(parsed.lotesFiscais) ? parsed.lotesFiscais : [],
        processedEventIds: Array.isArray(parsed.processedEventIds) ? parsed.processedEventIds : [],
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

  hasProcessedEvent(eventId: string): boolean {
    return this.state.processedEventIds.includes(eventId);
  }

  markEventProcessed(eventId: string): void {
    if (!this.state.processedEventIds.includes(eventId)) {
      this.state.processedEventIds.push(eventId);
      this.persist();
    }
  }

  findNotaByOpUuid(tenantId: number, opUuid: string): NotaFiscalRecord | undefined {
    return this.state.notasFiscais.find((n) => n.tenantId === tenantId && n.opUuid === opUuid);
  }

  findLoteByOpUuid(tenantId: number, opUuid: string): LoteFiscalRecord | undefined {
    return this.state.lotesFiscais.find((l) => l.tenantId === tenantId && l.opUuid === opUuid);
  }

  getNotaById(tenantId: number, notaId: string): NotaFiscalRecord | undefined {
    return this.state.notasFiscais.find(
      (n) => n.tenantId === tenantId && n.id === notaId && !n.arquivadoLegal
    );
  }

  getLoteById(tenantId: number, loteId: string): LoteFiscalRecord | undefined {
    return this.state.lotesFiscais.find(
      (l) => l.tenantId === tenantId && l.id === loteId && !l.arquivadoLegal
    );
  }

  listNotasFiscais(
    tenantId: number,
    filters?: { unidadeId?: number; status?: FiscalNotaStatusInterno; loteId?: string }
  ): NotaFiscalRecord[] {
    return this.state.notasFiscais.filter((n) => {
      if (n.tenantId !== tenantId || n.arquivadoLegal) return false;
      if (filters?.unidadeId && n.unidadeId !== filters.unidadeId) return false;
      if (filters?.status && n.status !== filters.status) return false;
      if (filters?.loteId && n.loteId !== filters.loteId) return false;
      return true;
    });
  }

  listContingenciasPendentes(tenantId: number, unidadeId?: number): NotaFiscalRecord[] {
    return this.listNotasFiscais(tenantId, {
      unidadeId,
      status: 'Contingencia_Pendente'
    });
  }

  listLotesFiscais(tenantId: number, unidadeId?: number): LoteFiscalRecord[] {
    return this.state.lotesFiscais.filter(
      (l) =>
        l.tenantId === tenantId &&
        !l.arquivadoLegal &&
        (!unidadeId || l.unidadeId === unidadeId)
    );
  }

  saveNotaFiscal(nota: NotaFiscalRecord, eventIdToMark?: string): NotaFiscalRecord {
    const idx = this.state.notasFiscais.findIndex(
      (n) => n.tenantId === nota.tenantId && n.id === nota.id
    );
    if (idx >= 0) {
      this.state.notasFiscais[idx] = { ...this.state.notasFiscais[idx], ...nota };
    } else {
      this.state.notasFiscais.unshift(nota);
    }

    if (!this.state.processedOpUuids.includes(nota.opUuid)) {
      this.state.processedOpUuids.push(nota.opUuid);
    }
    if (eventIdToMark && !this.state.processedEventIds.includes(eventIdToMark)) {
      this.state.processedEventIds.push(eventIdToMark);
    }

    this.persist();
    return nota;
  }

  saveLoteFiscal(lote: LoteFiscalRecord, eventIdToMark?: string): LoteFiscalRecord {
    const idx = this.state.lotesFiscais.findIndex(
      (l) => l.tenantId === lote.tenantId && l.id === lote.id
    );
    if (idx >= 0) {
      this.state.lotesFiscais[idx] = { ...this.state.lotesFiscais[idx], ...lote };
    } else {
      this.state.lotesFiscais.unshift(lote);
    }

    if (!this.state.processedOpUuids.includes(lote.opUuid)) {
      this.state.processedOpUuids.push(lote.opUuid);
    }
    if (eventIdToMark && !this.state.processedEventIds.includes(eventIdToMark)) {
      this.state.processedEventIds.push(eventIdToMark);
    }

    this.persist();
    return lote;
  }

  commitLoteConcluidoWithOutbox(lote: LoteFiscalRecord, events: any[]): LoteFiscalRecord {
    const idx = this.state.lotesFiscais.findIndex(
      (l) => l.tenantId === lote.tenantId && l.id === lote.id
    );
    if (idx >= 0) {
      this.state.lotesFiscais[idx] = { ...this.state.lotesFiscais[idx], ...lote };
    } else {
      this.state.lotesFiscais.unshift(lote);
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
    return lote;
  }

  getPendingOutbox(): FiscalOutboxRecord[] {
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
