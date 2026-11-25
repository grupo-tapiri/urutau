import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import {
  createHealthRouter,
  resetSubsystemsHealth,
  setSubsystemHealth
} from '../server/infra/healthMonitor.ts';

async function requestHealthEndpoint(
  router: express.Router,
  path: '/health' | '/api/health'
): Promise<{ status: number; body: any }> {
  const app = express();
  app.use(router);

  return new Promise((resolve, reject) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', async () => {
      try {
        const addr = server.address();
        if (!addr || typeof addr !== 'object') {
          throw new Error('Falha ao obter porta de teste.');
        }
        const resp = await fetch(`http://127.0.0.1:${addr.port}${path}`);
        const body = await resp.json();
        resolve({ status: resp.status, body });
      } catch (err) {
        reject(err);
      } finally {
        server.close();
      }
    });
  });
}

describe('healthMonitor (/health e /api/health)', () => {
  beforeEach(() => {
    resetSubsystemsHealth();
  });

  it('retorna 200 com status ok quando banco e subsistemas estao saudaveis', async () => {
    setSubsystemHealth('storage', 'ok');
    setSubsystemHealth('backup_worker', 'ok');

    const router = createHealthRouter(async () => true);
    const resHealth = await requestHealthEndpoint(router, '/health');
    const resApiHealth = await requestHealthEndpoint(router, '/api/health');

    for (const res of [resHealth, resApiHealth]) {
      assert.equal(res.status, 200);
      assert.equal(res.body.status, 'ok');
      assert.equal(res.body.database, 'ok');
      assert.equal(res.body.subsystems.storage.state, 'ok');
      assert.equal(res.body.subsystems.backup_worker.state, 'ok');
      assert.equal(typeof res.body.uptimeSeconds, 'number');
    }
  });

  it('retorna 200 com status degraded quando banco esta saudavel e backup_worker ou storage esta degradado', async () => {
    setSubsystemHealth('storage', 'ok');
    setSubsystemHealth('backup_worker', 'degraded', 'worker_runtime_error');

    const router = createHealthRouter(async () => true);
    const res1 = await requestHealthEndpoint(router, '/health');
    assert.equal(res1.status, 200);
    assert.equal(res1.body.status, 'degraded');
    assert.equal(res1.body.database, 'ok');
    assert.equal(res1.body.subsystems.backup_worker.state, 'degraded');

    setSubsystemHealth('storage', 'degraded', 'EACCES');
    setSubsystemHealth('backup_worker', 'ok');

    const res2 = await requestHealthEndpoint(router, '/api/health');
    assert.equal(res2.status, 200);
    assert.equal(res2.body.status, 'degraded');
    assert.equal(res2.body.database, 'ok');
    assert.equal(res2.body.subsystems.storage.state, 'degraded');
  });

  it('retorna 503 quando a checagem do banco falha ou estoura timeout', async () => {
    setSubsystemHealth('storage', 'ok');
    setSubsystemHealth('backup_worker', 'ok');

    const failingRouter = createHealthRouter(async () => false);
    const resFail = await requestHealthEndpoint(failingRouter, '/health');
    assert.equal(resFail.status, 503);
    assert.equal(resFail.body.status, 'unhealthy');
    assert.equal(resFail.body.database, 'error');

    const throwingRouter = createHealthRouter(async () => {
      throw new Error('ECONNREFUSED postgres://admin:secret@db:5432/app');
    });
    const resThrow = await requestHealthEndpoint(throwingRouter, '/api/health');
    assert.equal(resThrow.status, 503);
    assert.equal(resThrow.body.status, 'unhealthy');
    assert.equal(resThrow.body.database, 'error');
    assert.equal(JSON.stringify(resThrow.body).includes('secret'), false);

    const slowRouter = createHealthRouter(
      () => new Promise<boolean>((resolve) => setTimeout(() => resolve(true), 500)),
      100
    );
    const resTimeout = await requestHealthEndpoint(slowRouter, '/health');
    assert.equal(resTimeout.status, 503);
    assert.equal(resTimeout.body.status, 'unhealthy');
    assert.equal(resTimeout.body.database, 'error');
  });
});
