import crypto from 'node:crypto';
import type {
  ComprasItemSolicitadoPayload,
  ComprasOrdemConcluidaPayload,
  DomainEvent,
  DurableBrokerPort,
  InventoryStockInsufficientPayload
} from './contracts/events.ts';
import {
  ComprasDatabase,
  type ShoppingItemPriority,
  type ShoppingListItemRecord
} from './db/comprasDatabase.ts';

export interface CreateShoppingItemInput {
  tenantId: number;
  unidadeId: number;
  produtoId?: number;
  nome: string;
  quantidadeSolicitada: number;
  unidadeMedida?: string;
  custoEstimadoCentavos?: number;
  prioridade?: ShoppingItemPriority;
  fornecedor?: string;
  observacao?: string;
  opUuid?: string;
  correlationId?: string;
}

export interface CompleteShoppingItemInput {
  tenantId: number;
  itemId: string;
  quantidadeComprada?: number;
  custoUnitarioCentavos: number;
  fornecedor: string;
  opUuid?: string;
  correlationId?: string;
}

export interface ArchiveShoppingItemInput {
  tenantId: number;
  itemId: string;
  motivo: string;
}

/**
 * Microsservico Autonomo de Lista de Compras (compras-service).
 * - Consome `inventory.stock.insufficient` do `estoque-service` para gerar pedidos urgentes de reposicao.
 * - Publica `compras.item.solicitado` e `compras.ordem.concluida` via Transactional Outbox.
 * - Art. 1o: Zero exclusao fisica (apenas arquivamento legal).
 */
export class ComprasService {
  private readonly db: ComprasDatabase;
  private readonly broker: DurableBrokerPort;
  private readonly unsubscribers: Array<() => Promise<void>> = [];
  private outboxTimer?: ReturnType<typeof setInterval>;

  constructor(db: ComprasDatabase, broker: DurableBrokerPort) {
    this.db = db;
    this.broker = broker;
  }

  async start(): Promise<void> {
    const unsubInsufficient = await this.broker.subscribe(
      'inventory.stock.insufficient',
      'compras-service.inventory-stock-insufficient',
      async (event) => {
        await this.handleInventoryStockInsufficient(event);
      }
    );
    this.unsubscribers.push(unsubInsufficient);

    await this.flushOutbox();
    this.outboxTimer = setInterval(() => {
      void this.flushOutbox();
    }, 250);
  }

  async stop(): Promise<void> {
    if (this.outboxTimer) {
      clearInterval(this.outboxTimer);
      this.outboxTimer = undefined;
    }
    for (const unsub of this.unsubscribers) {
      await unsub();
    }
    this.unsubscribers.length = 0;
    await this.broker.close();
  }

  async flushOutbox(): Promise<number> {
    const pending = this.db.getPendingOutbox();
    let published = 0;
    for (const msg of pending) {
      try {
        await this.broker.publish(msg.event);
        this.db.markOutboxPublished(msg.id);
        published += 1;
      } catch {
        this.db.incrementOutboxAttempt(msg.id);
      }
    }
    return published;
  }

  async createItem(input: CreateShoppingItemInput): Promise<ShoppingListItemRecord> {
    if (input.opUuid) {
      const existing = this.db.findItemByOpUuid(input.tenantId, input.opUuid);
      if (existing) return existing;
    }

    const now = new Date().toISOString();
    const itemId = `CMP-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const custoEstimadoCentavos = Math.max(0, Math.round(input.custoEstimadoCentavos || 0));
    const prioridade: ShoppingItemPriority = input.prioridade || 'normal';
    const unidadeMedida = (input.unidadeMedida || 'un').trim() || 'un';

    const record: ShoppingListItemRecord = {
      id: itemId,
      tenantId: input.tenantId,
      unidadeId: input.unidadeId,
      produtoId: input.produtoId,
      nome: input.nome.trim(),
      quantidadeSolicitada: input.quantidadeSolicitada,
      unidadeMedida,
      custoEstimadoCentavos,
      prioridade,
      status: 'pendente',
      origem: 'manual',
      fornecedor: input.fornecedor?.trim() || undefined,
      observacao: input.observacao?.trim() || undefined,
      opUuid: input.opUuid,
      arquivadoLegal: false,
      criadoEm: now,
      atualizadoEm: now
    };

    const event: DomainEvent<'compras.item.solicitado'> = {
      eventId: crypto.randomUUID(),
      eventType: 'compras.item.solicitado',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'compras-service',
      payload: {
        itemId: record.id,
        opUuid: record.opUuid,
        unidadeId: record.unidadeId,
        produtoId: record.produtoId,
        nome: record.nome,
        quantidadeSolicitada: record.quantidadeSolicitada,
        unidadeMedida: record.unidadeMedida,
        custoEstimadoCentavos: record.custoEstimadoCentavos,
        prioridade: record.prioridade,
        origem: record.origem,
        fornecedorSugerido: record.fornecedor
      } satisfies ComprasItemSolicitadoPayload
    };

    this.db.commitItemWithOutbox(record, [event], { opUuid: input.opUuid });
    await this.flushOutbox();
    return record;
  }

  async completeItem(input: CompleteShoppingItemInput): Promise<ShoppingListItemRecord> {
    const existing = this.db.getItem(input.tenantId, input.itemId);
    if (!existing) {
      throw new Error('Item da lista de compras nao encontrado.');
    }
    if (existing.arquivadoLegal) {
      throw new Error('Nao e possivel concluir um item arquivado.');
    }
    if (existing.status === 'comprado') {
      return existing;
    }

    const now = new Date().toISOString();
    const quantidadeComprada =
      input.quantidadeComprada && input.quantidadeComprada > 0
        ? input.quantidadeComprada
        : existing.quantidadeSolicitada;
    const custoUnitarioCentavos = Math.max(0, Math.round(input.custoUnitarioCentavos));
    const valorTotalCentavos = Math.round(quantidadeComprada * custoUnitarioCentavos);
    const fornecedor = input.fornecedor.trim() || existing.fornecedor || 'Fornecedor Padrao';

    const updated: ShoppingListItemRecord = {
      ...existing,
      status: 'comprado',
      custoRealUnitarioCentavos: custoUnitarioCentavos,
      fornecedor,
      atualizadoEm: now,
      concluidoEm: now
    };

    const event: DomainEvent<'compras.ordem.concluida'> = {
      eventId: crypto.randomUUID(),
      eventType: 'compras.ordem.concluida',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'compras-service',
      payload: {
        itemId: updated.id,
        opUuid: input.opUuid,
        unidadeId: updated.unidadeId,
        produtoId: updated.produtoId,
        nome: updated.nome,
        quantidadeComprada,
        custoUnitarioCentavos,
        valorTotalCentavos,
        fornecedor,
        concluidoEm: now
      } satisfies ComprasOrdemConcluidaPayload
    };

    this.db.commitItemWithOutbox(updated, [event], { opUuid: input.opUuid });
    await this.flushOutbox();
    return updated;
  }

  archiveItem(input: ArchiveShoppingItemInput): ShoppingListItemRecord {
    const existing = this.db.getItem(input.tenantId, input.itemId);
    if (!existing) {
      throw new Error('Item da lista de compras nao encontrado.');
    }
    const updated: ShoppingListItemRecord = {
      ...existing,
      status: 'arquivado',
      arquivadoLegal: true,
      motivoArquivamento: input.motivo.trim() || 'Arquivado pelo operador',
      atualizadoEm: new Date().toISOString()
    };
    return this.db.commitItemWithOutbox(updated, []);
  }

  private async handleInventoryStockInsufficient(
    event: DomainEvent<'inventory.stock.insufficient'>
  ): Promise<void> {
    if (this.db.hasProcessedEvent(event.eventId)) return;

    const payload: InventoryStockInsufficientPayload = event.payload;
    const now = new Date().toISOString();
    const newItems: ShoppingListItemRecord[] = [];
    const outboxEvents: DomainEvent[] = [];

    for (const ruptura of payload.itensEmRuptura) {
      const deficit = Math.max(1, Math.ceil(ruptura.solicitado - Math.max(0, ruptura.disponivel)));
      const itemId = `CMP-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const record: ShoppingListItemRecord = {
        id: itemId,
        tenantId: event.tenantId,
        unidadeId: 1,
        produtoId: ruptura.produtoId,
        nome: ruptura.nome,
        quantidadeSolicitada: deficit,
        unidadeMedida: 'un',
        custoEstimadoCentavos: 0,
        prioridade: 'urgente',
        status: 'pendente',
        origem: 'ruptura_estoque',
        origemEventoId: event.eventId,
        observacao: `Reposicao automatica gerada por ruptura na comanda ${payload.origemComandaId}`,
        arquivadoLegal: false,
        criadoEm: now,
        atualizadoEm: now
      };
      newItems.push(record);

      outboxEvents.push({
        eventId: crypto.randomUUID(),
        eventType: 'compras.item.solicitado',
        schemaVersion: 1,
        occurredAt: now,
        tenantId: event.tenantId,
        correlationId: event.correlationId,
        producer: 'compras-service',
        payload: {
          itemId: record.id,
          unidadeId: record.unidadeId,
          produtoId: record.produtoId,
          nome: record.nome,
          quantidadeSolicitada: record.quantidadeSolicitada,
          unidadeMedida: record.unidadeMedida,
          custoEstimadoCentavos: 0,
          prioridade: 'urgente',
          origem: 'ruptura_estoque',
          origemEventoId: event.eventId
        }
      });
    }

    const committed = this.db.commitBatchFromEvent(event.eventId, newItems, outboxEvents);
    if (committed) {
      await this.flushOutbox();
    }
  }

  listItems(tenantId: number, includeArchived = false): ShoppingListItemRecord[] {
    return this.db.listItems(tenantId, includeArchived);
  }

  getStatus(tenantId?: number) {
    return this.db.getStats(tenantId);
  }
}
