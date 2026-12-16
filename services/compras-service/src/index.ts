import path from 'node:path';
import express from 'express';
import { ComprasDatabase } from './db/comprasDatabase.ts';
import { ComprasDurableBrokerClient } from './infra/brokerClient.ts';
import { ComprasService } from './comprasService.ts';
import { applyHttpSecurityHardening } from './infra/httpHardening.ts';

const PORT = Number(process.env.COMPRAS_PORT || 4012);
const DB_PATH = process.env.COMPRAS_DB_PATH || path.resolve(process.cwd(), 'data/compras-service.db.json');
const BROKER_DIR = process.env.EVENT_BROKER_DIR || path.resolve(process.cwd(), 'data/event-broker');

export function createComprasApp(service: ComprasService) {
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
    res.json({ service: 'compras-service', status: 'ok', timestamp: new Date().toISOString() });
  });

  app.get('/compras/status', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.tenantId || 0);
    return res.json({
      ok: true,
      service: 'compras-service',
      stats: service.getStatus(tenantId > 0 ? tenantId : undefined)
    });
  });

  app.get('/compras/itens', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.tenantId || 0);
    const includeArchived = String(req.query.includeArchived || 'false') === 'true';
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    return res.json({ ok: true, items: service.listItems(tenantId, includeArchived) });
  });

  app.post('/compras/itens', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      const unidadeId = Number(req.body?.unidadeId || 1);
      const nome = String(req.body?.nome || '').trim();
      const quantidadeSolicitada = Number(req.body?.quantidadeSolicitada || 0);
      const produtoId = req.body?.produtoId ? Number(req.body.produtoId) : undefined;
      const custoEstimadoCentavos = Number(req.body?.custoEstimadoCentavos || 0);
      const unidadeMedida = String(req.body?.unidadeMedida || 'un').trim();
      const prioridade = req.body?.prioridade as 'normal' | 'alta' | 'urgente' | undefined;
      const fornecedor = req.body?.fornecedor ? String(req.body.fornecedor) : undefined;
      const observacao = req.body?.observacao ? String(req.body.observacao) : undefined;
      const opUuid = req.body?.opUuid ? String(req.body.opUuid) : undefined;

      if (tenantId <= 0 || !nome || quantidadeSolicitada <= 0) {
        return res.status(400).json({ erro: 'Parametros do item de compra invalidos.' });
      }

      const item = await service.createItem({
        tenantId,
        unidadeId,
        produtoId,
        nome,
        quantidadeSolicitada,
        unidadeMedida,
        custoEstimadoCentavos,
        prioridade,
        fornecedor,
        observacao,
        opUuid
      });
      return res.status(201).json({ ok: true, item });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao criar item de compra.' });
    }
  });

  app.post('/compras/itens/:id/concluir', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      const itemId = String(req.params.id || '').trim();
      const quantidadeComprada = req.body?.quantidadeComprada ? Number(req.body.quantidadeComprada) : undefined;
      const custoUnitarioCentavos = Number(req.body?.custoUnitarioCentavos || 0);
      const fornecedor = String(req.body?.fornecedor || 'Fornecedor Padrao').trim();
      const opUuid = req.body?.opUuid ? String(req.body.opUuid) : undefined;

      if (tenantId <= 0 || !itemId || custoUnitarioCentavos < 0) {
        return res.status(400).json({ erro: 'Parametros de conclusao de compra invalidos.' });
      }

      const item = await service.completeItem({
        tenantId,
        itemId,
        quantidadeComprada,
        custoUnitarioCentavos,
        fornecedor,
        opUuid
      });
      return res.json({ ok: true, item });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao concluir compra.' });
    }
  });

  app.post('/compras/itens/:id/arquivar', (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      const itemId = String(req.params.id || '').trim();
      const motivo = String(req.body?.motivo || 'Arquivado pelo operador').trim();

      if (tenantId <= 0 || !itemId) {
        return res.status(400).json({ erro: 'Parametros de arquivamento invalidos.' });
      }

      const item = service.archiveItem({ tenantId, itemId, motivo });
      return res.json({ ok: true, item });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao arquivar item.' });
    }
  });

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isMain) {
  const db = new ComprasDatabase(DB_PATH);
  const broker = new ComprasDurableBrokerClient(BROKER_DIR);
  const service = new ComprasService(db, broker);
  const app = createComprasApp(service);

  await service.start();
  const server = app.listen(PORT, () => {
    console.log(`[compras-service] Ativo de forma independente na porta ${PORT}`);
  });

  const shutdown = async () => {
    await service.stop();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}
