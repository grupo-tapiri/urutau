import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import test from 'node:test';
import { execFileSync } from 'node:child_process';

import { app as webShellApp } from '../server.ts';
import { isBlockedHiddenOrSensitivePath } from '../packages/shared-events/src/httpHardening.ts';

import { PdvDatabase } from '../services/pdv-service/src/db/pdvDatabase.ts';
import { PdvDurableBrokerClient } from '../services/pdv-service/src/infra/brokerClient.ts';
import { PdvService } from '../services/pdv-service/src/pdvService.ts';
import { createPdvApp } from '../services/pdv-service/src/index.ts';

import { EstoqueDatabase } from '../services/estoque-service/src/db/estoqueDatabase.ts';
import { EstoqueDurableBrokerClient } from '../services/estoque-service/src/infra/brokerClient.ts';
import { EstoqueService } from '../services/estoque-service/src/estoqueService.ts';
import { createEstoqueApp } from '../services/estoque-service/src/index.ts';

import { CaixaDatabase } from '../services/caixa-service/src/db/caixaDatabase.ts';
import { CaixaDurableBrokerClient } from '../services/caixa-service/src/infra/brokerClient.ts';
import { CaixaService } from '../services/caixa-service/src/caixaService.ts';
import { createCaixaApp } from '../services/caixa-service/src/index.ts';

import { EscalaDatabase } from '../services/escala-service/src/db/escalaDatabase.ts';
import { EscalaDurableBrokerClient } from '../services/escala-service/src/infra/brokerClient.ts';
import { EscalaService } from '../services/escala-service/src/escalaService.ts';
import { createEscalaApp } from '../services/escala-service/src/index.ts';

import { ReservasDatabase } from '../services/reservas-service/src/db/reservasDatabase.ts';
import { ReservasDurableBrokerClient } from '../services/reservas-service/src/infra/brokerClient.ts';
import { ReservasService } from '../services/reservas-service/src/reservasService.ts';
import { createReservasApp } from '../services/reservas-service/src/index.ts';

import { RhDatabase } from '../services/rh-service/src/db/rhDatabase.ts';
import { RhDurableBrokerClient } from '../services/rh-service/src/infra/brokerClient.ts';
import { RhService } from '../services/rh-service/src/rhService.ts';
import { createRhApp } from '../services/rh-service/src/index.ts';

import { GovernancaDatabase } from '../services/governanca-service/src/db/governancaDatabase.ts';
import { GovernancaDurableBrokerClient } from '../services/governanca-service/src/infra/brokerClient.ts';
import { GovernancaService } from '../services/governanca-service/src/governancaService.ts';
import { createGovernancaApp } from '../services/governanca-service/src/index.ts';

import { FiscalDatabase } from '../services/fiscal-service/src/db/fiscalDatabase.ts';
import { FiscalDurableBrokerClient } from '../services/fiscal-service/src/infra/brokerClient.ts';
import { FiscalService } from '../services/fiscal-service/src/fiscalService.ts';
import { createFiscalApp } from '../services/fiscal-service/src/index.ts';

import { AgendamentoDatabase } from '../services/agendamento-service/src/db/agendamentoDatabase.ts';
import { AgendamentoDurableBrokerClient } from '../services/agendamento-service/src/infra/brokerClient.ts';
import { AgendamentoService } from '../services/agendamento-service/src/agendamentoService.ts';
import { createAgendamentoApp } from '../services/agendamento-service/src/index.ts';

import { TalentosDatabase } from '../services/talentos-service/src/db/talentosDatabase.ts';
import { TalentosDurableBrokerClient } from '../services/talentos-service/src/infra/brokerClient.ts';
import { TalentosService } from '../services/talentos-service/src/talentosService.ts';
import { createTalentosApp } from '../services/talentos-service/src/index.ts';

import { ParceirosDatabase } from '../services/parceiros-service/src/db/parceirosDatabase.ts';
import { ParceirosDurableBrokerClient } from '../services/parceiros-service/src/infra/brokerClient.ts';
import { ParceirosService } from '../services/parceiros-service/src/parceirosService.ts';
import { createParceirosApp } from '../services/parceiros-service/src/index.ts';

import { ComprasDatabase } from '../services/compras-service/src/db/comprasDatabase.ts';
import { ComprasDurableBrokerClient } from '../services/compras-service/src/infra/brokerClient.ts';
import { ComprasService } from '../services/compras-service/src/comprasService.ts';
import { createComprasApp } from '../services/compras-service/src/index.ts';

const ROOT_DIR = process.cwd();

function rawHttpGet(port: number, rawPath: string): Promise<{ status: number; headers: http.IncomingHttpHeaders }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method: 'GET',
        path: rawPath
      },
      (res) => {
        res.resume();
        res.on('end', () => resolve({ status: res.statusCode || 0, headers: res.headers }));
      }
    );
    req.on('error', reject);
    req.end();
  });
}

test('1. Bloqueio de .env, .env.* e *.pfx no .dockerignore raiz e em todos os services/*', () => {
  const servicesDir = path.join(ROOT_DIR, 'services');
  const serviceFolders = fs
    .readdirSync(servicesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

  assert.ok(serviceFolders.length >= 12, 'Deve validar todos os microsservicos em services/*');

  const dockerignorePaths = [
    path.join(ROOT_DIR, '.dockerignore'),
    ...serviceFolders.map((name) => path.join(servicesDir, name, '.dockerignore'))
  ];

  for (const filePath of dockerignorePaths) {
    assert.ok(fs.existsSync(filePath), `.dockerignore obrigatorio ausente em ${filePath}`);
    const content = fs.readFileSync(filePath, 'utf-8');
    assert.match(content, /(^|\n)\.env(\n|$)/, `.env deve estar listado em ${filePath}`);
    assert.match(content, /(^|\n)\.env\.\*(\n|$)/, `.env.* deve estar listado em ${filePath}`);
    assert.match(content, /(^|\n)\*\.pfx(\n|$)/, `*.pfx deve estar listado em ${filePath}`);
  }

  // Garante que src/data/ (ex.: src/data/urutauConstitution.ts) nunca seja bloqueado no Docker ou no Git
  const rootDockerignore = fs.readFileSync(path.join(ROOT_DIR, '.dockerignore'), 'utf-8');
  const rootGitignore = fs.readFileSync(path.join(ROOT_DIR, '.gitignore'), 'utf-8');
  assert.doesNotMatch(rootDockerignore, /(^|\n)\*\*\/data\/?(\n|$)/, '.dockerignore raiz nao pode bloquear **/data (bloqueia src/data/)');
  assert.doesNotMatch(rootGitignore, /(^|\n)data\/?(\n|$)/, '.gitignore raiz nao pode bloquear data/ sem barra inicial (bloqueia src/data/)');
  assert.match(rootDockerignore, /(^|\n)!src\/data\/(\n|$)/, '.dockerignore raiz deve liberar explicitamente !src/data/');
  assert.match(rootGitignore, /(^|\n)!src\/data\/(\n|$)/, '.gitignore raiz deve liberar explicitamente !src/data/');
  assert.ok(
    fs.existsSync(path.join(ROOT_DIR, 'src/data/urutauConstitution.ts')),
    'src/data/urutauConstitution.ts deve existir com capitalizacao exata'
  );
});

test('2. Deteccao de caminhos ocultos, URL-encoded, double-encoded e certificados (.pfx)', () => {
  const blockedPayloads = [
    '/.env',
    '/.env.production',
    '/.ENV',
    '/%2eenv',
    '/%252eenv',
    '/.git/config',
    '/.git/HEAD',
    '/%2egit/config',
    '/api/.env',
    '/static/.htaccess',
    '/certificado.pfx',
    '/fiscal/a1.PFX',
    '/..%2f.env',
    '/.DS_Store',
    '/%E0%A4%A'
  ];

  for (const payload of blockedPayloads) {
    assert.equal(
      isBlockedHiddenOrSensitivePath(payload),
      true,
      `Payload malicioso deveria ser bloqueado: ${payload}`
    );
  }

  assert.equal(isBlockedHiddenOrSensitivePath('/health'), false);
  assert.equal(isBlockedHiddenOrSensitivePath('/api/v1/status'), false);
  assert.equal(isBlockedHiddenOrSensitivePath('/node_modules/.vite/deps/react.js', { allowViteDevDeps: true }), false);
  assert.equal(isBlockedHiddenOrSensitivePath('/node_modules/.vite/deps/react.js', { allowViteDevDeps: false }), true);
  assert.equal(isBlockedHiddenOrSensitivePath('/node_modules/.vite/../../.env', { allowViteDevDeps: true }), true);
});

test('3. Middleware HTTP de primeira linha + ocultacao de X-Powered-By em server.ts e em todos os 12 microsservicos', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'urutau-hardening-http-'));
  const brokerDir = path.join(tmpDir, 'broker');

  const apps: Array<{ name: string; app: any }> = [
    { name: 'web-shell (server.ts)', app: webShellApp },
    {
      name: 'pdv-service',
      app: createPdvApp(new PdvService(new PdvDatabase(path.join(tmpDir, 'pdv.json')), new PdvDurableBrokerClient(brokerDir, 50)))
    },
    {
      name: 'estoque-service',
      app: createEstoqueApp(new EstoqueService(new EstoqueDatabase(path.join(tmpDir, 'est.json')), new EstoqueDurableBrokerClient(brokerDir, 50)))
    },
    {
      name: 'caixa-service',
      app: createCaixaApp(new CaixaService(new CaixaDatabase(path.join(tmpDir, 'cx.json')), new CaixaDurableBrokerClient(brokerDir, 50)))
    },
    {
      name: 'escala-service',
      app: createEscalaApp(new EscalaService(new EscalaDatabase(path.join(tmpDir, 'esc.json')), new EscalaDurableBrokerClient(brokerDir, 50)))
    },
    {
      name: 'reservas-service',
      app: createReservasApp(new ReservasService(new ReservasDatabase(path.join(tmpDir, 'res.json')), new ReservasDurableBrokerClient(brokerDir, 50)))
    },
    {
      name: 'rh-service',
      app: createRhApp(new RhService(new RhDatabase(path.join(tmpDir, 'rh.json')), new RhDurableBrokerClient(brokerDir, 50)))
    },
    {
      name: 'governanca-service',
      app: createGovernancaApp(new GovernancaService(new GovernancaDatabase(path.join(tmpDir, 'gov.json')), new GovernancaDurableBrokerClient(brokerDir, 50)))
    },
    {
      name: 'fiscal-service',
      app: createFiscalApp(new FiscalService(new FiscalDatabase(path.join(tmpDir, 'fis.json')), new FiscalDurableBrokerClient(brokerDir, 50)))
    },
    {
      name: 'agendamento-service',
      app: createAgendamentoApp(new AgendamentoService(new AgendamentoDatabase(path.join(tmpDir, 'agd.json')), new AgendamentoDurableBrokerClient(brokerDir, 50)))
    },
    {
      name: 'talentos-service',
      app: createTalentosApp(new TalentosService(new TalentosDatabase(path.join(tmpDir, 'tal.json')), new TalentosDurableBrokerClient(brokerDir, 50)))
    },
    {
      name: 'parceiros-service',
      app: createParceirosApp(new ParceirosService(new ParceirosDatabase(path.join(tmpDir, 'par.json')), new ParceirosDurableBrokerClient(brokerDir, 50)))
    },
    {
      name: 'compras-service',
      app: createComprasApp(new ComprasService(new ComprasDatabase(path.join(tmpDir, 'cmp.json')), new ComprasDurableBrokerClient(brokerDir, 50)))
    }
  ];

  const probePaths = ['/.env', '/.env.local', '/%2eenv', '/.git/config', '/api/.hidden', '/cert.pfx'];

  try {
    for (const entry of apps) {
      const server = await new Promise<http.Server>((resolve) => {
        const s = entry.app.listen(0, '127.0.0.1', () => resolve(s));
      });
      const address = server.address();
      assert.ok(address && typeof address === 'object');
      const port = address.port;

      try {
        const healthRes = await rawHttpGet(port, '/health');
        assert.equal(healthRes.status, 200, `${entry.name} /health deve responder 200`);
        assert.equal(
          healthRes.headers['x-powered-by'],
          undefined,
          `${entry.name} nao pode expor cabecalho X-Powered-By`
        );

        for (const probe of probePaths) {
          const res = await rawHttpGet(port, probe);
          assert.equal(res.status, 403, `${entry.name} deve rejeitar ${probe} com HTTP 403`);
          assert.equal(
            res.headers['x-powered-by'],
            undefined,
            `${entry.name} nao pode expor X-Powered-By na resposta bloqueada (${probe})`
          );
        }
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('4. Isolamento de portas no docker-compose.microservices.yml e hardening do script UFW/Docker/SSH/Fail2ban', () => {
  const compose = fs.readFileSync(path.join(ROOT_DIR, 'docker-compose.microservices.yml'), 'utf-8');
  assert.doesNotMatch(compose, /^\s*ports\s*:/m, 'docker-compose.microservices.yml nao deve publicar portas em 0.0.0.0');
  assert.match(compose, /^\s*expose\s*:/m, 'docker-compose.microservices.yml deve declarar expose: na rede interna');
  assert.match(compose, /internal:\s*true/, 'Rede interna deve ser marcada como internal: true');
  assert.doesNotMatch(compose, /troque_esta_senha_segura/, 'Nao pode manter senha padrao fraca no compose');

  const scriptPath = path.join(ROOT_DIR, 'scripts/vps-hardening-ssh-ufw.sh');
  const script = fs.readFileSync(scriptPath, 'utf-8');

  // Valida sintaxe bash sem executar comandos destrutivos no host
  execFileSync('bash', ['-n', scriptPath]);

  assert.match(script, /ufw default deny incoming/);
  assert.match(script, /ufw default allow outgoing/);
  assert.match(script, /ufw allow 80\/tcp/);
  assert.match(script, /ufw allow 443\/tcp/);
  assert.match(script, /DOCKER-USER/);
  assert.match(script, /\/etc\/ufw\/after\.rules/);
  assert.match(script, /PasswordAuthentication no/);
  assert.match(script, /PermitRootLogin prohibit-password/);
  assert.match(script, /PubkeyAuthentication yes/);
  assert.match(script, /authorized_keys/);
  assert.match(script, /fail2ban/);
});

test('5. Prontidao de deploy isolado (Easypanel/Docker) para todos os 12 microsservicos em services/*', () => {
  const servicesDir = path.join(ROOT_DIR, 'services');
  const serviceFolders = fs
    .readdirSync(servicesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  assert.equal(serviceFolders.length, 12, 'Todos os 12 microsservicos devem existir em services/*');

  for (const svc of serviceFolders) {
    const svcDir = path.join(servicesDir, svc);
    const dockerfile = fs.readFileSync(path.join(svcDir, 'Dockerfile'), 'utf-8');
    const dockerignore = fs.readFileSync(path.join(svcDir, '.dockerignore'), 'utf-8');
    const pkg = JSON.parse(fs.readFileSync(path.join(svcDir, 'package.json'), 'utf-8'));

    // Dockerfile deve usar caminhos relativos sem prefixo services/<svc>/ e sem packages/shared-events
    assert.match(dockerfile, /^WORKDIR \/app$/m, `${svc}/Dockerfile deve usar WORKDIR /app`);
    assert.match(dockerfile, /^COPY package\*\.json \.\/$/m, `${svc}/Dockerfile deve copiar package*.json relativamente`);
    assert.match(dockerfile, /^COPY src \.\/src$/m, `${svc}/Dockerfile deve copiar src relativamente`);
    assert.doesNotMatch(dockerfile, /^COPY\s+services\//m, `${svc}/Dockerfile nao pode usar prefixo services/ no COPY`);
    assert.doesNotMatch(dockerfile, /^WORKDIR\s+\/app\/services\//m, `${svc}/Dockerfile nao pode usar WORKDIR /app/services/`);
    assert.doesNotMatch(dockerfile, /packages\/shared-events/, `${svc}/Dockerfile nao pode copiar packages/shared-events`);

    // package.json deve manter express e tsx em dependencies
    assert.ok(pkg.dependencies?.express, `${svc}/package.json deve declarar express em dependencies`);
    assert.ok(pkg.dependencies?.tsx, `${svc}/package.json deve declarar tsx em dependencies`);

    // .dockerignore nao pode bloquear src/ ou package.json
    const ignoredLines = dockerignore
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
    assert.ok(!ignoredLines.includes('src') && !ignoredLines.includes('src/'), `${svc}/.dockerignore nao pode ignorar src/`);
    assert.ok(
      !ignoredLines.includes('package.json') && !ignoredLines.includes('package*.json'),
      `${svc}/.dockerignore nao pode ignorar package.json`
    );

    // Nenhum arquivo em src/ pode importar fora da pasta do servico (../../../ ou packages/shared-events)
    const walkTs = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walkTs(full);
        else if (entry.name.endsWith('.ts')) {
          const content = fs.readFileSync(full, 'utf-8');
          assert.doesNotMatch(
            content,
            /from\s+['"]\.\.\/\.\.\/\.\.\//,
            `${path.relative(ROOT_DIR, full)} nao pode ter imports escapando da pasta do servico`
          );
        }
      }
    };
    walkTs(path.join(svcDir, 'src'));
  }
});

function rawHttpRequest(
  port: number,
  method: string,
  rawPath: string,
  body?: Record<string, unknown>,
  headers: Record<string, string> = {}
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : '';
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path: rawPath,
        headers: {
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(payload)) } : {}),
          ...headers
        }
      },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => resolve({ status: res.statusCode || 0, body: data }));
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test('6. Bloqueio de auto-cadastro publico (HTTP 403) no server.ts e no governanca-service', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'urutau-auth-block-'));
  const brokerDir = path.join(tmpDir, 'broker');

  const webServer = await new Promise<http.Server>((resolve) => {
    const s = webShellApp.listen(0, '127.0.0.1', () => resolve(s));
  });
  const govApp = createGovernancaApp(
    new GovernancaService(new GovernancaDatabase(path.join(tmpDir, 'gov.json')), new GovernancaDurableBrokerClient(brokerDir, 50))
  );
  const govServer = await new Promise<http.Server>((resolve) => {
    const s = govApp.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const webAddr = webServer.address();
    const govAddr = govServer.address();
    assert.ok(webAddr && typeof webAddr === 'object');
    assert.ok(govAddr && typeof govAddr === 'object');

    for (const signupPath of ['/register', '/signup', '/api/auth/register', '/api/auth/signup', '/api/erp/onboarding-empresario']) {
      const res = await rawHttpRequest(webAddr.port, 'POST', signupPath, { nome: 'Teste' });
      assert.equal(res.status, 403, `web-shell deve bloquear ${signupPath} com HTTP 403`);
    }

    for (const govBlockedPath of ['/register', '/signup', '/api/auth/register', '/api/auth/signup']) {
      const res = await rawHttpRequest(govAddr.port, 'POST', govBlockedPath, { nome: 'Teste' });
      assert.equal(res.status, 403, `governanca-service deve bloquear ${govBlockedPath} com HTTP 403`);
    }

    // Sem cabecalhos administrativos autenticados, registrar trabalhador/empresa deve retornar 403
    const unauthWorker = await rawHttpRequest(govAddr.port, 'POST', '/governanca/trabalhadores/registrar', {
      nome: 'Sem Admin',
      cpf: '11122233344',
      telefone: '11999990000'
    });
    assert.equal(unauthWorker.status, 403, 'governanca-service deve exigir admin autenticado para registrar trabalhador');

    const unauthCompany = await rawHttpRequest(govAddr.port, 'POST', '/governanca/empresas/registrar', {
      razao_social: 'Empresa Teste',
      nome_fantasia: 'Teste',
      cnpj: '12345678000199'
    });
    assert.equal(unauthCompany.status, 403, 'governanca-service deve exigir admin autenticado para registrar empresa');

    // Com cabecalhos administrativos autenticados, a criacao interna continua funcionando
    const authWorker = await rawHttpRequest(
      govAddr.port,
      'POST',
      '/governanca/trabalhadores/registrar',
      {
        nome: 'Colaborador Admin',
        email: 'colaborador@empresa.com',
        cpf: '11122233344',
        telefone: '11999990000'
      },
      { 'x-user-role': 'admin_master', 'x-user-id': '1' }
    );
    assert.equal(authWorker.status, 201, 'governanca-service deve permitir criacao interna por admin autenticado');
  } finally {
    await new Promise<void>((resolve) => webServer.close(() => resolve()));
    await new Promise<void>((resolve) => govServer.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('7. Remocao total de logos estaticas, paineis e uploads de logo', async () => {
  const removedPaths = [
    'public/favicon.svg',
    'public/icons/icon.svg',
    'src/server/services/dynamicBrandingService.ts',
    'src/components/DynamicBrandingUploadPanel.tsx',
    'src/shared/hooks/useDynamicBranding.ts'
  ];

  for (const rel of removedPaths) {
    assert.equal(fs.existsSync(path.join(ROOT_DIR, rel)), false, `${rel} deveria ter sido removido`);
  }

  const { normalizeUploadAssetType } = await import('../src/server/services/hybridStorageService.ts');
  assert.equal(normalizeUploadAssetType('brand_logo'), null, 'brand_logo nao pode ser aceito no storage');
  assert.equal(normalizeUploadAssetType('logo'), null, 'logo nao pode ser aceito no storage');
  assert.equal(normalizeUploadAssetType('company_logo'), null, 'company_logo nao pode ser aceito no storage');
  assert.equal(normalizeUploadAssetType('global_logo'), null, 'global_logo nao pode ser aceito no storage');
  assert.equal(normalizeUploadAssetType('menu_photo'), 'product_photo', 'uploads operacionais continuam validos');
});

