import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  initializeBaseStorageDirectories,
  resolveTenantStoragePath
} from '../server/infra/storagePathResolver.ts';

describe('storagePathResolver', () => {
  it('resolve caminho valido dentro do diretorio isolado do tenant', () => {
    const resolved = resolveTenantStoragePath(
      '/app/uploads/hot-storage',
      'tenant_01',
      'logo.png'
    );
    assert.equal(resolved, path.resolve('/app/uploads/hot-storage', 'tenant_01', 'logo.png'));

    const rootOnly = resolveTenantStoragePath('/app/backups/tenants', 'tenant-42');
    assert.equal(rootOnly, path.resolve('/app/backups/tenants', 'tenant-42'));
  });

  it('rejeita tenantId invalido (path traversal, vazio, espacos e barras)', () => {
    const invalidIds = ['', '   ', '../outro', 'tenant 01', 'tenant/01', 'tenant\\01', '..'];
    for (const invalidId of invalidIds) {
      assert.throws(
        () => resolveTenantStoragePath('/app/uploads/hot-storage', invalidId, 'logo.png'),
        /INVALID_TENANT_ID/
      );
    }
  });

  it('bloqueia tentativas de path traversal no relativePath', () => {
    const maliciousPaths = [
      '../../etc/passwd',
      '../tenant_02/file.sql',
      '/etc/passwd',
      'sub/../../tenant_02/secret.dump',
      'valid.png\0.txt'
    ];
    for (const malicious of maliciousPaths) {
      assert.throws(
        () => resolveTenantStoragePath('/app/uploads/hot-storage', 'tenant_01', malicious),
        /PATH_TRAVERSAL_BLOCKED/
      );
    }
  });

  it('inicializa diretorios validos com status ok e degrada graciosamente sem lancar excecao', async () => {
    const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'urutau-storage-test-'));
    try {
      const okDirs = [
        path.join(tmpBase, 'data'),
        path.join(tmpBase, 'backups', 'tenants'),
        path.join(tmpBase, 'uploads', 'hot-storage')
      ];
      const okResult = await initializeBaseStorageDirectories(okDirs);
      assert.equal(okResult.status, 'ok');
      assert.equal(okResult.failedDirs.length, 0);

      const blockerFile = path.join(tmpBase, 'not-a-dir');
      fs.writeFileSync(blockerFile, 'bloqueio', 'utf8');
      const degradedResult = await initializeBaseStorageDirectories([
        path.join(blockerFile, 'sub')
      ]);
      assert.equal(degradedResult.status, 'degraded');
      assert.equal(degradedResult.failedDirs.length, 1);
    } finally {
      fs.rmSync(tmpBase, { recursive: true, force: true });
    }
  });
});
