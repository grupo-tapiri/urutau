import fs from 'node:fs';
import path from 'node:path';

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

export interface RhEmployeeRecord {
  id: number;
  tenantId: number;
  unidadeId: number;
  nome: string;
  cargo: string;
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
