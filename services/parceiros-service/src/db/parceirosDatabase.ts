import fs from 'node:fs';
import path from 'node:path';
import type {
  B2BRelationshipStatus,
  B2BRelationshipType
} from '../../../../packages/shared-events/src/index.ts';

export interface B2BInteractionRecord {
  id: string;
  tipo: 'fornecimento' | 'entrega' | 'avaliacao' | 'observacao';
  descricao: string;
  valorCentavos?: number;
  notaAvaliacao?: number;
  registradoPorCompanyId: number;
  dataReferencia: string;
  criadoEm: string;
}

export interface B2BRelationshipRecord {
  id: string;
  contratanteCompanyId: number;
  contratanteNomeFantasia: string;
  contratanteCnpj?: string;
  parceiroCompanyId?: number;
  parceiroCnpj: string;
  parceiroNomeFantasia: string;
  tipoRelacionamento: B2BRelationshipType;
  categoriaServico: string;
  status: B2BRelationshipStatus;
  reivindicadoRetroativamente: boolean;
  reivindicadoEm?: string;
  historico: B2BInteractionRecord[];
  arquivadoLegal: boolean;
  criadoEm: string;
  atualizadoEm: string;
}

export interface KnownCompanyCnpjRecord {
  cnpj: string;
  companyId: number;
  nomeFantasia: string;
  registradoEm: string;
}

export interface ParceirosOutboxRecord {
  id: string;
  event: any;
  status: 'pending' | 'published' | 'failed';
  attempts: number;
  lastError?: string;
  createdAt: string;
  publishedAt?: string;
}

interface ParceirosDbSchema {
  relacionamentos: B2BRelationshipRecord[];
  empresasAtivasPorCnpj: KnownCompanyCnpjRecord[];
  processedEventIds: string[];
  outbox: ParceirosOutboxRecord[];
}

export function normalizeCnpjDigits(raw: unknown): string {
  return String(raw || '').replace(/\D/g, '');
}

/**
 * Database-per-Service do parceiros-service (Redes B2B Empresa <-> Empresa).
 * 100% isolado; suporta Shadow Profiles por CNPJ e reivindicacao retroativa.
 * Art. 1o: Zero DELETE fisico.
 */
export class ParceirosDatabase {
  private readonly dbFilePath: string;
  private state: ParceirosDbSchema;

  constructor(dbFilePath: string) {
    this.dbFilePath = dbFilePath;
    fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
    this.state = this.load();
  }

  private load(): ParceirosDbSchema {
    if (!fs.existsSync(this.dbFilePath)) {
      return {
        relacionamentos: [],
        empresasAtivasPorCnpj: [],
        processedEventIds: [],
        outbox: []
      };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.dbFilePath, 'utf-8')) as Partial<ParceirosDbSchema>;
      return {
        relacionamentos: Array.isArray(parsed.relacionamentos) ? parsed.relacionamentos : [],
        empresasAtivasPorCnpj: Array.isArray(parsed.empresasAtivasPorCnpj)
          ? parsed.empresasAtivasPorCnpj
          : [],
        processedEventIds: Array.isArray(parsed.processedEventIds) ? parsed.processedEventIds : [],
        outbox: Array.isArray(parsed.outbox) ? parsed.outbox : []
      };
    } catch {
      return {
        relacionamentos: [],
        empresasAtivasPorCnpj: [],
        processedEventIds: [],
        outbox: []
      };
    }
  }

  private persist(): void {
    const tmpPath = `${this.dbFilePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), 'utf-8');
    fs.renameSync(tmpPath, this.dbFilePath);
  }

  hasProcessedEvent(eventId: string): boolean {
    return this.state.processedEventIds.includes(eventId);
  }

  findActiveCompanyByCnpj(cnpjDigits: string): KnownCompanyCnpjRecord | undefined {
    const clean = normalizeCnpjDigits(cnpjDigits);
    return this.state.empresasAtivasPorCnpj.find((c) => c.cnpj === clean);
  }

  upsertActiveCompanyCnpj(record: KnownCompanyCnpjRecord): void {
    const idx = this.state.empresasAtivasPorCnpj.findIndex((c) => c.cnpj === record.cnpj);
    if (idx >= 0) this.state.empresasAtivasPorCnpj[idx] = record;
    else this.state.empresasAtivasPorCnpj.push(record);
    this.persist();
  }

  getRelationshipById(id: string): B2BRelationshipRecord | undefined {
    return this.state.relacionamentos.find((r) => r.id === id && !r.arquivadoLegal);
  }

  findDuplicateRelationship(
    contratanteCompanyId: number,
    parceiroCnpj: string,
    tipoRelacionamento: B2BRelationshipType
  ): B2BRelationshipRecord | undefined {
    return this.state.relacionamentos.find(
      (r) =>
        !r.arquivadoLegal &&
        r.contratanteCompanyId === contratanteCompanyId &&
        r.parceiroCnpj === parceiroCnpj &&
        r.tipoRelacionamento === tipoRelacionamento
    );
  }

  upsertRelationship(rel: B2BRelationshipRecord): B2BRelationshipRecord {
    const idx = this.state.relacionamentos.findIndex((r) => r.id === rel.id);
    if (idx >= 0) this.state.relacionamentos[idx] = rel;
    else this.state.relacionamentos.unshift(rel);
    this.persist();
    return rel;
  }

  appendInteraction(
    relationshipId: string,
    interaction: B2BInteractionRecord
  ): B2BRelationshipRecord | null {
    const idx = this.state.relacionamentos.findIndex(
      (r) => r.id === relationshipId && !r.arquivadoLegal
    );
    if (idx < 0) return null;
    this.state.relacionamentos[idx].historico.unshift(interaction);
    this.state.relacionamentos[idx].atualizadoEm = new Date().toISOString();
    this.persist();
    return this.state.relacionamentos[idx];
  }

  archiveRelationship(relationshipId: string, companyId: number): B2BRelationshipRecord | null {
    const idx = this.state.relacionamentos.findIndex(
      (r) =>
        r.id === relationshipId &&
        !r.arquivadoLegal &&
        (r.contratanteCompanyId === companyId || r.parceiroCompanyId === companyId)
    );
    if (idx < 0) return null;
    this.state.relacionamentos[idx] = {
      ...this.state.relacionamentos[idx],
      status: 'ENCERRADO',
      arquivadoLegal: true,
      atualizadoEm: new Date().toISOString()
    };
    this.persist();
    return this.state.relacionamentos[idx];
  }

  /**
   * Visibilidade Mutua:
   * - Como contratante: ve todos os seus fornecedores/parceiros (AGUARDANDO_CADASTRO e VINCULO_ATIVO).
   * - Como parceiro/fornecedor: ve todos os vinculos em que seu CNPJ foi reivindicado (VINCULO_ATIVO).
   */
  listRelationshipsForCompany(companyId: number): {
    comoContratante: B2BRelationshipRecord[];
    comoParceiro: B2BRelationshipRecord[];
    todos: B2BRelationshipRecord[];
  } {
    const active = this.state.relacionamentos.filter((r) => !r.arquivadoLegal);
    const comoContratante = active.filter((r) => r.contratanteCompanyId === companyId);
    const comoParceiro = active.filter(
      (r) => r.parceiroCompanyId === companyId && r.status === 'VINCULO_ATIVO'
    );
    const map = new Map<string, B2BRelationshipRecord>();
    for (const item of [...comoContratante, ...comoParceiro]) {
      map.set(item.id, item);
    }
    return {
      comoContratante,
      comoParceiro,
      todos: Array.from(map.values())
    };
  }

  reconcileCnpjClaimWithOutbox(
    inboundEventId: string,
    cnpjDigits: string,
    companyId: number,
    nomeFantasia: string,
    reivindicadoEm: string,
    outboxFactory: (reconciled: B2BRelationshipRecord[]) => any[]
  ): { alreadyProcessed: boolean; reconciled: B2BRelationshipRecord[] } {
    if (this.state.processedEventIds.includes(inboundEventId)) {
      return { alreadyProcessed: true, reconciled: [] };
    }
    this.state.processedEventIds.push(inboundEventId);

    const existingCompanyIdx = this.state.empresasAtivasPorCnpj.findIndex(
      (c) => c.cnpj === cnpjDigits
    );
    const companyRecord: KnownCompanyCnpjRecord = {
      cnpj: cnpjDigits,
      companyId,
      nomeFantasia,
      registradoEm: reivindicadoEm
    };
    if (existingCompanyIdx >= 0) this.state.empresasAtivasPorCnpj[existingCompanyIdx] = companyRecord;
    else this.state.empresasAtivasPorCnpj.push(companyRecord);

    const reconciled: B2BRelationshipRecord[] = [];
    for (const rel of this.state.relacionamentos) {
      if (
        !rel.arquivadoLegal &&
        rel.parceiroCnpj === cnpjDigits &&
        (rel.status === 'AGUARDANDO_CADASTRO' || !rel.parceiroCompanyId)
      ) {
        rel.parceiroCompanyId = companyId;
        if (nomeFantasia) rel.parceiroNomeFantasia = nomeFantasia;
        rel.status = 'VINCULO_ATIVO';
        rel.reivindicadoRetroativamente = true;
        rel.reivindicadoEm = reivindicadoEm;
        rel.atualizadoEm = reivindicadoEm;
        reconciled.push(rel);
      }
    }

    const events = outboxFactory(reconciled);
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

    this.persist();
    return { alreadyProcessed: false, reconciled };
  }

  getPendingOutbox(): ParceirosOutboxRecord[] {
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
