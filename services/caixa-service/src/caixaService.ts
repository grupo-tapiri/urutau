import crypto from 'node:crypto';
import type {
  DomainEvent,
  DurableBrokerPort
} from '../../../packages/shared-events/src/index.ts';
import {
  CaixaDatabase,
  type CaixaClosingCategoryRecord,
  type CaixaDailyClosingItemRecord,
  type CaixaDailyClosingRecord,
  type CaixaEntryRecord,
  type CaixaRateioRecord
} from './db/caixaDatabase.ts';

function getTodayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function reaisToCentavos(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function centavosToReais(centavos: number): number {
  return Number((Math.round(centavos) / 100).toFixed(2));
}

export interface RecordCaixaEntryInput {
  id?: string;
  opUuid?: string;
  tenantId: number;
  unidadeId: number;
  dataReferencia?: string;
  tipo: 'Entrada' | 'Saída' | 'Saida';
  categoria?: string;
  descricao: string;
  expressao?: string;
  valorCentavos?: number;
  valorReais?: number;
  formaPagamento?: string;
  usuarioId: number;
  responsavel?: string;
  correlationId?: string;
}

export interface UpsertCategoryInput {
  id?: string;
  nome: string;
  tipo?: 'Entrada' | 'Saída';
  modoPadrao?: 'sistema' | 'manual' | 'mesclado';
  fonteSistema?: string;
  filtroOrigem?: string;
  lancarNoCaixaEmMassa?: boolean;
  ordem?: number;
  unidadeId?: number;
}

export interface SaveDailyClosingInput {
  id?: string;
  opUuid?: string;
  tenantId: number;
  unidadeId: number;
  dataReferencia?: string;
  turno?: string;
  operadorId: number;
  operadorNome?: string;
  itens: Array<{
    categoriaId?: string;
    nome: string;
    tipo?: 'Entrada' | 'Saída';
    modoPreenchimento?: 'sistema' | 'manual' | 'mesclado';
    fonteSistema?: string;
    filtroOrigem?: string;
    valorSistemaCentavos?: number;
    valorSistemaReais?: number;
    qtdItensSistema?: number;
    expressaoManual?: string;
    valorManualCentavos?: number;
    valorManualReais?: number;
    observacao?: string;
    lancarNoCaixa?: boolean;
  }>;
  observacoesGerais?: string;
  registrarEmMassaNoCaixa?: boolean;
  modoLancamentoMassa?: 'apenas_manual_complementar' | 'valor_final_consolidado';
  salvarFontesComoPadrao?: boolean;
  correlationId?: string;
}

export interface SaveRateioInput {
  opUuid?: string;
  tenantId: number;
  unidadeId: number;
  dataReferencia?: string;
  faturamentoBrutoCentavos?: number;
  faturamentoBrutoReais?: number;
  percentualPool?: number;
  valorPoolCentavos?: number;
  valorPoolReais?: number;
  detalhes?: unknown[];
  correlationId?: string;
}

/**
 * Servico autonomo de Caixa, Fechamento Diario & Rateio (caixa-service).
 *
 * - Banco proprio 100% isolado (CaixaDatabase) usando centavos inteiros (Art. 5o).
 * - Escuta `pdv.order.paid`, `pdv.order.canceled` e `workforce.freelancer.hired`
 *   de suas proprias filas duraveis com Inbox Idempotente (`eventId`).
 * - Emite eventos canonicos (`caixa.lancamento.registrado`, `caixa.fechamento_diario.concluido`,
 *   `caixa.categoria_fechamento.atualizada`, `caixa.rateio.fechado`) e contratos financeiros
 *   (`finance.cashflow.recorded`, `finance.daily_closing.completed`) via Transactional Outbox.
 */
export class CaixaService {
  private readonly db: CaixaDatabase;
  private readonly broker: DurableBrokerPort;
  private outboxTimer: ReturnType<typeof setInterval> | null = null;
  private unsubscribers: Array<() => Promise<void>> = [];

  constructor(db: CaixaDatabase, broker: DurableBrokerPort) {
    this.db = db;
    this.broker = broker;
  }

  async start(outboxIntervalMs = 250): Promise<void> {
    const unsubPaid = await this.broker.subscribe(
      'pdv.order.paid',
      'caixa-service.pdv-order-paid',
      async (event) => {
        await this.handlePdvOrderPaid(event);
      }
    );

    const unsubCanceled = await this.broker.subscribe(
      'pdv.order.canceled',
      'caixa-service.pdv-order-canceled',
      async (event) => {
        await this.handlePdvOrderCanceled(event);
      }
    );

    const unsubFreelancer = await this.broker.subscribe(
      'workforce.freelancer.hired',
      'caixa-service.workforce-freelancer-hired',
      async (event) => {
        await this.handleFreelancerHired(event);
      }
    );

    this.unsubscribers.push(unsubPaid, unsubCanceled, unsubFreelancer);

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

  async recordEntry(input: RecordCaixaEntryInput): Promise<{ entry: CaixaEntryRecord; idempotentReplay: boolean }> {
    const descricao = String(input.descricao || '').trim();
    if (!descricao) {
      throw new Error('Informe a descricao do lancamento de caixa.');
    }

    const valorCentavos =
      typeof input.valorCentavos === 'number' && Number.isFinite(input.valorCentavos)
        ? Math.round(input.valorCentavos)
        : reaisToCentavos(input.valorReais ?? 0);

    if (valorCentavos < 0) {
      throw new Error('Valor em centavos nao pode ser negativo.');
    }

    const opUuid = String(input.opUuid || `cx_${crypto.randomUUID()}`).trim();
    const existingByOp = this.db.findEntryByOpUuid(input.tenantId, opUuid);
    if (existingByOp) {
      return { entry: existingByOp, idempotentReplay: true };
    }

    const now = new Date().toISOString();
    const tipoValido: 'Entrada' | 'Saída' =
      input.tipo === 'Saída' || input.tipo === 'Saida' ? 'Saída' : 'Entrada';
    const categoria = String(input.categoria || 'Operacional').trim() || 'Operacional';
    const dataReferencia = String(input.dataReferencia || getTodayISO());
    const unidadeId = Math.max(1, Math.trunc(Number(input.unidadeId || 1)));
    const formaPagamento = String(input.formaPagamento || 'Direto Caixa').trim();
    const responsavel = String(input.responsavel || 'Operador Caixa').trim();
    const correlationId = input.correlationId || crypto.randomUUID();

    const entry: CaixaEntryRecord = {
      id: input.id ? String(input.id) : `cx_${crypto.randomUUID()}`,
      opUuid,
      tenantId: input.tenantId,
      unidadeId,
      dataReferencia,
      tipo: tipoValido,
      categoria,
      descricao,
      expressao: String(input.expressao || centavosToReais(valorCentavos)),
      valorCentavos,
      formaPagamento,
      usuarioId: Math.max(1, Math.trunc(Number(input.usuarioId || 1))),
      responsavel,
      arquivadoLegal: false,
      criadoEm: now
    };

    const autoCategory: CaixaClosingCategoryRecord = {
      id: `cat_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      tenantId: input.tenantId,
      unidadeId,
      nome: categoria,
      tipo: tipoValido,
      modoPadrao: 'mesclado',
      fonteSistema: 'CAIXA_CATEGORIA',
      filtroOrigem: categoria,
      lancarNoCaixaEmMassa: true,
      ordem: this.db.listCategories(input.tenantId).length + 1,
      arquivadoLegal: false,
      atualizadoEm: now
    };

    const caixaEvent: DomainEvent<'caixa.lancamento.registrado'> = {
      eventId: crypto.randomUUID(),
      eventType: 'caixa.lancamento.registrado',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId,
      producer: 'caixa-service',
      payload: {
        lancamentoId: entry.id,
        opUuid: entry.opUuid,
        unidadeId: entry.unidadeId,
        dataReferencia: entry.dataReferencia,
        tipo: entry.tipo,
        categoria: entry.categoria,
        descricao: entry.descricao,
        valorCentavos: entry.valorCentavos,
        formaPagamento: entry.formaPagamento,
        usuarioId: entry.usuarioId,
        responsavel: entry.responsavel
      }
    };

    const financeEvent: DomainEvent<'finance.cashflow.recorded'> = {
      eventId: crypto.randomUUID(),
      eventType: 'finance.cashflow.recorded',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId,
      producer: 'caixa-service',
      payload: {
        lancamentoId: entry.id,
        origemEventoId: entry.opUuid,
        tipo: entry.tipo === 'Saída' ? 'saida' : 'entrada',
        categoria: entry.categoria,
        valorCentavos: entry.valorCentavos,
        formaPagamento: entry.formaPagamento
      }
    };

    const saved = this.db.commitEntryWithOutbox(entry, autoCategory, [caixaEvent, financeEvent]);
    await this.flushOutbox();
    return { entry: saved, idempotentReplay: false };
  }

  async upsertClosingCategories(
    tenantId: number,
    categoriesInput: UpsertCategoryInput[],
    correlationId: string = crypto.randomUUID()
  ): Promise<CaixaClosingCategoryRecord[]> {
    const now = new Date().toISOString();
    const existingList = this.db.listCategories(tenantId);
    let nextOrder = existingList.length + 1;

    const toSave: CaixaClosingCategoryRecord[] = [];
    const events: DomainEvent<'caixa.categoria_fechamento.atualizada'>[] = [];

    for (const raw of categoriesInput) {
      if (!raw || !String(raw.nome || '').trim()) continue;
      const nome = String(raw.nome).trim();
      const catId = String(raw.id || `cat_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`);
      const alreadyExists = existingList.some((c) => c.id === catId);
      const tipo: 'Entrada' | 'Saída' = raw.tipo === 'Saída' ? 'Saída' : 'Entrada';
      const modoPadrao: 'sistema' | 'manual' | 'mesclado' =
        raw.modoPadrao && ['sistema', 'manual', 'mesclado'].includes(raw.modoPadrao)
          ? raw.modoPadrao
          : 'mesclado';

      const record: CaixaClosingCategoryRecord = {
        id: catId,
        tenantId,
        unidadeId: Math.max(1, Math.trunc(Number(raw.unidadeId || 1))),
        nome,
        tipo,
        modoPadrao,
        fonteSistema: String(raw.fonteSistema || 'CAIXA_CATEGORIA'),
        filtroOrigem: String(raw.filtroOrigem ?? nome).trim(),
        lancarNoCaixaEmMassa: raw.lancarNoCaixaEmMassa !== false,
        ordem: Number(raw.ordem || nextOrder++),
        arquivadoLegal: false,
        atualizadoEm: now
      };

      toSave.push(record);
      events.push({
        eventId: crypto.randomUUID(),
        eventType: 'caixa.categoria_fechamento.atualizada',
        schemaVersion: 1,
        occurredAt: now,
        tenantId,
        correlationId,
        producer: 'caixa-service',
        payload: {
          categoriaId: record.id,
          unidadeId: record.unidadeId,
          nome: record.nome,
          tipo: record.tipo,
          acao: alreadyExists ? 'atualizada' : 'criada'
        }
      });
    }

    if (toSave.length > 0) {
      this.db.upsertCategoriesWithOutbox(toSave, events);
      await this.flushOutbox();
    }

    return this.db.listCategories(tenantId);
  }

  async archiveClosingCategory(
    tenantId: number,
    categoryId: string,
    correlationId: string = crypto.randomUUID()
  ): Promise<{ archived: CaixaClosingCategoryRecord | null; categories: CaixaClosingCategoryRecord[] }> {
    const now = new Date().toISOString();
    const archived = this.db.archiveCategoryWithOutbox(tenantId, categoryId, (cat) => {
      const ev: DomainEvent<'caixa.categoria_fechamento.atualizada'> = {
        eventId: crypto.randomUUID(),
        eventType: 'caixa.categoria_fechamento.atualizada',
        schemaVersion: 1,
        occurredAt: now,
        tenantId,
        correlationId,
        producer: 'caixa-service',
        payload: {
          categoriaId: cat.id,
          unidadeId: cat.unidadeId,
          nome: cat.nome,
          tipo: cat.tipo,
          acao: 'arquivada'
        }
      };
      return ev;
    });

    if (archived) {
      await this.flushOutbox();
    }

    return {
      archived,
      categories: this.db.listCategories(tenantId)
    };
  }

  async saveDailyClosing(input: SaveDailyClosingInput): Promise<{
    fechamento: CaixaDailyClosingRecord;
    qtdLancamentosGerados: number;
  }> {
    const now = new Date().toISOString();
    const dataReferencia = String(input.dataReferencia || getTodayISO());
    const unidadeId = Math.max(1, Math.trunc(Number(input.unidadeId || 1)));
    const turno = String(input.turno || 'Fechamento Geral do Dia').trim();
    const opUuid = String(input.opUuid || `fech_${crypto.randomUUID()}`).trim();
    const correlationId = input.correlationId || crypto.randomUUID();
    const modoMassa =
      input.modoLancamentoMassa === 'valor_final_consolidado'
        ? 'valor_final_consolidado'
        : 'apenas_manual_complementar';

    let totalEntradasCentavos = 0;
    let totalSaidasCentavos = 0;
    let totalSistemaCentavos = 0;
    let totalManualCentavos = 0;

    const itensNormalizados: CaixaDailyClosingItemRecord[] = (Array.isArray(input.itens) ? input.itens : []).map(
      (it) => {
        const tipo: 'Entrada' | 'Saída' = it.tipo === 'Saída' ? 'Saída' : 'Entrada';
        const modoPreenchimento: 'sistema' | 'manual' | 'mesclado' =
          it.modoPreenchimento && ['sistema', 'manual', 'mesclado'].includes(it.modoPreenchimento)
            ? it.modoPreenchimento
            : 'mesclado';

        const vSisCentavos =
          typeof it.valorSistemaCentavos === 'number'
            ? Math.round(it.valorSistemaCentavos)
            : reaisToCentavos(it.valorSistemaReais ?? 0);
        const vManCentavos =
          typeof it.valorManualCentavos === 'number'
            ? Math.round(it.valorManualCentavos)
            : reaisToCentavos(it.valorManualReais ?? 0);
        const vFinalCentavos =
          modoPreenchimento === 'sistema'
            ? vSisCentavos
            : modoPreenchimento === 'manual'
            ? vManCentavos
            : vSisCentavos + vManCentavos;

        if (tipo === 'Entrada') totalEntradasCentavos += vFinalCentavos;
        else totalSaidasCentavos += vFinalCentavos;

        if (modoPreenchimento === 'sistema') {
          totalSistemaCentavos += vSisCentavos;
        } else if (modoPreenchimento === 'manual') {
          totalManualCentavos += vManCentavos;
        } else {
          totalSistemaCentavos += vSisCentavos;
          totalManualCentavos += vManCentavos;
        }

        return {
          categoriaId: String(it.categoriaId || `cat_${Date.now()}`),
          nome: String(it.nome || 'Categoria').trim(),
          tipo,
          modoPreenchimento,
          fonteSistema: String(it.fonteSistema || 'CAIXA_CATEGORIA'),
          filtroOrigem: String(it.filtroOrigem || '').trim(),
          valorSistemaCentavos: vSisCentavos,
          qtdItensSistema: Math.max(0, Math.trunc(Number(it.qtdItensSistema || 0))),
          expressaoManual: String(it.expressaoManual || ''),
          valorManualCentavos: vManCentavos,
          valorFinalCentavos: vFinalCentavos,
          observacao: String(it.observacao || '').trim(),
          lancarNoCaixa: it.lancarNoCaixa !== false
        };
      }
    );

    const saldoLiquidoCentavos = totalEntradasCentavos - totalSaidasCentavos;

    const updatedCategories: CaixaClosingCategoryRecord[] = [];
    if (input.salvarFontesComoPadrao !== false) {
      const existingCats = this.db.listCategories(input.tenantId);
      for (const it of itensNormalizados) {
        const found = existingCats.find((c) => c.id === it.categoriaId);
        if (found) {
          updatedCategories.push({
            ...found,
            nome: it.nome,
            tipo: it.tipo,
            modoPadrao: it.modoPreenchimento,
            fonteSistema: it.fonteSistema,
            filtroOrigem: it.filtroOrigem,
            lancarNoCaixaEmMassa: it.lancarNoCaixa,
            atualizadoEm: now
          });
        }
      }
    }

    const massEntries: CaixaEntryRecord[] = [];
    if (input.registrarEmMassaNoCaixa) {
      const fontesJaNoCaixa = new Set([
        'CAIXA_CATEGORIA',
        'DELIVERY_ENTRADAS',
        'CAIXA_SALAO_ENTRADAS',
        'CAIXA_TODAS_ENTRADAS',
        'CAIXA_TODAS_SAIDAS'
      ]);

      for (const it of itensNormalizados) {
        if (!it.lancarNoCaixa) continue;
        const fonteJaNoCaixa = fontesJaNoCaixa.has(it.fonteSistema);

        let valorParaCaixaCentavos = 0;
        if (modoMassa === 'valor_final_consolidado') {
          valorParaCaixaCentavos = it.valorFinalCentavos;
        } else if (it.modoPreenchimento === 'manual') {
          valorParaCaixaCentavos = it.valorManualCentavos;
        } else if (it.modoPreenchimento === 'mesclado') {
          valorParaCaixaCentavos = fonteJaNoCaixa ? it.valorManualCentavos : it.valorFinalCentavos;
        } else {
          valorParaCaixaCentavos = fonteJaNoCaixa ? 0 : it.valorSistemaCentavos;
        }

        if (valorParaCaixaCentavos <= 0) continue;

        const chaveMassa = `FECHAMENTO_${dataReferencia}_U${unidadeId}_${it.categoriaId}`;
        const descConsolidada = `[Fechamento Diario] ${it.nome}${
          it.observacao ? ` — ${it.observacao}` : ''
        } (${
          it.modoPreenchimento === 'mesclado'
            ? `Mesclado Sis: R$ ${centavosToReais(it.valorSistemaCentavos).toFixed(2)} + Man: R$ ${centavosToReais(it.valorManualCentavos).toFixed(2)}`
            : it.modoPreenchimento === 'sistema'
            ? 'Puxado do Sistema'
            : 'Digitado Manualmente'
        })`;

        massEntries.push({
          id: `cxm_${crypto.randomUUID()}`,
          opUuid: `${opUuid}:${chaveMassa}`,
          tenantId: input.tenantId,
          unidadeId,
          dataReferencia,
          tipo: it.tipo,
          categoria: it.filtroOrigem || it.nome,
          descricao: descConsolidada,
          expressao: it.expressaoManual || String(centavosToReais(valorParaCaixaCentavos)),
          valorCentavos: valorParaCaixaCentavos,
          formaPagamento: 'Fechamento Diario',
          usuarioId: Math.max(1, Math.trunc(Number(input.operadorId || 1))),
          responsavel: String(input.operadorNome || 'Operador Caixa').trim(),
          chaveFechamentoMassa: chaveMassa,
          origemFechamentoDiario: true,
          arquivadoLegal: false,
          criadoEm: now
        });
      }
    }

    const closingRecord: CaixaDailyClosingRecord = {
      id: input.id ? String(input.id) : `fch_${crypto.randomUUID()}`,
      opUuid,
      tenantId: input.tenantId,
      unidadeId,
      dataReferencia,
      turno,
      operadorId: Math.max(1, Math.trunc(Number(input.operadorId || 1))),
      operadorNome: String(input.operadorNome || 'Operador Caixa').trim(),
      itens: itensNormalizados,
      totalEntradasCentavos,
      totalSaidasCentavos,
      saldoLiquidoCentavos,
      totalSistemaCentavos,
      totalManualCentavos,
      observacoesGerais: String(input.observacoesGerais || '').trim(),
      lancadoEmMassaNoCaixa: Boolean(input.registrarEmMassaNoCaixa),
      modoLancamentoMassa: modoMassa,
      qtdLancamentosGeradosCaixa: massEntries.length,
      arquivadoLegal: false,
      criadoEm: now,
      atualizadoEm: now
    };

    const caixaClosingEvent: DomainEvent<'caixa.fechamento_diario.concluido'> = {
      eventId: crypto.randomUUID(),
      eventType: 'caixa.fechamento_diario.concluido',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId,
      producer: 'caixa-service',
      payload: {
        fechamentoId: closingRecord.id,
        opUuid: closingRecord.opUuid,
        unidadeId: closingRecord.unidadeId,
        dataReferencia: closingRecord.dataReferencia,
        turno: closingRecord.turno,
        operadorId: closingRecord.operadorId,
        operadorNome: closingRecord.operadorNome,
        totalEntradasCentavos,
        totalSaidasCentavos,
        saldoLiquidoCentavos,
        totalSistemaCentavos,
        totalManualCentavos,
        qtdLancamentosGerados: massEntries.length
      }
    };

    const financeClosingEvent: DomainEvent<'finance.daily_closing.completed'> = {
      eventId: crypto.randomUUID(),
      eventType: 'finance.daily_closing.completed',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId,
      producer: 'caixa-service',
      payload: {
        fechamentoId: closingRecord.id,
        unidadeId: closingRecord.unidadeId,
        dataReferencia: closingRecord.dataReferencia,
        receitaBrutaCentavos: totalEntradasCentavos,
        despesasCentavos: totalSaidasCentavos,
        saldoLiquidoCentavos
      }
    };

    const saved = this.db.commitDailyClosingWithOutbox(
      closingRecord,
      updatedCategories,
      massEntries,
      [caixaClosingEvent, financeClosingEvent]
    );
    await this.flushOutbox();

    return {
      fechamento: saved,
      qtdLancamentosGerados: massEntries.length
    };
  }

  async saveRateioClosing(input: SaveRateioInput): Promise<CaixaRateioRecord> {
    const now = new Date().toISOString();
    const rawPerc = input.percentualPool !== undefined ? Number(input.percentualPool) : 10;
    const percentualPool = Math.min(100, Math.max(0, Number.isFinite(rawPerc) ? rawPerc : 10));
    const faturamentoBrutoCentavos =
      typeof input.faturamentoBrutoCentavos === 'number'
        ? Math.round(input.faturamentoBrutoCentavos)
        : reaisToCentavos(input.faturamentoBrutoReais ?? 0);
    const valorPoolCentavos =
      typeof input.valorPoolCentavos === 'number'
        ? Math.round(input.valorPoolCentavos)
        : reaisToCentavos(input.valorPoolReais ?? 0);

    const record: CaixaRateioRecord = {
      id: `rat_${crypto.randomUUID()}`,
      opUuid: String(input.opUuid || `rat_${crypto.randomUUID()}`).trim(),
      tenantId: input.tenantId,
      unidadeId: Math.max(1, Math.trunc(Number(input.unidadeId || 1))),
      dataReferencia: String(input.dataReferencia || getTodayISO()),
      faturamentoBrutoCentavos,
      percentualPool,
      valorPoolCentavos,
      detalhes: Array.isArray(input.detalhes) ? input.detalhes : [],
      arquivadoLegal: false,
      criadoEm: now
    };

    const rateioEvent: DomainEvent<'caixa.rateio.fechado'> = {
      eventId: crypto.randomUUID(),
      eventType: 'caixa.rateio.fechado',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'caixa-service',
      payload: {
        rateioId: record.id,
        opUuid: record.opUuid,
        unidadeId: record.unidadeId,
        dataReferencia: record.dataReferencia,
        faturamentoBrutoCentavos: record.faturamentoBrutoCentavos,
        percentualPool: record.percentualPool,
        valorPoolCentavos: record.valorPoolCentavos
      }
    };

    const saved = this.db.commitRateioWithOutbox(record, [rateioEvent]);
    await this.flushOutbox();
    return saved;
  }

  /**
   * Consumidor Event-Driven: ao receber `pdv.order.paid`, credita automaticamente o Caixa
   * em centavos inteiros com Inbox Idempotente (`eventId`).
   */
  async handlePdvOrderPaid(event: DomainEvent<'pdv.order.paid'>): Promise<void> {
    if (this.db.hasProcessedEvent(event.eventId)) {
      return;
    }

    const now = new Date().toISOString();
    const dataReferencia = String(event.payload.pagoEm || now).slice(0, 10);
    const entries: CaixaEntryRecord[] = [];
    const outboxEvents: DomainEvent[] = [];

    const mainEntry: CaixaEntryRecord = {
      id: `cx_pdv_${crypto.randomUUID()}`,
      opUuid: `EVT-PDV-PAID-${event.eventId}`,
      tenantId: event.tenantId,
      unidadeId: event.payload.unidadeId,
      dataReferencia,
      tipo: 'Entrada',
      categoria: 'Vendas PDV',
      descricao: `Venda PDV — ${event.payload.numeroMesaOuComanda} (${event.payload.comandaId})`,
      expressao: String(centavosToReais(event.payload.totalCentavos)),
      valorCentavos: Math.max(0, Math.round(event.payload.totalCentavos)),
      formaPagamento: event.payload.formaPagamento,
      usuarioId: event.payload.operadorId,
      responsavel: `PDV Operador #${event.payload.operadorId}`,
      origemEventoId: event.eventId,
      origemComandaId: event.payload.comandaId,
      arquivadoLegal: false,
      criadoEm: now
    };
    entries.push(mainEntry);

    outboxEvents.push({
      eventId: crypto.randomUUID(),
      eventType: 'caixa.lancamento.registrado',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: event.tenantId,
      correlationId: event.correlationId,
      producer: 'caixa-service',
      payload: {
        lancamentoId: mainEntry.id,
        opUuid: mainEntry.opUuid,
        unidadeId: mainEntry.unidadeId,
        dataReferencia: mainEntry.dataReferencia,
        tipo: mainEntry.tipo,
        categoria: mainEntry.categoria,
        descricao: mainEntry.descricao,
        valorCentavos: mainEntry.valorCentavos,
        formaPagamento: mainEntry.formaPagamento,
        usuarioId: mainEntry.usuarioId,
        responsavel: mainEntry.responsavel,
        origemEventoId: event.eventId,
        origemComandaId: event.payload.comandaId
      }
    });

    outboxEvents.push({
      eventId: crypto.randomUUID(),
      eventType: 'finance.cashflow.recorded',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: event.tenantId,
      correlationId: event.correlationId,
      producer: 'caixa-service',
      payload: {
        lancamentoId: mainEntry.id,
        origemEventoId: event.eventId,
        tipo: 'entrada',
        categoria: mainEntry.categoria,
        valorCentavos: mainEntry.valorCentavos,
        formaPagamento: mainEntry.formaPagamento
      }
    });

    if (event.payload.gorjetaCentavos > 0) {
      const tipEntry: CaixaEntryRecord = {
        id: `cx_tip_${crypto.randomUUID()}`,
        opUuid: `EVT-PDV-TIP-${event.eventId}`,
        tenantId: event.tenantId,
        unidadeId: event.payload.unidadeId,
        dataReferencia,
        tipo: 'Entrada',
        categoria: 'Gorjeta / Taxa de Servico',
        descricao: `Taxa de Servico PDV — ${event.payload.numeroMesaOuComanda}`,
        expressao: String(centavosToReais(event.payload.gorjetaCentavos)),
        valorCentavos: Math.round(event.payload.gorjetaCentavos),
        formaPagamento: event.payload.formaPagamento,
        usuarioId: event.payload.operadorId,
        responsavel: `PDV Operador #${event.payload.operadorId}`,
        origemEventoId: event.eventId,
        origemComandaId: event.payload.comandaId,
        arquivadoLegal: false,
        criadoEm: now
      };
      entries.push(tipEntry);
    }

    const committed = this.db.commitInboundEventEntries(event.eventId, entries, outboxEvents);
    if (committed) {
      await this.flushOutbox();
    }
  }

  /**
   * Consumidor Event-Driven: ao receber `pdv.order.canceled`, registra estorno como Saida no Caixa.
   */
  async handlePdvOrderCanceled(event: DomainEvent<'pdv.order.canceled'>): Promise<void> {
    if (this.db.hasProcessedEvent(event.eventId)) {
      return;
    }

    const now = new Date().toISOString();
    const totalEstornadoCentavos = (event.payload.itensEstornados || []).reduce(
      (acc, item) => acc + Math.round(item.quantidade * item.precoUnitarioCentavos),
      0
    );

    const reversalEntry: CaixaEntryRecord = {
      id: `cx_est_${crypto.randomUUID()}`,
      opUuid: `EVT-PDV-CANCEL-${event.eventId}`,
      tenantId: event.tenantId,
      unidadeId: 1,
      dataReferencia: now.slice(0, 10),
      tipo: 'Saída',
      categoria: 'Estorno PDV',
      descricao: `Estorno Comanda ${event.payload.comandaId}: ${event.payload.motivo}`,
      expressao: String(centavosToReais(totalEstornadoCentavos)),
      valorCentavos: Math.max(0, totalEstornadoCentavos),
      formaPagamento: 'Estorno',
      usuarioId: event.payload.operadorId,
      responsavel: `PDV Operador #${event.payload.operadorId}`,
      origemEventoId: event.eventId,
      origemComandaId: event.payload.comandaId,
      arquivadoLegal: false,
      criadoEm: now
    };

    const caixaEvent: DomainEvent<'caixa.lancamento.registrado'> = {
      eventId: crypto.randomUUID(),
      eventType: 'caixa.lancamento.registrado',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: event.tenantId,
      correlationId: event.correlationId,
      producer: 'caixa-service',
      payload: {
        lancamentoId: reversalEntry.id,
        opUuid: reversalEntry.opUuid,
        unidadeId: reversalEntry.unidadeId,
        dataReferencia: reversalEntry.dataReferencia,
        tipo: reversalEntry.tipo,
        categoria: reversalEntry.categoria,
        descricao: reversalEntry.descricao,
        valorCentavos: reversalEntry.valorCentavos,
        formaPagamento: reversalEntry.formaPagamento,
        usuarioId: reversalEntry.usuarioId,
        responsavel: reversalEntry.responsavel,
        origemEventoId: event.eventId,
        origemComandaId: event.payload.comandaId
      }
    };

    const committed = this.db.commitInboundEventEntries(event.eventId, [reversalEntry], [caixaEvent]);
    if (committed) {
      await this.flushOutbox();
    }
  }

  /**
   * Consumidor Event-Driven: ao contratar freelancer (`workforce.freelancer.hired`),
   * provisiona automaticamente a diaria como Saida de Freelancer no Caixa.
   */
  async handleFreelancerHired(event: DomainEvent<'workforce.freelancer.hired'>): Promise<void> {
    if (this.db.hasProcessedEvent(event.eventId)) {
      return;
    }

    const now = new Date().toISOString();
    const valorCentavos = Math.max(0, Math.round(event.payload.valorDiariaCentavos));
    const entry: CaixaEntryRecord = {
      id: `cx_freela_${crypto.randomUUID()}`,
      opUuid: `EVT-FREELA-${event.eventId}`,
      tenantId: event.tenantId,
      unidadeId: event.payload.unidadeId,
      dataReferencia: event.payload.dataDiaria,
      tipo: 'Saída',
      categoria: 'Diaria Freelancer',
      descricao: `Diaria Freelancer #${event.payload.freelancerId} (Contrato ${event.payload.contratoId})`,
      expressao: String(centavosToReais(valorCentavos)),
      valorCentavos,
      formaPagamento: 'Diaria Programada',
      usuarioId: event.payload.freelancerId,
      responsavel: 'Integracao Escala/RH',
      origemEventoId: event.eventId,
      arquivadoLegal: false,
      criadoEm: now
    };

    const caixaEvent: DomainEvent<'caixa.lancamento.registrado'> = {
      eventId: crypto.randomUUID(),
      eventType: 'caixa.lancamento.registrado',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: event.tenantId,
      correlationId: event.correlationId,
      producer: 'caixa-service',
      payload: {
        lancamentoId: entry.id,
        opUuid: entry.opUuid,
        unidadeId: entry.unidadeId,
        dataReferencia: entry.dataReferencia,
        tipo: entry.tipo,
        categoria: entry.categoria,
        descricao: entry.descricao,
        valorCentavos: entry.valorCentavos,
        formaPagamento: entry.formaPagamento,
        usuarioId: entry.usuarioId,
        responsavel: entry.responsavel,
        origemEventoId: event.eventId
      }
    };

    const committed = this.db.commitInboundEventEntries(event.eventId, [entry], [caixaEvent]);
    if (committed) {
      await this.flushOutbox();
    }
  }

  getSnapshot(tenantId: number, unidadeId?: number) {
    const lancamentos = this.db.listEntries(tenantId, unidadeId);
    const fechamentosDiarios = this.db.listDailyClosings(tenantId, unidadeId);
    const rateiosHistorico = this.db.listRateios(tenantId, unidadeId);
    const categoriasFechamento = this.db.listCategories(tenantId, unidadeId);

    const totalEntradasCentavos = lancamentos
      .filter((l) => l.tipo === 'Entrada')
      .reduce((acc, l) => acc + l.valorCentavos, 0);
    const totalSaidasCentavos = lancamentos
      .filter((l) => l.tipo === 'Saída')
      .reduce((acc, l) => acc + l.valorCentavos, 0);

    return {
      ok: true,
      service: 'caixa-service',
      motor: 'caixa',
      degraded: false,
      resumoFinanceiro: {
        totalEntradasCentavos,
        totalSaidasCentavos,
        saldoLiquidoCentavos: totalEntradasCentavos - totalSaidasCentavos
      },
      caixa: lancamentos,
      categoriasFechamento,
      fechamentosDiarios,
      rateiosHistorico
    };
  }

  listEntries(tenantId: number, unidadeId?: number) {
    return this.db.listEntries(tenantId, unidadeId);
  }

  listCategories(tenantId: number, unidadeId?: number) {
    return this.db.listCategories(tenantId, unidadeId);
  }

  listDailyClosings(tenantId: number, unidadeId?: number) {
    return this.db.listDailyClosings(tenantId, unidadeId);
  }

  listRateios(tenantId: number, unidadeId?: number) {
    return this.db.listRateios(tenantId, unidadeId);
  }
}
