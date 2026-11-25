import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveListenPort, validateRequiredEnv } from '../server/infra/envValidator.ts';

describe('envValidator (Fail-Fast)', () => {
  it('valida DATABASE_URL e PORT corretamente com default 3000', () => {
    const result = validateRequiredEnv({
      DATABASE_URL: 'postgresql://urutau:segredo@urutau-db:5432/urutau_prod'
    });
    assert.equal(result.port, 3000);
    assert.equal(result.databaseUrl, 'postgresql://urutau:segredo@urutau-db:5432/urutau_prod');

    const customPort = validateRequiredEnv({
      DATABASE_URL: 'postgres://urutau:segredo@localhost:5432/urutau',
      PORT: '8080'
    });
    assert.equal(customPort.port, 8080);
  });

  it('prioriza --port na linha de comando e DEFAULT_APP_PORT quando PORT coincide com NGINX_PORT', () => {
    assert.equal(
      resolveListenPort({ PORT: '8080', NGINX_PORT: '8080', DEFAULT_APP_PORT: '3000' }, []),
      3000
    );
    assert.equal(
      resolveListenPort({ PORT: '8080' }, ['--port', '3000', '--host', '0.0.0.0']),
      3000
    );
    assert.equal(resolveListenPort({ PORT: '8080' }, ['--port=4000']), 4000);
  });

  it('falha explicitamente quando DATABASE_URL esta ausente ou vazia', () => {
    assert.throws(() => validateRequiredEnv({}), /DATABASE_URL/);
    assert.throws(() => validateRequiredEnv({ DATABASE_URL: '   ' }), /DATABASE_URL/);
  });

  it('falha quando DATABASE_URL e malformada sem vazar o valor na mensagem de erro', () => {
    const leakedSecret = 'mysql://root:MinhaSenhaSuperSecreta@db:3306/app';
    assert.throws(
      () => validateRequiredEnv({ DATABASE_URL: leakedSecret }),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.match(err.message, /DATABASE_URL/);
        assert.equal(err.message.includes('MinhaSenhaSuperSecreta'), false);
        assert.equal(err.message.includes(leakedSecret), false);
        return true;
      }
    );

    const malformedPg = 'postgresql://user:OutraSenha@:5432/db';
    assert.throws(
      () => validateRequiredEnv({ DATABASE_URL: malformedPg }),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.equal(err.message.includes('OutraSenha'), false);
        return true;
      }
    );
  });

  it('falha quando PORT e invalida ou fora do intervalo 1-65535', () => {
    const invalidPorts = ['0', '-1', '65536', 'abc', '3000.5'];
    for (const invalidPort of invalidPorts) {
      assert.throws(
        () =>
          validateRequiredEnv({
            DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
            PORT: invalidPort
          }),
        /PORT/
      );
    }
  });
});
