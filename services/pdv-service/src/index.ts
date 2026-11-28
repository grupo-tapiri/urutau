import path from 'node:path';
import express from 'express';
import { PdvDatabase } from './db/pdvDatabase.ts';
import { PdvDurableBrokerClient } from './infra/brokerClient.ts';
import { PdvService } from './pdvService.ts';

const PORT = Number(process.env.PDV_PORT || 4001);
const DB_PATH = process.env.PDV_DB_PATH || path.resolve(process.cwd(), 'data/pdv-service.db.json');
const BROKER_DIR = process.env.EVENT_BROKER_DIR || path.resolve(process.cwd(), 'data/event-broker');

export function createPdvApp(service: PdvService) {
  const app = express();
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.json({ service: 'pdv-service', status: 'ok', timestamp: new Date().toISOString() });
  });

  app.post('/orders', (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      const unidadeId = Number(req.body?.unidadeId || 1);
      const operadorId = Number(req.body?.operadorId || 0);
      const numeroMesaOuComanda = String(req.body?.numeroMesaOuComanda || '').trim();
      const itens = Array.isArray(req.body?.itens) ? req.body.itens : [];

      if (tenantId <= 0 || !numeroMesaOuComanda || itens.length === 0) {
        return res.status(400).json({ erro: 'Informe tenantId, numeroMesaOuComanda e ao menos 1 item.' });
      }

      const order = service.openOrder({ tenantId, unidadeId, numeroMesaOuComanda, operadorId, itens });
      return res.status(201).json({ ok: true, order });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao abrir comanda.' });
    }
  });

  app.post('/orders/:orderId/pay', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      const formaPagamento = req.body?.formaPagamento || 'pix';
      const gorjetaCentavos = Number(req.body?.gorjetaCentavos || 0);
      if (tenantId <= 0) {
        return res.status(400).json({ erro: 'Header x-tenant-id obrigatorio.' });
      }

      const result = await service.payOrder({
        tenantId,
        orderId: req.params.orderId,
        formaPagamento,
        gorjetaCentavos
      });
      return res.json({
        ok: true,
        order: result.order,
        publishedEventId: result.event.eventId
      });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao pagar comanda.' });
    }
  });

  app.get('/orders', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    return res.json({ ok: true, orders: service.listOrders(tenantId) });
  });

  app.get('/alerts', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    return res.json({ ok: true, alerts: service.listStockAlerts(tenantId) });
  });

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isMain) {
  const db = new PdvDatabase(DB_PATH);
  const broker = new PdvDurableBrokerClient(BROKER_DIR);
  const service = new PdvService(db, broker);
  const app = createPdvApp(service);

  await service.start();
  const server = app.listen(PORT, () => {
    console.log(`[pdv-service] Ativo de forma independente na porta ${PORT}`);
  });

  const shutdown = async () => {
    await service.stop();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}
