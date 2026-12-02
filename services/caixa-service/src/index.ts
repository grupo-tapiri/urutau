import path from 'node:path';
import express from 'express';
import { CaixaDatabase } from './db/caixaDatabase.ts';
import { CaixaDurableBrokerClient } from './infra/brokerClient.ts';
import { CaixaService } from './caixaService.ts';
import { applyHttpSecurityHardening } from '../../../packages/shared-events/src/httpHardening.ts';

const PORT = Number(process.env.CAIXA_PORT || 4003);
const DB_PATH = process.env.CAIXA_DB_PATH || path.resolve(process.cwd(), 'data/caixa-service.db.json');
const BROKER_DIR = process.env.EVENT_BROKER_DIR || path.resolve(process.cwd(), 'data/event-broker');

export function createCaixaApp(service: CaixaService) {
  const app = express();
  applyHttpSecurityHardening(app);
  app.use(express.json({ limit: '2mb' }));

  // Regra Inegociavel (Art. 1o): Bloqueio absoluto de DELETE fisico
  app.use((req, res, next) => {
    if (req.method.toUpperCase() === 'DELETE') {
      return res.status(405).json({
        ok: false,
        codigo: 'DELETE_FISICO_PROIBIDO',
        erro: 'Exclusao fisica bloqueada (Art. 1o). Utilize arquivamento legal.'
      });
    }
    return next();
  });

  app.get('/health', (_req, res) => {
    res.json({ service: 'caixa-service', status: 'ok', timestamp: new Date().toISOString() });
  });

  app.get('/caixa/status', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.empresa_id || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    const unidadeId = req.query.unidade_id ? Number(req.query.unidade_id) : undefined;
    return res.json(service.getSnapshot(tenantId, unidadeId));
  });

  app.get('/caixa/lancamentos', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    const unidadeId = req.query.unidade_id ? Number(req.query.unidade_id) : undefined;
    return res.json({ ok: true, lancamentos: service.listEntries(tenantId, unidadeId) });
  });

  app.post('/caixa/lancamentos', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || req.body?.empresa_id || 0);
      const unidadeId = Number(req.body?.unidadeId || req.body?.unidade_id || 1);
      const usuarioId = Number(req.headers['x-user-id'] || req.body?.usuarioId || req.body?.usuario_id || 1);
      const responsavel = String(req.headers['x-user-name'] || req.body?.responsavel || 'Operador Caixa').trim();
      const correlationId = req.headers['x-correlation-id']
        ? String(req.headers['x-correlation-id'])
        : undefined;

      if (tenantId <= 0) {
        return res.status(400).json({ erro: 'tenantId obrigatorio.' });
      }

      const result = await service.recordEntry({
        id: req.body?.id ? String(req.body.id) : undefined,
        opUuid: req.body?.opUuid || req.body?.op_uuid || (req.headers['idempotency-key'] ? String(req.headers['idempotency-key']) : undefined),
        tenantId,
        unidadeId,
        dataReferencia: req.body?.dataReferencia || req.body?.data,
        tipo: req.body?.tipo === 'Saída' || req.body?.tipo === 'Saida' ? 'Saída' : 'Entrada',
        categoria: req.body?.categoria,
        descricao: String(req.body?.descricao || ''),
        expressao: req.body?.expressao,
        valorCentavos: typeof req.body?.valorCentavos === 'number' ? req.body.valorCentavos : undefined,
        valorReais: typeof req.body?.valor === 'number' || typeof req.body?.valor === 'string' ? Number(req.body.valor) : undefined,
        formaPagamento: req.body?.formaPagamento || req.body?.forma_pagamento,
        usuarioId,
        responsavel,
        correlationId
      });

      return res.status(result.idempotentReplay ? 200 : 201).json({
        ok: true,
        id: result.entry.id,
        valor_centavos: result.entry.valorCentavos,
        idempotentReplay: result.idempotentReplay,
        lancamento: result.entry
      });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao registrar lancamento no caixa.' });
    }
  });

  app.get('/caixa/categorias-fechamento', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    return res.json({ ok: true, categorias: service.listCategories(tenantId) });
  });

  app.post('/caixa/categorias-fechamento', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || req.body?.empresa_id || 0);
      if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
      const correlationId = req.headers['x-correlation-id']
        ? String(req.headers['x-correlation-id'])
        : undefined;

      const rawList = Array.isArray(req.body?.categorias_lote)
        ? req.body.categorias_lote
        : req.body?.categoria
        ? [req.body.categoria]
        : [];

      const mapped = rawList.map((c: any) => ({
        id: c?.id ? String(c.id) : undefined,
        nome: String(c?.nome || ''),
        tipo: c?.tipo === 'Saída' ? ('Saída' as const) : ('Entrada' as const),
        modoPadrao: c?.modo_padrao || c?.modoPadrao,
        fonteSistema: c?.fonte_sistema || c?.fonteSistema,
        filtroOrigem: c?.filtro_origem ?? c?.filtroOrigem,
        lancarNoCaixaEmMassa: c?.lancar_no_caixa_em_massa ?? c?.lancarNoCaixaEmMassa,
        ordem: c?.ordem,
        unidadeId: c?.unidade_id || c?.unidadeId
      }));

      const categorias = await service.upsertClosingCategories(tenantId, mapped, correlationId);
      return res.json({ ok: true, categorias });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao salvar categorias de fechamento.' });
    }
  });

  app.post('/caixa/categorias-fechamento/arquivar', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || req.body?.empresa_id || 0);
      const id = String(req.body?.id || '').trim();
      if (tenantId <= 0 || !id) {
        return res.status(400).json({ erro: 'tenantId e id sao obrigatorios.' });
      }
      const correlationId = req.headers['x-correlation-id']
        ? String(req.headers['x-correlation-id'])
        : undefined;
      const result = await service.archiveClosingCategory(tenantId, id, correlationId);
      return res.json({ ok: true, arquivada: Boolean(result.archived), categorias: result.categories });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao arquivar categoria.' });
    }
  });

  app.get('/caixa/fechamentos-diarios', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    return res.json({ ok: true, fechamentos: service.listDailyClosings(tenantId) });
  });

  app.post('/caixa/fechamentos-diarios', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || req.body?.empresa_id || 0);
      if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });

      const body = req.body || {};
      const itens = Array.isArray(body.itens)
        ? body.itens.map((it: any) => ({
            categoriaId: it.categoria_id || it.categoriaId,
            nome: String(it.nome || 'Categoria'),
            tipo: it.tipo === 'Saída' ? ('Saída' as const) : ('Entrada' as const),
            modoPreenchimento: it.modo_preenchimento || it.modoPreenchimento,
            fonteSistema: it.fonte_sistema || it.fonteSistema,
            filtroOrigem: it.filtro_origem || it.filtroOrigem,
            valorSistemaCentavos: typeof it.valorSistemaCentavos === 'number' ? it.valorSistemaCentavos : undefined,
            valorSistemaReais: typeof it.valor_sistema !== 'undefined' ? Number(it.valor_sistema) : undefined,
            qtdItensSistema: it.qtd_itens_sistema || it.qtdItensSistema,
            expressaoManual: it.expressao_manual || it.expressaoManual,
            valorManualCentavos: typeof it.valorManualCentavos === 'number' ? it.valorManualCentavos : undefined,
            valorManualReais: typeof it.valor_manual !== 'undefined' ? Number(it.valor_manual) : undefined,
            observacao: it.observacao,
            lancarNoCaixa: it.lancar_no_caixa ?? it.lancarNoCaixa
          }))
        : [];

      const result = await service.saveDailyClosing({
        id: body.id ? String(body.id) : undefined,
        opUuid: body.opUuid || body.op_uuid,
        tenantId,
        unidadeId: Number(body.unidade_id || body.unidadeId || 1),
        dataReferencia: body.data || body.dataReferencia,
        turno: body.turno,
        operadorId: Number(req.headers['x-user-id'] || body.operador_id || body.operadorId || 1),
        operadorNome: String(req.headers['x-user-name'] || body.operador_nome || body.operadorNome || 'Operador Caixa'),
        itens,
        observacoesGerais: body.observacoes_gerais || body.observacoesGerais,
        registrarEmMassaNoCaixa: Boolean(body.registrar_em_massa_no_caixa ?? body.registrarEmMassaNoCaixa),
        modoLancamentoMassa: body.modo_lancamento_massa || body.modoLancamentoMassa,
        salvarFontesComoPadrao: body.salvar_fontes_como_padrao ?? body.salvarFontesComoPadrao,
        correlationId: req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      });

      return res.status(201).json({
        ok: true,
        fechamento: result.fechamento,
        qtd_lancamentos_gerados: result.qtdLancamentosGerados
      });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao salvar fechamento diario.' });
    }
  });

  app.get('/caixa/rateios', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    return res.json({ ok: true, rateios: service.listRateios(tenantId) });
  });

  app.post('/caixa/rateios', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || req.body?.empresa_id || 0);
      if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
      const body = req.body || {};

      const rateio = await service.saveRateioClosing({
        opUuid: body.opUuid || body.op_uuid,
        tenantId,
        unidadeId: Number(body.unidade_id || body.unidadeId || 1),
        dataReferencia: body.data || body.dataReferencia,
        faturamentoBrutoCentavos:
          typeof body.faturamentoBrutoCentavos === 'number' ? body.faturamentoBrutoCentavos : undefined,
        faturamentoBrutoReais:
          typeof body.faturamento_bruto !== 'undefined' ? Number(body.faturamento_bruto) : undefined,
        percentualPool: body.percentual_pool !== undefined && body.percentual_pool !== '' ? Number(body.percentual_pool) : 10,
        valorPoolCentavos: typeof body.valorPoolCentavos === 'number' ? body.valorPoolCentavos : undefined,
        valorPoolReais: typeof body.valor_pool !== 'undefined' ? Number(body.valor_pool) : undefined,
        detalhes: Array.isArray(body.detalhes) ? body.detalhes : [],
        correlationId: req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      });

      return res.status(201).json({ ok: true, id: rateio.id, rateio });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao salvar fechamento de rateio.' });
    }
  });

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isMain) {
  const db = new CaixaDatabase(DB_PATH);
  const broker = new CaixaDurableBrokerClient(BROKER_DIR);
  const service = new CaixaService(db, broker);
  const app = createCaixaApp(service);

  await service.start();
  const server = app.listen(PORT, () => {
    console.log(`[caixa-service] Ativo de forma independente na porta ${PORT}`);
  });

  const shutdown = async () => {
    await service.stop();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}
