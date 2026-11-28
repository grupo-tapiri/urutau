import crypto from 'node:crypto';
import type {
  DomainEvent,
  DurableBrokerPort
} from '../../../packages/shared-events/src/index.ts';
import {
  EstoqueDatabase,
  type StockItemRecord,
  type StockMovementRecord
} from './db/estoqueDatabase.ts';

export interface ReplenishStockInput {
  tenantId: number;
  produtoId: number;
  nome: string;
  quantidadeAdicionada: number;
  custoUnitarioCentavos: number;
  estoqueMinimo?: number;
  fornecedor: string;
}

/**
 * Servico autonomo de Estoque & CMV (Modulo B).
 *
 * - Escuta `pdv.order.paid` de sua propria fila duravel (`estoque-service.pdv-order-paid`).
 * - Se ficar offline por horas, ao religar consome todas as vendas acumuladas na fila
 *   sem duplicar baixas (Inbox Idempotente por `eventId`).
 * - Emite `inventory.stock.debited` (para Financeiro/CMV e Auditoria) e, se houver ruptura,
 *   emite `inventory.stock.insufficient` (para PDV e WhatsApp reagirem).
 */
export class EstoqueService {
  private readonly db: EstoqueDatabase;
  private readonly broker: DurableBrokerPort;
  private unsubscribeOrderPaid: (() => Promise<void>) | null = null;

  constructor(db: EstoqueDatabase, broker: DurableBrokerPort) {
    this.db = db;
    this.broker = broker;
  }

  async start(): Promise<void> {
    this.unsubscribeOrderPaid = await this.broker.subscribe(
      'pdv.order.paid',
      'estoque-service.pdv-order-paid',
      async (event) => {
        await this.handleOrderPaid(event);
      }
    );
  }

  async stop(): Promise<void> {
    if (this.unsubscribeOrderPaid) {
      await this.unsubscribeOrderPaid();
      this.unsubscribeOrderPaid = null;
    }
    await this.broker.close();
  }

  async replenishStock(input: ReplenishStockInput): Promise<StockItemRecord> {
    const existing = this.db.getItem(input.tenantId, input.produtoId);
    const novoSaldo = (existing?.saldo ?? 0) + input.quantidadeAdicionada;
    const now = new Date().toISOString();

    const updated: StockItemRecord = {
      tenantId: input.tenantId,
      produtoId: input.produtoId,
      nome: input.nome,
      saldo: novoSaldo,
      estoqueMinimo: input.estoqueMinimo ?? existing?.estoqueMinimo ?? 5,
      custoUnitarioCentavos: input.custoUnitarioCentavos,
      atualizadoEm: now
    };

    this.db.upsertItem(updated);

    const event: DomainEvent<'inventory.stock.replenished'> = {
      eventId: crypto.randomUUID(),
      eventType: 'inventory.stock.replenished',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId: crypto.randomUUID(),
      producer: 'estoque-service',
      payload: {
        produtoId: updated.produtoId,
        quantidadeAdicionada: input.quantidadeAdicionada,
        novoSaldo: updated.saldo,
        custoUnitarioCentavos: updated.custoUnitarioCentavos,
        fornecedor: input.fornecedor
      }
    };
    await this.broker.publish(event);
    return updated;
  }

  async handleOrderPaid(event: DomainEvent<'pdv.order.paid'>): Promise<void> {
    // Idempotencia estrita: se o evento ja foi processado (redelivery), ignora com seguranca
    if (this.db.hasProcessedEvent(event.eventId)) {
      return;
    }

    const now = new Date().toISOString();
    const updatedItems: StockItemRecord[] = [];
    const movements: StockMovementRecord[] = [];
    const itensBaixados: Array<{
      produtoId: number;
      quantidadeBaixada: number;
      saldoRestante: number;
      custoUnitarioCentavos: number;
    }> = [];
    const itensEmRuptura: Array<{
      produtoId: number;
      nome: string;
      solicitado: number;
      disponivel: number;
    }> = [];

    let custoTotalCmvCentavos = 0;

    for (const item of event.payload.itens) {
      const stock = this.db.getItem(event.tenantId, item.produtoId);
      const disponivel = stock?.saldo ?? 0;

      if (!stock || disponivel < item.quantidade) {
        itensEmRuptura.push({
          produtoId: item.produtoId,
          nome: item.nome,
          solicitado: item.quantidade,
          disponivel
        });
      }

      const quantidadeBaixada = stock ? Math.min(disponivel, item.quantidade) : 0;
      const saldoRestante = Math.max(0, disponivel - quantidadeBaixada);
      const custoUnitarioCentavos = stock?.custoUnitarioCentavos ?? 0;

      if (stock) {
        const nextStock: StockItemRecord = {
          ...stock,
          saldo: saldoRestante,
          atualizadoEm: now
        };
        updatedItems.push(nextStock);
        movements.push({
          id: crypto.randomUUID(),
          tenantId: event.tenantId,
          produtoId: item.produtoId,
          tipo: 'saida_venda',
          quantidade: quantidadeBaixada,
          saldoApos: saldoRestante,
          origemEventoId: event.eventId,
          referencia: event.payload.comandaId,
          criadoEm: now
        });
      }

      custoTotalCmvCentavos += Math.round(quantidadeBaixada * custoUnitarioCentavos);
      itensBaixados.push({
        produtoId: item.produtoId,
        quantidadeBaixada,
        saldoRestante,
        custoUnitarioCentavos
      });
    }

    const committed = this.db.commitEventMutations(event.eventId, updatedItems, movements);
    if (!committed) return;

    // 1. Publica baixa confirmada + CMV calculado (para Financeiro/Auditoria)
    await this.broker.publish({
      eventId: crypto.randomUUID(),
      eventType: 'inventory.stock.debited',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: event.tenantId,
      correlationId: event.correlationId,
      producer: 'estoque-service',
      payload: {
        origemComandaId: event.payload.comandaId,
        itensBaixados,
        custoTotalCmvCentavos
      }
    });

    // 2. Se faltou saldo em algum item, publica alerta assincrono de ruptura
    if (itensEmRuptura.length > 0) {
      await this.broker.publish({
        eventId: crypto.randomUUID(),
        eventType: 'inventory.stock.insufficient',
        schemaVersion: 1,
        occurredAt: now,
        tenantId: event.tenantId,
        correlationId: event.correlationId,
        producer: 'estoque-service',
        payload: {
          origemComandaId: event.payload.comandaId,
          itensEmRuptura
        }
      });
    }
  }

  listItems(tenantId: number) {
    return this.db.listItems(tenantId);
  }

  listMovements(tenantId: number) {
    return this.db.listMovements(tenantId);
  }
}
