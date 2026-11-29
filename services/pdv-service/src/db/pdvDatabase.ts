import fs from 'node:fs';
import path from 'node:path';
import type { DomainEvent, PdvOrderItemContract } from '../../../../packages/shared-events/src/index.ts';

export interface PdvOrderRecord {
  id: string;
  tenantId: number;
  unidadeId: number;
  numeroMesaOuComanda: string;
  operadorId: number;
  status: 'aberta' | 'paga' | 'cancelada';
  formaPagamento?: 'pix' | 'credito' | 'debito' | 'dinheiro' | 'misto';
  itens: PdvOrderItemContract[];
  totalCentavos: number;
  gorjetaCentavos: number;
  abertaEm: string;
  pagaEm?: string;
}

export interface OutboxRecord {
  id: string;
  event: DomainEvent;
  status: 'pending' | 'published';
  attempts: number;
  createdAt: string;
  publishedAt?: string;
  lastError?: string;
}

export interface PdvStockAlertRecord {
  id: string;
  tenantId: number;
  origemComandaId: string;
  produtoId: number;
  nome: string;
  solicitado: number;
  disponivel: number;
  recebidoEm: string;
}

interface PdvDbSchema {
  orders: PdvOrderRecord[];
  outbox: OutboxRecord[];
  stockAlerts: PdvStockAlertRecord[];
  processedEventIds: string[];
}

/**
 * Database-per-Service do PDV.
 * 100% isolado: nenhum outro microsservico acessa este arquivo/schema diretamente.
 * Em producao, esta classe aponta para um banco PostgreSQL exclusivo (PDV_DATABASE_URL).
 */
export class PdvDatabase {
  private readonly dbFilePath: string;
  private state: PdvDbSchema;

  constructor(dbFilePath: string) {
    this.dbFilePath = dbFilePath;
    fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
    this.state = this.load();
  }

  private load(): PdvDbSchema {
    if (!fs.existsSync(this.dbFilePath)) {
      return { orders: [], outbox: [], stockAlerts: [], processedEventIds: [] };
    }
    try {
      const raw = fs.readFileSync(this.dbFilePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PdvDbSchema>;
      return {
        orders: Array.isArray(parsed.orders) ? parsed.orders : [],
        outbox: Array.isArray(parsed.outbox) ? parsed.outbox : [],
        stockAlerts: Array.isArray(parsed.stockAlerts) ? parsed.stockAlerts : [],
        processedEventIds: Array.isArray(parsed.processedEventIds) ? parsed.processedEventIds : []
      };
    } catch {
      return { orders: [], outbox: [], stockAlerts: [], processedEventIds: [] };
    }
  }

  private persist(): void {
    const tmpPath = `${this.dbFilePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), 'utf-8');
    fs.renameSync(tmpPath, this.dbFilePath);
  }

  saveOrder(order: PdvOrderRecord): void {
    const idx = this.state.orders.findIndex((o) => o.id === order.id);
    if (idx >= 0) this.state.orders[idx] = order;
    else this.state.orders.push(order);
    this.persist();
  }

  /**
   * Transacao atomica local: grava a comanda paga e o evento no Transactional Outbox
   * na mesma operacao de persistencia.
   */
  commitPaidOrderWithOutbox(order: PdvOrderRecord, event: DomainEvent): OutboxRecord {
    const idx = this.state.orders.findIndex((o) => o.id === order.id);
    if (idx >= 0) this.state.orders[idx] = order;
    else this.state.orders.push(order);

    const outboxEntry: OutboxRecord = {
      id: event.eventId,
      event,
      status: 'pending',
      attempts: 0,
      createdAt: new Date().toISOString()
    };
    this.state.outbox.push(outboxEntry);
    this.persist();
    return outboxEntry;
  }

  getOrderById(id: string, tenantId: number): PdvOrderRecord | undefined {
    return this.state.orders.find((o) => o.id === id && o.tenantId === tenantId);
  }

  listOrders(tenantId: number): PdvOrderRecord[] {
    return this.state.orders.filter((o) => o.tenantId === tenantId);
  }

  getPendingOutbox(): OutboxRecord[] {
    return this.state.outbox.filter((o) => o.status === 'pending');
  }

  markOutboxPublished(id: string): void {
    const rec = this.state.outbox.find((o) => o.id === id);
    if (!rec) return;
    rec.status = 'published';
    rec.publishedAt = new Date().toISOString();
    rec.lastError = undefined;
    this.persist();
  }

  markOutboxFailed(id: string, errorMessage: string): void {
    const rec = this.state.outbox.find((o) => o.id === id);
    if (!rec) return;
    rec.attempts += 1;
    rec.lastError = errorMessage;
    this.persist();
  }

  hasProcessedEvent(eventId: string): boolean {
    return this.state.processedEventIds.includes(eventId);
  }

  recordStockAlertsIdempotent(eventId: string, alerts: PdvStockAlertRecord[]): boolean {
    if (this.state.processedEventIds.includes(eventId)) return false;
    this.state.processedEventIds.push(eventId);
    this.state.stockAlerts.push(...alerts);
    this.persist();
    return true;
  }

  listStockAlerts(tenantId: number): PdvStockAlertRecord[] {
    return this.state.stockAlerts.filter((a) => a.tenantId === tenantId);
  }
}
