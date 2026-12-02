import path from 'node:path';
import express from 'express';
import { ReservasDatabase } from './db/reservasDatabase.ts';
import { ReservasDurableBrokerClient } from './infra/brokerClient.ts';
import { ReservasService } from './reservasService.ts';
import { applyHttpSecurityHardening } from '../../../packages/shared-events/src/httpHardening.ts';

const PORT = Number(process.env.RESERVAS_PORT || 4005);
const DB_PATH = process.env.RESERVAS_DB_PATH || path.resolve(process.cwd(), 'data/reservas-service.db.json');
const BROKER_DIR = process.env.EVENT_BROKER_DIR || path.resolve(process.cwd(), 'data/event-broker');

export function createReservasApp(service: ReservasService) {
  const app = express();
  applyHttpSecurityHardening(app);
  app.use(express.json({ limit: '2mb' }));

  // Regra Inegociavel (Art. 1o): Bloqueio absoluto de DELETE fisico
  app.use((req, res, next) => {
    if (req.method.toUpperCase() === 'DELETE') {
      return res.status(405).json({
        ok: false,
        codigo: 'DELETE_FISICO_PROIBIDO',
        erro: 'Exclusao fisica bloqueada (Art. 1o). Utilize cancelamento/arquivamento legal.'
      });
    }
    return next();
  });

  app.get('/health', (_req, res) => {
    res.json({ service: 'reservas-service', status: 'ok', timestamp: new Date().toISOString() });
  });

  app.get('/reservas/status', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.empresa_id || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    const unidadeId = req.query.unidade_id ? Number(req.query.unidade_id) : undefined;
    return res.json(service.getSnapshot(tenantId, unidadeId));
  });

  app.get('/reservas', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.empresa_id || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    const unidadeId = req.query.unidade_id ? Number(req.query.unidade_id) : undefined;
    return res.json({ ok: true, reservas: service.listBookings(tenantId, unidadeId) });
  });

  app.post('/reservas', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || req.body?.empresa_id || 0);
      if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
      const body = req.body || {};

      const result = await service.confirmBooking({
        id: body.id ? String(body.id) : undefined,
        opUuid:
          body.opUuid ||
          body.op_uuid ||
          (req.headers['idempotency-key'] ? String(req.headers['idempotency-key']) : undefined),
        tenantId,
        unidadeId: Number(body.unidadeId || body.unidade_id || 1),
        setorId: Number(body.setorId || body.setor_id || 0),
        clienteNome: String(body.clienteNome || body.cliente_nome || body.nome || ''),
        clienteTelefone: body.clienteTelefone || body.cliente_telefone || body.telefone,
        dataHora: String(body.dataHora || body.data_hora || new Date().toISOString()),
        pessoas: Number(body.pessoas || 2),
        mesa: body.mesa,
        observacoes: body.observacoes,
        correlationId: req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      });

      return res.status(result.idempotentReplay ? 200 : 201).json({
        ok: true,
        reserva: result.booking,
        idempotentReplay: result.idempotentReplay
      });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao confirmar reserva.' });
    }
  });

  app.post('/reservas/:id/sentar', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
      const booking = await service.seatBooking(
        tenantId,
        req.params.id,
        String(req.body?.mesa || 'Mesa 01'),
        req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      );
      return res.json({ ok: true, reserva: booking });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao sentar reserva.' });
    }
  });

  app.post('/reservas/:id/cancelar', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
      const booking = await service.cancelBooking(
        tenantId,
        req.params.id,
        String(req.body?.motivo || 'Cancelamento operacional'),
        req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      );
      return res.json({ ok: true, reserva: booking });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao cancelar reserva.' });
    }
  });

  app.post('/reservas/mapa-salao', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
      const floorMap = await service.saveFloorMap({
        tenantId,
        unidadeId: Number(req.body?.unidadeId || req.body?.unidade_id || 1),
        mesas: Array.isArray(req.body?.mesas) ? req.body.mesas : [],
        atualizadoPorUsuarioId: Number(req.headers['x-user-id'] || req.body?.atualizadoPorUsuarioId || 1),
        correlationId: req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      });
      return res.status(201).json({ ok: true, mapaSalao: floorMap });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao salvar mapa de salao.' });
    }
  });

  app.post('/reservas/setores', (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
      const sector = service.saveSector({
        id: req.body?.id ? String(req.body.id) : undefined,
        tenantId,
        unidadeId: Number(req.body?.unidadeId || 1),
        nome: String(req.body?.nome || ''),
        capacidadePessoas: Number(req.body?.capacidadePessoas || 20)
      });
      return res.status(201).json({ ok: true, setor: sector });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao salvar setor.' });
    }
  });

  app.get('/reservas/alertas-cobertura', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    return res.json({ ok: true, alertas: service.listCoverageAlerts(tenantId) });
  });

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isMain) {
  const db = new ReservasDatabase(DB_PATH);
  const broker = new ReservasDurableBrokerClient(BROKER_DIR);
  const service = new ReservasService(db, broker);
  const app = createReservasApp(service);

  await service.start();
  const server = app.listen(PORT, () => {
    console.log(`[reservas-service] Ativo de forma independente na porta ${PORT}`);
  });

  const shutdown = async () => {
    await service.stop();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}
