import path from 'node:path';
import express from 'express';
import { AgendamentoDatabase, type AgendamentoStatus } from './db/agendamentoDatabase.ts';
import { AgendamentoDurableBrokerClient } from './infra/brokerClient.ts';
import { AgendamentoService } from './agendamentoService.ts';
import { applyHttpSecurityHardening } from '../../../packages/shared-events/src/httpHardening.ts';

const PORT = Number(process.env.AGENDAMENTO_PORT || 4009);
const DB_PATH =
  process.env.AGENDAMENTO_DB_PATH ||
  path.resolve(process.cwd(), 'data/agendamento-service.db.json');
const BROKER_DIR =
  process.env.EVENT_BROKER_DIR || path.resolve(process.cwd(), 'data/event-broker');

export function createAgendamentoApp(service: AgendamentoService) {
  const app = express();
  applyHttpSecurityHardening(app);
  app.use(express.json({ limit: '2mb' }));

  app.use((req, res, next) => {
    if (req.method.toUpperCase() === 'DELETE') {
      return res.status(405).json({
        ok: false,
        codigo: 'DELETE_FISICO_PROIBIDO',
        erro: 'Exclusao fisica bloqueada (Art. 1o). Utilize cancelamento operacional.'
      });
    }
    return next();
  });

  app.get('/health', (_req, res) => {
    res.json({
      service: 'agendamento-service',
      status: 'ok',
      timestamp: new Date().toISOString()
    });
  });

  app.get('/agendamentos', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.tenantId || 0);
    if (!Number.isInteger(tenantId) || tenantId <= 0) {
      return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    }
    const agendamentos = service.listAppointments(tenantId, {
      unidadeId: req.query.unidade_id ? Number(req.query.unidade_id) : undefined,
      dataPrefix: req.query.data ? String(req.query.data) : undefined,
      status: req.query.status ? (String(req.query.status) as AgendamentoStatus) : undefined
    });
    return res.json({ ok: true, agendamentos });
  });

  app.post('/agendamentos', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      if (!Number.isInteger(tenantId) || tenantId <= 0) {
        return res.status(400).json({ erro: 'tenantId obrigatorio.' });
      }
      const body = req.body || {};
      const result = await service.createAppointment({
        opUuid:
          body.opUuid ||
          body.op_uuid ||
          (req.headers['idempotency-key'] ? String(req.headers['idempotency-key']) : undefined),
        tenantId,
        unidadeId: Number(body.unidadeId || body.unidade_id || 1),
        clienteNome: String(body.clienteNome || ''),
        clienteTelefone: body.clienteTelefone,
        documentoCliente: body.documentoCliente,
        profissionalNome: String(body.profissionalNome || ''),
        procedimento: String(body.procedimento || ''),
        dataHoraInicio: String(body.dataHoraInicio || new Date().toISOString()),
        duracaoMinutos: Number(body.duracaoMinutos || 45),
        valorCentavos: Number(body.valorCentavos || 0),
        observacoes: body.observacoes,
        correlationId: req.headers['x-correlation-id']
          ? String(req.headers['x-correlation-id'])
          : undefined
      });
      return res.status(result.idempotentReplay ? 200 : 201).json({
        ok: true,
        agendamento: result.agendamento,
        idempotentReplay: result.idempotentReplay
      });
    } catch (err: unknown) {
      return res.status(400).json({
        erro: err instanceof Error ? err.message : 'Erro ao criar agendamento.'
      });
    }
  });

  app.post('/agendamentos/:id/concluir', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      if (!Number.isInteger(tenantId) || tenantId <= 0) {
        return res.status(400).json({ erro: 'tenantId obrigatorio.' });
      }
      const agendamento = await service.completeAppointment(
        tenantId,
        String(req.params.id || ''),
        req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      );
      return res.json({ ok: true, agendamento });
    } catch (err: unknown) {
      return res.status(400).json({
        erro: err instanceof Error ? err.message : 'Erro ao concluir agendamento.'
      });
    }
  });

  app.post('/agendamentos/:id/cancelar', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      if (!Number.isInteger(tenantId) || tenantId <= 0) {
        return res.status(400).json({ erro: 'tenantId obrigatorio.' });
      }
      const agendamento = await service.cancelAppointment(
        tenantId,
        String(req.params.id || ''),
        String(req.body?.motivo || 'Cancelamento operacional'),
        req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      );
      return res.json({ ok: true, agendamento });
    } catch (err: unknown) {
      return res.status(400).json({
        erro: err instanceof Error ? err.message : 'Erro ao cancelar agendamento.'
      });
    }
  });

  return app;
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isMain) {
  const db = new AgendamentoDatabase(DB_PATH);
  const broker = new AgendamentoDurableBrokerClient(BROKER_DIR);
  const service = new AgendamentoService(db, broker);
  const app = createAgendamentoApp(service);

  await service.start();
  const server = app.listen(PORT, () => {
    console.log(`[agendamento-service] Ativo de forma independente na porta ${PORT}`);
  });

  const shutdown = async () => {
    await service.stop();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}
