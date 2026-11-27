export type BootStage =
  | 'env_validation'
  | 'storage_init'
  | 'database'
  | 'http_listen'
  | 'backup_worker'
  | 'shutdown';

export type LogSeverity = 'INFO' | 'WARN' | 'ERROR';

export interface BootLogEntry {
  timestamp: string;
  severity: LogSeverity;
  boot_stage: BootStage;
  message: string;
  tenant_id?: string;
  details?: unknown;
}

const REDACTED = '[REDIGIDO]';

const SENSITIVE_KEY_PATTERN =
  /(password|passwd|secret|token|private[_-]?key|database[_-]?url|authorization|cpf|cnpj|email|phone)/i;

const POSTGRES_URI_CREDENTIALS_PATTERN = /(postgres(?:ql)?:\/\/)([^\s/]+)@/gi;

const PRIVATE_KEY_BLOCK_PATTERN =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/gi;

const BEARER_TOKEN_PATTERN = /(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi;

export function sanitizeString(value: string): string {
  if (!value) return value;
  return value
    .replace(PRIVATE_KEY_BLOCK_PATTERN, REDACTED)
    .replace(POSTGRES_URI_CREDENTIALS_PATTERN, `$1${REDACTED}@`)
    .replace(BEARER_TOKEN_PATTERN, `$1${REDACTED}`);
}

function sanitizeInternal(payload: unknown, seen: WeakSet<object>): unknown {
  if (payload === null || payload === undefined) {
    return payload;
  }

  if (typeof payload === 'string') {
    return sanitizeString(payload);
  }

  if (typeof payload === 'number' || typeof payload === 'boolean') {
    return payload;
  }

  if (typeof payload === 'bigint') {
    return payload.toString();
  }

  if (payload instanceof Date) {
    return payload.toISOString();
  }

  if (payload instanceof Error) {
    const errRecord: Record<string, unknown> = {
      name: sanitizeString(payload.name || 'Error'),
      message: sanitizeString(payload.message || '')
    };
    const errWithCode = payload as Error & { code?: unknown };
    if (errWithCode.code !== undefined) {
      errRecord.code = sanitizeInternal(errWithCode.code, seen);
    }
    for (const key of Object.keys(payload)) {
      if (key === 'name' || key === 'message' || key === 'stack') continue;
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        errRecord[key] = REDACTED;
      } else {
        errRecord[key] = sanitizeInternal((payload as unknown as Record<string, unknown>)[key], seen);
      }
    }
    return errRecord;
  }

  if (typeof payload !== 'object') {
    return sanitizeString(String(payload));
  }

  if (seen.has(payload)) {
    return '[Circular]';
  }
  seen.add(payload);

  if (Array.isArray(payload)) {
    return payload.map((item) => sanitizeInternal(item, seen));
  }

  const sanitizedObj: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(payload as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      sanitizedObj[key] = REDACTED;
    } else {
      sanitizedObj[key] = sanitizeInternal(val, seen);
    }
  }
  return sanitizedObj;
}

export function sanitizeLogPayload(payload: unknown): unknown {
  return sanitizeInternal(payload, new WeakSet<object>());
}

export function buildBootLogEntry(
  severity: LogSeverity,
  bootStage: BootStage,
  message: string,
  meta?: Record<string, unknown>
): BootLogEntry {
  const entry: BootLogEntry = {
    timestamp: new Date().toISOString(),
    severity,
    boot_stage: bootStage,
    message: sanitizeString(message)
  };

  if (meta && typeof meta === 'object') {
    const { tenant_id, details, ...rest } = meta;
    if (tenant_id !== undefined && tenant_id !== null && String(tenant_id).trim() !== '') {
      entry.tenant_id = sanitizeString(String(tenant_id).trim());
    }
    const restKeys = Object.keys(rest);
    if (details !== undefined && restKeys.length === 0) {
      entry.details = sanitizeLogPayload(details);
    } else if (details !== undefined || restKeys.length > 0) {
      const combined = details !== undefined ? { ...rest, details } : rest;
      entry.details = sanitizeLogPayload(combined);
    }
  }

  return entry;
}

function emitBootLog(
  severity: LogSeverity,
  bootStage: BootStage,
  message: string,
  meta?: Record<string, unknown>
): BootLogEntry {
  const entry = buildBootLogEntry(severity, bootStage, message, meta);
  const line = `${JSON.stringify(entry)}\n`;
  if (severity === 'INFO') {
    process.stdout.write(line);
  } else {
    process.stderr.write(line);
  }
  return entry;
}

export function logBootInfo(
  bootStage: BootStage,
  message: string,
  meta?: Record<string, unknown>
): BootLogEntry {
  return emitBootLog('INFO', bootStage, message, meta);
}

export function logBootWarn(
  bootStage: BootStage,
  message: string,
  meta?: Record<string, unknown>
): BootLogEntry {
  return emitBootLog('WARN', bootStage, message, meta);
}

export function logBootError(
  bootStage: BootStage,
  message: string,
  meta?: Record<string, unknown>
): BootLogEntry {
  return emitBootLog('ERROR', bootStage, message, meta);
}
