import path from 'node:path';
import express from 'express';
import { TalentosDatabase } from './db/talentosDatabase.ts';
import { TalentosDurableBrokerClient } from './infra/brokerClient.ts';
import { TalentosService } from './talentosService.ts';
import { applyHttpSecurityHardening } from '../../../packages/shared-events/src/httpHardening.ts';

const PORT = Number(process.env.TALENTOS_PORT || 4010);
const DB_PATH =
  process.env.TALENTOS_DB_PATH || path.resolve(process.cwd(), 'data/talentos-service.db.json');
const BROKER_DIR =
  process.env.EVENT_BROKER_DIR || path.resolve(process.cwd(), 'data/event-broker');

export function createTalentosApp(service: TalentosService) {
  const app = express();
  applyHttpSecurityHardening(app);
  app.use(express.json({ limit: '2mb' }));

  // Art. 1o: Bloqueio absoluto de DELETE fisico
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
    res.json({
      service: 'talentos-service',
      status: 'ok',
      timestamp: new Date().toISOString()
    });
  });

  app.get('/talentos/portal/:workerId', (req, res) => {
    const workerId = String(req.params.workerId || '').trim();
    if (!workerId) return res.status(400).json({ erro: 'workerId obrigatorio.' });
    const fallbackNome = req.query.nome ? String(req.query.nome) : undefined;
    return res.json(service.getWorkerPortalSnapshot(workerId, fallbackNome));
  });

  app.get('/talentos/curriculo/:workerId', (req, res) => {
    const workerId = String(req.params.workerId || '').trim();
    if (!workerId) return res.status(400).json({ erro: 'workerId obrigatorio.' });
    return res.json({ ok: true, curriculo: service.getOrCreateResume(workerId) });
  });

  app.post('/talentos/curriculo', (req, res) => {
    try {
      const body = req.body || {};
      const resume = service.saveResume({
        workerId: String(body.workerId || req.headers['x-worker-id'] || '').trim(),
        cpf: body.cpf,
        nome: String(body.nome || ''),
        email: body.email,
        telefone: body.telefone,
        cidadeRegiao: body.cidadeRegiao,
        areaPrincipal: body.areaPrincipal,
        bio: body.bio,
        habilidades: Array.isArray(body.habilidades) ? body.habilidades : undefined,
        disponivelFreelancer: body.disponivelFreelancer,
        pretensaoDiariaCentavos:
          typeof body.pretensaoDiariaCentavos === 'number'
            ? body.pretensaoDiariaCentavos
            : undefined,
        experienciasManuais: Array.isArray(body.experienciasManuais)
          ? body.experienciasManuais
          : undefined
      });
      return res.status(200).json({ ok: true, curriculo: resume });
    } catch (err: unknown) {
      return res.status(400).json({
        erro: err instanceof Error ? err.message : 'Erro ao salvar curriculo.'
      });
    }
  });

  app.get('/talentos/cursos', (req, res) => {
    const workerId = req.query.workerId ? String(req.query.workerId) : undefined;
    return res.json({ ok: true, cursos: service.listCoursesWithProgress(workerId) });
  });

  app.post('/talentos/cursos/:cursoId/concluir-aula', (req, res) => {
    try {
      const cursoId = String(req.params.cursoId || '').trim();
      const workerId = String(req.body?.workerId || req.headers['x-worker-id'] || '').trim();
      const aulaId = String(req.body?.aulaId || '').trim();
      if (!workerId || !cursoId) {
        return res.status(400).json({ erro: 'workerId e cursoId sao obrigatorios.' });
      }
      const result = aulaId
        ? service.completeCourseLesson(workerId, cursoId, aulaId)
        : service.completeFullCourse(workerId, cursoId);
      return res.json({ ok: true, ...result });
    } catch (err: unknown) {
      return res.status(400).json({
        erro: err instanceof Error ? err.message : 'Erro ao registrar progresso de curso.'
      });
    }
  });

  app.get('/talentos/vagas', (req, res) => {
    const vagas = service.listJobs({
      regiao: req.query.regiao ? String(req.query.regiao) : undefined,
      area: req.query.area ? String(req.query.area) : undefined,
      contractType: req.query.contractType ? String(req.query.contractType) : undefined,
      busca: req.query.busca ? String(req.query.busca) : undefined
    });
    return res.json({ ok: true, vagas });
  });

  app.post('/talentos/vagas/:vagaId/candidatar', async (req, res) => {
    try {
      const vagaId = String(req.params.vagaId || '').trim();
      const workerId = String(req.body?.workerId || req.headers['x-worker-id'] || '').trim();
      const result = await service.applyToJob({
        workerId,
        workerNome: req.body?.workerNome ? String(req.body.workerNome) : undefined,
        vagaId,
        mensagem: req.body?.mensagem ? String(req.body.mensagem) : undefined,
        correlationId: req.headers['x-correlation-id']
          ? String(req.headers['x-correlation-id'])
          : undefined
      });
      return res.status(result.alreadyApplied ? 200 : 201).json({
        ok: true,
        candidatura: result.application,
        alreadyApplied: result.alreadyApplied
      });
    } catch (err: unknown) {
      return res.status(400).json({
        erro: err instanceof Error ? err.message : 'Erro ao enviar candidatura.'
      });
    }
  });

  app.get('/talentos/orientacoes', (_req, res) => {
    return res.json({ ok: true, orientacoes: service.listOrientations() });
  });

  app.get('/talentos/linha-do-tempo/:workerId', (req, res) => {
    const workerId = String(req.params.workerId || '').trim();
    if (!workerId) return res.status(400).json({ erro: 'workerId obrigatorio.' });
    return res.json({ ok: true, eventos: service.getVerifiedTimeline(workerId) });
  });

  return app;
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isMain) {
  const db = new TalentosDatabase(DB_PATH);
  const broker = new TalentosDurableBrokerClient(BROKER_DIR);
  const service = new TalentosService(db, broker);
  const app = createTalentosApp(service);

  await service.start();
  const server = app.listen(PORT, () => {
    console.log(`[talentos-service] Ativo de forma independente na porta ${PORT}`);
  });

  const shutdown = async () => {
    await service.stop();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}
