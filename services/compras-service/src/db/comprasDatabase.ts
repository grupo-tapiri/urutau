import fs from 'node:fs';
import path from 'node:path';
import type { DomainEvent } from '../contracts/events.ts';

export type ShoppingItemStatus = 'pendente' | 'em_cotacao' | 'comprado' | 'arquivado';
export type ShoppingItemPriority = 'normal' | 'alta' | 'urgente';

export interface ShoppingListItemRecord {
  id: string;
  tenantId: number;
  unidadeId: number;
  produtoId?: number;
  nome: string;
  quantidadeSolicitada: number;
  unidadeMedida: string;
  custoEstimadoCentavos: number;
  custoRealUnitarioCentavos?: number;
  prioridade: ShoppingItemPriority;
  status: ShoppingItemStatus;
  origem: 'manual' | 'ruptura_estoque';
  origemEventoId?: string;
  fornecedor?: string;
  observacao?: string;
  opUuid?: string;
  arquivadoLegal: boolean;
  motivoArquivamento?: string;
  criadoEm: string;
  atualizadoEm: string;
  concluidoEm?: string;
}

export interface ComprasOutboxMessage {
  id: string;
  event: DomainEvent;
  status: 'pending' | 'published';
  attempts: number;
  createdAt: string;
  publishedAt?: string;
}

interface ComprasDbSchema {
  items: ShoppingListItemRecord[];
  outbox: ComprasOutboxMessage[];
  processedEventIds: string[];
  processedOpUuids: string[];
}

/**
 * Database-per-Service da Lista de Compras (compras-service).
 * 100% isolado: suporta Transactional Outbox, Inbox Idempotente, opUuid e Art. 1o (arquivamento legal).
 */
export class ComprasDatabase {
  private readonly dbFilePath: string;
  private state: ComprasDbSchema;

  constructor(dbFilePath: string) {
    this.dbFilePath = dbFilePath;
    fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
    this.state = this.load();
  }

  private load(): ComprasDbSchema {
    if (!fs.existsSync(this.dbFilePath)) {
      return { items: [], outbox: [], processedEventIds: [], processedOpUuids: [] };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.dbFilePath, 'utf-8')) as Partial<ComprasDbSchema>;
      return {
        items: Array.isArray(parsed.items) ? parsed.items : [],
        outbox: Array.isArray(parsed.outbox) ? parsed.outbox : [],
        processedEventIds: Array.isArray(parsed.processedEventIds) ? parsed.processedEventIds : [],
        processedOpUuids: Array.isArray(parsed.processedOpUuids) ? parsed.processedOpUuids : []
      };
    } catch {
      return { items: [], outbox: [], processedEventIds: [], processedOpUuids: [] };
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

  findItemByOpUuid(tenantId: number, opUuid: string): ShoppingListItemRecord | undefined {
    return this.state.items.find((i) => i.tenantId === tenantId && i.opUuid === opUuid);
  }

  getItem(tenantId: number, itemId: string): ShoppingListItemRecord | undefined {
    return this.state.items.find((i) => i.tenantId === tenantId && i.id === itemId);
  }

  listItems(tenantId: number, includeArchived = false): ShoppingListItemRecord[] {
    return this.state.items.filter(
      (i) => i.tenantId === tenantId && (includeArchived || !i.arquivadoLegal)
    );
  }

  commitItemWithOutbox(
    item: ShoppingListItemRecord,
    events: DomainEvent[],
    options?: { inboxEventId?: string; opUuid?: string }
  ): ShoppingListItemRecord {
    if (options?.inboxEventId && this.state.processedEventIds.includes(options.inboxEventId)) {
      return item;
    }

    const idx = this.state.items.findIndex((i) => i.tenantId === item.tenantId && i.id === item.id);
    if (idx >= 0) this.state.items[idx] = item;
    else this.state.items.push(item);

    const now = new Date().toISOString();
    for (const event of events) {
      this.state.outbox.push({
        id: event.eventId,
        event,
        status: 'pending',
        attempts: 0,
        createdAt: now
      });
    }

    if (options?.inboxEventId) {
      this.state.processedEventIds.push(options.inboxEventId);
    }
    if (options?.opUuid && !this.state.processedOpUuids.includes(options.opUuid)) {
      this.state.processedOpUuids.push(options.opUuid);
    }

    this.persist();
    return item;
  }

  commitBatchFromEvent(
    inboxEventId: string,
    items: ShoppingListItemRecord[],
    events: DomainEvent[]
  ): boolean {
    if (this.state.processedEventIds.includes(inboxEventId)) {
      return false;
    }

    const now = new Date().toISOString();
    for (const item of items) {
      this.state.items.push(item);
    }
    for (const event of events) {
      this.state.outbox.push({
        id: event.eventId,
        event,
        status: 'pending',
        attempts: 0,
        createdAt: now
      });
    }
    this.state.processedEventIds.push(inboxEventId);
    this.persist();
    return true;
  }

  getPendingOutbox(): ComprasOutboxMessage[] {
    return this.state.outbox.filter((m) => m.status === 'pending');
  }

  markOutboxPublished(outboxId: string): void {
    const msg = this.state.outbox.find((m) => m.id === outboxId);
    if (!msg) return;
    msg.status = 'published';
    msg.attempts += 1;
    msg.publishedAt = new Date().toISOString();
    this.persist();
  }

  incrementOutboxAttempt(outboxId: string): void {
    const msg = this.state.outbox.find((m) => m.id === outboxId);
    if (!msg) return;
    msg.attempts += 1;
    this.persist();
  }

  getStats(tenantId?: number) {
    const scoped = tenantId ? this.state.items.filter((i) => i.tenantId === tenantId) : this.state.items;
    return {
      totalItensAtivos: scoped.filter((i) => !i.arquivadoLegal).length,
      pendentes: scoped.filter((i) => !i.arquivadoLegal && i.status === 'pendente').length,
      urgentes: scoped.filter((i) => !i.arquivadoLegal && i.prioridade === 'urgente' && i.status !== 'comprado').length,
      comprados: scoped.filter((i) => !i.arquivadoLegal && i.status === 'comprado').length,
      arquivados: scoped.filter((i) => i.arquivadoLegal).length,
      outboxPendente: this.state.outbox.filter((m) => m.status === 'pending').length
    };
  }
}
