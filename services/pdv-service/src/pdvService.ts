import crypto from 'node:crypto';
import type {
  DomainEvent,
  DurableBrokerPort,
  PdvOrderItemContract
} from '../../../packages/shared-events/src/index.ts';
import {
  PdvDatabase,
  type PdvOrderRecord,
  type PdvPrinterRecord,
  type PdvProductRecord
} from './db/pdvDatabase.ts';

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

export interface CancelOrderInput {
  tenantId: number;
  orderId: string;
  operadorId: number;
  motivo: string;
  correlationId?: string;
}

export interface SavePdvProductInput {
  id?: string;
  tenantId: number;
  unidadeId?: number;
  codigo: string;
  nome: string;
  categoria?: string;
  precoCentavos: number;
  setorImpressao?: 'cozinha' | 'bar' | 'caixa' | 'nenhum';
  disponivel?: boolean;
  correlationId?: string;
}

export interface SavePdvPrinterInput {
  id?: string;
  tenantId: number;
  unidadeId?: number;
  nome: string;
  setor: 'cozinha' | 'bar' | 'caixa';
  tipoConexao?: 'rede_tcp_9100' | 'usb_caixa_windows';
  enderecoIp?: string;
  porta?: number;
  ativa?: boolean;
  correlationId?: string;
}

/**
 * Servico autonomo de PDV (pdv-service).
 *
 * ZERO chamadas HTTP para Estoque, Caixa ou Reservas.
 * - Persiste comandas, catalogo de produtos e impressoras no proprio banco isolado.
 * - Escuta `inventory.stock.insufficient`, `reservations.booking.confirmed` e
 *   `reservations.booking.canceled` de forma 100% assincrona.
 * - Se `reservas-service` ou `estoque-service` cairem, o PDV continua operando normalmente.
 */
export class PdvService {
  private readonly db: PdvDatabase;
  private readonly broker: DurableBrokerPort;
  private outboxTimer: ReturnType<typeof setInterval> | null = null;
  private unsubscribers: Array<() => Promise<void>> = [];

  constructor(db: PdvDatabase, broker: DurableBrokerPort) {
    this.db = db;
    this.broker = broker;
  }

  async start(outboxIntervalMs = 250): Promise<void> {
    const unsubAlerts = await this.broker.subscribe(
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

    const unsubBookingConfirmed = await this.broker.subscribe(
      'reservations.booking.confirmed',
      'pdv-service.reservations-booking-confirmed',
      async (event) => {
        this.db.upsertReservationProjectionIdempotent(event.eventId, {
          reservaId: event.payload.reservaId,
          tenantId: event.tenantId,
          unidadeId: event.payload.unidadeId,
          clienteNome: event.payload.clienteNome,
          dataHora: event.payload.dataHora,
          pessoas: event.payload.pessoas,
          mesa: event.payload.mesa,
          status: 'confirmada',
          atualizadoEm: new Date().toISOString()
        });
      }
    );

    const unsubBookingCanceled = await this.broker.subscribe(
      'reservations.booking.canceled',
      'pdv-service.reservations-booking-canceled',
      async (event) => {
        this.db.upsertReservationProjectionIdempotent(event.eventId, {
          reservaId: event.payload.reservaId,
          tenantId: event.tenantId,
          unidadeId: event.payload.unidadeId,
          clienteNome: '',
          dataHora: event.payload.dataHora,
          pessoas: 0,
          status: 'cancelada',
          atualizadoEm: new Date().toISOString()
        });
      }
    );

    this.unsubscribers.push(unsubAlerts, unsubBookingConfirmed, unsubBookingCanceled);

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
    for (const unsub of this.unsubscribers) {
      await unsub();
    }
    this.unsubscribers = [];
    await this.broker.close();
  }

  async saveProduct(input: SavePdvProductInput): Promise<PdvProductRecord> {
    const nome = String(input.nome || '').trim();
    const codigo = String(input.codigo || '').trim();
    if (!nome || !codigo) {
      throw new Error('Informe codigo e nome do produto PDV.');
    }
    const precoCentavos = Math.max(0, Math.round(Number(input.precoCentavos || 0)));
    const now = new Date().toISOString();
    const isUpdate = Boolean(
      input.id && this.db.listProducts(input.tenantId).some((p) => p.id === input.id)
    );

    const product: PdvProductRecord = {
      id: input.id ? String(input.id) : `prod_${crypto.randomUUID()}`,
      tenantId: input.tenantId,
      unidadeId: Math.max(1, Math.trunc(Number(input.unidadeId || 1))),
      codigo,
      nome,
      categoria: String(input.categoria || 'Geral').trim(),
      precoCentavos,
      setorImpressao: input.setorImpressao || 'nenhum',
      disponivel: input.disponivel !== false,
      arquivadoLegal: false,
      atualizadoEm: now
    };

    const event: DomainEvent<'pdv.product.saved'> = {
      eventId: crypto.randomUUID(),
      eventType: 'pdv.product.saved',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'pdv-service',
      payload: {
        produtoId: product.id,
        codigo: product.codigo,
        nome: product.nome,
        categoria: product.categoria,
        precoCentavos: product.precoCentavos,
        setorImpressao: product.setorImpressao,
        disponivel: product.disponivel,
        acao: isUpdate ? 'atualizado' : 'criado'
      }
    };

    this.db.commitProductWithOutbox(product, event);
    await this.flushOutbox();
    return product;
  }

  async archiveProduct(
    tenantId: number,
    productId: string,
    correlationId: string = crypto.randomUUID()
  ): Promise<PdvProductRecord | null> {
    const now = new Date().toISOString();
    const archived = this.db.archiveProductWithOutbox(tenantId, productId, (prod) => ({
      eventId: crypto.randomUUID(),
      eventType: 'pdv.product.saved',
      schemaVersion: 1,
      occurredAt: now,
      tenantId,
      correlationId,
      producer: 'pdv-service',
      payload: {
        produtoId: prod.id,
        codigo: prod.codigo,
        nome: prod.nome,
        categoria: prod.categoria,
        precoCentavos: prod.precoCentavos,
        setorImpressao: prod.setorImpressao,
        disponivel: false,
        acao: 'arquivado'
      }
    }));
    if (archived) await this.flushOutbox();
    return archived;
  }

  async savePrinter(input: SavePdvPrinterInput): Promise<PdvPrinterRecord> {
    const nome = String(input.nome || '').trim();
    if (!nome) throw new Error('Informe o nome da impressora PDV.');
    const now = new Date().toISOString();

    const printer: PdvPrinterRecord = {
      id: input.id ? String(input.id) : `imp_${crypto.randomUUID()}`,
      tenantId: input.tenantId,
      unidadeId: Math.max(1, Math.trunc(Number(input.unidadeId || 1))),
      nome,
      setor: input.setor,
      tipoConexao: input.tipoConexao || 'rede_tcp_9100',
      enderecoIp: input.enderecoIp ? String(input.enderecoIp).trim() : undefined,
      porta: input.porta ? Math.trunc(Number(input.porta)) : 9100,
      ativa: input.ativa !== false,
      arquivadoLegal: false,
      atualizadoEm: now
    };

    const event: DomainEvent<'pdv.printer.updated'> = {
      eventId: crypto.randomUUID(),
      eventType: 'pdv.printer.updated',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'pdv-service',
      payload: {
        impressoraId: printer.id,
        nome: printer.nome,
        setor: printer.setor,
        tipoConexao: printer.tipoConexao,
        ativa: printer.ativa
      }
    };

    this.db.commitPrinterWithOutbox(printer, event);
    await this.flushOutbox();
    return printer;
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
      arquivadoLegal: false,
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

    this.db.commitPaidOrderWithOutbox(paidOrder, event);
    await this.flushOutbox();

    return { order: paidOrder, event };
  }

  async cancelOrder(
    input: CancelOrderInput
  ): Promise<{ order: PdvOrderRecord; event: DomainEvent<'pdv.order.canceled'> }> {
    const order = this.db.getOrderById(input.orderId, input.tenantId);
    if (!order) {
      throw new Error(`Comanda ${input.orderId} nao encontrada para o tenant ${input.tenantId}.`);
    }
    if (order.status === 'cancelada') {
      throw new Error(`Comanda ${input.orderId} ja esta cancelada.`);
    }

    const canceladaEm = new Date().toISOString();
    const canceledOrder: PdvOrderRecord = {
      ...order,
      status: 'cancelada',
      motivoCancelamento: String(input.motivo || 'Cancelamento operacional').trim(),
      canceladaEm
    };

    const event: DomainEvent<'pdv.order.canceled'> = {
      eventId: crypto.randomUUID(),
      eventType: 'pdv.order.canceled',
      schemaVersion: 1,
      occurredAt: canceladaEm,
      tenantId: canceledOrder.tenantId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'pdv-service',
      payload: {
        comandaId: canceledOrder.id,
        motivo: canceledOrder.motivoCancelamento || 'Cancelamento operacional',
        operadorId: input.operadorId,
        itensEstornados: canceledOrder.itens
      }
    };

    this.db.commitPaidOrderWithOutbox(canceledOrder, event);
    await this.flushOutbox();
    return { order: canceledOrder, event };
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

  getSnapshot(tenantId: number) {
    return {
      ok: true,
      service: 'pdv-service',
      degraded: false,
      pdvProdutos: this.db.listProducts(tenantId),
      pdvComandas: this.db.listOrders(tenantId),
      pdvImpressoras: this.db.listPrinters(tenantId),
      reservasAtivasSalao: this.db.listActiveReservationsProjection(tenantId),
      alertasEstoque: this.db.listStockAlerts(tenantId)
    };
  }

  listOrders(tenantId: number) {
    return this.db.listOrders(tenantId);
  }

  listProducts(tenantId: number) {
    return this.db.listProducts(tenantId);
  }

  listPrinters(tenantId: number) {
    return this.db.listPrinters(tenantId);
  }

  listActiveReservationsProjection(tenantId: number) {
    return this.db.listActiveReservationsProjection(tenantId);
  }

  listStockAlerts(tenantId: number) {
    return this.db.listStockAlerts(tenantId);
  }
}
