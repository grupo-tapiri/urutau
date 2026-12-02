import fs from 'node:fs';
import path from 'node:path';

export interface CaixaEntryRecord {
  id: string;
  opUuid: string;
  tenantId: number;
  unidadeId: number;
  dataReferencia: string;
  tipo: 'Entrada' | 'Saída';
  categoria: string;
  descricao: string;
  expressao: string;
  valorCentavos: number;
  formaPagamento: string;
  usuarioId: number;
  responsavel: string;
  origemEventoId?: string;
  origemComandaId?: string;
  chaveFechamentoMassa?: string;
  origemFechamentoDiario?: boolean;
  arquivadoLegal: boolean;
  criadoEm: string;
  atualizadoEm?: string;
}

export interface CaixaClosingCategoryRecord {
  id: string;
  tenantId: number;
  unidadeId: number;
  nome: string;
  tipo: 'Entrada' | 'Saída';
  modoPadrao: 'sistema' | 'manual' | 'mesclado';
  fonteSistema: string;
  filtroOrigem: string;
  lancarNoCaixaEmMassa: boolean;
  ordem: number;
  arquivadoLegal: boolean;
  atualizadoEm: string;
}

export interface CaixaDailyClosingItemRecord {
  categoriaId: string;
  nome: string;
  tipo: 'Entrada' | 'Saída';
  modoPreenchimento: 'sistema' | 'manual' | 'mesclado';
  fonteSistema: string;
  filtroOrigem: string;
  valorSistemaCentavos: number;
  qtdItensSistema: number;
  expressaoManual: string;
  valorManualCentavos: number;
  valorFinalCentavos: number;
  observacao: string;
  lancarNoCaixa: boolean;
}

export interface CaixaDailyClosingRecord {
  id: string;
  opUuid: string;
  tenantId: number;
  unidadeId: number;
  dataReferencia: string;
  turno: string;
  operadorId: number;
  operadorNome: string;
  itens: CaixaDailyClosingItemRecord[];
  totalEntradasCentavos: number;
  totalSaidasCentavos: number;
  saldoLiquidoCentavos: number;
  totalSistemaCentavos: number;
  totalManualCentavos: number;
  observacoesGerais: string;
  lancadoEmMassaNoCaixa: boolean;
  modoLancamentoMassa: 'apenas_manual_complementar' | 'valor_final_consolidado';
  qtdLancamentosGeradosCaixa: number;
  arquivadoLegal: boolean;
  criadoEm: string;
  atualizadoEm: string;
}

export interface CaixaRateioRecord {
  id: string;
  opUuid: string;
  tenantId: number;
  unidadeId: number;
  dataReferencia: string;
  faturamentoBrutoCentavos: number;
  percentualPool: number;
  valorPoolCentavos: number;
  detalhes: unknown[];
  arquivadoLegal: boolean;
  criadoEm: string;
}

export interface CaixaOutboxRecord {
  id: string;
  event: any;
  status: 'pending' | 'published' | 'failed';
  attempts: number;
  lastError?: string;
  createdAt: string;
  publishedAt?: string;
}

interface CaixaDbSchema {
  lancamentos: CaixaEntryRecord[];
  categoriasFechamento: CaixaClosingCategoryRecord[];
  fechamentosDiarios: CaixaDailyClosingRecord[];
  rateiosHistorico: CaixaRateioRecord[];
  /** Inbox Idempotente: garante que o mesmo eventId nunca credite/estorne caixa duas vezes */
  processedEventIds: string[];
  /** Idempotencia de comandos HTTP via op_uuid (Art. 9o) */
  processedOpUuids: string[];
  /** Transactional Outbox para entrega at-least-once */
  outbox: CaixaOutboxRecord[];
}

/**
 * Database-per-Service do Caixa & Fechamento Diario (caixa-service).
 * 100% isolado: nenhum outro microsservico acessa este banco diretamente.
 * Em producao, aponta para um banco PostgreSQL exclusivo (CAIXA_DATABASE_URL).
 * Regra Inegociavel (Art. 1o): Zero DELETE fisico — apenas arquivamento legal (arquivadoLegal = true).
 */
export class CaixaDatabase {
  private readonly dbFilePath: string;
  private state: CaixaDbSchema;

  constructor(dbFilePath: string) {
    this.dbFilePath = dbFilePath;
    fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
    this.state = this.load();
  }

  private load(): CaixaDbSchema {
    if (!fs.existsSync(this.dbFilePath)) {
      return {
        lancamentos: [],
        categoriasFechamento: [],
        fechamentosDiarios: [],
        rateiosHistorico: [],
        processedEventIds: [],
        processedOpUuids: [],
        outbox: []
      };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.dbFilePath, 'utf-8')) as Partial<CaixaDbSchema>;
      return {
        lancamentos: Array.isArray(parsed.lancamentos) ? parsed.lancamentos : [],
        categoriasFechamento: Array.isArray(parsed.categoriasFechamento) ? parsed.categoriasFechamento : [],
        fechamentosDiarios: Array.isArray(parsed.fechamentosDiarios) ? parsed.fechamentosDiarios : [],
        rateiosHistorico: Array.isArray(parsed.rateiosHistorico) ? parsed.rateiosHistorico : [],
        processedEventIds: Array.isArray(parsed.processedEventIds) ? parsed.processedEventIds : [],
        processedOpUuids: Array.isArray(parsed.processedOpUuids) ? parsed.processedOpUuids : [],
        outbox: Array.isArray(parsed.outbox) ? parsed.outbox : []
      };
    } catch {
      return {
        lancamentos: [],
        categoriasFechamento: [],
        fechamentosDiarios: [],
        rateiosHistorico: [],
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

  findEntryByOpUuid(tenantId: number, opUuid: string): CaixaEntryRecord | undefined {
    return this.state.lancamentos.find((e) => e.tenantId === tenantId && e.opUuid === opUuid);
  }

  findEntryByMassKey(tenantId: number, chaveMassa: string): CaixaEntryRecord | undefined {
    return this.state.lancamentos.find(
      (e) => e.tenantId === tenantId && !e.arquivadoLegal && e.chaveFechamentoMassa === chaveMassa
    );
  }

  listEntries(tenantId: number, unidadeId?: number): CaixaEntryRecord[] {
    return this.state.lancamentos.filter(
      (e) =>
        e.tenantId === tenantId &&
        !e.arquivadoLegal &&
        (!unidadeId || e.unidadeId === unidadeId)
    );
  }

  listCategories(tenantId: number, unidadeId?: number): CaixaClosingCategoryRecord[] {
    return this.state.categoriasFechamento
      .filter(
        (c) =>
          c.tenantId === tenantId &&
          !c.arquivadoLegal &&
          (!unidadeId || c.unidadeId === unidadeId)
      )
      .sort((a, b) => a.ordem - b.ordem);
  }

  listDailyClosings(tenantId: number, unidadeId?: number): CaixaDailyClosingRecord[] {
    return this.state.fechamentosDiarios.filter(
      (f) =>
        f.tenantId === tenantId &&
        !f.arquivadoLegal &&
        (!unidadeId || f.unidadeId === unidadeId)
    );
  }

  listRateios(tenantId: number, unidadeId?: number): CaixaRateioRecord[] {
    return this.state.rateiosHistorico.filter(
      (r) =>
        r.tenantId === tenantId &&
        !r.arquivadoLegal &&
        (!unidadeId || r.unidadeId === unidadeId)
    );
  }

  /**
   * Commit atomico de lancamento manual/API + categoria automatica + Outbox + op_uuid.
   */
  commitEntryWithOutbox(
    entry: CaixaEntryRecord,
    autoCategory: CaixaClosingCategoryRecord | null,
    events: any[]
  ): CaixaEntryRecord {
    const existingById = this.state.lancamentos.findIndex(
      (e) => e.tenantId === entry.tenantId && e.id === entry.id
    );
    if (existingById >= 0) {
      this.state.lancamentos[existingById] = {
        ...this.state.lancamentos[existingById],
        ...entry,
        atualizadoEm: new Date().toISOString()
      };
    } else {
      this.state.lancamentos.unshift(entry);
    }

    if (autoCategory) {
      const catExists = this.state.categoriasFechamento.some(
        (c) =>
          c.tenantId === autoCategory.tenantId &&
          !c.arquivadoLegal &&
          c.nome.trim().toLowerCase() === autoCategory.nome.trim().toLowerCase()
      );
      if (!catExists) {
        this.state.categoriasFechamento.push(autoCategory);
      }
    }

    if (!this.state.processedOpUuids.includes(entry.opUuid)) {
      this.state.processedOpUuids.push(entry.opUuid);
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
    return entry;
  }

  /**
   * Commit atomico de evento recebido do Message Broker (Inbox Idempotente + Outbox).
   */
  commitInboundEventEntries(
    eventId: string,
    entries: CaixaEntryRecord[],
    outboxEvents: any[]
  ): boolean {
    if (this.state.processedEventIds.includes(eventId)) {
      return false;
    }

    for (const entry of entries) {
      this.state.lancamentos.unshift(entry);
      if (!this.state.processedOpUuids.includes(entry.opUuid)) {
        this.state.processedOpUuids.push(entry.opUuid);
      }
    }

    this.state.processedEventIds.push(eventId);

    const now = new Date().toISOString();
    for (const ev of outboxEvents) {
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

  upsertCategoriesWithOutbox(
    categories: CaixaClosingCategoryRecord[],
    events: any[]
  ): CaixaClosingCategoryRecord[] {
    for (const cat of categories) {
      const idx = this.state.categoriasFechamento.findIndex(
        (c) => c.tenantId === cat.tenantId && c.id === cat.id
      );
      if (idx >= 0) {
        this.state.categoriasFechamento[idx] = {
          ...this.state.categoriasFechamento[idx],
          ...cat
        };
      } else {
        this.state.categoriasFechamento.push(cat);
      }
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
    return categories;
  }

  /**
   * Soft-delete legal (Art. 1o): nunca exclui fisicamente.
   */
  archiveCategoryWithOutbox(
    tenantId: number,
    categoryId: string,
    eventFactory: (archived: CaixaClosingCategoryRecord) => any
  ): CaixaClosingCategoryRecord | null {
    const idx = this.state.categoriasFechamento.findIndex(
      (c) => c.tenantId === tenantId && c.id === categoryId && !c.arquivadoLegal
    );
    if (idx < 0) return null;

    const now = new Date().toISOString();
    this.state.categoriasFechamento[idx] = {
      ...this.state.categoriasFechamento[idx],
      arquivadoLegal: true,
      atualizadoEm: now
    };
    const archived = this.state.categoriasFechamento[idx];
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

  commitDailyClosingWithOutbox(
    closing: CaixaDailyClosingRecord,
    updatedCategories: CaixaClosingCategoryRecord[],
    massEntries: CaixaEntryRecord[],
    events: any[]
  ): CaixaDailyClosingRecord {
    for (const cat of updatedCategories) {
      const cIdx = this.state.categoriasFechamento.findIndex(
        (c) => c.tenantId === cat.tenantId && c.id === cat.id
      );
      if (cIdx >= 0) {
        this.state.categoriasFechamento[cIdx] = {
          ...this.state.categoriasFechamento[cIdx],
          ...cat
        };
      }
    }

    for (const entry of massEntries) {
      const eIdx = entry.chaveFechamentoMassa
        ? this.state.lancamentos.findIndex(
            (e) =>
              e.tenantId === entry.tenantId &&
              !e.arquivadoLegal &&
              e.chaveFechamentoMassa === entry.chaveFechamentoMassa
          )
        : -1;
      if (eIdx >= 0) {
        this.state.lancamentos[eIdx] = {
          ...this.state.lancamentos[eIdx],
          ...entry,
          id: this.state.lancamentos[eIdx].id,
          atualizadoEm: new Date().toISOString()
        };
      } else {
        this.state.lancamentos.unshift(entry);
      }
    }

    const fIdx = this.state.fechamentosDiarios.findIndex(
      (f) =>
        f.tenantId === closing.tenantId &&
        !f.arquivadoLegal &&
        (f.id === closing.id ||
          (f.dataReferencia === closing.dataReferencia &&
            f.unidadeId === closing.unidadeId &&
            f.turno === closing.turno))
    );

    let savedClosing = closing;
    if (fIdx >= 0) {
      savedClosing = {
        ...this.state.fechamentosDiarios[fIdx],
        ...closing,
        id: this.state.fechamentosDiarios[fIdx].id
      };
      this.state.fechamentosDiarios[fIdx] = savedClosing;
    } else {
      this.state.fechamentosDiarios.unshift(savedClosing);
    }

    if (!this.state.processedOpUuids.includes(closing.opUuid)) {
      this.state.processedOpUuids.push(closing.opUuid);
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
    return savedClosing;
  }

  commitRateioWithOutbox(rateio: CaixaRateioRecord, events: any[]): CaixaRateioRecord {
    this.state.rateiosHistorico.unshift(rateio);
    if (!this.state.processedOpUuids.includes(rateio.opUuid)) {
      this.state.processedOpUuids.push(rateio.opUuid);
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
    return rateio;
  }

  getPendingOutbox(): CaixaOutboxRecord[] {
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
