import crypto from 'node:crypto';
import type {
  DomainEvent,
  EmissaoFiscalAvulsaSolicitadaPayload,
  EmissaoFiscalEmLoteSolicitadaPayload,
  EmissaoFiscalLoteItemPayload,
  FiscalCloudProvider,
  FiscalItemNotaContract,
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
  'api.sandbox.plugnotas.com.br'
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
// ADAPTADOR DE API PARCEIRA 100% NUVEM (FOCUS NFE / PLUGNOTAS)
// ============================================================================

export interface PartnerNfceDispatchRequest {
  notaFiscalId: string;
  tenantId: number;
  unidadeId: number;
  provedor: FiscalCloudProvider;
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
  provedor: FiscalCloudProvider;
  chaveAcesso: string;
  protocoloAutorizacao: string;
  urlDanfe: string;
  urlXml: string;
  autorizadaEm: string;
}

export interface FiscalPartnerApiClient {
  emitirNfce(request: PartnerNfceDispatchRequest): Promise<PartnerNfceDispatchResponse>;
}

export interface CloudFiscalPartnerOptions {
  defaultProvider?: FiscalCloudProvider;
  simulatedLatencyMs?: number;
  /** Permite simular queda de rede/SEFAZ offline em testes ou homologacao */
  simulateNetworkOutage?: boolean;
  /** Predicado opcional para simular falha seletiva (ex.: mesa especifica ou contingencia) */
  shouldFailWithNetworkError?: (req: PartnerNfceDispatchRequest) => boolean;
}

function generateNumericKey44(seed: string): string {
  const hashHex = crypto.createHash('sha256').update(seed).digest('hex');
  let digits = '35'; // UF SP padrao na simulacao + modelo 65 NFC-e
  for (let i = 0; i < hashHex.length && digits.length < 44; i += 2) {
    const byteVal = parseInt(hashHex.slice(i, i + 2), 16);
    digits += String(byteVal).padStart(2, '0');
  }
  return digits.slice(0, 44);
}

/**
 * Cliente 100% em nuvem para Focus NFe / PlugNotas.
 * - Em modo 'live' com credenciais em process.env (FISCAL_FOCUS_NFE_TOKEN ou FISCAL_PLUGNOTAS_TOKEN),
 *   envia via HTTPS apenas para hosts oficiais na allowlist.
 * - Em modo 'simulado' (padrao sem credenciais de producao), executa simulacao fiel de latencia,
 *   geracao de chave 44 digitos, protocolo e suporte a simulacao de erro de rede / SEFAZ offline.
 */
export class CloudFiscalPartnerClient implements FiscalPartnerApiClient {
  private readonly simulatedLatencyMs: number;
  private simulateNetworkOutage: boolean;
  private shouldFailWithNetworkError?: (req: PartnerNfceDispatchRequest) => boolean;

  constructor(options: CloudFiscalPartnerOptions = {}) {
    this.simulatedLatencyMs = options.simulatedLatencyMs ?? 15;
    this.simulateNetworkOutage = Boolean(options.simulateNetworkOutage);
    this.shouldFailWithNetworkError = options.shouldFailWithNetworkError;
  }

  setSimulatedNetworkOutage(offline: boolean): void {
    this.simulateNetworkOutage = offline;
  }

  async emitirNfce(request: PartnerNfceDispatchRequest): Promise<PartnerNfceDispatchResponse> {
    if (request.valorTotalCentavos <= 0 || !Number.isInteger(request.valorTotalCentavos)) {
      throw new FiscalRejectionError(
        'Valor total da NFC-e deve ser um inteiro positivo em centavos.',
        'VALOR_INVALIDO'
      );
    }
    if (!Array.isArray(request.itens) || request.itens.length === 0) {
      throw new FiscalRejectionError(
        'A NFC-e precisa conter ao menos um item fiscal.',
        'ITENS_OBRIGATORIOS'
      );
    }

    const mode = String(process.env.FISCAL_PROVIDER_MODE || 'simulado').toLowerCase();
    const liveBaseUrl = process.env.FISCAL_API_BASE_URL?.trim();
    const liveToken =
      request.provedor === 'plugnotas'
        ? process.env.FISCAL_PLUGNOTAS_TOKEN?.trim()
        : process.env.FISCAL_FOCUS_NFE_TOKEN?.trim();

    if (mode === 'live' && liveBaseUrl && liveToken) {
      return this.dispatchLiveHttps(request, liveBaseUrl, liveToken);
    }

    if (this.simulatedLatencyMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.simulatedLatencyMs));
    }

    if (
      this.simulateNetworkOutage ||
      (this.shouldFailWithNetworkError && this.shouldFailWithNetworkError(request))
    ) {
      throw new FiscalNetworkError(
        `Falha de rede ao contatar ${request.provedor} / SEFAZ indisponivel (ECONNREFUSED / TIMEOUT).`,
        'SEFAZ_OFFLINE_NETWORK_ERROR'
      );
    }

    const chaveAcesso = generateNumericKey44(
      `${request.tenantId}:${request.notaFiscalId}:${request.comandaId}:${Date.now()}`
    );
    const protocoloAutorizacao = `135${Date.now().toString().slice(-12)}`;
    const host =
      request.provedor === 'plugnotas'
        ? 'https://api.plugnotas.com.br'
        : 'https://api.focusnfe.com.br';

    return {
      provedor: request.provedor,
      chaveAcesso,
      protocoloAutorizacao,
      urlDanfe: `${host}/nfce/${chaveAcesso}/danfe.pdf`,
      urlXml: `${host}/nfce/${chaveAcesso}/nota.xml`,
      autorizadaEm: new Date().toISOString()
    };
  }

  private async dispatchLiveHttps(
    request: PartnerNfceDispatchRequest,
    rawBaseUrl: string,
    token: string
  ): Promise<PartnerNfceDispatchResponse> {
    const safeOrigin = validatePartnerBaseUrl(rawBaseUrl);
    const endpoint =
      request.provedor === 'plugnotas'
        ? `${safeOrigin}/nfce`
        : `${safeOrigin}/v2/nfce?ref=${encodeURIComponent(request.notaFiscalId)}`;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };
    if (request.provedor === 'plugnotas') {
      headers['x-api-key'] = token;
    } else {
      headers.Authorization = `Basic ${Buffer.from(`${token}:`).toString('base64')}`;
    }

    const body = {
      referencia: request.notaFiscalId,
      comanda_id: request.comandaId,
      mesa: request.numeroMesaOuComanda,
      valor_total: Number((request.valorTotalCentavos / 100).toFixed(2)),
      forma_pagamento: request.formaPagamento,
      destinatario:
        request.documentoCliente || request.nomeCliente
          ? {
              cpf: request.tipoDocumentoCliente === 'CPF' ? request.documentoCliente : undefined,
              cnpj: request.tipoDocumentoCliente === 'CNPJ' ? request.documentoCliente : undefined,
              nome: request.nomeCliente
            }
          : undefined,
      itens: request.itens.map((item, idx) => ({
        numero_item: idx + 1,
        codigo_produto: String(item.sku || item.produtoId),
        descricao: item.descricao,
        ncm: item.ncm || '21069090',
        cfop: item.cfop || '5102',
        quantidade: item.quantidade,
        valor_unitario: Number((item.valorUnitarioCentavos / 100).toFixed(2)),
        valor_bruto: Number((item.valorTotalCentavos / 100).toFixed(2))
      }))
    };

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000)
      });

      if (response.status >= 500 || response.status === 408 || response.status === 429) {
        throw new FiscalNetworkError(
          `Provedor fiscal ${request.provedor} indisponivel (HTTP ${response.status}).`,
          `HTTP_${response.status}`
        );
      }

      const data = (await response.json().catch(() => ({}))) as Record<string, any>;
      if (!response.ok) {
        throw new FiscalRejectionError(
          String(data.mensagem || data.erro || `Rejeicao fiscal HTTP ${response.status}`),
          String(data.codigo || `HTTP_${response.status}`)
        );
      }

      const chaveAcesso = String(
        data.chave_nfe || data.chave || generateNumericKey44(request.notaFiscalId)
      );
      return {
        provedor: request.provedor,
        chaveAcesso,
        protocoloAutorizacao: String(data.protocolo || `135${Date.now().toString().slice(-12)}`),
        urlDanfe: String(data.caminho_danfe || data.urlDanfe || `${safeOrigin}/nfce/${chaveAcesso}.pdf`),
        urlXml: String(data.caminho_xml_nota_fiscal || data.urlXml || `${safeOrigin}/nfce/${chaveAcesso}.xml`),
        autorizadaEm: new Date().toISOString()
      };
    } catch (err) {
      if (err instanceof FiscalNetworkError || err instanceof FiscalRejectionError) {
        throw err;
      }
      throw new FiscalNetworkError(
        `Erro de conectividade com provedor fiscal ${request.provedor}: ${
          err instanceof Error ? err.message : 'erro de rede'
        }`,
        'NETWORK_FETCH_FAILED'
      );
    }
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

  private normalizeProvedor(p?: FiscalCloudProvider): FiscalCloudProvider {
    return p === 'plugnotas' ? 'plugnotas' : p === 'focus_nfe' ? 'focus_nfe' : this.defaultProvider;
  }

  private sanitizeNomeCliente(nome?: string): string | undefined {
    if (!nome) return undefined;
    const clean = String(nome).trim().slice(0, 120);
    return clean.length > 0 ? clean : undefined;
  }

  /**
   * Emite uma unica NFC-e sob demanda (usado tanto para avulsa quanto para cada item de um lote).
   * - Valida CPF/CNPJ se fornecido.
   * - Se a API parceira retornar erro de rede/SEFAZ offline, persiste como Contingencia_Pendente.
   */
  private async emitirNotaIndividual(params: {
    tenantId: number;
    unidadeId: number;
    opUuid: string;
    origemSolicitacao: 'avulsa' | 'lote';
    loteId?: string;
    solicitanteId: number;
    provedor: FiscalCloudProvider;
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
      provedor: params.provedor,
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
        comandaId: baseRecord.comandaId,
        numeroMesaOuComanda: baseRecord.numeroMesaOuComanda,
        formaPagamento: baseRecord.formaPagamento,
        valorTotalCentavos: baseRecord.valorTotalCentavos,
        itens: baseRecord.itens,
        documentoCliente: baseRecord.documentoCliente,
        tipoDocumentoCliente: baseRecord.tipoDocumentoCliente,
        nomeCliente: baseRecord.nomeCliente
      });

      baseRecord.status = 'Autorizada';
      baseRecord.chaveAcesso = result.chaveAcesso;
      baseRecord.protocoloAutorizacao = result.protocoloAutorizacao;
      baseRecord.urlDanfe = result.urlDanfe;
      baseRecord.urlXml = result.urlXml;
      baseRecord.emitidaEm = result.autorizadaEm;
      baseRecord.atualizadoEm = result.autorizadaEm;
      return this.db.saveNotaFiscal(baseRecord, params.eventIdToMark);
    } catch (err) {
      const updatedAt = new Date().toISOString();
      if (err instanceof FiscalNetworkError) {
        // REGRA 4 (Contingencia): erro de rede / SEFAZ offline grava como Contingencia_Pendente
        baseRecord.status = 'Contingencia_Pendente';
        baseRecord.ultimoErro = err.message;
        baseRecord.proximaTentativaEm = new Date(Date.now() + 5 * 60 * 1000).toISOString();
        baseRecord.atualizadoEm = updatedAt;
        return this.db.saveNotaFiscal(baseRecord, params.eventIdToMark);
      }

      baseRecord.status = 'Rejeitada';
      baseRecord.ultimoErro =
        err instanceof Error ? err.message : 'Erro fiscal desconhecido ao emitir NFC-e.';
      baseRecord.atualizadoEm = updatedAt;
      return this.db.saveNotaFiscal(baseRecord, params.eventIdToMark);
    }
  }

  /**
   * Handler do evento EmissaoFiscalAvulsaSolicitada (consumido via Message Broker).
   */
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
    return this.emitirNotaIndividual({
      tenantId: event.tenantId,
      unidadeId: p.unidadeId,
      opUuid,
      origemSolicitacao: 'avulsa',
      solicitanteId: p.operadorId,
      provedor: this.normalizeProvedor(p.provedorPreferencial),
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

  /**
   * Handler do evento EmissaoFiscalEmLoteSolicitada (consumido via Message Broker).
   * Registra o lote imediatamente e dispara o processamento em background,
   * emitindo LoteFiscalProcessado ao finalizar.
   */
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

    const provedor = this.normalizeProvedor(p.provedorPreferencial);
    const now = new Date().toISOString();
    const loteInicial: LoteFiscalRecord = {
      id: p.loteId || `lote-${crypto.randomUUID()}`,
      opUuid,
      tenantId: event.tenantId,
      unidadeId: p.unidadeId,
      gerenteId: p.gerenteId,
      provedor,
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

    // Processamento assincrono em background (nao bloqueia o consumidor do broker nem a requisicao HTTP)
    const job = new Promise<void>((resolve) => {
      setImmediate(() => {
        void this.executarLoteEmBackground(
          loteInicial,
          Array.isArray(p.notas) ? p.notas : [],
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
        provedor: lote.provedor,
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

  /**
   * Acionamento via HTTP/API para solicitar emissao avulsa sob demanda (sem acoplar ao PDV).
   */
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

  /**
   * Acionamento via HTTP/API para disparar um lote em background.
   */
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

  /**
   * Reenvia todas as notas salvas em Contingencia_Pendente de um tenant quando a SEFAZ/rede voltar.
   */
  async reenviarContingenciasPendentes(
    tenantId: number,
    unidadeId?: number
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
      try {
        const result = await this.partnerClient.emitirNfce({
          notaFiscalId: updated.id,
          tenantId: updated.tenantId,
          unidadeId: updated.unidadeId,
          provedor: updated.provedor,
          comandaId: updated.comandaId,
          numeroMesaOuComanda: updated.numeroMesaOuComanda,
          formaPagamento: updated.formaPagamento,
          valorTotalCentavos: updated.valorTotalCentavos,
          itens: updated.itens,
          documentoCliente: updated.documentoCliente,
          tipoDocumentoCliente: updated.tipoDocumentoCliente,
          nomeCliente: updated.nomeCliente
        });

        updated.status = 'Autorizada';
        updated.chaveAcesso = result.chaveAcesso;
        updated.protocoloAutorizacao = result.protocoloAutorizacao;
        updated.urlDanfe = result.urlDanfe;
        updated.urlXml = result.urlXml;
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
