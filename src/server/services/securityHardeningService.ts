import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';
import { Response } from 'express';
import { z } from 'zod';
import {
  AuthenticatedOperatorContext,
  canAuthorizeManualDiscount,
  centavosToReais,
  reaisToCentavos
} from './zeroTrustCommerceService.ts';
import {
  calculateDistanceInMeters,
  evaluateCoordinateSuspicion,
  evaluateImpossibleTravel,
  isValidCoordinatePair
} from '../../shared/utils/geofencingUtils.ts';

// ============================================================================
// 1. TRILHA DE AUDITORIA IMUTAVEL COM HASH ENCADEADO SHA-256 (Artigo 1º e 27º)
// ============================================================================

export const AUDIT_CHAIN_GENESIS_HASH = 'GENESIS_URUTAU_AUDIT_CHAIN_V1';

export interface AuditChainFields {
  id: number | string;
  id_empresa?: number;
  usuario_id?: number;
  usuario?: string;
  acao?: string;
  detalhes?: string;
  ip_origem?: string;
  criado_em?: string;
  prev_hash?: string;
  entry_hash?: string;
}

export function computeAuditEntryHash(entry: AuditChainFields, prevHash: string): string {
  const canonicalPayload = [
    String(prevHash || AUDIT_CHAIN_GENESIS_HASH),
    String(entry.id ?? ''),
    String(entry.id_empresa ?? 1),
    String(entry.usuario_id ?? 1),
    String(entry.usuario ?? ''),
    String(entry.acao ?? ''),
    String(entry.detalhes ?? ''),
    String(entry.ip_origem ?? ''),
    String(entry.criado_em ?? '')
  ].join('|');

  return crypto.createHash('sha256').update(canonicalPayload, 'utf8').digest('hex');
}

export function stampAuditEntryWithChain<T extends AuditChainFields>(
  entry: T,
  existingLogsNewestFirst: AuditChainFields[]
): T & { prev_hash: string; entry_hash: string } {
  const latestHashed = Array.isArray(existingLogsNewestFirst)
    ? existingLogsNewestFirst.find((l) => typeof l?.entry_hash === 'string' && l.entry_hash.length === 64)
    : undefined;
  const prevHash = latestHashed?.entry_hash || AUDIT_CHAIN_GENESIS_HASH;
  const entryHash = computeAuditEntryHash(entry, prevHash);
  return {
    ...entry,
    prev_hash: prevHash,
    entry_hash: entryHash
  };
}

export interface AuditChainVerificationReport {
  valid: boolean;
  totalLogs: number;
  hashedLogsChecked: number;
  legacyUnchainedLogs: number;
  brokenAtId: number | string | null;
  brokenReason: string | null;
  latestHash: string | null;
  verifiedAtUtc: string;
}

export function verifyAuditLogChain(logsNewestFirst: AuditChainFields[]): AuditChainVerificationReport {
  const list = Array.isArray(logsNewestFirst) ? logsNewestFirst : [];
  const chronological = [...list].reverse();
  let checked = 0;
  let legacyCount = 0;
  let expectedPrevHash: string | null = null;
  let latestHash: string | null = null;

  for (const item of chronological) {
    if (!item || typeof item.entry_hash !== 'string' || item.entry_hash.length !== 64) {
      legacyCount += 1;
      continue;
    }

    const storedPrev = String(item.prev_hash || '');
    if (expectedPrevHash === null) {
      // First chained entry in memory window (may start at genesis or after rolling 800-item trim)
      if (!storedPrev) {
        return {
          valid: false,
          totalLogs: list.length,
          hashedLogsChecked: checked,
          legacyUnchainedLogs: legacyCount,
          brokenAtId: item.id,
          brokenReason: 'Registro encadeado sem prev_hash informado.',
          latestHash,
          verifiedAtUtc: new Date().toISOString()
        };
      }
    } else if (storedPrev !== expectedPrevHash) {
      return {
        valid: false,
        totalLogs: list.length,
        hashedLogsChecked: checked,
        legacyUnchainedLogs: legacyCount,
        brokenAtId: item.id,
        brokenReason: 'Quebra de encadeamento: prev_hash diverge do entry_hash do registro anterior.',
        latestHash,
        verifiedAtUtc: new Date().toISOString()
      };
    }

    const recomputed = computeAuditEntryHash(item, storedPrev);
    if (recomputed !== item.entry_hash) {
      return {
        valid: false,
        totalLogs: list.length,
        hashedLogsChecked: checked,
        legacyUnchainedLogs: legacyCount,
        brokenAtId: item.id,
        brokenReason: 'Violacao de integridade: conteudo alterado apos gravacao (hash SHA-256 divergente).',
        latestHash,
        verifiedAtUtc: new Date().toISOString()
      };
    }

    expectedPrevHash = item.entry_hash;
    latestHash = item.entry_hash;
    checked += 1;
  }

  return {
    valid: true,
    totalLogs: list.length,
    hashedLogsChecked: checked,
    legacyUnchainedLogs: legacyCount,
    brokenAtId: null,
    brokenReason: null,
    latestHash,
    verifiedAtUtc: new Date().toISOString()
  };
}

// ============================================================================
// 2. PROTECAO ANTI-SSRF COM VALIDACAO POS-DNS E ALLOWLIST (Artigo 30º)
// ============================================================================

export function isPrivateOrReservedIp(ipRaw: string): boolean {
  const clean = String(ipRaw || '').trim().toLowerCase();
  if (!clean) return true;

  // Handle IPv4-mapped IPv6 like ::ffff:127.0.0.1
  if (clean.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(clean.slice(7));
  }

  const version = net.isIP(clean);
  if (version === 4) {
    const parts = clean.split('.').map((p) => Number(p));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8 (RFC1918)
    if (a === 127) return true; // 127.0.0.0/8 (loopback)
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918)
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC1918)
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
    if (a >= 224) return true; // Multicast / Reserved
    return false;
  }

  if (version === 6) {
    if (clean === '::1' || clean === '::') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // fc00::/7 Unique Local
    if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) {
      return true; // fe80::/10 Link-local
    }
    if (clean.startsWith('ff')) return true; // Multicast
    return false;
  }

  return true;
}

export interface SafeExternalUrlResult {
  allowed: boolean;
  reason?: string;
  normalizedUrl?: string;
  origin?: string;
  hostname?: string;
  resolvedIps?: string[];
}

export async function validateSafeExternalUrl(
  rawUrl: string,
  options: {
    allowLocalhost?: boolean;
    allowedHosts?: Set<string> | string[];
    skipDnsLookupInTests?: boolean;
  } = {}
): Promise<SafeExternalUrlResult> {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { allowed: false, reason: 'URL ausente.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { allowed: false, reason: 'Formato de URL invalido.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { allowed: false, reason: 'Apenas protocolos HTTP e HTTPS sao permitidos.' };
  }

  if (parsed.username || parsed.password) {
    return { allowed: false, reason: 'Credenciais embutidas na URL nao sao permitidas.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  const blockedHostnames = new Set([
    'metadata.google.internal',
    'metadata',
    'instance-data',
    '169.254.169.254',
    '0.0.0.0'
  ]);
  if (blockedHostnames.has(host) || host.endsWith('.internal') || host.endsWith('.local')) {
    return { allowed: false, reason: 'Destino interno ou metadados de nuvem bloqueado (Anti-SSRF).' };
  }

  const isLocalHostName = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  if (isLocalHostName && !options.allowLocalhost) {
    return { allowed: false, reason: 'Enderecos de loopback sao bloqueados no proxy externo (Anti-SSRF).' };
  }

  if (options.allowedHosts) {
    const allowSet =
      options.allowedHosts instanceof Set
        ? options.allowedHosts
        : new Set(options.allowedHosts.map((h) => h.toLowerCase().replace(/\.$/, '')));
    if (allowSet.size === 0 || !allowSet.has(host)) {
      return {
        allowed: false,
        reason: `Dominio "${host}" nao consta na lista branca de portais autorizados pelo administrador.`
      };
    }
  }

  if (net.isIP(host)) {
    if (!options.allowLocalhost && isPrivateOrReservedIp(host)) {
      return { allowed: false, reason: 'IP privado ou reservado bloqueado (Anti-SSRF).' };
    }
    return {
      allowed: true,
      normalizedUrl: parsed.toString(),
      origin: parsed.origin,
      hostname: host,
      resolvedIps: [host]
    };
  }

  if (options.skipDnsLookupInTests && process.env.NODE_ENV === 'test') {
    return {
      allowed: true,
      normalizedUrl: parsed.toString(),
      origin: parsed.origin,
      hostname: host,
      resolvedIps: []
    };
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!records || records.length === 0) {
      return { allowed: false, reason: 'Falha na resolucao DNS do dominio informado.' };
    }
    const resolvedIps = records.map((r) => r.address);
    for (const ip of resolvedIps) {
      if (!options.allowLocalhost && isPrivateOrReservedIp(ip)) {
        return {
          allowed: false,
          reason: `Resolucao DNS apontou para IP interno/privado (${ip}) — bloqueado contra DNS Rebinding/SSRF.`
        };
      }
    }
    return {
      allowed: true,
      normalizedUrl: parsed.toString(),
      origin: parsed.origin,
      hostname: host,
      resolvedIps
    };
  } catch {
    return { allowed: false, reason: 'Nao foi possivel validar o endereco DNS do dominio informado.' };
  }
}

export function escapeHtmlStrict(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ============================================================================
// 3. ANTI-GPS SPOOFING & IMPOSSIBLE TRAVEL (Artigo 29º)
// ============================================================================

interface LastVerifiedGpsCheckpoint {
  latitude: number;
  longitude: number;
  timestampMs: number;
  ip: string;
  empresaId: number;
}

const lastGpsCheckpoints = new Map<string, LastVerifiedGpsCheckpoint>();

export function clearGpsCheckpointsForTests(): void {
  lastGpsCheckpoints.clear();
}

export interface GpsSecurityVerdict {
  allowed: boolean;
  insidePerimeter: boolean;
  distanceMeters: number | null;
  allowedRadiusMeters: number;
  spoofingSuspected: boolean;
  impossibleTravel: boolean;
  ipVerified: boolean;
  reasons: string[];
  speedKmh: number | null;
}

export function evaluateServerSidePerimeterSecurity(params: {
  userId: number;
  empresaId: number;
  latitude: number;
  longitude: number;
  accuracyMeters?: number | null;
  clientIp: string;
  perimeter: {
    configured: boolean;
    latitude: number | null;
    longitude: number | null;
    allowed_radius_meters: number;
    allowed_ips?: string[];
  };
  contingencia4gAprovada?: boolean;
  nowMs?: number;
}): GpsSecurityVerdict {
  const nowMs = params.nowMs ?? Date.now();
  const reasons: string[] = [];
  let spoofingSuspected = false;
  let impossibleTravel = false;
  let speedKmh: number | null = null;

  if (!isValidCoordinatePair(params.latitude, params.longitude)) {
    return {
      allowed: false,
      insidePerimeter: false,
      distanceMeters: null,
      allowedRadiusMeters: params.perimeter.allowed_radius_meters,
      spoofingSuspected: true,
      impossibleTravel: false,
      ipVerified: false,
      reasons: ['Coordenadas GPS invalidas ou corrompidas.'],
      speedKmh: null
    };
  }

  // 1. Check synthetic / fake-GPS accuracy patterns
  const suspicion = evaluateCoordinateSuspicion(params.accuracyMeters);
  if (suspicion.suspicious) {
    spoofingSuspected = true;
    reasons.push(suspicion.reason || 'Precisao GPS artificialmente perfeita detectada.');
  }

  // 2. Check impossible travel against last verified user point
  const key = `${params.empresaId}:${params.userId}`;
  const prev = lastGpsCheckpoints.get(key);
  if (prev) {
    const travel = evaluateImpossibleTravel(
      { latitude: prev.latitude, longitude: prev.longitude, timestampMs: prev.timestampMs },
      { latitude: params.latitude, longitude: params.longitude, timestampMs: nowMs },
      250
    );
    speedKmh = travel.speedKmh;
    if (travel.impossible) {
      impossibleTravel = true;
      spoofingSuspected = true;
      reasons.push(
        `Deslocamento fisicamente impossivel detectado (${travel.distanceKm.toFixed(1)} km em ${Math.max(
          1,
          Math.round(travel.elapsedSeconds)
        )}s -> ${travel.speedKmh} km/h).`
      );
    }
  }

  // 3. Check optional fixed IP allowlist (only enforced if configured on the unit)
  const configuredIps = Array.isArray(params.perimeter.allowed_ips)
    ? params.perimeter.allowed_ips.map((ip) => String(ip || '').trim()).filter(Boolean)
    : [];
  let ipVerified = true;
  if (configuredIps.length > 0 && !params.contingencia4gAprovada) {
    const normalizedClientIp = String(params.clientIp || '').replace(/^::ffff:/i, '').trim();
    ipVerified = configuredIps.some((allowed) => allowed === normalizedClientIp);
    if (!ipVerified) {
      reasons.push(
        `IP de origem (${normalizedClientIp}) fora da faixa fixa autorizada da unidade (ative Contingencia 4G se estiver em rede movel aprovada).`
      );
    }
  }

  // 4. Haversine distance against configured perimeter
  let insidePerimeter = true;
  let distanceMeters: number | null = null;
  if (
    params.perimeter.configured &&
    isValidCoordinatePair(params.perimeter.latitude, params.perimeter.longitude)
  ) {
    const dist = calculateDistanceInMeters(
      params.latitude,
      params.longitude,
      Number(params.perimeter.latitude),
      Number(params.perimeter.longitude)
    );
    distanceMeters = Number.isFinite(dist) ? Math.round(dist * 100) / 100 : null;
    insidePerimeter = Number.isFinite(dist) && dist <= params.perimeter.allowed_radius_meters;
    if (!insidePerimeter) {
      reasons.push(
        `Dispositivo fora do perimetro autorizado (${distanceMeters ?? 'N/A'}m > ${params.perimeter.allowed_radius_meters}m).`
      );
    }
  }

  const allowed = insidePerimeter && !impossibleTravel && !spoofingSuspected && ipVerified;

  if (!impossibleTravel && !spoofingSuspected) {
    lastGpsCheckpoints.set(key, {
      latitude: params.latitude,
      longitude: params.longitude,
      timestampMs: nowMs,
      ip: params.clientIp,
      empresaId: params.empresaId
    });
  }

  return {
    allowed,
    insidePerimeter,
    distanceMeters,
    allowedRadiusMeters: params.perimeter.allowed_radius_meters,
    spoofingSuspected,
    impossibleTravel,
    ipVerified,
    reasons,
    speedKmh
  };
}

// ============================================================================
// 4. RECONCILIACAO ZERO-TRUST DE PDV OFFLINE / LAN (Artigo 31º)
// ============================================================================

export interface OfflinePdvReconciliationResult {
  sanitizedComanda: any;
  divergencias: string[];
  hadTamperingOrDrift: boolean;
}

export function reconcileOfflineComandaZeroTrust(params: {
  rawComanda: any;
  catalogProducts: any[];
  operator: AuthenticatedOperatorContext;
  authorizedEmpresaId: number;
}): OfflinePdvReconciliationResult {
  const { rawComanda, catalogProducts, operator, authorizedEmpresaId } = params;
  const divergencias: string[] = [];

  const catalogById = new Map<number, any>();
  for (const prod of catalogProducts || []) {
    if (prod?.arquivado_legal) continue;
    const prodEmp = Number(prod.empresa_id || 1);
    if (prodEmp === authorizedEmpresaId) {
      catalogById.set(Number(prod.id), prod);
    }
  }

  const rawItens = Array.isArray(rawComanda?.itens) ? rawComanda.itens : [];
  const sanitizedItens: any[] = [];
  let subtotalCentavos = 0;

  for (const it of rawItens) {
    if (it?.status_preparo === 'cancelado') {
      sanitizedItens.push(it);
      continue;
    }
    const prodId = Number(it?.produto_id || 0);
    const qtd = Math.max(1, Math.min(500, Math.trunc(Number(it?.quantidade || 1))));
    const catalogProd = catalogById.get(prodId);

    if (!catalogProd) {
      divergencias.push(
        `Item offline ignorado/rejeitado: produto_id=${prodId} inexistente no catalogo da empresa #${authorizedEmpresaId}.`
      );
      continue;
    }

    const precoOficialCentavos = reaisToCentavos(catalogProd.preco ?? 0);
    const precoClienteCentavos =
      it?.preco_unitario_centavos !== undefined
        ? Math.trunc(Number(it.preco_unitario_centavos))
        : reaisToCentavos(it?.preco_unitario ?? 0);

    if (precoClienteCentavos !== precoOficialCentavos) {
      divergencias.push(
        `Divergencia de preco no item "${catalogProd.nome}" (#${prodId}): cliente enviou R$ ${centavosToReais(
          precoClienteCentavos
        ).toFixed(2)}, servidor recalculou para R$ ${centavosToReais(precoOficialCentavos).toFixed(2)}.`
      );
    }

    const itemSubCentavos = qtd * precoOficialCentavos;
    subtotalCentavos += itemSubCentavos;
    sanitizedItens.push({
      ...it,
      produto_id: prodId,
      nome: String(catalogProd.nome || it.nome || 'Produto'),
      categoria: String(catalogProd.categoria || it.categoria || 'Geral'),
      quantidade: qtd,
      preco_unitario_centavos: precoOficialCentavos,
      preco_unitario: centavosToReais(precoOficialCentavos),
      subtotal_centavos: itemSubCentavos,
      subtotal: centavosToReais(itemSubCentavos)
    });
  }

  const aplicarGorjeta = Boolean(rawComanda?.aplicar_gorjeta_10);
  const gorjetaCentavos = aplicarGorjeta ? Math.round((subtotalCentavos * 10) / 100) : 0;
  const taxaEntregaCentavos =
    rawComanda?.modalidade === 'delivery'
      ? Math.max(0, reaisToCentavos(rawComanda?.taxa_entrega ?? 0))
      : 0;

  let descontoCentavos = Math.max(0, reaisToCentavos(rawComanda?.desconto ?? 0));
  if (descontoCentavos > 0 && !canAuthorizeManualDiscount(operator)) {
    divergencias.push(
      `Desconto offline de R$ ${centavosToReais(descontoCentavos).toFixed(
        2
      )} revogado: operador "${operator.nome}" sem privilegio gerencial.`
    );
    descontoCentavos = 0;
  }
  const tetoDesconto = subtotalCentavos + gorjetaCentavos + taxaEntregaCentavos;
  descontoCentavos = Math.min(descontoCentavos, tetoDesconto);

  const totalOficialCentavos = Math.max(
    0,
    subtotalCentavos + gorjetaCentavos + taxaEntregaCentavos - descontoCentavos
  );

  const clientClaimedTotalCentavos =
    rawComanda?.total_centavos !== undefined
      ? Math.trunc(Number(rawComanda.total_centavos))
      : rawComanda?.valor_total !== undefined
      ? reaisToCentavos(rawComanda.valor_total)
      : totalOficialCentavos;

  if (clientClaimedTotalCentavos !== totalOficialCentavos) {
    divergencias.push(
      `Total da comanda offline divergente: cliente informou R$ ${centavosToReais(
        clientClaimedTotalCentavos
      ).toFixed(2)}, servidor consolidou R$ ${centavosToReais(totalOficialCentavos).toFixed(2)}.`
    );
  }

  const pagamentos = Array.isArray(rawComanda?.pagamentos) ? rawComanda.pagamentos : [];
  const pagoAcumuladoCentavos = pagamentos.reduce(
    (acc: number, pg: any) =>
      acc +
      (pg?.valor_pago_centavos !== undefined
        ? Math.max(0, Math.trunc(Number(pg.valor_pago_centavos)))
        : reaisToCentavos(pg?.valor_pago ?? 0)),
    0
  );
  const saldoRestanteCentavos = Math.max(0, totalOficialCentavos - pagoAcumuladoCentavos);

  return {
    sanitizedComanda: {
      ...rawComanda,
      empresa_id: authorizedEmpresaId,
      itens: sanitizedItens,
      subtotal_itens_centavos: subtotalCentavos,
      subtotal_itens: centavosToReais(subtotalCentavos),
      gorjeta_centavos: gorjetaCentavos,
      valor_gorjeta: centavosToReais(gorjetaCentavos),
      taxa_entrega_centavos: taxaEntregaCentavos,
      taxa_entrega: centavosToReais(taxaEntregaCentavos),
      desconto_centavos: descontoCentavos,
      desconto: centavosToReais(descontoCentavos),
      total_centavos: totalOficialCentavos,
      valor_total: centavosToReais(totalOficialCentavos),
      pago_acumulado_centavos: pagoAcumuladoCentavos,
      valor_pago_acumulado: centavosToReais(pagoAcumuladoCentavos),
      saldo_restante_centavos: saldoRestanteCentavos,
      saldo_restante: centavosToReais(saldoRestanteCentavos),
      reconciliado_zero_trust_em_utc: new Date().toISOString()
    },
    divergencias,
    hadTamperingOrDrift: divergencias.length > 0
  };
}

// ============================================================================
// 5. VALIDACAO RIGOROSA ANTI-MASS ASSIGNMENT COM ZOD .strict() (Artigo 32º)
// ============================================================================

const numericLike = z.union([z.number(), z.string()]).nullable().optional();

export const strictAlterarLicencaSchema = z
  .object({
    empresa_id: z.union([z.number().int().positive(), z.string().min(1)]),
    nivel_acesso_licenca: z.enum(['uso_completo', 'somente_leitura', 'somente_download']),
    observacao_licenca: z.string().max(500).optional()
  })
  .strict();

export const strictSalvarAcessoSchema = z
  .object({
    id: numericLike,
    nome: z.string().trim().min(1, 'O nome do colaborador é obrigatório.').max(180),
    telefone: z.string().max(40).nullable().optional(),
    email: z.string().max(180).nullable().optional(),
    tipo: z.string().max(80).nullable().optional(),
    cargo: z.string().max(120).nullable().optional(),
    foto: z.string().max(2_000_000).nullable().optional(),
    escalaFixa: z.array(z.union([z.number(), z.string()])).optional(),
    senha: z.string().max(160).nullable().optional(),
    senha_plana: z.string().max(160).nullable().optional(),
    permissoes: z.record(z.string(), z.unknown()).nullable().optional(),
    unidadesIds: z.array(z.union([z.number(), z.string()])).optional(),
    setoresIds: z.array(z.union([z.number(), z.string()])).optional(),
    checklistsIds: z.array(z.union([z.number(), z.string()])).optional(),
    empresas_ids: z.array(z.union([z.number(), z.string()])).optional(),
    empresasIds: z.array(z.union([z.number(), z.string()])).optional(),
    gestor_id: numericLike,
    gestorId: numericLike
  })
  .strict();

export const strictSalvarCaixaSchema = z
  .object({
    id: numericLike,
    data: z.string().max(32).nullable().optional(),
    tipo: z.enum(['Entrada', 'Saída', 'Saida']).optional(),
    categoria: z.string().max(120).nullable().optional(),
    descricao: z.string().trim().min(1, 'Informe a descrição do lançamento de caixa.').max(300),
    expressao: z.union([z.string().max(120), z.number()]).nullable().optional(),
    valor: z.union([z.number(), z.string()]),
    unidade_id: numericLike,
    empresa_id: numericLike,
    forma_pagamento: z.string().max(80).nullable().optional(),
    responsavel: z.string().max(120).nullable().optional(),
    op_uuid: z.string().max(120).nullable().optional()
  })
  .strict();

export const strictSalvarEstoqueSchema = z
  .object({
    id: numericLike,
    nome: z.string().max(180).nullable().optional(),
    insumo: z.string().max(180).nullable().optional(),
    categoria: z.string().max(120).nullable().optional(),
    quantidade: z.union([z.number(), z.string()]).optional(),
    unidade_medida: z.string().max(40).nullable().optional(),
    unidade: z.string().max(40).nullable().optional(),
    estoque_minimo: z.union([z.number(), z.string()]).nullable().optional(),
    minimo: z.union([z.number(), z.string()]).nullable().optional(),
    custo_unitario: z.union([z.number(), z.string()]).nullable().optional(),
    em_compras: z.boolean().optional(),
    fornecedor: z.string().max(180).nullable().optional(),
    empresa_id: numericLike,
    unidade_id: numericLike
  })
  .strict();

export const strictSalvarPdvProdutoSchema = z
  .object({
    id: numericLike,
    codigo: z.string().max(64).nullable().optional(),
    nome: z.string().trim().min(2, 'Informe o nome do produto do cardápio.').max(180),
    categoria: z.string().max(120).nullable().optional(),
    preco: z.union([z.number(), z.string()]),
    setor_impressao: z.enum(['cozinha', 'bar', 'caixa', 'nenhum']).nullable().optional(),
    estoque_item_id: numericLike,
    qtd_baixa_estoque: z.union([z.number(), z.string()]).nullable().optional(),
    disponivel: z.boolean().optional(),
    unidade_id: numericLike,
    empresa_id: numericLike
  })
  .strict();

export const strictSalvarPerimetroSchema = z
  .object({
    empresa_id: numericLike,
    setor_id: numericLike,
    latitude: z.union([z.number(), z.string()]).nullable().optional(),
    longitude: z.union([z.number(), z.string()]).nullable().optional(),
    allowed_radius_meters: z.union([z.number(), z.string()]).optional(),
    allowed_ips: z.array(z.string().trim().max(64)).max(20).optional()
  })
  .strict();

export const strictValidarPerimetroSchema = z
  .object({
    empresa_id: numericLike,
    setor_id: numericLike,
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    accuracy_meters: z.number().min(0).max(100000).nullable().optional(),
    contingencia_4g_aprovada: z.boolean().optional()
  })
  .strict();

export const strictAlterarSenhaMestraSchema = z
  .object({
    nova_senha: z.string().trim().min(6, 'A nova Senha Mestra deve conter ao menos 6 caracteres.').max(160)
  })
  .strict();

export function parseStrictBodyOrReject<T extends z.ZodTypeAny>(
  schema: T,
  rawBody: unknown,
  res: Response,
  onMassAssignmentBlocked?: (unrecognizedKeys: string[]) => void
): z.infer<T> | null {
  const result = schema.safeParse(rawBody ?? {});
  if (result.success) {
    return result.data;
  }

  const unrecognizedKeys: string[] = [];
  for (const issue of result.error.issues) {
    if (issue.code === 'unrecognized_keys' && Array.isArray((issue as any).keys)) {
      unrecognizedKeys.push(...(issue as any).keys.map(String));
    }
  }

  if (unrecognizedKeys.length > 0 && onMassAssignmentBlocked) {
    onMassAssignmentBlocked(unrecognizedKeys);
  }

  const firstMsg =
    unrecognizedKeys.length > 0
      ? `Campos nao permitidos rejeitados pela protecao de esquema estrito: ${unrecognizedKeys.join(', ')}`
      : result.error.issues[0]?.message || 'Payload invalido para esta operacao.';

  res.status(400).json({
    ok: false,
    codigo: unrecognizedKeys.length > 0 ? 'MASS_ASSIGNMENT_BLOQUEADO' : 'VALIDACAO_SCHEMA_INVALIDA',
    erro: firstMsg,
    campos_rejeitados: unrecognizedKeys
  });
  return null;
}
