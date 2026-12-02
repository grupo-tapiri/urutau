import path from 'node:path';
import express from 'express';
import { ParceirosDatabase } from './db/parceirosDatabase.ts';
import { ParceirosDurableBrokerClient } from './infra/brokerClient.ts';
import { ParceirosService } from './parceirosService.ts';
import { applyHttpSecurityHardening } from '../../../packages/shared-events/src/httpHardening.ts';

const PORT = Number(process.env.PARCEIROS_PORT || 4011);
const DB_PATH =
  process.env.PARCEIROS_DB_PATH || path.resolve(process.cwd(), 'data/parceiros-service.db.json');
const BROKER_DIR =
  process.env.EVENT_BROKER_DIR || path.resolve(process.cwd(), 'data/event-broker');

export function createParceirosApp(service: ParceirosService) {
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
      service: 'parceiros-service',
      status: 'ok',
      timestamp: new Date().toISOString()
    });
  });

  app.get('/parceiros', (req, res) => {
    const companyId = Number(req.headers['x-tenant-id'] || req.query.companyId || 0);
    if (companyId <= 0) return res.status(400).json({ erro: 'companyId obrigatorio.' });
    const data = service.listRelationships(companyId);
    return res.json({
      ok: true,
      service: 'parceiros-service',
      ...data,
      linhaDoTempoVerificada: service.getVerifiedTimeline(companyId)
    });
  });

  app.post('/parceiros', (req, res) => {
    try {
      const companyId = Number(req.headers['x-tenant-id'] || req.body?.contratanteCompanyId || 0);
      const body = req.body || {};
      const relationship = service.createRelationship({
        contratanteCompanyId: companyId,
        contratanteNomeFantasia: String(body.contratanteNomeFantasia || `Empresa #${companyId}`),
        contratanteCnpj: body.contratanteCnpj,
        parceiroCnpj: String(body.parceiroCnpj || body.cnpj || ''),
        parceiroNomeFantasia: String(body.parceiroNomeFantasia || body.nomeFantasia || ''),
        tipoRelacionamento:
          body.tipoRelacionamento === 'PARCEIRO_OPERACIONAL'
            ? 'PARCEIRO_OPERACIONAL'
            : 'FORNECEDOR',
        categoriaServico: String(body.categoriaServico || ''),
        observacaoInicial: body.observacaoInicial
      });
      return res.status(201).json({ ok: true, relacionamento: relationship });
    } catch (err: unknown) {
      return res.status(400).json({
        erro: err instanceof Error ? err.message : 'Erro ao cadastrar parceiro B2B.'
      });
    }
  });

  app.post('/parceiros/:relationshipId/interacoes', (req, res) => {
    try {
      const companyId = Number(req.headers['x-tenant-id'] || req.body?.actorCompanyId || 0);
      const relationshipId = String(req.params.relationshipId || '').trim();
      const body = req.body || {};
      const tipo = ['fornecimento', 'entrega', 'avaliacao', 'observacao'].includes(body.tipo)
        ? body.tipo
        : 'observacao';
      const updated = service.addInteraction({
        relationshipId,
        actorCompanyId: companyId,
        tipo,
        descricao: String(body.descricao || ''),
        valorCentavos: typeof body.valorCentavos === 'number' ? body.valorCentavos : undefined,
        notaAvaliacao: typeof body.notaAvaliacao === 'number' ? body.notaAvaliacao : undefined,
        dataReferencia: body.dataReferencia
      });
      return res.status(201).json({ ok: true, relacionamento: updated });
    } catch (err: unknown) {
      return res.status(400).json({
        erro: err instanceof Error ? err.message : 'Erro ao registrar interacao B2B.'
      });
    }
  });

  app.post('/parceiros/:relationshipId/arquivar', (req, res) => {
    const companyId = Number(req.headers['x-tenant-id'] || req.body?.companyId || 0);
    const relationshipId = String(req.params.relationshipId || '').trim();
    if (companyId <= 0 || !relationshipId) {
      return res.status(400).json({ erro: 'companyId e relationshipId obrigatorios.' });
    }
    const archived = service.archiveRelationship(relationshipId, companyId);
    return res.json({ ok: true, arquivado: Boolean(archived), relacionamento: archived });
  });

  return app;
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isMain) {
  const db = new ParceirosDatabase(DB_PATH);
  const broker = new ParceirosDurableBrokerClient(BROKER_DIR);
  const service = new ParceirosService(db, broker);
  const app = createParceirosApp(service);

  await service.start();
  const server = app.listen(PORT, () => {
    console.log(`[parceiros-service] Ativo de forma independente na porta ${PORT}`);
  });

  const shutdown = async () => {
    await service.stop();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}
