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
  motivoCancelamento?: string;
  arquivadoLegal?: boolean;
  abertaEm: string;
  pagaEm?: string;
  canceladaEm?: string;
}

export interface PdvProductRecord {
  id: string;
  tenantId: number;
  unidadeId: number;
  codigo: string;
  nome: string;
  categoria: string;
  precoCentavos: number;
  setorImpressao: 'cozinha' | 'bar' | 'caixa' | 'nenhum';
  disponivel: boolean;
  arquivadoLegal: boolean;
  atualizadoEm: string;
}

export interface PdvPrinterRecord {
  id: string;
  tenantId: number;
  unidadeId: number;
  nome: string;
  setor: 'cozinha' | 'bar' | 'caixa';
  tipoConexao: 'rede_tcp_9100' | 'usb_caixa_windows';
  enderecoIp?: string;
  porta?: number;
  ativa: boolean;
  arquivadoLegal: boolean;
  atualizadoEm: string;
}

export interface PdvReservationProjectionRecord {
  reservaId: string;
  tenantId: number;
  unidadeId: number;
  clienteNome: string;
  dataHora: string;
  pessoas: number;
  mesa?: string;
  status: 'confirmada' | 'sentada' | 'cancelada';
  atualizadoEm: string;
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
  products: PdvProductRecord[];
  printers: PdvPrinterRecord[];
  reservationsProjection: PdvReservationProjectionRecord[];
  outbox: OutboxRecord[];
  stockAlerts: PdvStockAlertRecord[];
  processedEventIds: string[];
}

/**
 * Database-per-Service do PDV (pdv-service).
 * 100% isolado: nenhum outro microsservico acessa este banco diretamente.
 * Mantem catalogo de produtos, impressoras, comandas e projecao local de reservas
 * atualizada assincronamente via broker — se reservas-service cair, o PDV segue intacto.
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
      return {
        orders: [],
        products: [],
        printers: [],
        reservationsProjection: [],
        outbox: [],
        stockAlerts: [],
        processedEventIds: []
      };
    }
    try {
      const raw = fs.readFileSync(this.dbFilePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PdvDbSchema>;
      return {
        orders: Array.isArray(parsed.orders) ? parsed.orders : [],
        products: Array.isArray(parsed.products) ? parsed.products : [],
        printers: Array.isArray(parsed.printers) ? parsed.printers : [],
        reservationsProjection: Array.isArray(parsed.reservationsProjection)
          ? parsed.reservationsProjection
          : [],
        outbox: Array.isArray(parsed.outbox) ? parsed.outbox : [],
        stockAlerts: Array.isArray(parsed.stockAlerts) ? parsed.stockAlerts : [],
        processedEventIds: Array.isArray(parsed.processedEventIds) ? parsed.processedEventIds : []
      };
    } catch {
      return {
        orders: [],
        products: [],
        printers: [],
        reservationsProjection: [],
        outbox: [],
        stockAlerts: [],
        processedEventIds: []
      };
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

  commitProductWithOutbox(product: PdvProductRecord, event: DomainEvent): PdvProductRecord {
    const idx = this.state.products.findIndex(
      (p) => p.tenantId === product.tenantId && p.id === product.id
    );
    if (idx >= 0) this.state.products[idx] = product;
    else this.state.products.push(product);

    this.state.outbox.push({
      id: event.eventId,
      event,
      status: 'pending',
      attempts: 0,
      createdAt: new Date().toISOString()
    });
    this.persist();
    return product;
  }

  archiveProductWithOutbox(
    tenantId: number,
    productId: string,
    eventFactory: (archived: PdvProductRecord) => DomainEvent
  ): PdvProductRecord | null {
    const idx = this.state.products.findIndex(
      (p) => p.tenantId === tenantId && p.id === productId && !p.arquivadoLegal
    );
    if (idx < 0) return null;

    const now = new Date().toISOString();
    this.state.products[idx] = {
      ...this.state.products[idx],
      arquivadoLegal: true,
      disponivel: false,
      atualizadoEm: now
    };
    const archived = this.state.products[idx];
    const event = eventFactory(archived);
    this.state.outbox.push({
      id: event.eventId,
      event,
      status: 'pending',
      attempts: 0,
      createdAt: now
    });
    this.persist();
    return archived;
  }

  commitPrinterWithOutbox(printer: PdvPrinterRecord, event: DomainEvent): PdvPrinterRecord {
    const idx = this.state.printers.findIndex(
      (p) => p.tenantId === printer.tenantId && p.id === printer.id
    );
    if (idx >= 0) this.state.printers[idx] = printer;
    else this.state.printers.push(printer);

    this.state.outbox.push({
      id: event.eventId,
      event,
      status: 'pending',
      attempts: 0,
      createdAt: new Date().toISOString()
    });
    this.persist();
    return printer;
  }

  upsertReservationProjectionIdempotent(
    eventId: string,
    projection: PdvReservationProjectionRecord
  ): boolean {
    if (this.state.processedEventIds.includes(eventId)) return false;
    this.state.processedEventIds.push(eventId);

    const idx = this.state.reservationsProjection.findIndex(
      (r) => r.tenantId === projection.tenantId && r.reservaId === projection.reservaId
    );
    if (idx >= 0) {
      this.state.reservationsProjection[idx] = {
        ...this.state.reservationsProjection[idx],
        ...projection
      };
    } else {
      this.state.reservationsProjection.unshift(projection);
    }
    this.persist();
    return true;
  }

  getOrderById(id: string, tenantId: number): PdvOrderRecord | undefined {
    return this.state.orders.find((o) => o.id === id && o.tenantId === tenantId);
  }

  listOrders(tenantId: number): PdvOrderRecord[] {
    return this.state.orders.filter((o) => o.tenantId === tenantId && !o.arquivadoLegal);
  }

  listProducts(tenantId: number): PdvProductRecord[] {
    return this.state.products.filter((p) => p.tenantId === tenantId && !p.arquivadoLegal);
  }

  listPrinters(tenantId: number): PdvPrinterRecord[] {
    return this.state.printers.filter((p) => p.tenantId === tenantId && !p.arquivadoLegal);
  }

  listActiveReservationsProjection(tenantId: number): PdvReservationProjectionRecord[] {
    return this.state.reservationsProjection.filter(
      (r) => r.tenantId === tenantId && r.status !== 'cancelada'
    );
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
