import crypto from 'node:crypto';
import type {
  DomainEvent,
  EmissaoFiscalAvulsaSolicitadaPayload,
  EmissaoFiscalEmLoteSolicitadaPayload,
  EmissaoFiscalLoteItemPayload,
  FiscalCloudProvider,
  FiscalDocumentKind,
  FiscalEnvironment,
  FiscalItemNotaContract,
  FiscalProviderConfig,
  FiscalProviderType,
  LoteFiscalNotaResultado,
  LoteFiscalProcessadoPayload
} from '../../../packages/shared-events/src/index.ts';
import {
  FiscalDatabase,
  type LoteFiscalRecord,
  type NotaFiscalRecord
} from './db/fiscalDatabase.ts';
import { FiscalDurableBrokerClient } from './infra/brokerClient.ts';

// ============================================================================
// ERROS TIPIFICADOS DO MOTOR FISCAL (REDE/SEFAZ vs REJEICAO FISCAL)
// ============================================================================

export class FiscalNetworkError extends Error {
  public readonly code: string;
  public readonly retriable = true;

  constructor(message: string, code = 'SEFAZ_NETWORK_ERROR') {
    super(message);
    this.name = 'FiscalNetworkError';
    this.code = code;
  }
}

export class FiscalRejectionError extends Error {
  public readonly code: string;
  public readonly retriable = false;

  constructor(message: string, code = 'REJEICAO_FISCAL') {
    super(message);
    this.name = 'FiscalRejectionError';
    this.code = code;
  }
}

// ============================================================================
// VALIDACAO ESTRITA DE CPF / CNPJ (MODULO 11) + ALLOWLIST ANTI-SSRF
// ============================================================================

export interface DocumentoFiscalValidationResult {
  valido: boolean;
  limpo?: string;
  tipo?: 'CPF' | 'CNPJ';
  erro?: string;
}

function isValidCpfDigits(cpf: string): boolean {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i += 1) sum += Number(cpf[i]) * (10 - i);
  let digit1 = (sum * 10) % 11;
  if (digit1 === 10) digit1 = 0;
  if (digit1 !== Number(cpf[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i += 1) sum += Number(cpf[i]) * (11 - i);
  let digit2 = (sum * 10) % 11;
  if (digit2 === 10) digit2 = 0;
  return digit2 === Number(cpf[10]);
}

function isValidCnpjDigits(cnpj: string): boolean {
  if (!/^\d{14}$/.test(cnpj) || /^(\d)\1{13}$/.test(cnpj)) return false;
  const weights1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const weights2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(cnpj[i]) * weights1[i];
  const mod1 = sum % 11;
  const digit1 = mod1 < 2 ? 0 : 11 - mod1;
  if (digit1 !== Number(cnpj[12])) return false;

  sum = 0;
  for (let i = 0; i < 13; i += 1) sum += Number(cnpj[i]) * weights2[i];
  const mod2 = sum % 11;
  const digit2 = mod2 < 2 ? 0 : 11 - mod2;
  return digit2 === Number(cnpj[13]);
}

export function validarDocumentoFiscalCliente(documento?: string): DocumentoFiscalValidationResult {
  if (documento === undefined || documento === null || String(documento).trim() === '') {
    return { valido: true };
  }
  const limpo = String(documento).replace(/\D/g, '');
  if (limpo.length === 11) {
    if (!isValidCpfDigits(limpo)) {
      return { valido: false, erro: 'CPF do cliente invalido (digito verificador incorreto).' };
    }
    return { valido: true, limpo, tipo: 'CPF' };
  }
  if (limpo.length === 14) {
    if (!isValidCnpjDigits(limpo)) {
      return { valido: false, erro: 'CNPJ do cliente invalido (digito verificador incorreto).' };
    }
    return { valido: true, limpo, tipo: 'CNPJ' };
  }
  return {
    valido: false,
    erro: 'documentoCliente deve conter 11 digitos (CPF) ou 14 digitos (CNPJ).'
  };
}

const ALLOWED_FISCAL_PARTNER_HOSTS = new Set([
  'api.focusnfe.com.br',
  'homologacao.focusnfe.com.br',
  'api.plugnotas.com.br',
  'api.sandbox.plugnotas.com.br',
  'api.enotasgw.com.br'
]);

export function validatePartnerBaseUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('URL da API fiscal parceira deve usar HTTPS.');
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_FISCAL_PARTNER_HOSTS.has(host)) {
    throw new Error(`Host fiscal nao autorizado na allowlist: ${host}`);
  }
  return parsed.origin;
}

// ============================================================================
// STRATEGY PATTERN — MULTI-PROVEDOR (FOCUS NFE / PLUGNOTAS / ENOTAS / NONE)
// ============================================================================

export interface PartnerNfceDispatchRequest {
  notaFiscalId: string;
  tenantId: number;
  unidadeId: number;
  provedor: FiscalCloudProvider | FiscalProviderType;
  providerConfig?: FiscalProviderConfig;
  tipoNota?: FiscalDocumentKind;
  environment?: FiscalEnvironment;
  comandaId: string;
  numeroMesaOuComanda: string;
  formaPagamento: 'pix' | 'credito' | 'debito' | 'dinheiro' | 'misto';
  valorTotalCentavos: number;
  itens: FiscalItemNotaContract[];
  documentoCliente?: string;
  tipoDocumentoCliente?: 'CPF' | 'CNPJ';
  nomeCliente?: string;
}

export interface PartnerNfceDispatchResponse {
  provedor: FiscalCloudProvider | FiscalProviderType;
  provedorEstrategia: FiscalProviderType;
  tipoNota: FiscalDocumentKind;
  chaveAcesso: string;
  protocoloAutorizacao: string;
  urlDanfe: string;
  urlXml: string;
  autorizadaEm: string;
  dispensada?: boolean;
}

export interface FiscalEmissionStrategy {
  readonly providerName: FiscalProviderType;
  readonly supportedDocumentKinds: FiscalDocumentKind[];
  emitir(
    request: PartnerNfceDispatchRequest,
    config: FiscalProviderConfig
  ): Promise<PartnerNfceDispatchResponse>;
}

export interface FiscalPartnerApiClient {
  emitirNfce(request: PartnerNfceDispatchRequest): Promise<PartnerNfceDispatchResponse>;
}

export interface CloudFiscalPartnerOptions {
  defaultProvider?: FiscalCloudProvider;
  simulatedLatencyMs?: number;
  simulateNetworkOutage?: boolean;
  shouldFailWithNetworkError?: (req: PartnerNfceDispatchRequest) => boolean;
}

function generateNumericKey44(seed: string, modelCode = '65'): string {
  const hashHex = crypto.createHash('sha256').update(seed).digest('hex');
  let digits = `35${modelCode}`;
  for (let i = 0; i < hashHex.length && digits.length < 44; i += 2) {
    const byteVal = parseInt(hashHex.slice(i, i + 2), 16);
    digits += String(byteVal).padStart(2, '0');
  }
  return digits.slice(0, 44);
}

function normalizeProviderType(
  raw?: FiscalCloudProvider | FiscalProviderType
): FiscalProviderType {
  if (raw === 'focus' || raw === 'focus_nfe') return 'focus';
  if (raw === 'plugnotas') return 'plugnotas';
  if (raw === 'enotas') return 'enotas';
  if (raw === 'none') return 'none';
  return 'focus';
}

function validateBasicFiscalRequest(request: PartnerNfceDispatchRequest): void {
  if (request.valorTotalCentavos <= 0 || !Number.isInteger(request.valorTotalCentavos)) {
    throw new FiscalRejectionError(
      'Valor total da nota fiscal deve ser um inteiro positivo em centavos.',
      'VALOR_INVALIDO'
    );
  }
  if (!Array.isArray(request.itens) || request.itens.length === 0) {
    throw new FiscalRejectionError(
      'A nota fiscal precisa conter ao menos um item ou servico.',
      'ITENS_OBRIGATORIOS'
    );
  }
}

/**
 * Estrategia Focus NFe (especialista em NFC-e Modelo 65 / NF-e de alto volume).
 */
export class FocusNfeStrategy implements FiscalEmissionStrategy {
  public readonly providerName: FiscalProviderType = 'focus';
  public readonly supportedDocumentKinds: FiscalDocumentKind[] = ['NFCE', 'NFE', 'NFSE'];

  async emitir(
    request: PartnerNfceDispatchRequest,
    config: FiscalProviderConfig
  ): Promise<PartnerNfceDispatchResponse> {
    validateBasicFiscalRequest(request);
    const tipoNota = config.tipoNota || 'NFCE';
    const baseUrl =
      config.environment === 'producao'
        ? 'https://api.focusnfe.com.br'
        : 'https://homologacao.focusnfe.com.br';
    const safeOrigin = validatePartnerBaseUrl(baseUrl);

    const mode = String(process.env.FISCAL_PROVIDER_MODE || 'simulado').toLowerCase();
    const apiKey = (config.apiKey || process.env.FISCAL_FOCUS_NFE_TOKEN || '').trim();

    if (mode === 'live' && apiKey) {
      const pathSegment = tipoNota === 'NFSE' ? 'nfse' : tipoNota === 'NFE' ? 'nfe' : 'nfce';
      const endpoint = `${safeOrigin}/v2/${pathSegment}?ref=${encodeURIComponent(request.notaFiscalId)}`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Basic ${Buffer.from(`${apiKey}:`).toString('base64')}`
        },
        body: JSON.stringify({
          referencia: request.notaFiscalId,
          comanda_id: request.comandaId,
          mesa: request.numeroMesaOuComanda,
          valor_total: Number((request.valorTotalCentavos / 100).toFixed(2)),
          destinatario:
            request.documentoCliente || request.nomeCliente
              ? {
                  cpf: request.tipoDocumentoCliente === 'CPF' ? request.documentoCliente : undefined,
                  cnpj: request.tipoDocumentoCliente === 'CNPJ' ? request.documentoCliente : undefined,
                  nome: request.nomeCliente
                }
              : undefined
        }),
        signal: AbortSignal.timeout(10_000)
      }).catch((err) => {
        throw new FiscalNetworkError(
          `Erro de conectividade Focus NFe: ${err instanceof Error ? err.message : 'erro de rede'}`,
          'FOCUS_NETWORK_ERROR'
        );
      });

      if (response.status >= 500 || response.status === 408 || response.status === 429) {
        throw new FiscalNetworkError(`Focus NFe indisponivel (HTTP ${response.status}).`, `HTTP_${response.status}`);
      }
      const data = (await response.json().catch(() => ({}))) as Record<string, any>;
      if (!response.ok) {
        throw new FiscalRejectionError(
          String(data.mensagem || data.erro || `Rejeicao Focus NFe HTTP ${response.status}`),
          String(data.codigo || `HTTP_${response.status}`)
        );
      }

      const chave = String(data.chave_nfe || data.chave || generateNumericKey44(request.notaFiscalId));
      return {
        provedor: 'focus_nfe',
        provedorEstrategia: 'focus',
        tipoNota,
        chaveAcesso: chave,
        protocoloAutorizacao: String(data.protocolo || `135${Date.now().toString().slice(-12)}`),
        urlDanfe: String(data.caminho_danfe || `${safeOrigin}/${pathSegment}/${chave}/danfe.pdf`),
        urlXml: String(data.caminho_xml_nota_fiscal || `${safeOrigin}/${pathSegment}/${chave}/nota.xml`),
        autorizadaEm: new Date().toISOString()
      };
    }

    const modelCode = tipoNota === 'NFE' ? '55' : tipoNota === 'NFSE' ? '99' : '65';
    const chaveAcesso = generateNumericKey44(
      `focus:${request.tenantId}:${request.notaFiscalId}:${request.comandaId}:${Date.now()}`,
      modelCode
    );
    return {
      provedor: 'focus_nfe',
      provedorEstrategia: 'focus',
      tipoNota,
      chaveAcesso,
      protocoloAutorizacao: `135${Date.now().toString().slice(-12)}`,
      urlDanfe: `${safeOrigin}/${tipoNota.toLowerCase()}/${chaveAcesso}/danfe.pdf`,
      urlXml: `${safeOrigin}/${tipoNota.toLowerCase()}/${chaveAcesso}/nota.xml`,
      autorizadaEm: new Date().toISOString()
    };
  }
}

/**
 * Estrategia PlugNotas (multi-documento: NFC-e, NF-e e NFS-e via TecnoSpeed).
 */
export class PlugNotasStrategy implements FiscalEmissionStrategy {
  public readonly providerName: FiscalProviderType = 'plugnotas';
  public readonly supportedDocumentKinds: FiscalDocumentKind[] = ['NFCE', 'NFE', 'NFSE'];

  async emitir(
    request: PartnerNfceDispatchRequest,
    config: FiscalProviderConfig
  ): Promise<PartnerNfceDispatchResponse> {
    validateBasicFiscalRequest(request);
    const tipoNota = config.tipoNota || 'NFCE';
    const baseUrl =
      config.environment === 'producao'
        ? 'https://api.plugnotas.com.br'
        : 'https://api.sandbox.plugnotas.com.br';
    const safeOrigin = validatePartnerBaseUrl(baseUrl);

    const mode = String(process.env.FISCAL_PROVIDER_MODE || 'simulado').toLowerCase();
    const apiKey = (config.apiKey || process.env.FISCAL_PLUGNOTAS_TOKEN || '').trim();

    if (mode === 'live' && apiKey) {
      const pathSegment = tipoNota === 'NFSE' ? 'nfse' : tipoNota === 'NFE' ? 'nfe' : 'nfce';
      const endpoint = `${safeOrigin}/${pathSegment}`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey
        },
        body: JSON.stringify({
          idIntegracao: request.notaFiscalId,
          valorTotal: Number((request.valorTotalCentavos / 100).toFixed(2)),
          destinatario:
            request.documentoCliente || request.nomeCliente
              ? {
                  cpfCnpj: request.documentoCliente,
                  razaoSocial: request.nomeCliente
                }
              : undefined
        }),
        signal: AbortSignal.timeout(10_000)
      }).catch((err) => {
        throw new FiscalNetworkError(
          `Erro de conectividade PlugNotas: ${err instanceof Error ? err.message : 'erro de rede'}`,
          'PLUGNOTAS_NETWORK_ERROR'
        );
      });

      if (response.status >= 500 || response.status === 408 || response.status === 429) {
        throw new FiscalNetworkError(`PlugNotas indisponivel (HTTP ${response.status}).`, `HTTP_${response.status}`);
      }
      const data = (await response.json().catch(() => ({}))) as Record<string, any>;
      if (!response.ok) {
        throw new FiscalRejectionError(
          String(data.message || data.erro || `Rejeicao PlugNotas HTTP ${response.status}`),
          String(data.code || `HTTP_${response.status}`)
        );
      }

      const chave = String(data.chave || generateNumericKey44(request.notaFiscalId));
      return {
        provedor: 'plugnotas',
        provedorEstrategia: 'plugnotas',
        tipoNota,
        chaveAcesso: chave,
        protocoloAutorizacao: String(data.protocol || `240${Date.now().toString().slice(-12)}`),
        urlDanfe: String(data.pdf || `${safeOrigin}/${pathSegment}/${chave}/danfe.pdf`),
        urlXml: String(data.xml || `${safeOrigin}/${pathSegment}/${chave}/nota.xml`),
        autorizadaEm: new Date().toISOString()
      };
    }

    const modelCode = tipoNota === 'NFE' ? '55' : tipoNota === 'NFSE' ? '98' : '65';
    const chaveAcesso = generateNumericKey44(
      `plugnotas:${request.tenantId}:${request.notaFiscalId}:${request.comandaId}:${Date.now()}`,
      modelCode
    );
    return {
      provedor: 'plugnotas',
      provedorEstrategia: 'plugnotas',
      tipoNota,
      chaveAcesso,
      protocoloAutorizacao: `240${Date.now().toString().slice(-12)}`,
      urlDanfe: `${safeOrigin}/${tipoNota.toLowerCase()}/${chaveAcesso}/danfe.pdf`,
      urlXml: `${safeOrigin}/${tipoNota.toLowerCase()}/${chaveAcesso}/nota.xml`,
      autorizadaEm: new Date().toISOString()
    };
  }
}

/**
 * Estrategia eNotas (especialista em NFS-e municipal para clinicas, consultorios e autonomos).
 */
export class ENotasStrategy implements FiscalEmissionStrategy {
  public readonly providerName: FiscalProviderType = 'enotas';
  public readonly supportedDocumentKinds: FiscalDocumentKind[] = ['NFSE'];

  async emitir(
    request: PartnerNfceDispatchRequest,
    config: FiscalProviderConfig
  ): Promise<PartnerNfceDispatchResponse> {
    validateBasicFiscalRequest(request);
    const tipoNota: FiscalDocumentKind = 'NFSE';
    const safeOrigin = validatePartnerBaseUrl('https://api.enotasgw.com.br');

    const mode = String(process.env.FISCAL_PROVIDER_MODE || 'simulado').toLowerCase();
    const apiKey = (config.apiKey || process.env.FISCAL_ENOTAS_TOKEN || '').trim();

    if (mode === 'live' && apiKey) {
      const endpoint = `${safeOrigin}/v2/empresas/${encodeURIComponent(String(request.tenantId))}/nfes`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Basic ${apiKey}`
        },
        body: JSON.stringify({
          idExterno: request.notaFiscalId,
          ambienteEmissao: config.environment === 'producao' ? 'Producao' : 'Homologacao',
          valorTotal: Number((request.valorTotalCentavos / 100).toFixed(2)),
          cliente: {
            nome: request.nomeCliente || 'Tomador de Servico',
            cpfCnpj: request.documentoCliente
          },
          servico: {
            descricao: request.itens.map((i) => i.descricao).join('; ')
          }
        }),
        signal: AbortSignal.timeout(10_000)
      }).catch((err) => {
        throw new FiscalNetworkError(
          `Erro de conectividade eNotas/Prefeitura: ${err instanceof Error ? err.message : 'erro de rede'}`,
          'ENOTAS_NETWORK_ERROR'
        );
      });

      if (response.status >= 500 || response.status === 408 || response.status === 429) {
        throw new FiscalNetworkError(`eNotas/Prefeitura indisponivel (HTTP ${response.status}).`, `HTTP_${response.status}`);
      }
      const data = (await response.json().catch(() => ({}))) as Record<string, any>;
      if (!response.ok) {
        throw new FiscalRejectionError(
          String(data.mensagem || data.erro || `Rejeicao eNotas HTTP ${response.status}`),
          String(data.codigo || `HTTP_${response.status}`)
        );
      }

      const chave = String(data.codigoVerificacao || generateNumericKey44(request.notaFiscalId, '97'));
      return {
        provedor: 'enotas',
        provedorEstrategia: 'enotas',
        tipoNota,
        chaveAcesso: chave,
        protocoloAutorizacao: String(data.numero || `NFS${Date.now().toString().slice(-10)}`),
        urlDanfe: String(data.linkDownloadPDF || `${safeOrigin}/nfse/${chave}/pdf`),
        urlXml: String(data.linkDownloadXML || `${safeOrigin}/nfse/${chave}/xml`),
        autorizadaEm: new Date().toISOString()
      };
    }

    const chaveAcesso = generateNumericKey44(
      `enotas:${request.tenantId}:${request.notaFiscalId}:${request.comandaId}:${Date.now()}`,
      '97'
    );
    return {
      provedor: 'enotas',
      provedorEstrategia: 'enotas',
      tipoNota,
      chaveAcesso,
      protocoloAutorizacao: `NFS${Date.now().toString().slice(-10)}`,
      urlDanfe: `${safeOrigin}/nfse/${chaveAcesso}/danfe.pdf`,
      urlXml: `${safeOrigin}/nfse/${chaveAcesso}/nota.xml`,
      autorizadaEm: new Date().toISOString()
    };
  }
}

/**
 * Estrategia nula para clientes que optaram por "Nao emitir notas agora" (provider: 'none').
 */
export class NoneFiscalStrategy implements FiscalEmissionStrategy {
  public readonly providerName: FiscalProviderType = 'none';
  public readonly supportedDocumentKinds: FiscalDocumentKind[] = ['NFCE', 'NFE', 'NFSE'];

  async emitir(
    request: PartnerNfceDispatchRequest,
    config: FiscalProviderConfig
  ): Promise<PartnerNfceDispatchResponse> {
    return {
      provedor: 'none',
      provedorEstrategia: 'none',
      tipoNota: config.tipoNota || 'NFCE',
      chaveAcesso: '',
      protocoloAutorizacao: '',
      urlDanfe: '',
      urlXml: '',
      autorizadaEm: new Date().toISOString(),
      dispensada: true
    };
  }
}

/**
 * Roteador Multi-Provedor baseado em Strategy Pattern.
 * Mantem total compatibilidade com o CloudFiscalPartnerClient original.
 */
export class CloudFiscalPartnerClient implements FiscalPartnerApiClient {
  private readonly simulatedLatencyMs: number;
  private simulateNetworkOutage: boolean;
  private shouldFailWithNetworkError?: (req: PartnerNfceDispatchRequest) => boolean;
  private readonly strategies: Record<FiscalProviderType, FiscalEmissionStrategy>;

  constructor(options: CloudFiscalPartnerOptions = {}) {
    this.simulatedLatencyMs = options.simulatedLatencyMs ?? 15;
    this.simulateNetworkOutage = Boolean(options.simulateNetworkOutage);
    this.shouldFailWithNetworkError = options.shouldFailWithNetworkError;
    this.strategies = {
      focus: new FocusNfeStrategy(),
      plugnotas: new PlugNotasStrategy(),
      enotas: new ENotasStrategy(),
      none: new NoneFiscalStrategy()
    };
  }

  getStrategy(provider: FiscalProviderType): FiscalEmissionStrategy {
    return this.strategies[provider] || this.strategies.focus;
  }

  setSimulatedNetworkOutage(offline: boolean): void {
    this.simulateNetworkOutage = offline;
  }

  async emitirNfce(request: PartnerNfceDispatchRequest): Promise<PartnerNfceDispatchResponse> {
    const providerType = normalizeProviderType(
      request.providerConfig?.provider || request.provedor
    );
    const strategy = this.getStrategy(providerType);
    const resolvedConfig: FiscalProviderConfig = request.providerConfig || {
      provider: providerType,
      apiKey: '',
      environment: request.environment || 'producao',
      tipoNota: request.tipoNota || (providerType === 'enotas' ? 'NFSE' : 'NFCE')
    };

    if (this.simulatedLatencyMs > 0 && providerType !== 'none') {
      await new Promise((resolve) => setTimeout(resolve, this.simulatedLatencyMs));
    }

    if (
      providerType !== 'none' &&
      (this.simulateNetworkOutage ||
        (this.shouldFailWithNetworkError && this.shouldFailWithNetworkError(request)))
    ) {
      throw new FiscalNetworkError(
        `Falha de rede ao contatar ${providerType} / SEFAZ indisponivel (ECONNREFUSED / TIMEOUT).`,
        'SEFAZ_OFFLINE_NETWORK_ERROR'
      );
    }

    return strategy.emitir(request, resolvedConfig);
  }
}

// ============================================================================
// MOTOR FISCAL SOB DEMANDA (fiscal-service)
// ============================================================================

export interface FiscalServiceOptions {
  defaultProvider?: FiscalCloudProvider;
  partnerClient?: FiscalPartnerApiClient;
  outboxPollIntervalMs?: number;
}

export class FiscalService {
  private readonly db: FiscalDatabase;
  private readonly broker: FiscalDurableBrokerClient;
  private readonly partnerClient: FiscalPartnerApiClient;
  private readonly defaultProvider: FiscalCloudProvider;
  private readonly outboxPollIntervalMs: number;
  private unsubscribers: Array<() => Promise<void>> = [];
  private outboxTimer: ReturnType<typeof setInterval> | null = null;
  private readonly activeBatchJobs = new Set<Promise<void>>();

  constructor(
    db: FiscalDatabase,
    broker: FiscalDurableBrokerClient,
    options: FiscalServiceOptions = {}
  ) {
    this.db = db;
    this.broker = broker;
    this.defaultProvider =
      options.defaultProvider ||
      (process.env.FISCAL_PROVIDER === 'plugnotas' ? 'plugnotas' : 'focus_nfe');
    this.partnerClient = options.partnerClient || new CloudFiscalPartnerClient();
    this.outboxPollIntervalMs = options.outboxPollIntervalMs ?? 200;
  }

  async start(): Promise<void> {
    // REGRA INEGOCIAVEL: Nao escuta fechamento de venda (pdv.order.paid).
    // Escuta exclusivamente solicitacoes manuais avulsas e em lote sob demanda.
    this.unsubscribers = await this.broker.subscribeOnDemandEvents({
      onEmissaoAvulsaSolicitada: async (event) => {
        await this.handleEmissaoAvulsaEvent(event);
      },
      onEmissaoEmLoteSolicitada: async (event) => {
        await this.handleEmissaoEmLoteEvent(event);
      }
    });

    await this.flushOutbox();
    this.outboxTimer = setInterval(() => {
      void this.flushOutbox();
    }, this.outboxPollIntervalMs);
  }

  async waitForBackgroundJobs(): Promise<void> {
    while (this.activeBatchJobs.size > 0) {
      await Promise.allSettled(Array.from(this.activeBatchJobs));
    }
    await this.flushOutbox();
  }

  async stop(): Promise<void> {
    if (this.outboxTimer) {
      clearInterval(this.outboxTimer);
      this.outboxTimer = null;
    }
    await this.waitForBackgroundJobs();
    for (const unsub of this.unsubscribers) {
      await unsub();
    }
    this.unsubscribers = [];
    await this.broker.close();
  }

  private resolveProviderAndConfig(
    provedorPreferencial?: FiscalCloudProvider,
    providerConfig?: FiscalProviderConfig
  ): {
    provedorDisplay: FiscalCloudProvider | FiscalProviderType;
    provedorEstrategia: FiscalProviderType;
    tipoNota: FiscalDocumentKind;
    environment: FiscalEnvironment;
    effectiveConfig: FiscalProviderConfig;
  } {
    if (providerConfig) {
      const strategyKey = normalizeProviderType(providerConfig.provider);
      const tipoNota: FiscalDocumentKind =
        providerConfig.tipoNota || (strategyKey === 'enotas' ? 'NFSE' : 'NFCE');
      const environment: FiscalEnvironment =
        providerConfig.environment === 'homologacao' ? 'homologacao' : 'producao';
      return {
        provedorDisplay: strategyKey === 'focus' ? 'focus_nfe' : strategyKey,
        provedorEstrategia: strategyKey,
        tipoNota,
        environment,
        effectiveConfig: {
          provider: strategyKey,
          apiKey: String(providerConfig.apiKey || ''),
          environment,
          tipoNota
        }
      };
    }

    const legacy =
      provedorPreferencial === 'plugnotas'
        ? 'plugnotas'
        : provedorPreferencial === 'focus_nfe'
          ? 'focus_nfe'
          : this.defaultProvider;
    const strategyKey = normalizeProviderType(legacy);
    return {
      provedorDisplay: legacy,
      provedorEstrategia: strategyKey,
      tipoNota: 'NFCE',
      environment: 'producao',
      effectiveConfig: {
        provider: strategyKey,
        apiKey: '',
        environment: 'producao',
        tipoNota: 'NFCE'
      }
    };
  }

  private sanitizeNomeCliente(nome?: string): string | undefined {
    if (!nome) return undefined;
    const clean = String(nome).trim().slice(0, 120);
    return clean.length > 0 ? clean : undefined;
  }

  private async emitirNotaIndividual(params: {
    tenantId: number;
    unidadeId: number;
    opUuid: string;
    origemSolicitacao: 'avulsa' | 'lote';
    loteId?: string;
    solicitanteId: number;
    provedorDisplay: FiscalCloudProvider | FiscalProviderType;
    provedorEstrategia: FiscalProviderType;
    tipoNota: FiscalDocumentKind;
    environment: FiscalEnvironment;
    providerConfig: FiscalProviderConfig;
    comandaId: string;
    numeroMesaOuComanda: string;
    formaPagamento: 'pix' | 'credito' | 'debito' | 'dinheiro' | 'misto';
    valorTotalCentavos: number;
    itens: FiscalItemNotaContract[];
    documentoCliente?: string;
    nomeCliente?: string;
    eventIdToMark?: string;
  }): Promise<NotaFiscalRecord> {
    const existing = this.db.findNotaByOpUuid(params.tenantId, params.opUuid);
    if (existing) {
      if (params.eventIdToMark) this.db.markEventProcessed(params.eventIdToMark);
      return existing;
    }

    const now = new Date().toISOString();
    const docCheck = validarDocumentoFiscalCliente(params.documentoCliente);
    const nomeCliente = this.sanitizeNomeCliente(params.nomeCliente);

    const baseRecord: NotaFiscalRecord = {
      id: `nfce-${crypto.randomUUID()}`,
      opUuid: params.opUuid,
      tenantId: params.tenantId,
      unidadeId: params.unidadeId,
      loteId: params.loteId,
      origemSolicitacao: params.origemSolicitacao,
      comandaId: params.comandaId,
      numeroMesaOuComanda: params.numeroMesaOuComanda,
      solicitanteId: params.solicitanteId,
      provedor: params.provedorDisplay,
      provedorEstrategia: params.provedorEstrategia,
      tipoNota: params.tipoNota,
      ambienteFiscal: params.environment,
      formaPagamento: params.formaPagamento,
      valorTotalCentavos: params.valorTotalCentavos,
      itens: params.itens,
      documentoCliente: docCheck.limpo,
      tipoDocumentoCliente: docCheck.tipo,
      nomeCliente,
      status: 'Pendente',
      tentativasEnvio: 1,
      arquivadoLegal: false,
      criadoEm: now,
      atualizadoEm: now
    };

    if (params.provedorEstrategia === 'none') {
      baseRecord.status = 'Dispensada';
      baseRecord.ultimoErro =
        'Emissao fiscal desativada pelo cliente na Governanca (provider: none).';
      baseRecord.atualizadoEm = new Date().toISOString();
      return this.db.saveNotaFiscal(baseRecord, params.eventIdToMark);
    }

    if (!docCheck.valido) {
      baseRecord.status = 'Rejeitada';
      baseRecord.ultimoErro = docCheck.erro || 'Documento do cliente invalido.';
      baseRecord.atualizadoEm = new Date().toISOString();
      return this.db.saveNotaFiscal(baseRecord, params.eventIdToMark);
    }

    try {
      const result = await this.partnerClient.emitirNfce({
        notaFiscalId: baseRecord.id,
        tenantId: baseRecord.tenantId,
        unidadeId: baseRecord.unidadeId,
        provedor: baseRecord.provedor,
        providerConfig: params.providerConfig,
        tipoNota: params.tipoNota,
        environment: params.environment,
        comandaId: baseRecord.comandaId,
        numeroMesaOuComanda: baseRecord.numeroMesaOuComanda,
        formaPagamento: baseRecord.formaPagamento,
        valorTotalCentavos: baseRecord.valorTotalCentavos,
        itens: baseRecord.itens,
        documentoCliente: baseRecord.documentoCliente,
        tipoDocumentoCliente: baseRecord.tipoDocumentoCliente,
        nomeCliente: baseRecord.nomeCliente
      });

      baseRecord.status = result.dispensada ? 'Dispensada' : 'Autorizada';
      baseRecord.provedorEstrategia = result.provedorEstrategia;
      baseRecord.tipoNota = result.tipoNota;
      baseRecord.chaveAcesso = result.chaveAcesso || undefined;
      baseRecord.protocoloAutorizacao = result.protocoloAutorizacao || undefined;
      baseRecord.urlDanfe = result.urlDanfe || undefined;
      baseRecord.urlXml = result.urlXml || undefined;
      baseRecord.emitidaEm = result.autorizadaEm;
      baseRecord.atualizadoEm = result.autorizadaEm;
      return this.db.saveNotaFiscal(baseRecord, params.eventIdToMark);
    } catch (err) {
      const updatedAt = new Date().toISOString();
      if (err instanceof FiscalNetworkError) {
        baseRecord.status = 'Contingencia_Pendente';
        baseRecord.ultimoErro = err.message;
        baseRecord.proximaTentativaEm = new Date(Date.now() + 5 * 60 * 1000).toISOString();
        baseRecord.atualizadoEm = updatedAt;
        return this.db.saveNotaFiscal(baseRecord, params.eventIdToMark);
      }

      baseRecord.status = 'Rejeitada';
      baseRecord.ultimoErro =
        err instanceof Error ? err.message : 'Erro fiscal desconhecido ao emitir nota.';
      baseRecord.atualizadoEm = updatedAt;
      return this.db.saveNotaFiscal(baseRecord, params.eventIdToMark);
    }
  }

  async handleEmissaoAvulsaEvent(
    event: DomainEvent<'EmissaoFiscalAvulsaSolicitada'>
  ): Promise<NotaFiscalRecord> {
    if (this.db.hasProcessedEvent(event.eventId)) {
      const opUuid = event.payload.opUuid || `avulsa:${event.payload.solicitacaoId}`;
      const existing = this.db.findNotaByOpUuid(event.tenantId, opUuid);
      if (existing) return existing;
    }

    const p = event.payload;
    const opUuid = p.opUuid || `avulsa:${p.solicitacaoId}`;
    const resolved = this.resolveProviderAndConfig(p.provedorPreferencial, p.providerConfig);
    return this.emitirNotaIndividual({
      tenantId: event.tenantId,
      unidadeId: p.unidadeId,
      opUuid,
      origemSolicitacao: 'avulsa',
      solicitanteId: p.operadorId,
      provedorDisplay: resolved.provedorDisplay,
      provedorEstrategia: resolved.provedorEstrategia,
      tipoNota: resolved.tipoNota,
      environment: resolved.environment,
      providerConfig: resolved.effectiveConfig,
      comandaId: p.comandaId,
      numeroMesaOuComanda: p.numeroMesaOuComanda,
      formaPagamento: p.formaPagamento,
      valorTotalCentavos: p.valorTotalCentavos,
      itens: p.itens,
      documentoCliente: p.documentoCliente,
      nomeCliente: p.nomeCliente,
      eventIdToMark: event.eventId
    });
  }

  async handleEmissaoEmLoteEvent(
    event: DomainEvent<'EmissaoFiscalEmLoteSolicitada'>
  ): Promise<LoteFiscalRecord> {
    const p = event.payload;
    const opUuid = p.opUuid || `lote:${p.loteId}`;
    const existing = this.db.findLoteByOpUuid(event.tenantId, opUuid);
    if (existing) {
      this.db.markEventProcessed(event.eventId);
      return existing;
    }

    const resolved = this.resolveProviderAndConfig(p.provedorPreferencial, p.providerConfig);
    const now = new Date().toISOString();
    const loteInicial: LoteFiscalRecord = {
      id: p.loteId || `lote-${crypto.randomUUID()}`,
      opUuid,
      tenantId: event.tenantId,
      unidadeId: p.unidadeId,
      gerenteId: p.gerenteId,
      provedor: resolved.provedorDisplay,
      tipoNota: resolved.tipoNota,
      ambienteFiscal: resolved.environment,
      status: 'Em_Processamento',
      totalSolicitadas: Array.isArray(p.notas) ? p.notas.length : 0,
      totalSucesso: 0,
      totalFalha: 0,
      totalContingenciaPendente: 0,
      resultados: [],
      arquivadoLegal: false,
      criadoEm: now,
      atualizadoEm: now
    };

    this.db.saveLoteFiscal(loteInicial, event.eventId);

    const job = new Promise<void>((resolve) => {
      setImmediate(() => {
        void this.executarLoteEmBackground(
          loteInicial,
          Array.isArray(p.notas) ? p.notas : [],
          resolved,
          event.correlationId
        ).finally(resolve);
      });
    });

    this.activeBatchJobs.add(job);
    void job.finally(() => {
      this.activeBatchJobs.delete(job);
    });

    return loteInicial;
  }

  private async executarLoteEmBackground(
    lote: LoteFiscalRecord,
    notasSolicitadas: EmissaoFiscalLoteItemPayload[],
    resolved: {
      provedorDisplay: FiscalCloudProvider | FiscalProviderType;
      provedorEstrategia: FiscalProviderType;
      tipoNota: FiscalDocumentKind;
      environment: FiscalEnvironment;
      effectiveConfig: FiscalProviderConfig;
    },
    correlationId: string
  ): Promise<void> {
    const resultados: LoteFiscalNotaResultado[] = [];
    let totalSucesso = 0;
    let totalFalha = 0;
    let totalContingenciaPendente = 0;

    for (let index = 0; index < notasSolicitadas.length; index += 1) {
      const item = notasSolicitadas[index];
      const notaOpUuid = `${lote.opUuid}:item:${index}:${item.comandaId}`;
      const nota = await this.emitirNotaIndividual({
        tenantId: lote.tenantId,
        unidadeId: item.unidadeId || lote.unidadeId,
        opUuid: notaOpUuid,
        origemSolicitacao: 'lote',
        loteId: lote.id,
        solicitanteId: lote.gerenteId,
        provedorDisplay: resolved.provedorDisplay,
        provedorEstrategia: resolved.provedorEstrategia,
        tipoNota: resolved.tipoNota,
        environment: resolved.environment,
        providerConfig: resolved.effectiveConfig,
        comandaId: item.comandaId,
        numeroMesaOuComanda: item.numeroMesaOuComanda,
        formaPagamento: item.formaPagamento,
        valorTotalCentavos: item.valorTotalCentavos,
        itens: item.itens,
        documentoCliente: item.documentoCliente,
        nomeCliente: item.nomeCliente
      });

      const isSucesso = nota.status === 'Autorizada';
      if (isSucesso) {
        totalSucesso += 1;
      } else {
        totalFalha += 1;
        if (nota.status === 'Contingencia_Pendente') {
          totalContingenciaPendente += 1;
        }
      }

      resultados.push({
        notaFiscalId: nota.id,
        comandaId: nota.comandaId,
        numeroMesaOuComanda: nota.numeroMesaOuComanda,
        status: isSucesso ? 'Sucesso' : 'Falha',
        statusInterno: nota.status,
        tipoNota: nota.tipoNota,
        provedorEstrategia: nota.provedorEstrategia,
        documentoCliente: nota.documentoCliente,
        nomeCliente: nota.nomeCliente,
        chaveAcesso: nota.chaveAcesso,
        protocoloAutorizacao: nota.protocoloAutorizacao,
        urlDanfe: nota.urlDanfe,
        motivoFalha: isSucesso ? undefined : nota.ultimoErro
      });
    }

    const processadoEm = new Date().toISOString();
    const loteFinal: LoteFiscalRecord = {
      ...lote,
      status: totalFalha > 0 ? 'Concluido_Com_Falhas' : 'Concluido',
      totalSolicitadas: notasSolicitadas.length,
      totalSucesso,
      totalFalha,
      totalContingenciaPendente,
      resultados,
      atualizadoEm: processadoEm,
      concluidoEm: processadoEm
    };

    const loteEvent: DomainEvent<'LoteFiscalProcessado'> = {
      eventId: crypto.randomUUID(),
      eventType: 'LoteFiscalProcessado',
      schemaVersion: 1,
      occurredAt: processadoEm,
      tenantId: lote.tenantId,
      correlationId,
      producer: 'fiscal-service',
      payload: {
        loteId: loteFinal.id,
        unidadeId: loteFinal.unidadeId,
        gerenteId: loteFinal.gerenteId,
        provedor: loteFinal.provedor,
        tipoNota: loteFinal.tipoNota,
        totalSolicitadas: loteFinal.totalSolicitadas,
        totalSucesso: loteFinal.totalSucesso,
        totalFalha: loteFinal.totalFalha,
        totalContingenciaPendente: loteFinal.totalContingenciaPendente,
        resultados: loteFinal.resultados,
        processadoEm
      } satisfies LoteFiscalProcessadoPayload
    };

    this.db.commitLoteConcluidoWithOutbox(loteFinal, [loteEvent]);
    await this.flushOutbox();
  }

  async solicitarEmissaoAvulsa(
    tenantId: number,
    payload: EmissaoFiscalAvulsaSolicitadaPayload,
    correlationId: string = crypto.randomUUID()
  ): Promise<NotaFiscalRecord> {
    const event: DomainEvent<'EmissaoFiscalAvulsaSolicitada'> = {
      eventId: crypto.randomUUID(),
      eventType: 'EmissaoFiscalAvulsaSolicitada',
      schemaVersion: 1,
      occurredAt: new Date().toISOString(),
      tenantId,
      correlationId,
      producer: 'fiscal-service',
      payload
    };
    return this.handleEmissaoAvulsaEvent(event);
  }

  async solicitarEmissaoEmLote(
    tenantId: number,
    payload: EmissaoFiscalEmLoteSolicitadaPayload,
    correlationId: string = crypto.randomUUID()
  ): Promise<LoteFiscalRecord> {
    const event: DomainEvent<'EmissaoFiscalEmLoteSolicitada'> = {
      eventId: crypto.randomUUID(),
      eventType: 'EmissaoFiscalEmLoteSolicitada',
      schemaVersion: 1,
      occurredAt: new Date().toISOString(),
      tenantId,
      correlationId,
      producer: 'fiscal-service',
      payload
    };
    return this.handleEmissaoEmLoteEvent(event);
  }

  async reenviarContingenciasPendentes(
    tenantId: number,
    unidadeId?: number,
    providerConfigOverride?: FiscalProviderConfig
  ): Promise<{
    totalAvaliadas: number;
    autorizadas: NotaFiscalRecord[];
    aindaEmContingencia: NotaFiscalRecord[];
    rejeitadas: NotaFiscalRecord[];
  }> {
    const pendentes = this.db.listContingenciasPendentes(tenantId, unidadeId);
    const autorizadas: NotaFiscalRecord[] = [];
    const aindaEmContingencia: NotaFiscalRecord[] = [];
    const rejeitadas: NotaFiscalRecord[] = [];

    for (const nota of pendentes) {
      const updated: NotaFiscalRecord = {
        ...nota,
        tentativasEnvio: nota.tentativasEnvio + 1
      };
      const strategyKey = normalizeProviderType(
        providerConfigOverride?.provider || updated.provedorEstrategia || updated.provedor
      );
      const effectiveConfig: FiscalProviderConfig = providerConfigOverride || {
        provider: strategyKey,
        apiKey: '',
        environment: updated.ambienteFiscal || 'producao',
        tipoNota: updated.tipoNota || (strategyKey === 'enotas' ? 'NFSE' : 'NFCE')
      };

      try {
        const result = await this.partnerClient.emitirNfce({
          notaFiscalId: updated.id,
          tenantId: updated.tenantId,
          unidadeId: updated.unidadeId,
          provedor: updated.provedor,
          providerConfig: effectiveConfig,
          tipoNota: effectiveConfig.tipoNota,
          environment: effectiveConfig.environment,
          comandaId: updated.comandaId,
          numeroMesaOuComanda: updated.numeroMesaOuComanda,
          formaPagamento: updated.formaPagamento,
          valorTotalCentavos: updated.valorTotalCentavos,
          itens: updated.itens,
          documentoCliente: updated.documentoCliente,
          tipoDocumentoCliente: updated.tipoDocumentoCliente,
          nomeCliente: updated.nomeCliente
        });

        updated.status = result.dispensada ? 'Dispensada' : 'Autorizada';
        updated.chaveAcesso = result.chaveAcesso || undefined;
        updated.protocoloAutorizacao = result.protocoloAutorizacao || undefined;
        updated.urlDanfe = result.urlDanfe || undefined;
        updated.urlXml = result.urlXml || undefined;
        updated.emitidaEm = result.autorizadaEm;
        updated.atualizadoEm = result.autorizadaEm;
        updated.ultimoErro = undefined;
        updated.proximaTentativaEm = undefined;

        const saved = this.db.saveNotaFiscal(updated);
        autorizadas.push(saved);
      } catch (err) {
        updated.atualizadoEm = new Date().toISOString();
        if (err instanceof FiscalNetworkError) {
          updated.status = 'Contingencia_Pendente';
          updated.ultimoErro = err.message;
          updated.proximaTentativaEm = new Date(Date.now() + 5 * 60 * 1000).toISOString();
          aindaEmContingencia.push(this.db.saveNotaFiscal(updated));
        } else {
          updated.status = 'Rejeitada';
          updated.ultimoErro =
            err instanceof Error ? err.message : 'Rejeicao fiscal ao reenviar contingencia.';
          updated.proximaTentativaEm = undefined;
          rejeitadas.push(this.db.saveNotaFiscal(updated));
        }
      }
    }

    return {
      totalAvaliadas: pendentes.length,
      autorizadas,
      aindaEmContingencia,
      rejeitadas
    };
  }

  listNotasFiscais(
    tenantId: number,
    filters?: { unidadeId?: number; status?: NotaFiscalRecord['status']; loteId?: string }
  ): NotaFiscalRecord[] {
    return this.db.listNotasFiscais(tenantId, filters);
  }

  listContingenciasPendentes(tenantId: number, unidadeId?: number): NotaFiscalRecord[] {
    return this.db.listContingenciasPendentes(tenantId, unidadeId);
  }

  listLotesFiscais(tenantId: number, unidadeId?: number): LoteFiscalRecord[] {
    return this.db.listLotesFiscais(tenantId, unidadeId);
  }

  getLoteById(tenantId: number, loteId: string): LoteFiscalRecord | undefined {
    return this.db.getLoteById(tenantId, loteId);
  }

  getSnapshot(tenantId: number, unidadeId?: number) {
    const notas = this.db.listNotasFiscais(tenantId, { unidadeId });
    const lotes = this.db.listLotesFiscais(tenantId, unidadeId);
    const contingenciasPendentes = notas.filter((n) => n.status === 'Contingencia_Pendente');
    return {
      service: 'fiscal-service',
      modoEmissao: 'sob_demanda_manual_e_lote',
      emissaoAutomaticaNoFechamento: false,
      provedorPadrao: this.defaultProvider,
      estrategiasDisponiveis: ['focus', 'plugnotas', 'enotas', 'none'],
      tenantId,
      totalNotas: notas.length,
      totalAutorizadas: notas.filter((n) => n.status === 'Autorizada').length,
      totalContingenciaPendente: contingenciasPendentes.length,
      totalRejeitadas: notas.filter((n) => n.status === 'Rejeitada').length,
      totalLotes: lotes.length
    };
  }

  async flushOutbox(): Promise<void> {
    const pending = this.db.getPendingOutbox();
    for (const item of pending) {
      try {
        await this.broker.publish(item.event);
        this.db.markOutboxPublished(item.id);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao publicar evento fiscal';
        this.db.markOutboxFailed(item.id, msg);
      }
    }
  }
}
