import crypto from 'node:crypto';
import type {
  DomainEvent,
  DurableBrokerPort,
  PdvOrderItemContract
} from '../../../packages/shared-events/src/index.ts';
import { PdvDatabase, type PdvOrderRecord } from './db/pdvDatabase.ts';

export interface OpenOrderInput {
  tenantId: number;
  unidadeId: number;
  numeroMesaOuComanda: string;
  operadorId: number;
  itens: PdvOrderItemContract[];
}

export interface PayOrderInput {
  tenantId: number;
  orderId: string;
  formaPagamento: 'pix' | 'credito' | 'debito' | 'dinheiro' | 'misto';
  gorjetaCentavos?: number;
  correlationId?: string;
}

/**
 * Servico autonomo de PDV (Modulo A).
 *
 * ZERO chamadas HTTP para Estoque ou Financeiro.
 * Ao fechar/pagar uma comanda:
 *  1) Persiste localmente no banco proprio + grava o evento `pdv.order.paid` no Transactional Outbox.
 *  2) Dispara a publicacao assincrona no Message Broker.
 *  3) Mesmo se `estoque-service` ou `financeiro-service` estiverem desligados, a venda
 *     conclui normalmente sem erro e sem latencia de rede externa.
 */
export class PdvService {
  private readonly db: PdvDatabase;
  private readonly broker: DurableBrokerPort;
  private outboxTimer: ReturnType<typeof setInterval> | null = null;
  private unsubscribeAlerts: (() => Promise<void>) | null = null;

  constructor(db: PdvDatabase, broker: DurableBrokerPort) {
    this.db = db;
    this.broker = broker;
  }

  async start(outboxIntervalMs = 250): Promise<void> {
    // Reage de forma autonoma se o Estoque reportar ruptura apos uma venda
    this.unsubscribeAlerts = await this.broker.subscribe(
      'inventory.stock.insufficient',
      'pdv-service.inventory-stock-insufficient',
      async (event) => {
        const alerts = event.payload.itensEmRuptura.map((item) => ({
          id: crypto.randomUUID(),
          tenantId: event.tenantId,
          origemComandaId: event.payload.origemComandaId,
          produtoId: item.produtoId,
          nome: item.nome,
          solicitado: item.solicitado,
          disponivel: item.disponivel,
          recebidoEm: new Date().toISOString()
        }));
        this.db.recordStockAlertsIdempotent(event.eventId, alerts);
      }
    );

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
    if (this.unsubscribeAlerts) {
      await this.unsubscribeAlerts();
      this.unsubscribeAlerts = null;
    }
    await this.broker.close();
  }

  openOrder(input: OpenOrderInput): PdvOrderRecord {
    const totalCentavos = input.itens.reduce(
      (acc, item) => acc + Math.round(item.quantidade * item.precoUnitarioCentavos),
      0
    );

    const order: PdvOrderRecord = {
      id: `cmd_${crypto.randomUUID()}`,
      tenantId: input.tenantId,
      unidadeId: input.unidadeId,
      numeroMesaOuComanda: input.numeroMesaOuComanda,
      operadorId: input.operadorId,
      status: 'aberta',
      itens: input.itens,
      totalCentavos,
      gorjetaCentavos: 0,
      abertaEm: new Date().toISOString()
    };

    this.db.saveOrder(order);
    return order;
  }

  async payOrder(input: PayOrderInput): Promise<{ order: PdvOrderRecord; event: DomainEvent<'pdv.order.paid'> }> {
    const order = this.db.getOrderById(input.orderId, input.tenantId);
    if (!order) {
      throw new Error(`Comanda ${input.orderId} nao encontrada para o tenant ${input.tenantId}.`);
    }
    if (order.status !== 'aberta') {
      throw new Error(`Comanda ${input.orderId} ja esta com status '${order.status}'.`);
    }

    const pagoEm = new Date().toISOString();
    const gorjetaCentavos = Math.max(0, Math.round(input.gorjetaCentavos || 0));

    const paidOrder: PdvOrderRecord = {
      ...order,
      status: 'paga',
      formaPagamento: input.formaPagamento,
      gorjetaCentavos,
      pagaEm: pagoEm
    };

    const event: DomainEvent<'pdv.order.paid'> = {
      eventId: crypto.randomUUID(),
      eventType: 'pdv.order.paid',
      schemaVersion: 1,
      occurredAt: pagoEm,
      tenantId: paidOrder.tenantId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'pdv-service',
      payload: {
        comandaId: paidOrder.id,
        numeroMesaOuComanda: paidOrder.numeroMesaOuComanda,
        unidadeId: paidOrder.unidadeId,
        operadorId: paidOrder.operadorId,
        formaPagamento: input.formaPagamento,
        totalCentavos: paidOrder.totalCentavos,
        gorjetaCentavos,
        itens: paidOrder.itens,
        pagoEm
      }
    };

    // 1. Persistencia atomica local + Outbox (garante entrega "at-least-once")
    this.db.commitPaidOrderWithOutbox(paidOrder, event);

    // 2. Publica de imediato no broker (se o broker falhar, o relay do Outbox tenta novamente)
    await this.flushOutbox();

    return { order: paidOrder, event };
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

  listOrders(tenantId: number) {
    return this.db.listOrders(tenantId);
  }

  listStockAlerts(tenantId: number) {
    return this.db.listStockAlerts(tenantId);
  }
}
