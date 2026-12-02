import path from 'node:path';
import express from 'express';
import { RhDatabase } from './db/rhDatabase.ts';
import { RhDurableBrokerClient } from './infra/brokerClient.ts';
import { RhService } from './rhService.ts';

const PORT = Number(process.env.RH_PORT || 4006);
const DB_PATH = process.env.RH_DB_PATH || path.resolve(process.cwd(), 'data/rh-service.db.json');
const BROKER_DIR = process.env.EVENT_BROKER_DIR || path.resolve(process.cwd(), 'data/event-broker');

export function createRhApp(service: RhService) {
  const app = express();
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
    res.json({ service: 'rh-service', status: 'ok', timestamp: new Date().toISOString() });
  });

  app.get('/rh/status', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.empresa_id || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    const unidadeId = req.query.unidade_id ? Number(req.query.unidade_id) : undefined;
    return res.json(service.getSnapshot(tenantId, unidadeId));
  });

  app.get('/rh/cargos', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    return res.json({ ok: true, cargos: service.listRoles(tenantId) });
  });

  app.post('/rh/cargos', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || req.body?.empresa_id || 0);
      if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
      const body = req.body || {};
      const role = await service.saveRole({
        id: body.id ? String(body.id) : undefined,
        tenantId,
        setorId: Number(body.setorId || body.setor_id || 0),
        nome: String(body.nome || ''),
        nivelHierarquia: Number(body.nivelHierarquia || body.nivel_hierarquia || 1),
        salarioBaseCentavos:
          typeof body.salarioBaseCentavos === 'number'
            ? body.salarioBaseCentavos
            : Math.round(Number(body.salario_base || 0) * 100),
        correlationId: req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      });
      return res.status(201).json({ ok: true, cargo: role });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao salvar cargo.' });
    }
  });

  app.post('/rh/cargos/arquivar', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      const id = String(req.body?.id || '').trim();
      if (tenantId <= 0 || !id) return res.status(400).json({ erro: 'tenantId e id sao obrigatorios.' });
      const archived = await service.archiveRole(
        tenantId,
        id,
        String(req.body?.motivo || 'Arquivamento de cargo'),
        req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      );
      return res.json({ ok: true, arquivado: Boolean(archived), cargo: archived });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao arquivar cargo.' });
    }
  });

  app.get('/rh/colaboradores', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    const unidadeId = req.query.unidade_id ? Number(req.query.unidade_id) : undefined;
    return res.json({ ok: true, colaboradores: service.listEmployees(tenantId, unidadeId) });
  });

  app.post('/rh/colaboradores', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || req.body?.empresa_id || 0);
      if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
      const body = req.body || {};
      const employee = await service.saveEmployee({
        id: body.id ? Number(body.id) : undefined,
        tenantId,
        unidadeId: Number(body.unidadeId || body.unidade_id || 1),
        nome: String(body.nome || ''),
        cargo: String(body.cargo || 'Colaborador'),
        email: body.email,
        telefone: body.telefone,
        ativo: body.ativo,
        correlationId: req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      });
      return res.status(201).json({ ok: true, colaborador: employee });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao salvar colaborador.' });
    }
  });

  app.post('/rh/colaboradores/arquivar', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      const id = Number(req.body?.id || 0);
      const atorId = Number(req.headers['x-user-id'] || req.body?.atorId || 1);
      if (tenantId <= 0 || id <= 0) return res.status(400).json({ erro: 'tenantId e id sao obrigatorios.' });
      const archived = await service.archiveEmployee(
        tenantId,
        id,
        atorId,
        String(req.body?.motivo || 'Arquivamento legal'),
        req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      );
      return res.json({ ok: true, arquivado: Boolean(archived), colaborador: archived });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao arquivar colaborador.' });
    }
  });

  app.post('/rh/freelancers/contratar', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || req.body?.empresa_id || 0);
      if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
      const body = req.body || {};
      const result = await service.hireFreelancer({
        opUuid:
          body.opUuid ||
          body.op_uuid ||
          (req.headers['idempotency-key'] ? String(req.headers['idempotency-key']) : undefined),
        tenantId,
        freelancerId: Number(body.freelancerId || body.freelancer_id || 0),
        nome: String(body.nome || ''),
        unidadeId: Number(body.unidadeId || body.unidade_id || 1),
        dataDiaria: String(body.dataDiaria || body.data_diaria || new Date().toISOString().slice(0, 10)),
        valorDiariaCentavos:
          typeof body.valorDiariaCentavos === 'number'
            ? body.valorDiariaCentavos
            : Math.round(Number(body.valor_diaria || 0) * 100),
        correlationId: req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      });
      return res.status(result.idempotentReplay ? 200 : 201).json({
        ok: true,
        contrato: result.contract,
        idempotentReplay: result.idempotentReplay
      });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao contratar freelancer.' });
    }
  });

  app.get('/rh/ponto', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    const colaboradorId = req.query.colaborador_id ? Number(req.query.colaborador_id) : undefined;
    return res.json({ ok: true, registros: service.listAttendance(tenantId, colaboradorId) });
  });

  app.post('/rh/ponto', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
      const body = req.body || {};
      const tipo = ['entrada', 'saida', 'intervalo_inicio', 'intervalo_fim'].includes(body.tipo)
        ? body.tipo
        : 'entrada';
      const result = await service.recordAttendance({
        opUuid:
          body.opUuid ||
          body.op_uuid ||
          (req.headers['idempotency-key'] ? String(req.headers['idempotency-key']) : undefined),
        tenantId,
        colaboradorId: Number(body.colaboradorId || body.colaborador_id || 0),
        unidadeId: Number(body.unidadeId || body.unidade_id || 1),
        tipo,
        validadoPorGeofence: Boolean(body.validadoPorGeofence ?? body.validado_por_geofence),
        correlationId: req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      });
      return res.status(result.idempotentReplay ? 200 : 201).json({
        ok: true,
        registro: result.record,
        idempotentReplay: result.idempotentReplay
      });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao registrar ponto.' });
    }
  });

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isMain) {
  const db = new RhDatabase(DB_PATH);
  const broker = new RhDurableBrokerClient(BROKER_DIR);
  const service = new RhService(db, broker);
  const app = createRhApp(service);

  await service.start();
  const server = app.listen(PORT, () => {
    console.log(`[rh-service] Ativo de forma independente na porta ${PORT}`);
  });

  const shutdown = async () => {
    await service.stop();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}
