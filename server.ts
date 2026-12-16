import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';
import { applyHttpSecurityHardening } from './packages/shared-events/src/httpHardening.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * URUTAU ERP — SHELL DE FRONTEND DESCENTRALIZADO (ZERO MONOLITO, ZERO MAESTRO).
 *
 * Este arquivo NAO contem regras de negocio, NAO acessa bancos de dados,
 * NAO orquestra eventos e NAO concentra dominios compartilhados.
 *
 * Todos os dominios operam como containers autonomos e isolados em `services/*`:
 *  - pdv-service        (:4001)
 *  - estoque-service    (:4002)
 *  - caixa-service      (:4003)
 *  - escala-service     (:4004)
 *  - reservas-service   (:4005)
 *  - rh-service         (:4006)
 *  - governanca-service (:4007)
 */
export const app = express();
// Blindagem HTTP na primeira linha: oculta X-Powered-By e bloqueia /.env, /.git, dotfiles e .pfx
applyHttpSecurityHardening(app, {
  allowViteDevDeps: process.env.NODE_ENV !== 'production'
});

app.get('/health', (_req: Request, res: Response) => {
  res.json({
    service: 'urutau-web-shell',
    architecture: 'decentralized-event-driven-microservices',
    monolithActive: false,
    status: 'ok',
    timestamp: new Date().toISOString()
  });
});

// Bloqueio definitivo de rotas publicas de auto-cadastro (apenas administradores autenticados criam contas)
app.all(
  [
    '/register',
    '/signup',
    '/cadastro',
    '/api/register',
    '/api/signup',
    '/api/auth/register',
    '/api/auth/signup',
    '/api/erp/onboarding-empresario'
  ],
  (_req: Request, res: Response) => {
    res.status(403).json({
      ok: false,
      codigo: 'CADASTRO_PUBLICO_DESATIVADO',
      erro: 'O auto-cadastro publico esta desativado. Novos usuarios so podem ser criados internamente por administradores autenticados.'
    });
  }
);


export async function startWebShell(): Promise<void> {
  const port = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa'
    });

    app.use((req, res, next) => {
      if (req.path === '/@vite/client') {
        void vite
          .transformRequest('/@vite/client')
          .then((transformed) => {
            if (transformed && typeof transformed.code === 'string') {
              const safeCode = transformed.code.replace(
                'transport.connect(createHMRHandler(handleMessage));',
                'void 0;'
              );
              res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
              res.setHeader('Cache-Control', 'no-cache');
              res.status(200).send(safeCode);
              return;
            }
            vite.middlewares(req, res, next);
          })
          .catch(() => vite.middlewares(req, res, next));
        return;
      }
      return vite.middlewares(req, res, next);
    });
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath, { dotfiles: 'deny' }));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`[urutau-web-shell] Frontend SPA ativo na porta ${port} (arquitetura 100% descentralizada).`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

if (process.env.NODE_ENV !== 'test') {
  void startWebShell();
}
