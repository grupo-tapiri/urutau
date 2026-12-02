import fs from 'node:fs';
import path from 'node:path';
import type {
  AdaptiveModuleId,
  AdaptiveModulesMap,
  BusinessSegment,
  FiscalDocumentKind,
  FiscalEnvironment,
  FiscalProviderType,
  ServiceName,
  WorkerContractType
} from '../../../../packages/shared-events/src/index.ts';

export interface GovernancaAuditLogRecord {
  id: string;
  tenantId: number;
  ator: string;
  acao: string;
  detalhes: string;
  origemServico: ServiceName;
  origemEventoId?: string;
  criadoEm: string;
  hashAnterior: string;
  hashAtual: string;
}

export interface GovernancaPerimeterRecord {
  tenantId: number;
  unidadeId: number;
  latitude: number;
  longitude: number;
  allowedRadiusMeters: number;
  allowedIps: string[];
  atualizadoPorUsuarioId: number;
  atualizadoEm: string;
}

export interface GovernancaAccessRequestRecord {
  id: string;
  tenantId: number;
  solicitanteId: number;
  recurso: string;
  acaoSolicitada: string;
  status: 'pending_approval' | 'approved' | 'rejected';
  decididoPorUsuarioId?: number;
  motivoDecisao?: string;
  criadoEm: string;
  decididoEm?: string;
}

export interface GovernancaRevokedSessionRecord {
  tenantId: number;
  usuarioId: number;
  sessionVersion: number;
  motivo: string;
  revogadoPorUsuarioId: number;
  revogadoEm: string;
}

export interface GovernancaBackupRecord {
  backupId: string;
  tenantId: number;
  tamanhoBytes: number;
  criptografado: boolean;
  registradoEm: string;
}

export interface TenantBusinessProfileRecord {
  tenantId: number;
  businessSegment: BusinessSegment;
  enabledModules: AdaptiveModulesMap;
  atualizadoPorUsuarioId: number;
  atualizadoEm: string;
}

export interface TenantFiscalConfigRecord {
  tenantId: number;
  provider: FiscalProviderType;
  environment: FiscalEnvironment;
  tipoNota: FiscalDocumentKind;
  /** Chave API armazenada criptografada em repouso (AES-256-GCM) — nunca exposta em GET */
  apiKeyEncrypted?: string;
  apiKeyMasked?: string;
  hasApiKey: boolean;
  statusConexao: 'nao_configurado' | 'conectado' | 'dispensado';
  atualizadoPorUsuarioId: number;
  atualizadoEm: string;
}

export interface GlobalWorkerAccountRecord {
  workerId: string;
  nome: string;
  email: string;
  cpf?: string;
  telefone?: string;
  areaPrincipal?: string;
  arquivadoLegal: boolean;
  criadoEm: string;
  atualizadoEm: string;
}

export interface WorkerMembershipRecord {
  membershipId: string;
  workerId: string;
  companyId: number;
  companyName: string;
  contractType: WorkerContractType;
  cargo: string;
  allowedModules: AdaptiveModuleId[];
  status: 'ativo' | 'suspenso' | 'encerrado';
  vinculadoEm: string;
  atualizadoEm: string;
}

export interface CompanyDirectoryRecord {
  companyId: number;
  cnpj: string;
  nomeFantasia: string;
  businessSegment: BusinessSegment;
  criadoEm: string;
  atualizadoEm: string;
}

export interface RetroactiveSyncAuditRecord {
  id: string;
  origemServico: ServiceName;
  tipo: 'CPF' | 'CNPJ';
  documento: string;
  entityId: string;
  registrosReconciliados: number;
  resumoItens: string[];
  sincronizadoEm: string;
}

export interface GovernancaOutboxRecord {
  id: string;
  event: any;
  status: 'pending' | 'published' | 'failed';
  attempts: number;
  lastError?: string;
  createdAt: string;
  publishedAt?: string;
}

interface GovernancaDbSchema {
  /** Trilha imutavel (append-only) com hash SHA-256 encadeado — zero UPDATE, zero DELETE */
  auditLogs: GovernancaAuditLogRecord[];
  perimetros: GovernancaPerimeterRecord[];
  solicitacoesAcesso: GovernancaAccessRequestRecord[];
  sessoesRevogadas: GovernancaRevokedSessionRecord[];
  backups: GovernancaBackupRecord[];
  businessProfiles: TenantBusinessProfileRecord[];
  fiscalConfigs: TenantFiscalConfigRecord[];
  workerAccounts: GlobalWorkerAccountRecord[];
  workerMemberships: WorkerMembershipRecord[];
  registeredCompanies: CompanyDirectoryRecord[];
  retroactiveSyncLogs: RetroactiveSyncAuditRecord[];
  processedEventIds: string[];
  outbox: GovernancaOutboxRecord[];
}

/**
 * Database-per-Service de Governanca, Auditoria Imutavel, Perfis Adaptativos,
 * Credenciais Fiscais BYOK e Identidade Global Multi-Vinculo (governanca-service).
 */
export class GovernancaDatabase {
  private readonly dbFilePath: string;
  private state: GovernancaDbSchema;

  constructor(dbFilePath: string) {
    this.dbFilePath = dbFilePath;
    fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
    this.state = this.load();
  }

  private emptyState(): GovernancaDbSchema {
    return {
      auditLogs: [],
      perimetros: [],
      solicitacoesAcesso: [],
      sessoesRevogadas: [],
      backups: [],
      businessProfiles: [],
      fiscalConfigs: [],
      workerAccounts: [],
      workerMemberships: [],
      registeredCompanies: [],
      retroactiveSyncLogs: [],
      processedEventIds: [],
      outbox: []
    };
  }

  private load(): GovernancaDbSchema {
    if (!fs.existsSync(this.dbFilePath)) {
      return this.emptyState();
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.dbFilePath, 'utf-8')) as Partial<GovernancaDbSchema>;
      return {
        auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
        perimetros: Array.isArray(parsed.perimetros) ? parsed.perimetros : [],
        solicitacoesAcesso: Array.isArray(parsed.solicitacoesAcesso) ? parsed.solicitacoesAcesso : [],
        sessoesRevogadas: Array.isArray(parsed.sessoesRevogadas) ? parsed.sessoesRevogadas : [],
        backups: Array.isArray(parsed.backups) ? parsed.backups : [],
        businessProfiles: Array.isArray(parsed.businessProfiles) ? parsed.businessProfiles : [],
        fiscalConfigs: Array.isArray(parsed.fiscalConfigs) ? parsed.fiscalConfigs : [],
        workerAccounts: Array.isArray(parsed.workerAccounts) ? parsed.workerAccounts : [],
        workerMemberships: Array.isArray(parsed.workerMemberships) ? parsed.workerMemberships : [],
        registeredCompanies: Array.isArray(parsed.registeredCompanies) ? parsed.registeredCompanies : [],
        retroactiveSyncLogs: Array.isArray(parsed.retroactiveSyncLogs) ? parsed.retroactiveSyncLogs : [],
        processedEventIds: Array.isArray(parsed.processedEventIds) ? parsed.processedEventIds : [],
        outbox: Array.isArray(parsed.outbox) ? parsed.outbox : []
      };
    } catch {
      return this.emptyState();
    }
  }

  private persist(): void {
    const tmpPath = `${this.dbFilePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), 'utf-8');
    fs.renameSync(tmpPath, this.dbFilePath);
  }

  getLastAuditHash(tenantId: number): string {
    const tenantLogs = this.state.auditLogs.filter((l) => l.tenantId === tenantId);
    if (tenantLogs.length === 0) return 'GENESIS';
    return tenantLogs[tenantLogs.length - 1].hashAtual;
  }

  listAuditLogs(tenantId: number): GovernancaAuditLogRecord[] {
    return this.state.auditLogs.filter((l) => l.tenantId === tenantId);
  }

  appendAuditLog(
    record: GovernancaAuditLogRecord,
    events: any[] = [],
    inboundEventId?: string
  ): boolean {
    if (inboundEventId && this.state.processedEventIds.includes(inboundEventId)) {
      return false;
    }

    this.state.auditLogs.push(record);
    if (inboundEventId) {
      this.state.processedEventIds.push(inboundEventId);
    }

    this.enqueueOutbox(events);
    this.persist();
    return true;
  }

  savePerimeterWithOutbox(
    perimeter: GovernancaPerimeterRecord,
    events: any[]
  ): GovernancaPerimeterRecord {
    const idx = this.state.perimetros.findIndex(
      (p) => p.tenantId === perimeter.tenantId && p.unidadeId === perimeter.unidadeId
    );
    if (idx >= 0) this.state.perimetros[idx] = perimeter;
    else this.state.perimetros.push(perimeter);

    this.enqueueOutbox(events);
    this.persist();
    return perimeter;
  }

  listPerimeters(tenantId: number): GovernancaPerimeterRecord[] {
    return this.state.perimetros.filter((p) => p.tenantId === tenantId);
  }

  commitAccessRequestWithOutbox(
    request: GovernancaAccessRequestRecord,
    events: any[]
  ): GovernancaAccessRequestRecord {
    const idx = this.state.solicitacoesAcesso.findIndex(
      (r) => r.tenantId === request.tenantId && r.id === request.id
    );
    if (idx >= 0) this.state.solicitacoesAcesso[idx] = request;
    else this.state.solicitacoesAcesso.unshift(request);

    this.enqueueOutbox(events);
    this.persist();
    return request;
  }

  getAccessRequest(tenantId: number, requestId: string): GovernancaAccessRequestRecord | undefined {
    return this.state.solicitacoesAcesso.find(
      (r) => r.tenantId === tenantId && r.id === requestId
    );
  }

  listAccessRequests(tenantId: number): GovernancaAccessRequestRecord[] {
    return this.state.solicitacoesAcesso.filter((r) => r.tenantId === tenantId);
  }

  commitSessionRevocationWithOutbox(
    revocation: GovernancaRevokedSessionRecord,
    events: any[],
    inboundEventId?: string
  ): boolean {
    if (inboundEventId && this.state.processedEventIds.includes(inboundEventId)) {
      return false;
    }

    const idx = this.state.sessoesRevogadas.findIndex(
      (s) => s.tenantId === revocation.tenantId && s.usuarioId === revocation.usuarioId
    );
    if (idx >= 0) this.state.sessoesRevogadas[idx] = revocation;
    else this.state.sessoesRevogadas.push(revocation);

    if (inboundEventId) {
      this.state.processedEventIds.push(inboundEventId);
    }

    this.enqueueOutbox(events);
    this.persist();
    return true;
  }

  listRevokedSessions(tenantId: number): GovernancaRevokedSessionRecord[] {
    return this.state.sessoesRevogadas.filter((s) => s.tenantId === tenantId);
  }

  recordBackupIdempotent(backup: GovernancaBackupRecord, inboundEventId?: string): boolean {
    if (inboundEventId && this.state.processedEventIds.includes(inboundEventId)) {
      return false;
    }
    this.state.backups.unshift(backup);
    if (inboundEventId) {
      this.state.processedEventIds.push(inboundEventId);
    }
    this.persist();
    return true;
  }

  listBackups(tenantId: number): GovernancaBackupRecord[] {
    return this.state.backups.filter((b) => b.tenantId === tenantId);
  }

  // ---- Perfis de Negocio & Modulos Adaptativos ----
  getBusinessProfile(tenantId: number): TenantBusinessProfileRecord | undefined {
    return this.state.businessProfiles.find((p) => p.tenantId === tenantId);
  }

  saveBusinessProfileWithOutbox(
    profile: TenantBusinessProfileRecord,
    events: any[]
  ): TenantBusinessProfileRecord {
    const idx = this.state.businessProfiles.findIndex((p) => p.tenantId === profile.tenantId);
    if (idx >= 0) this.state.businessProfiles[idx] = profile;
    else this.state.businessProfiles.push(profile);

    this.enqueueOutbox(events);
    this.persist();
    return profile;
  }

  // ---- Configuracao Fiscal BYOK ----
  getFiscalConfig(tenantId: number): TenantFiscalConfigRecord | undefined {
    return this.state.fiscalConfigs.find((f) => f.tenantId === tenantId);
  }

  saveFiscalConfigWithOutbox(
    config: TenantFiscalConfigRecord,
    events: any[]
  ): TenantFiscalConfigRecord {
    const idx = this.state.fiscalConfigs.findIndex((f) => f.tenantId === config.tenantId);
    if (idx >= 0) this.state.fiscalConfigs[idx] = config;
    else this.state.fiscalConfigs.push(config);

    this.enqueueOutbox(events);
    this.persist();
    return config;
  }

  // ---- Identidade Global & Multi-Vinculo (WorkerAccount + WorkerMembership) ----
  getWorkerAccount(workerId: string): GlobalWorkerAccountRecord | undefined {
    return this.state.workerAccounts.find(
      (w) => w.workerId === workerId && !w.arquivadoLegal
    );
  }

  findWorkerAccountByEmail(email: string): GlobalWorkerAccountRecord | undefined {
    const normalized = String(email || '').trim().toLowerCase();
    return this.state.workerAccounts.find(
      (w) => w.email === normalized && !w.arquivadoLegal
    );
  }

  listWorkerAccounts(): GlobalWorkerAccountRecord[] {
    return this.state.workerAccounts.filter((w) => !w.arquivadoLegal);
  }

  saveWorkerAccount(account: GlobalWorkerAccountRecord, events: any[] = []): GlobalWorkerAccountRecord {
    const idx = this.state.workerAccounts.findIndex((w) => w.workerId === account.workerId);
    if (idx >= 0) this.state.workerAccounts[idx] = { ...this.state.workerAccounts[idx], ...account };
    else this.state.workerAccounts.unshift(account);
    if (events.length > 0) this.enqueueOutbox(events);
    this.persist();
    return account;
  }

  findCompanyByCnpj(cnpjDigits: string): CompanyDirectoryRecord | undefined {
    return this.state.registeredCompanies.find((c) => c.cnpj === cnpjDigits);
  }

  listRegisteredCompanies(): CompanyDirectoryRecord[] {
    return [...this.state.registeredCompanies];
  }

  saveCompanyWithOutbox(company: CompanyDirectoryRecord, events: any[] = []): CompanyDirectoryRecord {
    const idx = this.state.registeredCompanies.findIndex(
      (c) => c.companyId === company.companyId || c.cnpj === company.cnpj
    );
    if (idx >= 0) this.state.registeredCompanies[idx] = company;
    else this.state.registeredCompanies.unshift(company);
    if (events.length > 0) this.enqueueOutbox(events);
    this.persist();
    return company;
  }

  recordRetroactiveSyncIdempotent(
    syncLog: RetroactiveSyncAuditRecord,
    inboundEventId?: string
  ): boolean {
    if (inboundEventId && this.state.processedEventIds.includes(inboundEventId)) return false;
    this.state.retroactiveSyncLogs.unshift(syncLog);
    if (inboundEventId) this.state.processedEventIds.push(inboundEventId);
    this.persist();
    return true;
  }

  listRetroactiveSyncLogs(entityId?: string): RetroactiveSyncAuditRecord[] {
    if (!entityId) return [...this.state.retroactiveSyncLogs];
    return this.state.retroactiveSyncLogs.filter((s) => s.entityId === entityId);
  }

  listWorkerMemberships(workerId: string): WorkerMembershipRecord[] {
    return this.state.workerMemberships.filter((m) => m.workerId === workerId);
  }

  listCompanyMemberships(companyId: number): WorkerMembershipRecord[] {
    return this.state.workerMemberships.filter((m) => m.companyId === companyId);
  }

  upsertWorkerMembership(
    membership: WorkerMembershipRecord,
    inboundEventId?: string
  ): boolean {
    if (inboundEventId && this.state.processedEventIds.includes(inboundEventId)) {
      return false;
    }

    const idx = this.state.workerMemberships.findIndex(
      (m) => m.workerId === membership.workerId && m.companyId === membership.companyId
    );
    if (idx >= 0) {
      this.state.workerMemberships[idx] = {
        ...this.state.workerMemberships[idx],
        ...membership
      };
    } else {
      this.state.workerMemberships.unshift(membership);
    }

    if (inboundEventId) {
      this.state.processedEventIds.push(inboundEventId);
    }

    this.persist();
    return true;
  }

  private enqueueOutbox(events: any[]): void {
    const now = new Date().toISOString();
    for (const ev of events) {
      this.state.outbox.push({
        id: ev.eventId,
        event: ev,
        status: 'pending',
        attempts: 0,
        createdAt: now
      });
    }
  }

  getPendingOutbox(): GovernancaOutboxRecord[] {
    return this.state.outbox.filter((o) => o.status === 'pending' || o.status === 'failed');
  }

  markOutboxPublished(id: string): void {
    const rec = this.state.outbox.find((o) => o.id === id);
    if (!rec) return;
    rec.status = 'published';
    rec.publishedAt = new Date().toISOString();
    this.persist();
  }

  markOutboxFailed(id: string, errorMessage: string): void {
    const rec = this.state.outbox.find((o) => o.id === id);
    if (!rec) return;
    rec.status = 'failed';
    rec.attempts += 1;
    rec.lastError = errorMessage;
    this.persist();
  }
}
