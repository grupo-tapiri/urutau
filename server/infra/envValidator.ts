export interface ValidatedEnv {
  port: number;
  databaseUrl: string;
}

export function validatePort(rawPort: string | undefined): number {
  const trimmed = String(rawPort ?? '').trim();
  if (!trimmed) {
    return 3000;
  }

  if (!/^\d+$/.test(trimmed)) {
    throw new Error('Variavel de ambiente PORT invalida: deve ser um numero inteiro entre 1 e 65535.');
  }

  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error('Variavel de ambiente PORT fora do intervalo permitido (1-65535).');
  }

  return parsed;
}

function extractCliPort(argv: readonly string[]): string | undefined {
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if ((token === '--port' || token === '-p') && i + 1 < argv.length) {
      return argv[i + 1];
    }
    if (token.startsWith('--port=')) {
      return token.slice('--port='.length);
    }
  }
  return undefined;
}

export function resolveListenPort(
  env: NodeJS.ProcessEnv = process.env,
  argv: readonly string[] = []
): number {
  const cliPort = extractCliPort(argv);
  if (cliPort !== undefined && cliPort.trim().length > 0) {
    return validatePort(cliPort);
  }

  const rawPort = String(env.PORT ?? '').trim();
  const nginxPort = String(env.NGINX_PORT ?? '').trim();
  const defaultAppPort = String(env.DEFAULT_APP_PORT ?? '').trim();
  if (rawPort && nginxPort && rawPort === nginxPort && defaultAppPort) {
    return validatePort(defaultAppPort);
  }

  return validatePort(env.PORT);
}

export function validateRequiredEnv(
  env: NodeJS.ProcessEnv = process.env,
  argv: readonly string[] = []
): ValidatedEnv {
  const rawDbUrl = String(env.DATABASE_URL ?? '').trim();
  if (!rawDbUrl) {
    throw new Error('Variavel de ambiente obrigatoria DATABASE_URL ausente ou vazia.');
  }

  if (!rawDbUrl.startsWith('postgres://') && !rawDbUrl.startsWith('postgresql://')) {
    throw new Error(
      'Variavel de ambiente DATABASE_URL invalida: deve iniciar com postgres:// ou postgresql://.'
    );
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawDbUrl);
  } catch {
    throw new Error(
      'Variavel de ambiente DATABASE_URL malformada: formato de URI PostgreSQL invalido.'
    );
  }

  if (!parsedUrl.hostname) {
    throw new Error('Variavel de ambiente DATABASE_URL invalida: hostname ausente.');
  }

  const port = resolveListenPort(env, argv);

  return {
    port,
    databaseUrl: rawDbUrl
  };
}
