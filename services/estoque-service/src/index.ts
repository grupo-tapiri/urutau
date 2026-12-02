import path from 'node:path';
import express from 'express';
import { EstoqueDatabase } from './db/estoqueDatabase.ts';
import { EstoqueDurableBrokerClient } from './infra/brokerClient.ts';
import { EstoqueService } from './estoqueService.ts';
import { applyHttpSecurityHardening } from '../../../packages/shared-events/src/httpHardening.ts';

const PORT = Number(process.env.ESTOQUE_PORT || 4002);
const DB_PATH = process.env.ESTOQUE_DB_PATH || path.resolve(process.cwd(), 'data/estoque-service.db.json');
const BROKER_DIR = process.env.EVENT_BROKER_DIR || path.resolve(process.cwd(), 'data/event-broker');

export function createEstoqueApp(service: EstoqueService) {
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
    res.json({ service: 'estoque-service', status: 'ok', timestamp: new Date().toISOString() });
  });

  app.post('/stock/replenish', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      const produtoId = Number(req.body?.produtoId || 0);
      const nome = String(req.body?.nome || '').trim();
      const quantidadeAdicionada = Number(req.body?.quantidadeAdicionada || 0);
      const custoUnitarioCentavos = Number(req.body?.custoUnitarioCentavos || 0);
      const fornecedor = String(req.body?.fornecedor || 'Fornecedor Padrao').trim();

      if (tenantId <= 0 || produtoId <= 0 || !nome || quantidadeAdicionada <= 0) {
        return res.status(400).json({ erro: 'Parametros de reposicao invalidos.' });
      }

      const item = await service.replenishStock({
        tenantId,
        produtoId,
        nome,
        quantidadeAdicionada,
        custoUnitarioCentavos,
        fornecedor
      });
      return res.status(201).json({ ok: true, item });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao repor estoque.' });
    }
  });

  app.get('/stock', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    return res.json({ ok: true, items: service.listItems(tenantId) });
  });

  app.get('/stock/movements', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    return res.json({ ok: true, movements: service.listMovements(tenantId) });
  });

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isMain) {
  const db = new EstoqueDatabase(DB_PATH);
  const broker = new EstoqueDurableBrokerClient(BROKER_DIR);
  const service = new EstoqueService(db, broker);
  const app = createEstoqueApp(service);

  await service.start();
  const server = app.listen(PORT, () => {
    console.log(`[estoque-service] Ativo de forma independente na porta ${PORT}`);
  });

  const shutdown = async () => {
    await service.stop();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}
