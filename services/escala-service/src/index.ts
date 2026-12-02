import path from 'node:path';
import express from 'express';
import { EscalaDatabase } from './db/escalaDatabase.ts';
import { EscalaDurableBrokerClient } from './infra/brokerClient.ts';
import { EscalaService } from './escalaService.ts';
import { applyHttpSecurityHardening } from '../../../packages/shared-events/src/httpHardening.ts';

const PORT = Number(process.env.ESCALA_PORT || 4004);
const DB_PATH = process.env.ESCALA_DB_PATH || path.resolve(process.cwd(), 'data/escala-service.db.json');
const BROKER_DIR = process.env.EVENT_BROKER_DIR || path.resolve(process.cwd(), 'data/event-broker');

export function createEscalaApp(service: EscalaService) {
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
    res.json({ service: 'escala-service', status: 'ok', timestamp: new Date().toISOString() });
  });

  app.get('/escala/status', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.empresa_id || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    const unidadeId = req.query.unidade_id ? Number(req.query.unidade_id) : undefined;
    return res.json(service.getSnapshot(tenantId, unidadeId));
  });

  app.get('/escala/fixa', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    const unidadeId = req.query.unidade_id ? Number(req.query.unidade_id) : undefined;
    return res.json({ ok: true, escalasFixas: service.listFixedSchedules(tenantId, unidadeId) });
  });

  app.post('/escala/fixa', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || req.body?.empresa_id || 0);
      const colaboradorId = Number(req.body?.colaboradorId || req.body?.usuario_id || 0);
      const unidadeId = Number(req.body?.unidadeId || req.body?.unidade_id || 1);
      const atualizadoPorUsuarioId = Number(req.headers['x-user-id'] || req.body?.atualizadoPorUsuarioId || 1);
      const diasSemana = Array.isArray(req.body?.diasSemana)
        ? req.body.diasSemana
        : Array.isArray(req.body?.dias_semana)
        ? req.body.dias_semana
        : [];

      if (tenantId <= 0 || colaboradorId <= 0) {
        return res.status(400).json({ erro: 'tenantId e colaboradorId sao obrigatorios.' });
      }

      const schedule = await service.saveFixedSchedule({
        tenantId,
        colaboradorId,
        unidadeId,
        diasSemana,
        atualizadoPorUsuarioId,
        correlationId: req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      });
      return res.status(201).json({ ok: true, escalaFixa: schedule });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao salvar escala fixa.' });
    }
  });

  app.get('/escala/movimentos', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    const unidadeId = req.query.unidade_id ? Number(req.query.unidade_id) : undefined;
    const dataReferencia = req.query.data ? String(req.query.data) : undefined;
    return res.json({ ok: true, movimentos: service.listMovements(tenantId, unidadeId, dataReferencia) });
  });

  app.post('/escala/movimentos', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || req.body?.empresa_id || 0);
      if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });

      const body = req.body || {};
      const result = await service.saveMovements({
        id: body.id ? String(body.id) : undefined,
        opUuid:
          body.opUuid ||
          body.op_uuid ||
          (req.headers['idempotency-key'] ? String(req.headers['idempotency-key']) : undefined),
        tenantId,
        tipo: String(body.tipo || 'excecao'),
        usuarioId: body.usuario_id ? Number(body.usuario_id) : body.colaboradorId ? Number(body.colaboradorId) : undefined,
        usuariosLote: Array.isArray(body.usuarios_lote)
          ? body.usuarios_lote.map(Number)
          : Array.isArray(body.usuariosLote)
          ? body.usuariosLote.map(Number)
          : undefined,
        dataReferencia: body.data || body.dataReferencia,
        motivo: body.motivo,
        unidadeId: Number(body.unidade_id || body.unidadeId || 0),
        setorId: Number(body.setor_id || body.setorId || 0),
        correlationId: req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      });

      return res.status(result.idempotentReplay ? 200 : 201).json({
        ok: true,
        ids: result.ids,
        movimentos: result.movements,
        idempotentReplay: result.idempotentReplay
      });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao registrar movimento de escala.' });
    }
  });

  app.post('/escala/movimentos/arquivar', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || req.body?.empresa_id || 0);
      const id = String(req.body?.id || '').trim();
      const motivo = String(req.body?.motivo || 'Arquivamento operacional').trim();
      if (tenantId <= 0 || !id) {
        return res.status(400).json({ erro: 'tenantId e id sao obrigatorios.' });
      }
      const archived = await service.archiveMovement(
        tenantId,
        id,
        motivo,
        req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      );
      return res.json({ ok: true, arquivado: Boolean(archived), movimento: archived });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao arquivar movimento.' });
    }
  });

  app.get('/escala/alertas-cobertura', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    const unidadeId = req.query.unidade_id ? Number(req.query.unidade_id) : undefined;
    return res.json({ ok: true, alertas: service.listCoverageAlerts(tenantId, unidadeId) });
  });

  app.post('/escala/shadow-agendar', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
      const body = req.body || {};
      const result = await service.scheduleShadowWorker({
        opUuid:
          body.opUuid ||
          body.op_uuid ||
          (req.headers['idempotency-key'] ? String(req.headers['idempotency-key']) : undefined),
        tenantId,
        unidadeId: Number(body.unidadeId || body.unidade_id || 1),
        setorId: Number(body.setorId || body.setor_id || 0),
        nome: String(body.nome || ''),
        cpf: String(body.cpf || ''),
        telefone: body.telefone ? String(body.telefone) : undefined,
        chavePix: body.chavePix ? String(body.chavePix) : undefined,
        dataReferencia: body.dataReferencia || body.data,
        tipo: body.tipo ? String(body.tipo) : 'reforco',
        motivo: body.motivo ? String(body.motivo) : undefined,
        correlationId: req.headers['x-correlation-id']
          ? String(req.headers['x-correlation-id'])
          : undefined
      });
      return res.status(result.idempotentReplay ? 200 : 201).json({
        ok: true,
        movimento: result.movement,
        idempotentReplay: result.idempotentReplay
      });
    } catch (err: unknown) {
      return res.status(400).json({
        erro: err instanceof Error ? err.message : 'Erro ao escalar trabalhador previo.'
      });
    }
  });

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isMain) {
  const db = new EscalaDatabase(DB_PATH);
  const broker = new EscalaDurableBrokerClient(BROKER_DIR);
  const service = new EscalaService(db, broker);
  const app = createEscalaApp(service);

  await service.start();
  const server = app.listen(PORT, () => {
    console.log(`[escala-service] Ativo de forma independente na porta ${PORT}`);
  });

  const shutdown = async () => {
    await service.stop();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}
