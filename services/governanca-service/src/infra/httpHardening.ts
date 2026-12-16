// ==============================================================================
// ARQUIVO AUTOCONTIDO DE BLINDAGEM HTTP (SINCRONIZADO VIA npm run sync:services)
// Desacoplado de packages/shared-events para deploy Docker isolado (Easypanel).
// ==============================================================================

/**
 * Blindagem HTTP transversal (Zero dependencias externas, zero regras de negocio).
 *
 * Aplicada como PRIMEIRO middleware no `server.ts` e em TODOS os microsservicos `services/*`:
 *  1. Oculta a assinatura do servidor (`X-Powered-By` desativado e removido).
 *  2. Bloqueia imediatamente (HTTP 403) qualquer acesso a `.env`, `.git`, arquivos ocultos
 *     iniciados por ponto (`dotfiles: 'deny'`), path traversal (`..`) e certificados/chaves
 *     (`.pfx`, `.p12`, `.pem`, `.key`), mesmo sob URL encoding simples ou duplo.
 */

export interface HttpHardeningOptions {
  /**
   * Permite estritamente o cache de dependencias pre-compiladas do Vite em modo desenvolvimento
   * (`/node_modules/.vite/...`) sem abrir excecao para `.env`, `.git` ou traversal.
   * Nunca deve ser habilitado em producao ou nos microsservicos.
   */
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
      // Percent-encoding malformado (tecnica comum de scanners para bypass de WAF/path)
      return { ok: false, variants: Array.from(variants) };
    }
  }

  return { ok: true, variants: Array.from(variants) };
}

function isAllowedViteDevDepPath(normalized: string, options: HttpHardeningOptions): boolean {
  if (!options.allowViteDevDeps) return false;
  if (!normalized.startsWith('/node_modules/.vite/')) return false;
  const remainder = normalized.slice('/node_modules/.vite/'.length);
  if (!remainder) return false;
  if (remainder.includes('..') || remainder.includes('\0')) return false;
  if (SENSITIVE_DOT_SEGMENT_RE.test(remainder)) return false;
  if (SENSITIVE_EXTENSION_RE.test(remainder)) return false;
  return true;
}

export function isBlockedHiddenOrSensitivePath(
  rawUrlOrPath: string,
  options: HttpHardeningOptions = {}
): boolean {
  const base = stripQueryAndHash(String(rawUrlOrPath || '/'));
  const decoded = safeDecodeVariants(base);
  if (!decoded.ok) {
    return true;
  }

  for (const variant of decoded.variants) {
    if (variant.includes('\0')) {
      return true;
    }

    const normalized = variant.replace(/\\/g, '/').replace(/\/{2,}/g, '/');
    const lower = normalized.toLowerCase();

    // Permite estritamente /node_modules/.vite/... apenas no Vite dev server (nunca em prod)
    if (isAllowedViteDevDepPath(normalized, options)) {
      continue;
    }

    // Bloqueio explicito de /.env, /.git e qualquer segmento iniciado por ponto (dotfiles: 'deny')
    if (
      lower.includes('/.env') ||
      lower.includes('/.git') ||
      lower === '.env' ||
      lower === '.git' ||
      SENSITIVE_DOT_SEGMENT_RE.test(normalized)
    ) {
      return true;
    }

    // Bloqueia extensoes sensiveis de certificados, chaves, bancos e backups
    const segments = normalized.split('/').filter(Boolean);
    for (const seg of segments) {
      if (seg.startsWith('.') || seg === '..' || SENSITIVE_EXTENSION_RE.test(seg)) {
        return true;
      }
    }
  }

  return false;
}

export function createHiddenFilesBlockMiddleware(options: HttpHardeningOptions = {}) {
  return function blockHiddenFilesAndSignatures(
    req: MinimalRequest,
    res: MinimalResponse,
    next: NextFn
  ) {
    // Garante remocao do cabecalho X-Powered-By em toda resposta
    res.removeHeader('X-Powered-By');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');

    const candidates = [req.originalUrl, req.url, req.path].filter(
      (v): v is string => typeof v === 'string' && v.length > 0
    );

    for (const candidate of candidates) {
      if (isBlockedHiddenOrSensitivePath(candidate, options)) {
        return res.status(403).json({
          ok: false,
          codigo: 'ACESSO_PROIBIDO_ARQUIVO_OCULTO',
          erro: 'Acesso negado.'
        });
      }
    }

    return next();
  };
}

export function applyHttpSecurityHardening(
  app: MinimalExpressApp,
  options: HttpHardeningOptions = {}
): void {
  // Oculta assinatura do Express/Node para robos de varredura
  app.disable('x-powered-by');
  // Primeira linha de defesa contra /.env, /.git, dotfiles e certificados .pfx
  app.use(createHiddenFilesBlockMiddleware(options));
}
