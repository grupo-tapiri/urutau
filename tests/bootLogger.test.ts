import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBootLogEntry,
  sanitizeLogPayload,
  sanitizeString
} from '../server/infra/bootLogger.ts';

describe('bootLogger (LGPD e redacao de credenciais)', () => {
  it('redige completamente DATABASE_URL e GOOGLE_DRIVE_PRIVATE_KEY na saida JSON', () => {
    const fakeDbUrl = 'postgres://postgres:senhaSuperSecreta123@urutau-db:5432/urutau_prod';
    const fakePrivateKey = [
      '-----BEGIN PRIVATE KEY-----',
      'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC',
      'SUPERSECRETMATERIAL99999999999999999999999999999999',
      '-----END PRIVATE KEY-----'
    ].join('\n');

    const entry = buildBootLogEntry(
      'ERROR',
      'database',
      `Falha ao conectar em ${fakeDbUrl} usando chave ${fakePrivateKey}`,
      {
        tenant_id: 'tenant_01',
        database_url: fakeDbUrl,
        GOOGLE_DRIVE_PRIVATE_KEY: fakePrivateKey,
        nested: {
          password: 'minha-senha-secreta',
          cpf: '123.456.789-00',
          email: 'cliente@empresa.com',
          phone: '+5591999990000',
          authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig',
          safeField: 'urutau-erp'
        },
        error: new Error(`Connection error for ${fakeDbUrl}`)
      }
    );

    const serialized = JSON.stringify(entry);

    assert.equal(serialized.includes('senhaSuperSecreta123'), false);
    assert.equal(serialized.includes('SUPERSECRETMATERIAL'), false);
    assert.equal(serialized.includes('minha-senha-secreta'), false);
    assert.equal(serialized.includes('123.456.789-00'), false);
    assert.equal(serialized.includes('cliente@empresa.com'), false);
    assert.equal(serialized.includes('+5591999990000'), false);
    assert.equal(serialized.includes('eyJhbGciOiJIUzI1NiJ9'), false);

    assert.equal(entry.severity, 'ERROR');
    assert.equal(entry.boot_stage, 'database');
    assert.equal(entry.tenant_id, 'tenant_01');
    assert.ok(entry.message.includes('postgres://[REDIGIDO]@urutau-db:5432/urutau_prod'));
    assert.ok(entry.message.includes('[REDIGIDO]'));

    const details = entry.details as Record<string, any>;
    assert.equal(details.database_url, '[REDIGIDO]');
    assert.equal(details.GOOGLE_DRIVE_PRIVATE_KEY, '[REDIGIDO]');
    assert.equal(details.nested.password, '[REDIGIDO]');
    assert.equal(details.nested.cpf, '[REDIGIDO]');
    assert.equal(details.nested.email, '[REDIGIDO]');
    assert.equal(details.nested.phone, '[REDIGIDO]');
    assert.equal(details.nested.authorization, '[REDIGIDO]');
    assert.equal(details.nested.safeField, 'urutau-erp');
    assert.equal(
      details.error.message,
      'Connection error for postgres://[REDIGIDO]@urutau-db:5432/urutau_prod'
    );
  });

  it('sanitiza strings postgresql:// e referencias circulares sem erro', () => {
    const cleaned = sanitizeString('postgresql://admin:pass!@#45@10.0.0.5:5432/erp');
    assert.equal(cleaned, 'postgresql://[REDIGIDO]@10.0.0.5:5432/erp');

    const cyclic: Record<string, unknown> = { token: 'abc123', ok: true };
    cyclic.self = cyclic;
    const sanitized = sanitizeLogPayload(cyclic) as Record<string, unknown>;
    assert.equal(sanitized.token, '[REDIGIDO]');
    assert.equal(sanitized.ok, true);
    assert.equal(sanitized.self, '[Circular]');
  });
});
