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

export function validateRequiredEnv(env: NodeJS.ProcessEnv = process.env): ValidatedEnv {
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

  const port = validatePort(env.PORT);

  return {
    port,
    databaseUrl: rawDbUrl
  };
}
