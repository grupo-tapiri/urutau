import path from 'node:path';
import express from 'express';
import { PdvDatabase } from './db/pdvDatabase.ts';
import { PdvDurableBrokerClient } from './infra/brokerClient.ts';
import { PdvService } from './pdvService.ts';
import { applyHttpSecurityHardening } from '../../../packages/shared-events/src/httpHardening.ts';

const PORT = Number(process.env.PDV_PORT || 4001);
const DB_PATH = process.env.PDV_DB_PATH || path.resolve(process.cwd(), 'data/pdv-service.db.json');
const BROKER_DIR = process.env.EVENT_BROKER_DIR || path.resolve(process.cwd(), 'data/event-broker');

export function createPdvApp(service: PdvService) {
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
    res.json({ service: 'pdv-service', status: 'ok', timestamp: new Date().toISOString() });
  });

  app.get('/pdv/status', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.empresa_id || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    return res.json(service.getSnapshot(tenantId));
  });

  app.get('/products', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    return res.json({ ok: true, products: service.listProducts(tenantId) });
  });

  app.post('/products', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || req.body?.empresa_id || 0);
      if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });

      const precoCentavos =
        typeof req.body?.precoCentavos === 'number'
          ? req.body.precoCentavos
          : Math.round(Number(req.body?.preco || 0) * 100);

      const product = await service.saveProduct({
        id: req.body?.id ? String(req.body.id) : undefined,
        tenantId,
        unidadeId: Number(req.body?.unidadeId || req.body?.unidade_id || 1),
        codigo: String(req.body?.codigo || ''),
        nome: String(req.body?.nome || ''),
        categoria: req.body?.categoria,
        precoCentavos,
        setorImpressao: req.body?.setorImpressao || req.body?.setor_impressao,
        disponivel: req.body?.disponivel,
        correlationId: req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      });
      return res.status(201).json({ ok: true, product });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao salvar produto PDV.' });
    }
  });

  app.post('/products/archive', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      const id = String(req.body?.id || '').trim();
      if (tenantId <= 0 || !id) return res.status(400).json({ erro: 'tenantId e id sao obrigatorios.' });
      const archived = await service.archiveProduct(
        tenantId,
        id,
        req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      );
      return res.json({ ok: true, arquivado: Boolean(archived), product: archived });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao arquivar produto.' });
    }
  });

  app.get('/printers', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    return res.json({ ok: true, printers: service.listPrinters(tenantId) });
  });

  app.post('/printers', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
      const printer = await service.savePrinter({
        id: req.body?.id ? String(req.body.id) : undefined,
        tenantId,
        unidadeId: Number(req.body?.unidadeId || 1),
        nome: String(req.body?.nome || ''),
        setor: req.body?.setor === 'bar' ? 'bar' : req.body?.setor === 'caixa' ? 'caixa' : 'cozinha',
        tipoConexao: req.body?.tipoConexao || req.body?.tipo_conexao,
        enderecoIp: req.body?.enderecoIp || req.body?.endereco_ip,
        porta: req.body?.porta,
        ativa: req.body?.ativa
      });
      return res.status(201).json({ ok: true, printer });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao salvar impressora.' });
    }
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

  app.post('/orders/:orderId/cancel', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      const operadorId = Number(req.headers['x-user-id'] || req.body?.operadorId || 1);
      const motivo = String(req.body?.motivo || 'Cancelamento operacional').trim();
      if (tenantId <= 0) {
        return res.status(400).json({ erro: 'Header x-tenant-id obrigatorio.' });
      }

      const result = await service.cancelOrder({
        tenantId,
        orderId: req.params.orderId,
        operadorId,
        motivo
      });
      return res.json({
        ok: true,
        order: result.order,
        publishedEventId: result.event.eventId
      });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao cancelar comanda.' });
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
