import fs from 'node:fs';
import path from 'node:path';
import type {
  AdaptiveModuleId,
  ShadowAccountStatus,
  WorkerContractType
} from '../../../../packages/shared-events/src/index.ts';

export function normalizeRhCpfDigits(raw: unknown): string {
  return String(raw || '').replace(/\D/g, '');
}

export interface RhRoleRecord {
  id: string;
  tenantId: number;
  setorId: number;
  nome: string;
  nivelHierarquia: number;
  salarioBaseCentavos: number;
  arquivadoLegal: boolean;
  criadoEm: string;
  atualizadoEm: string;
}

export interface RhEmployeeEvaluation {
  id: string;
  nota: number;
  comentario: string;
  registradoEm: string;
}

export interface RhEmployeeRecord {
  id: number;
  tenantId: number;
  unidadeId: number;
  nome: string;
  cargo: string;
  cpf?: string;
  chavePix?: string;
  statusConta?: ShadowAccountStatus;
  workerId?: string;
  reivindicadoEm?: string;
  avaliacoes?: RhEmployeeEvaluation[];
  email?: string;
  telefone?: string;
  ativo: boolean;
  arquivadoLegal: boolean;
  criadoEm: string;
  atualizadoEm: string;
}

export interface RhFreelancerContractRecord {
  contratoId: string;
  opUuid: string;
  tenantId: number;
  freelancerId: number;
  nome: string;
  cpf?: string;
  chavePix?: string;
  statusConta?: ShadowAccountStatus;
  workerId?: string;
  reivindicadoEm?: string;
  unidadeId: number;
  dataDiaria: string;
  valorDiariaCentavos: number;
  arquivadoLegal: boolean;
  criadoEm: string;
}

export interface RhAttendanceRecord {
  id: string;
  opUuid: string;
  tenantId: number;
  colaboradorId: number;
  unidadeId: number;
  tipo: 'entrada' | 'saida' | 'intervalo_inicio' | 'intervalo_fim';
  validadoPorGeofence: boolean;
  registradoEm: string;
}

export interface RhJobPostingRecord {
  vagaId: string;
  tenantId: number;
  companyName: string;
  unidadeId: number;
  titulo: string;
  descricao: string;
  area: string;
  regiao: string;
  contractType: WorkerContractType;
  cargo: string;
  valorCentavos: number;
  periodoReferencia: string;
  allowedModulesSugeridos: AdaptiveModuleId[];
  ativa: boolean;
  arquivadoLegal: boolean;
  publicadaEm: string;
}

export interface RhCandidateApplicationRecord {
  candidaturaId: string;
  vagaId: string;
  tenantId: number;
  workerId: string;
  workerNome: string;
  workerEmail?: string;
  workerTelefone?: string;
  areaPrincipal?: string;
  habilidades: string[];
  certificadosCount: number;
  selosVerificadosCount: number;
  mensagem?: string;
  status: 'pendente' | 'aprovada' | 'recusada';
  enviadaEm: string;
  decididaEm?: string;
}

export interface RhOutboxRecord {
  id: string;
  event: any;
  status: 'pending' | 'published' | 'failed';
  attempts: number;
  lastError?: string;
  createdAt: string;
  publishedAt?: string;
}

interface RhDbSchema {
  cargos: RhRoleRecord[];
  colaboradores: RhEmployeeRecord[];
  freelancersContratos: RhFreelancerContractRecord[];
  registrosPonto: RhAttendanceRecord[];
  vagasPublicadas: RhJobPostingRecord[];
  candidaturasRecebidas: RhCandidateApplicationRecord[];
  escalaEventosRecebidos: Array<{ eventId: string; tenantId: number; colaboradorId: number; dataReferencia: string; tipo: string }>;
  processedEventIds: string[];
  processedOpUuids: string[];
  outbox: RhOutboxRecord[];
}

/**
 * Database-per-Service de RH, Cargos, Freelancers & Ponto (rh-service).
 * 100% isolado: nenhum outro microsservico acessa este banco diretamente.
 * Nunca expoe hashes de senha e bloqueia DELETE fisico (Art. 1o).
 */
export class RhDatabase {
  private readonly dbFilePath: string;
  private state: RhDbSchema;

  constructor(dbFilePath: string) {
    this.dbFilePath = dbFilePath;
    fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
    this.state = this.load();
  }

  private load(): RhDbSchema {
    if (!fs.existsSync(this.dbFilePath)) {
      return {
        cargos: [],
        colaboradores: [],
        freelancersContratos: [],
        registrosPonto: [],
        vagasPublicadas: [],
        candidaturasRecebidas: [],
        escalaEventosRecebidos: [],
        processedEventIds: [],
        processedOpUuids: [],
        outbox: []
      };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.dbFilePath, 'utf-8')) as Partial<RhDbSchema>;
      return {
        cargos: Array.isArray(parsed.cargos) ? parsed.cargos : [],
        colaboradores: Array.isArray(parsed.colaboradores) ? parsed.colaboradores : [],
        freelancersContratos: Array.isArray(parsed.freelancersContratos) ? parsed.freelancersContratos : [],
        registrosPonto: Array.isArray(parsed.registrosPonto) ? parsed.registrosPonto : [],
        vagasPublicadas: Array.isArray(parsed.vagasPublicadas) ? parsed.vagasPublicadas : [],
        candidaturasRecebidas: Array.isArray(parsed.candidaturasRecebidas) ? parsed.candidaturasRecebidas : [],
        escalaEventosRecebidos: Array.isArray(parsed.escalaEventosRecebidos) ? parsed.escalaEventosRecebidos : [],
        processedEventIds: Array.isArray(parsed.processedEventIds) ? parsed.processedEventIds : [],
        processedOpUuids: Array.isArray(parsed.processedOpUuids) ? parsed.processedOpUuids : [],
        outbox: Array.isArray(parsed.outbox) ? parsed.outbox : []
      };
    } catch {
      return {
        cargos: [],
        colaboradores: [],
        freelancersContratos: [],
        registrosPonto: [],
        vagasPublicadas: [],
        candidaturasRecebidas: [],
        escalaEventosRecebidos: [],
        processedEventIds: [],
        processedOpUuids: [],
        outbox: []
      };
    }
  }

  private persist(): void {
    const tmpPath = `${this.dbFilePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), 'utf-8');
    fs.renameSync(tmpPath, this.dbFilePath);
  }

  nextEmployeeId(): number {
    const maxId = this.state.colaboradores.reduce((max, c) => (c.id > max ? c.id : max), 0);
    return maxId + 1;
  }

  findFreelancerByOpUuid(tenantId: number, opUuid: string): RhFreelancerContractRecord | undefined {
    return this.state.freelancersContratos.find(
      (f) => f.tenantId === tenantId && f.opUuid === opUuid
    );
  }

  findAttendanceByOpUuid(tenantId: number, opUuid: string): RhAttendanceRecord | undefined {
    return this.state.registrosPonto.find((p) => p.tenantId === tenantId && p.opUuid === opUuid);
  }

  listRoles(tenantId: number): RhRoleRecord[] {
    return this.state.cargos.filter((c) => c.tenantId === tenantId && !c.arquivadoLegal);
  }

  listEmployees(tenantId: number, unidadeId?: number): RhEmployeeRecord[] {
    return this.state.colaboradores.filter(
      (c) =>
        c.tenantId === tenantId &&
        !c.arquivadoLegal &&
        (!unidadeId || c.unidadeId === unidadeId)
    );
  }

  listFreelancers(tenantId: number, unidadeId?: number): RhFreelancerContractRecord[] {
    return this.state.freelancersContratos.filter(
      (f) =>
        f.tenantId === tenantId &&
        !f.arquivadoLegal &&
        (!unidadeId || f.unidadeId === unidadeId)
    );
  }

  listAttendance(tenantId: number, colaboradorId?: number): RhAttendanceRecord[] {
    return this.state.registrosPonto.filter(
      (p) =>
        p.tenantId === tenantId &&
        (!colaboradorId || p.colaboradorId === colaboradorId)
    );
  }

  commitRoleWithOutbox(role: RhRoleRecord, events: any[]): RhRoleRecord {
    const idx = this.state.cargos.findIndex((c) => c.tenantId === role.tenantId && c.id === role.id);
    if (idx >= 0) this.state.cargos[idx] = { ...this.state.cargos[idx], ...role };
    else this.state.cargos.push(role);

    this.enqueueOutbox(events);
    this.persist();
    return role;
  }

  archiveRoleWithOutbox(
    tenantId: number,
    roleId: string,
    eventFactory: (archived: RhRoleRecord) => any[]
  ): RhRoleRecord | null {
    const idx = this.state.cargos.findIndex(
      (c) => c.tenantId === tenantId && c.id === roleId && !c.arquivadoLegal
    );
    if (idx < 0) return null;

    this.state.cargos[idx] = {
      ...this.state.cargos[idx],
      arquivadoLegal: true,
      atualizadoEm: new Date().toISOString()
    };
    const archived = this.state.cargos[idx];
    this.enqueueOutbox(eventFactory(archived));
    this.persist();
    return archived;
  }

  commitEmployeeWithOutbox(emp: RhEmployeeRecord, events: any[]): RhEmployeeRecord {
    const idx = this.state.colaboradores.findIndex(
      (c) => c.tenantId === emp.tenantId && c.id === emp.id
    );
    if (idx >= 0) this.state.colaboradores[idx] = { ...this.state.colaboradores[idx], ...emp };
    else this.state.colaboradores.push(emp);

    this.enqueueOutbox(events);
    this.persist();
    return emp;
  }

  archiveEmployeeWithOutbox(
    tenantId: number,
    employeeId: number,
    eventFactory: (archived: RhEmployeeRecord) => any[]
  ): RhEmployeeRecord | null {
    const idx = this.state.colaboradores.findIndex(
      (c) => c.tenantId === tenantId && c.id === employeeId && !c.arquivadoLegal
    );
    if (idx < 0) return null;

    this.state.colaboradores[idx] = {
      ...this.state.colaboradores[idx],
      ativo: false,
      arquivadoLegal: true,
      atualizadoEm: new Date().toISOString()
    };
    const archived = this.state.colaboradores[idx];
    this.enqueueOutbox(eventFactory(archived));
    this.persist();
    return archived;
  }

  commitFreelancerWithOutbox(
    contract: RhFreelancerContractRecord,
    events: any[]
  ): RhFreelancerContractRecord {
    this.state.freelancersContratos.unshift(contract);
    if (!this.state.processedOpUuids.includes(contract.opUuid)) {
      this.state.processedOpUuids.push(contract.opUuid);
    }
    this.enqueueOutbox(events);
    this.persist();
    return contract;
  }

  commitAttendanceWithOutbox(record: RhAttendanceRecord, events: any[]): RhAttendanceRecord {
    this.state.registrosPonto.unshift(record);
    if (!this.state.processedOpUuids.includes(record.opUuid)) {
      this.state.processedOpUuids.push(record.opUuid);
    }
    this.enqueueOutbox(events);
    this.persist();
    return record;
  }

  recordScaleMirrorIdempotent(
    eventId: string,
    item: { tenantId: number; colaboradorId: number; dataReferencia: string; tipo: string }
  ): boolean {
    if (this.state.processedEventIds.includes(eventId)) return false;
    this.state.processedEventIds.push(eventId);
    this.state.escalaEventosRecebidos.unshift({ eventId, ...item });
    this.persist();
    return true;
  }

  // --- Vagas, Candidaturas & Shadow Workers ---
  listJobs(tenantId: number): RhJobPostingRecord[] {
    return this.state.vagasPublicadas.filter((v) => v.tenantId === tenantId && !v.arquivadoLegal);
  }

  getJobById(tenantId: number, vagaId: string): RhJobPostingRecord | undefined {
    return this.state.vagasPublicadas.find(
      (v) => v.tenantId === tenantId && v.vagaId === vagaId && !v.arquivadoLegal
    );
  }

  commitJobWithOutbox(job: RhJobPostingRecord, events: any[]): RhJobPostingRecord {
    const idx = this.state.vagasPublicadas.findIndex(
      (v) => v.tenantId === job.tenantId && v.vagaId === job.vagaId
    );
    if (idx >= 0) this.state.vagasPublicadas[idx] = job;
    else this.state.vagasPublicadas.unshift(job);
    this.enqueueOutbox(events);
    this.persist();
    return job;
  }

  recordCandidateApplicationIdempotent(
    eventId: string,
    app: RhCandidateApplicationRecord
  ): boolean {
    if (this.state.processedEventIds.includes(eventId)) return false;
    this.state.processedEventIds.push(eventId);
    const exists = this.state.candidaturasRecebidas.some(
      (c) => c.candidaturaId === app.candidaturaId
    );
    if (!exists) {
      this.state.candidaturasRecebidas.unshift(app);
    }
    this.persist();
    return true;
  }

  listCandidateApplications(tenantId: number, vagaId?: string): RhCandidateApplicationRecord[] {
    return this.state.candidaturasRecebidas.filter(
      (c) => c.tenantId === tenantId && (!vagaId || c.vagaId === vagaId)
    );
  }

  getCandidateApplicationById(
    tenantId: number,
    candidaturaId: string
  ): RhCandidateApplicationRecord | undefined {
    return this.state.candidaturasRecebidas.find(
      (c) => c.tenantId === tenantId && c.candidaturaId === candidaturaId
    );
  }

  approveApplicationWithOutbox(
    tenantId: number,
    candidaturaId: string,
    events: any[]
  ): RhCandidateApplicationRecord | null {
    const idx = this.state.candidaturasRecebidas.findIndex(
      (c) => c.tenantId === tenantId && c.candidaturaId === candidaturaId
    );
    if (idx < 0) return null;
    this.state.candidaturasRecebidas[idx] = {
      ...this.state.candidaturasRecebidas[idx],
      status: 'aprovada',
      decididaEm: new Date().toISOString()
    };
    this.enqueueOutbox(events);
    this.persist();
    return this.state.candidaturasRecebidas[idx];
  }

  rateEmployee(
    tenantId: number,
    employeeId: number,
    evaluation: RhEmployeeEvaluation
  ): RhEmployeeRecord | null {
    const idx = this.state.colaboradores.findIndex(
      (c) => c.tenantId === tenantId && c.id === employeeId && !c.arquivadoLegal
    );
    if (idx < 0) return null;
    const current = this.state.colaboradores[idx];
    const avaliacoes = Array.isArray(current.avaliacoes) ? [...current.avaliacoes] : [];
    avaliacoes.unshift(evaluation);
    this.state.colaboradores[idx] = {
      ...current,
      avaliacoes,
      atualizadoEm: new Date().toISOString()
    };
    this.persist();
    return this.state.colaboradores[idx];
  }

  reconcileShadowWorkersByCpfWithOutbox(
    inboundEventId: string,
    cpfDigits: string,
    workerId: string,
    reivindicadoEm: string,
    outboxFactory: (summary: string[]) => any[]
  ): { alreadyProcessed: boolean; reconciledCount: number } {
    if (this.state.processedEventIds.includes(inboundEventId)) {
      return { alreadyProcessed: true, reconciledCount: 0 };
    }
    this.state.processedEventIds.push(inboundEventId);

    const summary: string[] = [];
    for (const emp of this.state.colaboradores) {
      if (emp.cpf === cpfDigits && emp.statusConta === 'SHADOW_NAO_REGISTRADO') {
        emp.statusConta = 'VINCULO_ATIVO';
        emp.workerId = workerId;
        emp.reivindicadoEm = reivindicadoEm;
        emp.atualizadoEm = reivindicadoEm;
        const evalCount = Array.isArray(emp.avaliacoes) ? emp.avaliacoes.length : 0;
        summary.push(
          `Cadastro RH (${emp.cargo} na empresa #${emp.tenantId}${evalCount > 0 ? `, ${evalCount} avaliacoes` : ''})`
        );
      }
    }

    for (const frl of this.state.freelancersContratos) {
      if (frl.cpf === cpfDigits && frl.statusConta === 'SHADOW_NAO_REGISTRADO') {
        frl.statusConta = 'VINCULO_ATIVO';
        frl.workerId = workerId;
        frl.reivindicadoEm = reivindicadoEm;
        summary.push(
          `Diaria freelancer (${frl.dataDiaria}, R$ ${(frl.valorDiariaCentavos / 100).toFixed(2)})`
        );
      }
    }

    if (summary.length > 0) {
      this.enqueueOutbox(outboxFactory(summary));
    }
    this.persist();
    return { alreadyProcessed: false, reconciledCount: summary.length };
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

  getPendingOutbox(): RhOutboxRecord[] {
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
