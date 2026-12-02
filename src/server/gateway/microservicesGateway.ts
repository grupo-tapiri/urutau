import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DomainEvent, DomainEventName } from '../../../packages/shared-events/src/index.ts';

export type ExtractedMicroserviceKey = 'caixa' | 'escala';

export interface GatewayForwardOptions {
  service: ExtractedMicroserviceKey;
  method: 'GET' | 'POST';
  endpointPath: string;
  tenantId: number;
  userId?: number;
  userName?: string;
  correlationId?: string;
  idempotencyKey?: string;
  body?: unknown;
  query?: Record<string, string | number | undefined>;
  timeoutMs?: number;
}

export interface GatewayForwardResult<T = any> {
  forwarded: boolean;
  status: number;
  data: T | null;
  error?: string;
}

function getServiceBaseUrl(service: ExtractedMicroserviceKey): string | null {
  const raw =
    service === 'caixa'
      ? process.env.CAIXA_SERVICE_URL
      : process.env.ESCALA_SERVICE_URL;
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Encaminha requisicoes HTTP do API Gateway (server.ts) para os microsservicos
 * extraidos (`caixa-service` e `escala-service`) sem nenhuma dependencia de codigo
 * direta entre o monólito e os domínios independentes.
 */
export async function forwardToMicroservice<T = any>(
  options: GatewayForwardOptions
): Promise<GatewayForwardResult<T>> {
  const baseUrl = getServiceBaseUrl(options.service);
  if (!baseUrl) {
    return {
      forwarded: false,
      status: 503,
      data: null,
      error: `${options.service}-service URL nao configurada`
    };
  }

  const normalizedPath = options.endpointPath.startsWith('/')
    ? options.endpointPath
    : `/${options.endpointPath}`;
  const targetUrl = new URL(`${baseUrl}${normalizedPath}`);

  if (options.query) {
    for (const [key, val] of Object.entries(options.query)) {
      if (val !== undefined && val !== '') {
        targetUrl.searchParams.set(key, String(val));
      }
    }
  }

  const headers: Record<string, string> = {
    'x-tenant-id': String(options.tenantId),
    'x-correlation-id': options.correlationId || crypto.randomUUID(),
    accept: 'application/json'
  };
  if (options.userId) headers['x-user-id'] = String(options.userId);
  if (options.userName) headers['x-user-name'] = options.userName;
  if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
  if (options.method === 'POST') headers['content-type'] = 'application/json';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 4500);

  try {
    const res = await fetch(targetUrl.toString(), {
      method: options.method,
      headers,
      body: options.method === 'POST' ? JSON.stringify(options.body ?? {}) : undefined,
      signal: controller.signal
    });

    const text = await res.text();
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = { raw: text };
    }

    return {
      forwarded: true,
      status: res.status,
      data: parsed
    };
  } catch (err: unknown) {
    return {
      forwarded: false,
      status: 503,
      data: null,
      error: err instanceof Error ? err.message : 'Microsservico temporariamente indisponivel'
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Publicador leve de eventos duraveis no Broker do Gateway (sem acoplamento com bancos
 * de Caixa ou Escala). Garante entrega assincrona mesmo se um microsservico estiver offline.
 */
export function publishGatewayDomainEvent<K extends DomainEventName>(
  event: DomainEvent<K>
): { published: boolean; queuesNotified: number } {
  const brokerDir = process.env.EVENT_BROKER_DIR || path.resolve(process.cwd(), 'data/event-broker');
  const sanitize = (name: string) => name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const bindingFile = path.join(brokerDir, 'bindings', `${sanitize(event.eventType)}.json`);

  fs.mkdirSync(path.join(brokerDir, 'bindings'), { recursive: true });
  fs.mkdirSync(path.join(brokerDir, 'queues'), { recursive: true });

  if (!fs.existsSync(bindingFile)) {
    return { published: true, queuesNotified: 0 };
  }

  let queues: string[] = [];
  try {
    const parsed = JSON.parse(fs.readFileSync(bindingFile, 'utf-8')) as { queues?: string[] };
    queues = Array.isArray(parsed.queues) ? parsed.queues : [];
  } catch {
    return { published: false, queuesNotified: 0 };
  }

  const serialized = JSON.stringify(event, null, 2);
  let notified = 0;
  for (const queueName of queues) {
    const queueDir = path.join(brokerDir, 'queues', sanitize(queueName));
    fs.mkdirSync(queueDir, { recursive: true });
    const msgFile = path.join(queueDir, `${Date.now()}-${event.eventId}.json`);
    const tmpFile = `${msgFile}.tmp`;
    fs.writeFileSync(tmpFile, serialized, 'utf-8');
    fs.renameSync(tmpFile, msgFile);
    notified += 1;
  }

  return { published: true, queuesNotified: notified };
}
