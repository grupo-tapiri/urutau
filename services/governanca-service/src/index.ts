import path from 'node:path';
import express from 'express';
import { GovernancaDatabase } from './db/governancaDatabase.ts';
import { GovernancaDurableBrokerClient } from './infra/brokerClient.ts';
import { GovernancaService } from './governancaService.ts';
import { applyHttpSecurityHardening } from './infra/httpHardening.ts';

const PORT = Number(process.env.GOVERNANCA_PORT || 4007);
const DB_PATH =
  process.env.GOVERNANCA_DB_PATH || path.resolve(process.cwd(), 'data/governanca-service.db.json');
const BROKER_DIR = process.env.EVENT_BROKER_DIR || path.resolve(process.cwd(), 'data/event-broker');

export function createGovernancaApp(service: GovernancaService) {
  const app = express();
  applyHttpSecurityHardening(app);
  app.use(express.json({ limit: '2mb' }));

  // Regra Inegociavel (Art. 1o e Art. 20o): Bloqueio absoluto de DELETE fisico e mutacao de auditoria
  app.use((req, res, next) => {
    const method = req.method.toUpperCase();
    if (method === 'DELETE') {
      return res.status(405).json({
        ok: false,
        codigo: 'DELETE_FISICO_PROIBIDO',
        erro: 'Exclusao fisica bloqueada (Art. 1o).'
      });
    }
    if ((method === 'PUT' || method === 'PATCH') && req.path.startsWith('/governanca/audit')) {
      return res.status(405).json({
        ok: false,
        codigo: 'AUDITORIA_IMUTAVEL',
        erro: 'Trilha de auditoria e estritamente append-only (Art. 20o).'
      });
    }
    return next();
  });

  app.get('/health', (_req, res) => {
    res.json({ service: 'governanca-service', status: 'ok', timestamp: new Date().toISOString() });
  });

  // Bloqueio definitivo de endpoints publicos de auto-cadastro
  app.all(
    [
      '/register',
      '/signup',
      '/auth/register',
      '/auth/signup',
      '/api/auth/register',
      '/api/auth/signup',
      '/api/register',
      '/api/signup'
    ],
    (_req, res) => {
      return res.status(403).json({
        ok: false,
        codigo: 'CADASTRO_PUBLICO_DESATIVADO',
        erro: 'O auto-cadastro publico esta desativado. Novos usuarios so podem ser criados internamente por administradores autenticados.'
      });
    }
  );


  app.get('/governanca/status', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.empresa_id || req.query.tenantId || 1);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    return res.json(service.getSnapshot(tenantId));
  });

  app.get('/governanca/audit', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    return res.json({ ok: true, auditLogs: service.listAuditLogs(tenantId) });
  });

  app.post('/governanca/audit', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
      const record = await service.recordAuditLog({
        tenantId,
        ator: String(req.headers['x-user-name'] || req.body?.ator || 'Sistema'),
        acao: String(req.body?.acao || 'EVENTO_AUDITORIA'),
        detalhes: String(req.body?.detalhes || ''),
        correlationId: req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      });
      return res.status(201).json({ ok: true, auditLog: record });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao gravar auditoria.' });
    }
  });

  app.get('/governanca/audit/verificar-integridade', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.empresa_id || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    return res.json({ ok: true, ...service.verifyAuditChain(tenantId) });
  });

  app.get('/governanca/perimetro', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.empresa_id || req.query.tenantId || 0);
    if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    return res.json({ ok: true, perimetros: service.listPerimeters(tenantId) });
  });

  app.post('/governanca/perimetro', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || req.body?.empresa_id || 0);
      if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
      const body = req.body || {};
      const perimeter = await service.savePerimeter({
        tenantId,
        unidadeId: Number(body.unidadeId || body.unidade_id || 1),
        latitude: Number(body.latitude),
        longitude: Number(body.longitude),
        allowedRadiusMeters: Number(body.allowedRadiusMeters ?? body.allowed_radius_meters ?? 150),
        allowedIps: Array.isArray(body.allowedIps)
          ? body.allowedIps
          : Array.isArray(body.allowed_ips)
          ? body.allowed_ips
          : [],
        atualizadoPorUsuarioId: Number(req.headers['x-user-id'] || body.atualizadoPorUsuarioId || 1),
        correlationId: req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      });
      return res.status(201).json({ ok: true, perimetro: perimeter });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao salvar perimetro.' });
    }
  });

  app.post('/governanca/acessos', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
      const request = await service.createAccessRequest({
        tenantId,
        solicitanteId: Number(req.headers['x-user-id'] || req.body?.solicitanteId || 1),
        recurso: String(req.body?.recurso || ''),
        acaoSolicitada: String(req.body?.acaoSolicitada || ''),
        correlationId: req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      });
      return res.status(201).json({ ok: true, solicitacao: request });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao criar solicitacao.' });
    }
  });

  app.post('/governanca/acessos/:id/decidir', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      if (tenantId <= 0) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
      const decided = await service.decideAccessRequest({
        tenantId,
        requestId: req.params.id,
        aprovado: Boolean(req.body?.aprovado),
        decididoPorUsuarioId: Number(req.headers['x-user-id'] || req.body?.decididoPorUsuarioId || 1),
        motivo: req.body?.motivo,
        correlationId: req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      });
      return res.json({ ok: true, solicitacao: decided });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao decidir solicitacao.' });
    }
  });

  app.post('/governanca/sessoes/revogar', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      const usuarioId = Number(req.body?.usuarioId || req.body?.usuario_id || 0);
      if (tenantId <= 0 || usuarioId <= 0) {
        return res.status(400).json({ erro: 'tenantId e usuarioId sao obrigatorios.' });
      }
      const revocation = await service.revokeUserSessions({
        tenantId,
        usuarioId,
        revogadoPorUsuarioId: Number(req.headers['x-user-id'] || req.body?.revogadoPorUsuarioId || 1),
        motivo: String(req.body?.motivo || 'Revogacao administrativa'),
        correlationId: req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      });
      return res.json({ ok: true, revogacao: revocation });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao revogar sessoes.' });
    }
  });

  // ---- Perfis de Negocio e Modulos Adaptativos (Feature Flags Livres) ----
  app.get('/governanca/perfil-negocio', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.empresa_id || req.query.tenantId || 0);
    if (!Number.isInteger(tenantId) || tenantId <= 0) {
      return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    }
    return res.json({ ok: true, profile: service.getBusinessProfile(tenantId) });
  });

  app.post('/governanca/perfil-negocio', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || req.body?.empresa_id || 0);
      if (!Number.isInteger(tenantId) || tenantId <= 0) {
        return res.status(400).json({ erro: 'tenantId obrigatorio.' });
      }
      const body = req.body || {};
      const profile = await service.saveBusinessProfile({
        tenantId,
        businessSegment: body.businessSegment,
        enabledModules: body.enabledModules,
        aplicarPadraoDoSegmento: Boolean(body.aplicarPadraoDoSegmento),
        atualizadoPorUsuarioId: Number(req.headers['x-user-id'] || body.atualizadoPorUsuarioId || 1),
        correlationId: req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      });
      return res.status(200).json({ ok: true, profile });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao salvar perfil de negocio.' });
    }
  });

  app.patch('/governanca/perfil-negocio/modulos', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || 0);
      if (!Number.isInteger(tenantId) || tenantId <= 0) {
        return res.status(400).json({ erro: 'tenantId obrigatorio.' });
      }
      const profile = await service.toggleAdaptiveModule({
        tenantId,
        moduleId: req.body?.moduleId,
        enabled: Boolean(req.body?.enabled),
        atualizadoPorUsuarioId: Number(req.headers['x-user-id'] || req.body?.atualizadoPorUsuarioId || 1)
      });
      return res.json({ ok: true, profile });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao alternar modulo.' });
    }
  });

  // ---- Configuracao Fiscal BYOK (Testar e Salvar Conexao) ----
  app.get('/governanca/configuracao-fiscal', (req, res) => {
    const tenantId = Number(req.headers['x-tenant-id'] || req.query.empresa_id || req.query.tenantId || 0);
    if (!Number.isInteger(tenantId) || tenantId <= 0) {
      return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    }
    return res.json({ ok: true, fiscalConfig: service.getPublicFiscalConfig(tenantId) });
  });

  app.post('/governanca/configuracao-fiscal', async (req, res) => {
    try {
      const tenantId = Number(req.headers['x-tenant-id'] || req.body?.tenantId || req.body?.empresa_id || 0);
      if (!Number.isInteger(tenantId) || tenantId <= 0) {
        return res.status(400).json({ erro: 'tenantId obrigatorio.' });
      }
      const body = req.body || {};
      const result = await service.saveFiscalConfig({
        tenantId,
        provider: body.provider,
        apiKey: body.apiKey,
        environment: body.environment,
        tipoNota: body.tipoNota,
        atualizadoPorUsuarioId: Number(req.headers['x-user-id'] || body.atualizadoPorUsuarioId || 1),
        correlationId: req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      });
      return res.status(200).json({ ok: true, ...result });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao salvar configuracao fiscal.' });
    }
  });

  const ADMIN_CREATION_ROLES = new Set(['admin_master', 'super_admin', 'company_owner']);
  const isAuthenticatedAdminRequest = (req: express.Request): boolean => {
    const role = String(req.headers['x-user-role'] || '')
      .trim()
      .toLowerCase();
    const actorId = Number(req.headers['x-user-id'] || 0);
    return Number.isInteger(actorId) && actorId > 0 && ADMIN_CREATION_ROLES.has(role);
  };

  // ---- Identidade Global do Trabalhador & Multi-Vinculo (criacao restrita a administradores autenticados) ----
  app.post('/governanca/trabalhadores/registrar', async (req, res) => {
    if (!isAuthenticatedAdminRequest(req)) {
      return res.status(403).json({
        ok: false,
        codigo: 'CADASTRO_PUBLICO_DESATIVADO',
        erro: 'Apenas administradores autenticados podem cadastrar novos usuarios internamente.'
      });
    }
    try {
      const body = req.body || {};
      const worker = await service.registerGlobalWorkerAccount({
        workerId: body.workerId,
        nome: String(body.nome || ''),
        email: String(body.email || ''),
        cpf: body.cpf,
        telefone: body.telefone,
        areaPrincipal: body.areaPrincipal,
        correlationId: req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      });
      return res.status(201).json({
        ok: true,
        worker,
        contexts: service.getWorkerContexts(worker.workerId)
      });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao cadastrar trabalhador.' });
    }
  });

  app.post('/governanca/empresas/registrar', async (req, res) => {
    if (!isAuthenticatedAdminRequest(req)) {
      return res.status(403).json({
        ok: false,
        codigo: 'CADASTRO_PUBLICO_DESATIVADO',
        erro: 'Apenas administradores autenticados podem cadastrar novas empresas internamente.'
      });
    }
    try {
      const body = req.body || {};
      const company = await service.registerCompanyWithCnpj({
        companyId: Number(body.companyId || body.empresa_id || req.headers['x-tenant-id'] || 0),
        cnpj: String(body.cnpj || ''),
        nomeFantasia: String(body.nomeFantasia || body.nome || ''),
        businessSegment: body.businessSegment,
        correlationId: req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      });
      return res.status(201).json({ ok: true, empresa: company });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao registrar empresa.' });
    }
  });

  app.get('/governanca/sincronizacoes-retroativas', (req, res) => {
    const entityId = req.query.entityId ? String(req.query.entityId) : undefined;
    return res.json({ ok: true, sincronizacoes: service.listRetroactiveSyncLogs(entityId) });
  });

  app.get('/governanca/trabalhadores/:workerId/contextos', (req, res) => {
    try {
      const contexts = service.getWorkerContexts(String(req.params.workerId || ''));
      return res.json({ ok: true, ...contexts });
    } catch (err: unknown) {
      return res.status(404).json({ erro: err instanceof Error ? err.message : 'Trabalhador nao encontrado.' });
    }
  });

  app.post('/governanca/trabalhadores/:workerId/vinculos', (req, res) => {
    try {
      const body = req.body || {};
      const membership = service.upsertWorkerMembershipManual({
        workerId: String(req.params.workerId || ''),
        companyId: Number(body.companyId || body.empresa_id || 0),
        companyName: String(body.companyName || ''),
        contractType: body.contractType,
        cargo: String(body.cargo || ''),
        allowedModules: Array.isArray(body.allowedModules) ? body.allowedModules : [],
        status: body.status
      });
      return res.status(201).json({ ok: true, membership });
    } catch (err: unknown) {
      return res.status(400).json({ erro: err instanceof Error ? err.message : 'Erro ao vincular trabalhador.' });
    }
  });

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isMain) {
  const db = new GovernancaDatabase(DB_PATH);
  const broker = new GovernancaDurableBrokerClient(BROKER_DIR);
  const service = new GovernancaService(db, broker);
  const app = createGovernancaApp(service);

  await service.start();
  const server = app.listen(PORT, () => {
    console.log(`[governanca-service] Ativo de forma independente na porta ${PORT}`);
  });

  const shutdown = async () => {
    await service.stop();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}
