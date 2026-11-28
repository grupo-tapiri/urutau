import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { TransactionalPostgresEngine } from '../src/server/db/postgresEngine.ts';

function listMigrationFilenames(): string[] {
  const migrationsDir = path.resolve(process.cwd(), 'migrations');
  return fs
    .readdirSync(migrationsDir)
    .filter((f) => /^\d{3}_.+\.sql$/i.test(f))
    .sort((a, b) => a.localeCompare(b));
}

function attachMockPool(
  engine: TransactionalPostgresEngine,
  options: {
    initialApplied?: Array<{
      version: string;
      filename: string;
      checksum_sha256: string;
      applied_at_utc: string;
    }>;
    readOnly?: boolean;
  }
) {
  const applied = [...(options.initialApplied || [])];
  const executedSql: string[] = [];
  let tableCreated = applied.length > 0;

  const runQuery = async (sql: string, params: unknown[] = []) => {
    const trimmed = sql.trim();
    executedSql.push(trimmed);

    if (trimmed === 'SELECT 1') {
      return { rows: [{ '?column?': 1 }], rowCount: 1 };
    }

    if (trimmed.startsWith('BEGIN') || trimmed.startsWith('COMMIT') || trimmed.startsWith('ROLLBACK')) {
      return { rows: [], rowCount: 0 };
    }

    if (trimmed.includes('CREATE TABLE IF NOT EXISTS schema_migrations')) {
      if (options.readOnly) {
        const err: any = new Error(
          'permission denied for schema public on postgres://staging_readonly:secret123@urutau_urutau-db:5432/urutau'
        );
        err.code = '42501';
        throw err;
      }
      tableCreated = true;
      return { rows: [], rowCount: 0 };
    }

    if (trimmed.includes('FROM schema_migrations WHERE filename = $1')) {
      const target = String(params[0] || '');
      const found = applied.filter((row) => row.filename === target);
      return { rows: found, rowCount: found.length };
    }

    if (trimmed.includes('FROM schema_migrations WHERE version = $1')) {
      const target = String(params[0] || '');
      const found = applied.filter((row) => row.version === target);
      return { rows: found, rowCount: found.length };
    }

    if (trimmed.includes('FROM schema_migrations ORDER BY version ASC')) {
      if (!tableCreated) {
        const err: any = new Error('relation "schema_migrations" does not exist');
        err.code = '42P01';
        throw err;
      }
      return { rows: [...applied], rowCount: applied.length };
    }

    if (trimmed.startsWith('INSERT INTO schema_migrations')) {
      if (options.readOnly) {
        const err: any = new Error('permission denied for table schema_migrations');
        err.code = '42501';
        throw err;
      }
      applied.push({
        version: String(params[0]),
        filename: String(params[1]),
        checksum_sha256: String(params[2]),
        applied_at_utc: new Date().toISOString()
      });
      return { rows: [], rowCount: 1 };
    }

    return { rows: [], rowCount: 0 };
  };

  const mockPool = {
    query: runQuery,
    connect: async () => ({
      query: runQuery,
      release: () => {}
    }),
    on: () => {},
    end: async () => {}
  };

  (engine as any).pool = mockPool;
  return { applied, executedSql };
}

test('TransactionalPostgresEngine.ensureReady completes migrations without self-deadlock on initPromise', async () => {
  const engine = new TransactionalPostgresEngine(
    'postgres://postgres:supersecret@urutau_urutau-db:5432/urutau?sslmode=disable'
  );
  const { applied } = attachMockPool(engine, { readOnly: false });
  const expectedFiles = listMigrationFilenames();

  const ready = await Promise.race<boolean | 'DEADLOCK'>([
    engine.ensureReady(),
    new Promise<'DEADLOCK'>((resolve) => setTimeout(() => resolve('DEADLOCK'), 2000))
  ]);

  assert.equal(ready, true);
  assert.equal(engine.isReady(), true);
  assert.equal(applied.length, expectedFiles.length);

  const listed = await engine.listAppliedMigrations();
  assert.equal(listed.length, expectedFiles.length);

  await engine.close();
});

test('TransactionalPostgresEngine.ensureReady succeeds with zero DDL writes for staging_readonly when migrations are already applied', async () => {
  const expectedFiles = listMigrationFilenames();
  const preApplied = expectedFiles.map((filename, idx) => ({
    version: String(idx + 1).padStart(3, '0'),
    filename,
    checksum_sha256: 'preapplied',
    applied_at_utc: new Date().toISOString()
  }));

  const engine = new TransactionalPostgresEngine(
    'postgres://staging_readonly:secret@urutau_urutau-db:5432/urutau?sslmode=disable'
  );
  const { executedSql } = attachMockPool(engine, {
    initialApplied: preApplied,
    readOnly: true
  });

  const ready = await engine.ensureReady();
  assert.equal(ready, true);
  assert.equal(engine.isReady(), true);
  assert.equal(
    executedSql.some((sql) => sql.includes('CREATE TABLE') || sql.includes('INSERT INTO')),
    false
  );

  await engine.close();
});

test('TransactionalPostgresEngine records sanitized 42501 read-only permission error when staging_readonly encounters unapplied migrations', async () => {
  const engine = new TransactionalPostgresEngine(
    'postgres://staging_readonly:secret123@urutau_urutau-db:5432/urutau?sslmode=disable'
  );
  attachMockPool(engine, {
    initialApplied: [],
    readOnly: true
  });

  const ready = await engine.ensureReady();
  assert.equal(ready, false);
  assert.equal(engine.getLastErrorCode(), '42501');
  assert.equal(engine.isReadOnlyPermissionError(), true);
  const sanitizedMsg = engine.getLastError() || '';
  assert.equal(sanitizedMsg.includes('secret123'), false);

  await engine.close();
});
