/**
 * Blindagem HTTP local e autocontida do governanca-service (zero dependencias externas).
 * Permite build Docker 100% independente a partir da diretoria services/governanca-service/.
 */

export interface HttpHardeningOptions {
  allowViteDevDeps?: boolean;
}

interface MinimalRequest {
  originalUrl?: string;
  url?: string;
  path?: string;
}

interface MinimalResponse {
  removeHeader(name: string): void;
  setHeader(name: string, value: string): void;
  status(code: number): MinimalResponse;
  json(body: unknown): unknown;
}

type NextFn = () => void;

interface MinimalExpressApp {
  disable(setting: string): unknown;
  use(handler: (req: MinimalRequest, res: MinimalResponse, next: NextFn) => unknown): unknown;
}

const SENSITIVE_EXTENSION_RE = /\.(env|pfx|p12|pem|key|crt|bak|sqlite|sqlite3|db|sql)$/i;
const SENSITIVE_DOT_SEGMENT_RE = /(^|\/)\./;

function stripQueryAndHash(raw: string): string {
  const qIdx = raw.indexOf('?');
  const hIdx = raw.indexOf('#');
  let end = raw.length;
  if (qIdx !== -1 && qIdx < end) end = qIdx;
  if (hIdx !== -1 && hIdx < end) end = hIdx;
  return raw.slice(0, end);
}

function safeDecodeVariants(input: string): { ok: boolean; variants: string[] } {
  const variants = new Set<string>();
  let current = input;
  variants.add(current);

  for (let round = 0; round < 2; round += 1) {
    try {
      const decoded = decodeURIComponent(current);
      if (decoded === current) break;
      variants.add(decoded);
      current = decoded;
    } catch {
      return { ok: false, variants: Array.from(variants) };
    }
  }

  return { ok: true, variants: Array.from(variants) };
}

export function isBlockedHiddenOrSensitivePath(rawUrlOrPath: string): boolean {
  const base = stripQueryAndHash(String(rawUrlOrPath || '/'));
  const decoded = safeDecodeVariants(base);
  if (!decoded.ok) return true;

  for (const variant of decoded.variants) {
    if (variant.includes('\0')) return true;

    const normalized = variant.replace(/\\/g, '/').replace(/\/{2,}/g, '/');
    const lower = normalized.toLowerCase();

    if (
      lower.includes('/.env') ||
      lower.includes('/.git') ||
      lower === '.env' ||
      lower === '.git' ||
      SENSITIVE_DOT_SEGMENT_RE.test(normalized)
    ) {
      return true;
    }

    const segments = normalized.split('/').filter(Boolean);
    for (const seg of segments) {
      if (seg.startsWith('.') || seg === '..' || SENSITIVE_EXTENSION_RE.test(seg)) {
        return true;
      }
    }
  }

  return false;
}

export function applyHttpSecurityHardening(app: MinimalExpressApp): void {
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.removeHeader('X-Powered-By');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');

    const candidates = [req.originalUrl, req.url, req.path].filter(
      (v): v is string => typeof v === 'string' && v.length > 0
    );

    for (const candidate of candidates) {
      if (isBlockedHiddenOrSensitivePath(candidate)) {
        return res.status(403).json({
          ok: false,
          codigo: 'ACESSO_PROIBIDO_ARQUIVO_OCULTO',
          erro: 'Acesso negado.'
        });
      }
    }

    return next();
  });
}
