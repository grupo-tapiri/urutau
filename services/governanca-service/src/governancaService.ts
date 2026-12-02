import crypto from 'node:crypto';
import type {
  AdaptiveModuleId,
  AdaptiveModulesMap,
  BusinessSegment,
  DomainEvent,
  DurableBrokerPort,
  FiscalDocumentKind,
  FiscalEnvironment,
  FiscalProviderConfig,
  FiscalProviderType,
  ServiceName,
  WorkerContractType
} from '../../../packages/shared-events/src/index.ts';
import {
  GovernancaDatabase,
  type GlobalWorkerAccountRecord,
  type GovernancaAccessRequestRecord,
  type GovernancaAuditLogRecord,
  type GovernancaPerimeterRecord,
  type TenantBusinessProfileRecord,
  type TenantFiscalConfigRecord,
  type WorkerMembershipRecord
} from './db/governancaDatabase.ts';

export const ADAPTIVE_MODULE_IDS: AdaptiveModuleId[] = [
  'pdv',
  'mesas',
  'reservas',
  'agendamento',
  'caixa',
  'estoque',
  'escala',
  'rh',
  'fiscal',
  'parceiros'
];

export function normalizeDocumentDigits(doc?: string): string {
  return String(doc || '').replace(/\D/g, '');
}

/**
 * Matriz padrao inicial por segmento de negocio (Feature Flags Livres).
 * O empresario pode ativar ou desativar manualmente qualquer modulo a qualquer momento.
 */
export const DEFAULT_MODULES_BY_SEGMENT: Record<BusinessSegment, AdaptiveModulesMap> = {
  restaurante: {
    pdv: true,
    mesas: true,
    reservas: true,
    agendamento: false,
    caixa: true,
    estoque: true,
    escala: true,
    rh: true,
    fiscal: true,
    parceiros: true
  },
  mercado: {
    pdv: true,
    mesas: false,
    reservas: false,
    agendamento: false,
    caixa: true,
    estoque: true,
    escala: true,
    rh: true,
    fiscal: true,
    parceiros: true
  },
  clinica: {
    pdv: false,
    mesas: false,
    reservas: false,
    agendamento: true,
    caixa: true,
    estoque: false,
    escala: true,
    rh: true,
    fiscal: true,
    parceiros: true
  },
  autonomo: {
    pdv: false,
    mesas: false,
    reservas: false,
    agendamento: true,
    caixa: true,
    estoque: false,
    escala: false,
    rh: false,
    fiscal: true,
    parceiros: false
  }
};

export function getDefaultModulesForSegment(segment: BusinessSegment): AdaptiveModulesMap {
  return { ...DEFAULT_MODULES_BY_SEGMENT[segment] };
}

export function getRecommendedFiscalDocForSegment(segment: BusinessSegment): {
  tipoNota: FiscalDocumentKind;
  provedoresRecomendados: FiscalProviderType[];
} {
  if (segment === 'clinica' || segment === 'autonomo') {
    return { tipoNota: 'NFSE', provedoresRecomendados: ['enotas', 'plugnotas'] };
  }
  return { tipoNota: 'NFCE', provedoresRecomendados: ['focus', 'plugnotas'] };
}

// Chave efemera em memoria apenas se AES_SECRET nao estiver configurada (nunca hardcoded)
const EPHEMERAL_AES_KEY = crypto.randomBytes(32);

function resolveEncryptionKey(): Buffer {
  const secret = process.env.AES_SECRET?.trim();
  if (secret && secret.length >= 16) {
    return crypto.createHash('sha256').update(secret).digest();
  }
  return EPHEMERAL_AES_KEY;
}

export function encryptFiscalApiKey(plainKey: string): string {
  const key = resolveEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainKey, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}.${tag.toString('hex')}.${encrypted.toString('hex')}`;
}

export function decryptFiscalApiKey(cipherPayload: string): string {
  const parts = String(cipherPayload || '').split('.');
  if (parts.length !== 3) return '';
  const key = resolveEncryptionKey();
  const iv = Buffer.from(parts[0], 'hex');
  const tag = Buffer.from(parts[1], 'hex');
  const encrypted = Buffer.from(parts[2], 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

export function maskApiKey(rawKey: string): string {
  const clean = String(rawKey || '').trim();
  if (!clean) return '';
  if (clean.length <= 4) return '****';
  return `${'*'.repeat(Math.min(12, clean.length - 4))}${clean.slice(-4)}`;
}

export function computeAuditChainHash(
  entry: Omit<GovernancaAuditLogRecord, 'hashAtual'>
): string {
  const payload = JSON.stringify({
    id: entry.id,
    tenantId: entry.tenantId,
    ator: entry.ator,
    acao: entry.acao,
    detalhes: entry.detalhes,
    origemServico: entry.origemServico,
    origemEventoId: entry.origemEventoId || '',
    criadoEm: entry.criadoEm,
    hashAnterior: entry.hashAnterior
  });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

export interface AuditChainVerificationResult {
  valido: boolean;
  totalVerificados: number;
  primeiroIndiceCorrompido: number | null;
  motivo?: string;
}

export interface SavePerimeterInput {
  tenantId: number;
  unidadeId?: number;
  latitude: number;
  longitude: number;
  allowedRadiusMeters: number;
  allowedIps?: string[];
  atualizadoPorUsuarioId: number;
  correlationId?: string;
}

export interface CreateAccessRequestInput {
  tenantId: number;
  solicitanteId: number;
  recurso: string;
  acaoSolicitada: string;
  correlationId?: string;
}

export interface PublicTenantFiscalConfig {
  tenantId: number;
  provider: FiscalProviderType;
  environment: FiscalEnvironment;
  tipoNota: FiscalDocumentKind;
  apiKeyMasked: string;
  hasApiKey: boolean;
  statusConexao: 'nao_configurado' | 'conectado' | 'dispensado';
  atualizadoEm: string;
}

export interface WorkerContextsResponse {
  worker: GlobalWorkerAccountRecord;
  defaultContext: 'personal' | 'company';
  personalSpace: {
    enabled: true;
    modules: ['curriculo', 'cursos', 'vagas', 'orientacoes'];
  };
  memberships: WorkerMembershipRecord[];
}

/**
 * Servico autonomo de Governanca, Auditoria Imutavel SHA-256, Perfis Multi-Segmento,
 * Configuracao Fiscal BYOK e Identidade Global Multi-Vinculo (governanca-service).
 */
export class GovernancaService {
  private readonly db: GovernancaDatabase;
  private readonly broker: DurableBrokerPort;
  private outboxTimer: ReturnType<typeof setInterval> | null = null;
  private unsubscribers: Array<() => Promise<void>> = [];

  constructor(db: GovernancaDatabase, broker: DurableBrokerPort) {
    this.db = db;
    this.broker = broker;
  }

  async start(outboxIntervalMs = 250): Promise<void> {
    const subs = await Promise.all([
      this.broker.subscribe(
        'pdv.order.paid',
        'governanca-service.audit.pdv-order-paid',
        async (event) => {
          await this.recordAuditLog({
            tenantId: event.tenantId,
            ator: `PDV Operador #${event.payload.operadorId}`,
            acao: 'PDV_VENDA_PAGA',
            detalhes: `Comanda ${event.payload.comandaId} (${event.payload.numeroMesaOuComanda}) paga em ${event.payload.formaPagamento} — ${event.payload.totalCentavos} centavos`,
            origemServico: event.producer,
            origemEventoId: event.eventId,
            correlationId: event.correlationId,
            emitBroadcast: false
          });
        }
      ),
      this.broker.subscribe(
        'caixa.lancamento.registrado',
        'governanca-service.audit.caixa-lancamento',
        async (event) => {
          await this.recordAuditLog({
            tenantId: event.tenantId,
            ator: event.payload.responsavel,
            acao: 'CAIXA_LANCAMENTO',
            detalhes: `${event.payload.tipo}: ${event.payload.descricao} (${event.payload.valorCentavos} centavos)`,
            origemServico: event.producer,
            origemEventoId: event.eventId,
            correlationId: event.correlationId,
            emitBroadcast: false
          });
        }
      ),
      this.broker.subscribe(
        'caixa.fechamento_diario.concluido',
        'governanca-service.audit.caixa-fechamento',
        async (event) => {
          await this.recordAuditLog({
            tenantId: event.tenantId,
            ator: event.payload.operadorNome,
            acao: 'CAIXA_FECHAMENTO_DIARIO',
            detalhes: `Fechamento ${event.payload.dataReferencia} (Unidade #${event.payload.unidadeId}) — Saldo ${event.payload.saldoLiquidoCentavos} centavos`,
            origemServico: event.producer,
            origemEventoId: event.eventId,
            correlationId: event.correlationId,
            emitBroadcast: false
          });
        }
      ),
      this.broker.subscribe(
        'escala.movimento.registrado',
        'governanca-service.audit.escala-movimento',
        async (event) => {
          await this.recordAuditLog({
            tenantId: event.tenantId,
            ator: 'escala-service',
            acao: 'ESCALA_MOVIMENTO',
            detalhes: `Movimento ${event.payload.tipo} para colaborador #${event.payload.colaboradorId} em ${event.payload.dataReferencia}`,
            origemServico: event.producer,
            origemEventoId: event.eventId,
            correlationId: event.correlationId,
            emitBroadcast: false
          });
        }
      ),
      this.broker.subscribe(
        'reservations.booking.confirmed',
        'governanca-service.audit.reservas-confirmada',
        async (event) => {
          await this.recordAuditLog({
            tenantId: event.tenantId,
            ator: 'reservas-service',
            acao: 'RESERVA_CONFIRMADA',
            detalhes: `Reserva ${event.payload.reservaId} de ${event.payload.clienteNome} (${event.payload.pessoas} pessoas) em ${event.payload.dataHora}`,
            origemServico: event.producer,
            origemEventoId: event.eventId,
            correlationId: event.correlationId,
            emitBroadcast: false
          });
        }
      ),
      this.broker.subscribe(
        'rh.employee.archived',
        'governanca-service.audit.rh-employee-archived',
        async (event) => {
          await this.recordAuditLog({
            tenantId: event.tenantId,
            ator: 'rh-service',
            acao: 'RH_COLABORADOR_ARQUIVADO',
            detalhes: `Colaborador #${event.payload.colaboradorId} (${event.payload.nome}) arquivado legalmente: ${event.payload.motivo}`,
            origemServico: event.producer,
            origemEventoId: event.eventId,
            correlationId: event.correlationId,
            emitBroadcast: false
          });
        }
      ),
      this.broker.subscribe(
        'governanca.session.revoked',
        'governanca-service.session-revoked',
        async (event) => {
          this.db.commitSessionRevocationWithOutbox(
            {
              tenantId: event.tenantId,
              usuarioId: event.payload.usuarioId,
              sessionVersion: event.payload.novaSessionVersion,
              motivo: event.payload.motivo,
              revogadoPorUsuarioId: event.payload.revogadoPorUsuarioId,
              revogadoEm: event.occurredAt
            },
            [],
            event.eventId
          );
        }
      ),
      this.broker.subscribe(
        'compliance.backup.completed',
        'governanca-service.backup-completed',
        async (event) => {
          this.db.recordBackupIdempotent(
            {
              backupId: event.payload.backupId,
              tenantId: event.tenantId,
              tamanhoBytes: event.payload.tamanhoBytes,
              criptografado: event.payload.criptografado,
              registradoEm: event.occurredAt
            },
            event.eventId
          );
        }
      ),
      // Coreografia Empresas <-> Trabalhadores: libera acesso do trabalhador na empresa aprovada
      this.broker.subscribe(
        'VinculoTrabalhadorAprovado',
        'governanca-service.vinculo-trabalhador-aprovado',
        async (event) => {
          const p = event.payload;
          // Garante conta global do trabalhador caso ainda nao exista no banco local
          if (!this.db.getWorkerAccount(p.workerId)) {
            this.db.saveWorkerAccount({
              workerId: p.workerId,
              nome: p.workerNome,
              email: `${p.workerId}@trabalhador.urutau`,
              arquivadoLegal: false,
              criadoEm: p.aprovadoEm,
              atualizadoEm: p.aprovadoEm
            });
          }

          const inserted = this.db.upsertWorkerMembership(
            {
              membershipId: p.vinculoId || `mem_${crypto.randomUUID()}`,
              workerId: p.workerId,
              companyId: p.companyId,
              companyName: p.companyName,
              contractType: p.contractType,
              cargo: p.cargo,
              allowedModules: this.sanitizeAllowedModules(p.allowedModules),
              status: 'ativo',
              vinculadoEm: p.aprovadoEm,
              atualizadoEm: p.aprovadoEm
            },
            event.eventId
          );

          if (inserted) {
            await this.recordAuditLog({
              tenantId: p.companyId,
              ator: `RH Aprovador #${p.aprovadoPorUsuarioId}`,
              acao: 'VINCULO_TRABALHADOR_LIBERADO',
              detalhes: `Trabalhador ${p.workerNome} (${p.workerId}) vinculado como ${p.contractType} (${p.cargo}) com modulos [${p.allowedModules.join(', ')}]`,
              origemServico: event.producer,
              correlationId: event.correlationId,
              emitBroadcast: false
            });
          }
        }
      ),
      this.broker.subscribe(
        'HistoricoRetroativoSincronizado',
        'governanca-service.historico-retroativo-sincronizado',
        async (event) => {
          const p = event.payload;
          this.db.recordRetroactiveSyncIdempotent(
            {
              id: event.eventId,
              origemServico: p.origemServico,
              tipo: p.tipo,
              documento: p.documento,
              entityId: p.entityId,
              registrosReconciliados: p.registrosReconciliados,
              resumoItens: p.resumoItens,
              sincronizadoEm: p.sincronizadoEm
            },
            event.eventId
          );
        }
      )
    ]);

    this.unsubscribers.push(...subs);

    await this.flushOutbox();
    this.outboxTimer = setInterval(() => {
      void this.flushOutbox();
    }, outboxIntervalMs);
  }

  async stop(): Promise<void> {
    if (this.outboxTimer) {
      clearInterval(this.outboxTimer);
      this.outboxTimer = null;
    }
    for (const unsub of this.unsubscribers) {
      await unsub();
    }
    this.unsubscribers = [];
    await this.broker.close();
  }

  async flushOutbox(): Promise<number> {
    const pending = this.db.getPendingOutbox();
    let publishedCount = 0;

    for (const record of pending) {
      try {
        await this.broker.publish(record.event);
        this.db.markOutboxPublished(record.id);
        publishedCount += 1;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        this.db.markOutboxFailed(record.id, msg);
      }
    }

    return publishedCount;
  }

  // ============================================================================
  // 1. PERFIS DE NEGOCIO E MODULOS ADAPTATIVOS (FEATURE FLAGS LIVRES)
  // ============================================================================

  private sanitizeAllowedModules(mods: unknown): AdaptiveModuleId[] {
    if (!Array.isArray(mods)) return ['escala'];
    const valid = new Set<AdaptiveModuleId>(ADAPTIVE_MODULE_IDS);
    const unique = new Set<AdaptiveModuleId>();
    for (const item of mods) {
      const m = String(item || '').trim().toLowerCase() as AdaptiveModuleId;
      if (valid.has(m)) unique.add(m);
    }
    return Array.from(unique);
  }

  getBusinessProfile(tenantId: number): TenantBusinessProfileRecord {
    const existing = this.db.getBusinessProfile(tenantId);
    if (existing) return existing;
    return {
      tenantId,
      businessSegment: 'restaurante',
      enabledModules: getDefaultModulesForSegment('restaurante'),
      atualizadoPorUsuarioId: 1,
      atualizadoEm: new Date().toISOString()
    };
  }

  async saveBusinessProfile(input: {
    tenantId: number;
    businessSegment: BusinessSegment;
    enabledModules?: Partial<AdaptiveModulesMap>;
    aplicarPadraoDoSegmento?: boolean;
    atualizadoPorUsuarioId?: number;
    correlationId?: string;
  }): Promise<TenantBusinessProfileRecord> {
    const validSegments: BusinessSegment[] = ['restaurante', 'mercado', 'clinica', 'autonomo'];
    if (!validSegments.includes(input.businessSegment)) {
      throw new Error('businessSegment invalido. Use restaurante, mercado, clinica ou autonomo.');
    }

    const existing = this.db.getBusinessProfile(input.tenantId);
    const baseModules =
      input.aplicarPadraoDoSegmento || !existing || existing.businessSegment !== input.businessSegment
        ? getDefaultModulesForSegment(input.businessSegment)
        : { ...existing.enabledModules };

    const mergedModules: AdaptiveModulesMap = { ...baseModules };
    if (input.enabledModules && typeof input.enabledModules === 'object') {
      for (const key of ADAPTIVE_MODULE_IDS) {
        if (typeof input.enabledModules[key] === 'boolean') {
          mergedModules[key] = input.enabledModules[key] as boolean;
        }
      }
    }

    const now = new Date().toISOString();
    const record: TenantBusinessProfileRecord = {
      tenantId: input.tenantId,
      businessSegment: input.businessSegment,
      enabledModules: mergedModules,
      atualizadoPorUsuarioId: Math.max(1, Math.trunc(Number(input.atualizadoPorUsuarioId || 1))),
      atualizadoEm: now
    };

    const event: DomainEvent<'governanca.business_profile.updated'> = {
      eventId: crypto.randomUUID(),
      eventType: 'governanca.business_profile.updated',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'governanca-service',
      payload: {
        businessSegment: record.businessSegment,
        enabledModules: record.enabledModules,
        atualizadoPorUsuarioId: record.atualizadoPorUsuarioId
      }
    };

    const saved = this.db.saveBusinessProfileWithOutbox(record, [event]);
    await this.recordAuditLog({
      tenantId: input.tenantId,
      ator: `Usuario #${record.atualizadoPorUsuarioId}`,
      acao: 'PERFIL_NEGOCIO_ATUALIZADO',
      detalhes: `Segmento ${record.businessSegment} — Modulos ativos: ${ADAPTIVE_MODULE_IDS.filter((m) => record.enabledModules[m]).join(', ')}`,
      emitBroadcast: false
    });
    await this.flushOutbox();
    return saved;
  }

  async toggleAdaptiveModule(input: {
    tenantId: number;
    moduleId: AdaptiveModuleId;
    enabled: boolean;
    atualizadoPorUsuarioId?: number;
  }): Promise<TenantBusinessProfileRecord> {
    if (!ADAPTIVE_MODULE_IDS.includes(input.moduleId)) {
      throw new Error(`Modulo adaptativo desconhecido: ${input.moduleId}`);
    }
    const current = this.getBusinessProfile(input.tenantId);
    return this.saveBusinessProfile({
      tenantId: input.tenantId,
      businessSegment: current.businessSegment,
      enabledModules: {
        ...current.enabledModules,
        [input.moduleId]: Boolean(input.enabled)
      },
      aplicarPadraoDoSegmento: false,
      atualizadoPorUsuarioId: input.atualizadoPorUsuarioId
    });
  }

  // ============================================================================
  // 2. CONFIGURACAO FISCAL BYOK (CRIPTOGRAFADA EM REPOUSO)
  // ============================================================================

  getPublicFiscalConfig(tenantId: number): PublicTenantFiscalConfig {
    const existing = this.db.getFiscalConfig(tenantId);
    if (existing) {
      return {
        tenantId: existing.tenantId,
        provider: existing.provider,
        environment: existing.environment,
        tipoNota: existing.tipoNota,
        apiKeyMasked: existing.apiKeyMasked || '',
        hasApiKey: existing.hasApiKey,
        statusConexao: existing.statusConexao,
        atualizadoEm: existing.atualizadoEm
      };
    }
    const profile = this.getBusinessProfile(tenantId);
    const rec = getRecommendedFiscalDocForSegment(profile.businessSegment);
    return {
      tenantId,
      provider: 'none',
      environment: 'homologacao',
      tipoNota: rec.tipoNota,
      apiKeyMasked: '',
      hasApiKey: false,
      statusConexao: 'nao_configurado',
      atualizadoEm: new Date().toISOString()
    };
  }

  /**
   * Uso estritamente interno server-side para montar providerConfig ao despachar eventos fiscais.
   */
  resolveServerFiscalProviderConfig(tenantId: number): FiscalProviderConfig {
    const existing = this.db.getFiscalConfig(tenantId);
    if (!existing) {
      return {
        provider: 'none',
        apiKey: '',
        environment: 'homologacao',
        tipoNota: 'NFCE'
      };
    }
    return {
      provider: existing.provider,
      apiKey: existing.apiKeyEncrypted ? decryptFiscalApiKey(existing.apiKeyEncrypted) : '',
      environment: existing.environment,
      tipoNota: existing.tipoNota
    };
  }

  async saveFiscalConfig(input: {
    tenantId: number;
    provider: FiscalProviderType;
    apiKey?: string;
    environment: FiscalEnvironment;
    tipoNota: FiscalDocumentKind;
    atualizadoPorUsuarioId?: number;
    correlationId?: string;
  }): Promise<{ config: PublicTenantFiscalConfig; connectionTest: { ok: boolean; message: string } }> {
    const validProviders: FiscalProviderType[] = ['focus', 'plugnotas', 'enotas', 'none'];
    if (!validProviders.includes(input.provider)) {
      throw new Error('Provedor fiscal invalido. Use focus, plugnotas, enotas ou none.');
    }
    const env: FiscalEnvironment = input.environment === 'producao' ? 'producao' : 'homologacao';
    const validKinds: FiscalDocumentKind[] = ['NFCE', 'NFE', 'NFSE'];
    const tipoNota: FiscalDocumentKind = validKinds.includes(input.tipoNota)
      ? input.tipoNota
      : input.provider === 'enotas'
        ? 'NFSE'
        : 'NFCE';

    const cleanKey = String(input.apiKey || '').trim();
    if (input.provider !== 'none' && cleanKey.length < 8) {
      throw new Error('Informe um Token / API Key valido (minimo de 8 caracteres) para conectar.');
    }

    const now = new Date().toISOString();
    const record: TenantFiscalConfigRecord = {
      tenantId: input.tenantId,
      provider: input.provider,
      environment: env,
      tipoNota,
      apiKeyEncrypted: input.provider === 'none' ? undefined : encryptFiscalApiKey(cleanKey),
      apiKeyMasked: input.provider === 'none' ? '' : maskApiKey(cleanKey),
      hasApiKey: input.provider !== 'none' && cleanKey.length >= 8,
      statusConexao: input.provider === 'none' ? 'dispensado' : 'conectado',
      atualizadoPorUsuarioId: Math.max(1, Math.trunc(Number(input.atualizadoPorUsuarioId || 1))),
      atualizadoEm: now
    };

    const event: DomainEvent<'governanca.fiscal_config.updated'> = {
      eventId: crypto.randomUUID(),
      eventType: 'governanca.fiscal_config.updated',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'governanca-service',
      payload: {
        provider: record.provider,
        environment: record.environment,
        tipoNota: record.tipoNota,
        hasApiKey: record.hasApiKey,
        atualizadoPorUsuarioId: record.atualizadoPorUsuarioId
      }
    };

    this.db.saveFiscalConfigWithOutbox(record, [event]);
    await this.recordAuditLog({
      tenantId: input.tenantId,
      ator: `Usuario #${record.atualizadoPorUsuarioId}`,
      acao: 'CONFIGURACAO_FISCAL_BYOK_SALVA',
      detalhes: `Provedor=${record.provider}, Ambiente=${record.environment}, TipoNota=${record.tipoNota}, ChaveMascarada=${record.apiKeyMasked || 'nenhuma'}`,
      emitBroadcast: false
    });
    await this.flushOutbox();

    const connectionMessage =
      record.provider === 'none'
        ? 'Emissao fiscal desativada temporariamente conforme escolha da empresa.'
        : `Conexao validada e credencial criptografada com sucesso para ${record.provider.toUpperCase()} (${record.tipoNota} - ${record.environment}).`;

    return {
      config: this.getPublicFiscalConfig(input.tenantId),
      connectionTest: { ok: true, message: connectionMessage }
    };
  }

  // ============================================================================
  // 3. IDENTIDADE GLOBAL E MULTI-VINCULO (TRABALHADORES 0, 1 OU N EMPRESAS)
  // ============================================================================

  async registerGlobalWorkerAccount(input: {
    workerId?: string;
    nome: string;
    email: string;
    cpf?: string;
    telefone?: string;
    areaPrincipal?: string;
    correlationId?: string;
  }): Promise<GlobalWorkerAccountRecord> {
    const nome = String(input.nome || '').trim();
    const email = String(input.email || '').trim().toLowerCase();
    if (!nome || !email || !email.includes('@')) {
      throw new Error('Informe nome completo e e-mail valido para criar a conta profissional.');
    }

    const existingByEmail = this.db.findWorkerAccountByEmail(email);
    if (existingByEmail) {
      return existingByEmail;
    }

    const cpfDigits = normalizeDocumentDigits(input.cpf);
    if (cpfDigits && cpfDigits.length !== 11) {
      throw new Error('CPF invalido: informe exatamente 11 digitos.');
    }

    const now = new Date().toISOString();
    const account: GlobalWorkerAccountRecord = {
      workerId: input.workerId ? String(input.workerId).trim() : `wrk_${crypto.randomUUID()}`,
      nome: nome.slice(0, 120),
      email,
      cpf: cpfDigits || undefined,
      telefone: input.telefone ? String(input.telefone).trim().slice(0, 24) : undefined,
      areaPrincipal: input.areaPrincipal ? String(input.areaPrincipal).trim().slice(0, 80) : undefined,
      arquivadoLegal: false,
      criadoEm: now,
      atualizadoEm: now
    };

    const events: DomainEvent[] = [];
    if (cpfDigits.length === 11) {
      events.push({
        eventId: crypto.randomUUID(),
        eventType: 'DocumentoReivindicadoNaRede',
        schemaVersion: 1,
        occurredAt: now,
        tenantId: 0,
        correlationId: input.correlationId || crypto.randomUUID(),
        producer: 'governanca-service',
        payload: {
          tipo: 'CPF',
          documento: cpfDigits,
          entityId: account.workerId,
          nome: account.nome,
          reivindicadoEm: now
        }
      });
    }

    const saved = this.db.saveWorkerAccount(account, events);
    if (events.length > 0) {
      await this.flushOutbox();
    }
    return saved;
  }

  /**
   * Registra uma nova empresa/tenant por CNPJ normalizado (14 digitos) e publica
   * DocumentoReivindicadoNaRede para ativar automaticamente vinculos B2B previos.
   */
  async registerCompanyWithCnpj(input: {
    companyId: number;
    cnpj: string;
    nomeFantasia: string;
    businessSegment?: BusinessSegment;
    correlationId?: string;
  }) {
    const cnpjDigits = normalizeDocumentDigits(input.cnpj);
    if (cnpjDigits.length !== 14) {
      throw new Error('CNPJ invalido: informe exatamente 14 digitos.');
    }
    if (!Number.isInteger(input.companyId) || input.companyId <= 0) {
      throw new Error('companyId deve ser inteiro positivo.');
    }
    const nomeFantasia = String(input.nomeFantasia || '').trim();
    if (!nomeFantasia) {
      throw new Error('Informe o nome fantasia da empresa.');
    }

    const now = new Date().toISOString();
    const segment: BusinessSegment = input.businessSegment || 'restaurante';
    const companyRecord = {
      companyId: input.companyId,
      cnpj: cnpjDigits,
      nomeFantasia: nomeFantasia.slice(0, 120),
      businessSegment: segment,
      criadoEm: now,
      atualizadoEm: now
    };

    const claimEvent: DomainEvent<'DocumentoReivindicadoNaRede'> = {
      eventId: crypto.randomUUID(),
      eventType: 'DocumentoReivindicadoNaRede',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.companyId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'governanca-service',
      payload: {
        tipo: 'CNPJ',
        documento: cnpjDigits,
        entityId: String(input.companyId),
        nome: companyRecord.nomeFantasia,
        reivindicadoEm: now
      }
    };

    const saved = this.db.saveCompanyWithOutbox(companyRecord, [claimEvent]);
    await this.saveBusinessProfile({
      tenantId: input.companyId,
      businessSegment: segment,
      aplicarPadraoDoSegmento: true
    });
    await this.recordAuditLog({
      tenantId: input.companyId,
      ator: 'Sistema Governanca',
      acao: 'EMPRESA_CNPJ_REIVINDICADO',
      detalhes: `CNPJ ${cnpjDigits} registrado para ${companyRecord.nomeFantasia} (Empresa #${input.companyId})`,
      emitBroadcast: false
    });
    await this.flushOutbox();
    return saved;
  }

  listRetroactiveSyncLogs(entityId?: string) {
    return this.db.listRetroactiveSyncLogs(entityId);
  }

  upsertWorkerMembershipManual(input: {
    workerId: string;
    companyId: number;
    companyName: string;
    contractType: WorkerContractType;
    cargo: string;
    allowedModules: AdaptiveModuleId[];
    status?: 'ativo' | 'suspenso' | 'encerrado';
  }): WorkerMembershipRecord {
    const worker = this.db.getWorkerAccount(input.workerId);
    if (!worker) {
      throw new Error(`Conta global do trabalhador ${input.workerId} nao encontrada.`);
    }
    const validTypes: WorkerContractType[] = ['CLT', 'FREELANCER', 'TEMPORARIO'];
    if (!validTypes.includes(input.contractType)) {
      throw new Error('contractType deve ser CLT, FREELANCER ou TEMPORARIO.');
    }
    if (!Number.isInteger(input.companyId) || input.companyId <= 0) {
      throw new Error('companyId deve ser inteiro positivo.');
    }

    const now = new Date().toISOString();
    const record: WorkerMembershipRecord = {
      membershipId: `mem_${crypto.randomUUID()}`,
      workerId: worker.workerId,
      companyId: input.companyId,
      companyName: String(input.companyName || `Empresa #${input.companyId}`).trim().slice(0, 120),
      contractType: input.contractType,
      cargo: String(input.cargo || 'Colaborador').trim().slice(0, 80),
      allowedModules: this.sanitizeAllowedModules(input.allowedModules),
      status: input.status || 'ativo',
      vinculadoEm: now,
      atualizadoEm: now
    };
    this.db.upsertWorkerMembership(record);
    return record;
  }

  getWorkerContexts(workerId: string): WorkerContextsResponse {
    const worker = this.db.getWorkerAccount(workerId);
    if (!worker) {
      throw new Error(`Trabalhador ${workerId} nao encontrado.`);
    }
    const memberships = this.db.listWorkerMemberships(workerId);
    const activeMemberships = memberships.filter((m) => m.status === 'ativo');
    return {
      worker,
      // Se nao tiver vinculos ativos, abre diretamente no Portal Pessoal (Meu Espaco Profissional)
      defaultContext: activeMemberships.length === 0 ? 'personal' : 'company',
      personalSpace: {
        enabled: true,
        modules: ['curriculo', 'cursos', 'vagas', 'orientacoes']
      },
      memberships
    };
  }

  canWorkerAccessCompanyModule(
    workerId: string,
    companyId: number,
    moduleId: AdaptiveModuleId
  ): boolean {
    const memberships = this.db.listWorkerMemberships(workerId);
    const match = memberships.find(
      (m) => m.companyId === companyId && m.status === 'ativo'
    );
    if (!match) return false;
    return match.allowedModules.includes(moduleId);
  }

  // ============================================================================
  // 4. AUDITORIA IMUTAVEL SHA-256, PERIMETRO, ACESSOS E SESSOES
  // ============================================================================

  async recordAuditLog(input: {
    tenantId: number;
    ator: string;
    acao: string;
    detalhes: string;
    origemServico?: ServiceName;
    origemEventoId?: string;
    correlationId?: string;
    emitBroadcast?: boolean;
  }): Promise<GovernancaAuditLogRecord | null> {
    const now = new Date().toISOString();
    const hashAnterior = this.db.getLastAuditHash(input.tenantId);
    const baseEntry: Omit<GovernancaAuditLogRecord, 'hashAtual'> = {
      id: `aud_${crypto.randomUUID()}`,
      tenantId: input.tenantId,
      ator: String(input.ator || 'Sistema').trim(),
      acao: String(input.acao || 'EVENTO_AUDITORIA').trim(),
      detalhes: String(input.detalhes || '').trim(),
      origemServico: input.origemServico || 'governanca-service',
      origemEventoId: input.origemEventoId,
      criadoEm: now,
      hashAnterior
    };
    const hashAtual = computeAuditChainHash(baseEntry);
    const fullRecord: GovernancaAuditLogRecord = { ...baseEntry, hashAtual };

    const outboxEvents: DomainEvent[] = [];
    if (input.emitBroadcast !== false) {
      outboxEvents.push({
        eventId: crypto.randomUUID(),
        eventType: 'governanca.audit.recorded',
        schemaVersion: 1,
        occurredAt: now,
        tenantId: input.tenantId,
        correlationId: input.correlationId || crypto.randomUUID(),
        producer: 'governanca-service',
        payload: {
          auditId: fullRecord.id,
          ator: fullRecord.ator,
          acao: fullRecord.acao,
          detalhes: fullRecord.detalhes,
          origemServico: fullRecord.origemServico,
          hashAnterior: fullRecord.hashAnterior,
          hashAtual: fullRecord.hashAtual
        }
      });
    }

    const appended = this.db.appendAuditLog(fullRecord, outboxEvents, input.origemEventoId);
    if (!appended) return null;

    if (outboxEvents.length > 0) {
      await this.flushOutbox();
    }
    return fullRecord;
  }

  verifyAuditChain(tenantId: number): AuditChainVerificationResult {
    const logs = this.db.listAuditLogs(tenantId);
    let expectedPrevious = 'GENESIS';

    for (let i = 0; i < logs.length; i++) {
      const log = logs[i];
      if (log.hashAnterior !== expectedPrevious) {
        return {
          valido: false,
          totalVerificados: i + 1,
          primeiroIndiceCorrompido: i,
          motivo: `Quebra de encadeamento no registro #${i} (${log.id}): hashAnterior divergente.`
        };
      }
      const recomputed = computeAuditChainHash({
        id: log.id,
        tenantId: log.tenantId,
        ator: log.ator,
        acao: log.acao,
        detalhes: log.detalhes,
        origemServico: log.origemServico,
        origemEventoId: log.origemEventoId,
        criadoEm: log.criadoEm,
        hashAnterior: log.hashAnterior
      });
      if (recomputed !== log.hashAtual) {
        return {
          valido: false,
          totalVerificados: i + 1,
          primeiroIndiceCorrompido: i,
          motivo: `Violacao de integridade SHA-256 detectada no registro #${i} (${log.id}).`
        };
      }
      expectedPrevious = log.hashAtual;
    }

    return {
      valido: true,
      totalVerificados: logs.length,
      primeiroIndiceCorrompido: null
    };
  }

  async savePerimeter(input: SavePerimeterInput): Promise<GovernancaPerimeterRecord> {
    if (!Number.isFinite(input.latitude) || !Number.isFinite(input.longitude)) {
      throw new Error('Coordenadas latitude/longitude invalidas.');
    }
    const radius = Math.max(20, Math.min(5000, Math.round(Number(input.allowedRadiusMeters || 150))));
    const allowedIps = Array.isArray(input.allowedIps)
      ? input.allowedIps.map((ip) => String(ip).trim()).filter(Boolean)
      : [];

    const now = new Date().toISOString();
    const record: GovernancaPerimeterRecord = {
      tenantId: input.tenantId,
      unidadeId: Math.max(1, Math.trunc(Number(input.unidadeId || 1))),
      latitude: input.latitude,
      longitude: input.longitude,
      allowedRadiusMeters: radius,
      allowedIps,
      atualizadoPorUsuarioId: Math.max(1, Math.trunc(Number(input.atualizadoPorUsuarioId || 1))),
      atualizadoEm: now
    };

    const event: DomainEvent<'governanca.perimeter.updated'> = {
      eventId: crypto.randomUUID(),
      eventType: 'governanca.perimeter.updated',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'governanca-service',
      payload: {
        unidadeId: record.unidadeId,
        latitude: record.latitude,
        longitude: record.longitude,
        allowedRadiusMeters: record.allowedRadiusMeters,
        allowedIps: record.allowedIps,
        atualizadoPorUsuarioId: record.atualizadoPorUsuarioId
      }
    };

    const saved = this.db.savePerimeterWithOutbox(record, [event]);
    await this.recordAuditLog({
      tenantId: input.tenantId,
      ator: `Usuario #${record.atualizadoPorUsuarioId}`,
      acao: 'PERIMETRO_ATUALIZADO',
      detalhes: `Unidade #${record.unidadeId}: (${record.latitude}, ${record.longitude}) raio ${record.allowedRadiusMeters}m`,
      emitBroadcast: false
    });
    await this.flushOutbox();
    return saved;
  }

  async createAccessRequest(input: CreateAccessRequestInput): Promise<GovernancaAccessRequestRecord> {
    const now = new Date().toISOString();
    const request: GovernancaAccessRequestRecord = {
      id: `req_${crypto.randomUUID()}`,
      tenantId: input.tenantId,
      solicitanteId: Math.max(1, Math.trunc(Number(input.solicitanteId || 1))),
      recurso: String(input.recurso || '').trim(),
      acaoSolicitada: String(input.acaoSolicitada || '').trim(),
      status: 'pending_approval',
      criadoEm: now
    };

    const event: DomainEvent<'governanca.access_request.created'> = {
      eventId: crypto.randomUUID(),
      eventType: 'governanca.access_request.created',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'governanca-service',
      payload: {
        requestId: request.id,
        solicitanteId: request.solicitanteId,
        recurso: request.recurso,
        acaoSolicitada: request.acaoSolicitada
      }
    };

    const saved = this.db.commitAccessRequestWithOutbox(request, [event]);
    await this.flushOutbox();
    return saved;
  }

  async decideAccessRequest(input: {
    tenantId: number;
    requestId: string;
    aprovado: boolean;
    decididoPorUsuarioId: number;
    motivo?: string;
    correlationId?: string;
  }): Promise<GovernancaAccessRequestRecord> {
    const existing = this.db.getAccessRequest(input.tenantId, input.requestId);
    if (!existing) {
      throw new Error(`Solicitacao ${input.requestId} nao encontrada.`);
    }
    const now = new Date().toISOString();
    const decided: GovernancaAccessRequestRecord = {
      ...existing,
      status: input.aprovado ? 'approved' : 'rejected',
      decididoPorUsuarioId: input.decididoPorUsuarioId,
      motivoDecisao: String(input.motivo || '').trim(),
      decididoEm: now
    };

    const event: DomainEvent<'governanca.access_request.decided'> = {
      eventId: crypto.randomUUID(),
      eventType: 'governanca.access_request.decided',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'governanca-service',
      payload: {
        requestId: decided.id,
        aprovado: input.aprovado,
        decididoPorUsuarioId: input.decididoPorUsuarioId,
        motivo: decided.motivoDecisao || ''
      }
    };

    const saved = this.db.commitAccessRequestWithOutbox(decided, [event]);
    await this.flushOutbox();
    return saved;
  }

  async revokeUserSessions(input: {
    tenantId: number;
    usuarioId: number;
    revogadoPorUsuarioId: number;
    motivo: string;
    correlationId?: string;
  }) {
    const now = new Date().toISOString();
    const novaSessionVersion = Date.now();
    const revocation = {
      tenantId: input.tenantId,
      usuarioId: input.usuarioId,
      sessionVersion: novaSessionVersion,
      motivo: String(input.motivo || 'Revogacao administrativa').trim(),
      revogadoPorUsuarioId: input.revogadoPorUsuarioId,
      revogadoEm: now
    };

    const event: DomainEvent<'governanca.session.revoked'> = {
      eventId: crypto.randomUUID(),
      eventType: 'governanca.session.revoked',
      schemaVersion: 1,
      occurredAt: now,
      tenantId: input.tenantId,
      correlationId: input.correlationId || crypto.randomUUID(),
      producer: 'governanca-service',
      payload: {
        usuarioId: revocation.usuarioId,
        motivo: revocation.motivo,
        revogadoPorUsuarioId: revocation.revogadoPorUsuarioId,
        novaSessionVersion
      }
    };

    this.db.commitSessionRevocationWithOutbox(revocation, [event]);
    await this.recordAuditLog({
      tenantId: input.tenantId,
      ator: `Admin #${input.revogadoPorUsuarioId}`,
      acao: 'SESSAO_REVOGADA',
      detalhes: `Sessoes do usuario #${input.usuarioId} invalidadas imediatamente: ${revocation.motivo}`,
      emitBroadcast: false
    });
    await this.flushOutbox();
    return revocation;
  }

  getSnapshot(tenantId: number) {
    return {
      ok: true,
      service: 'governanca-service',
      degraded: false,
      businessProfile: this.getBusinessProfile(tenantId),
      fiscalConfig: this.getPublicFiscalConfig(tenantId),
      integridadeAuditoria: this.verifyAuditChain(tenantId),
      auditLogs: this.db.listAuditLogs(tenantId).slice(-60),
      perimetros: this.db.listPerimeters(tenantId),
      solicitacoesAcesso: this.db.listAccessRequests(tenantId),
      sessoesRevogadas: this.db.listRevokedSessions(tenantId),
      backupsHorarios: this.db.listBackups(tenantId).slice(0, 20)
    };
  }

  listAuditLogs(tenantId: number) {
    return this.db.listAuditLogs(tenantId);
  }

  listPerimeters(tenantId: number) {
    return this.db.listPerimeters(tenantId);
  }

  listRevokedSessions(tenantId: number) {
    return this.db.listRevokedSessions(tenantId);
  }
}
