import crypto from 'node:crypto';
import type {
  B2BRelationshipType,
  DomainEvent,
  DurableBrokerPort
} from '../../../packages/shared-events/src/index.ts';
import {
  ParceirosDatabase,
  normalizeCnpjDigits,
  type B2BInteractionRecord,
  type B2BRelationshipRecord
} from './db/parceirosDatabase.ts';

export interface CreateB2BRelationshipInput {
  contratanteCompanyId: number;
  contratanteNomeFantasia: string;
  contratanteCnpj?: string;
  parceiroCnpj: string;
  parceiroNomeFantasia: string;
  tipoRelacionamento: B2BRelationshipType;
  categoriaServico: string;
  observacaoInicial?: string;
}

export interface AddB2BInteractionInput {
  relationshipId: string;
  actorCompanyId: number;
  tipo: 'fornecimento' | 'entrega' | 'avaliacao' | 'observacao';
  descricao: string;
  valorCentavos?: number;
  notaAvaliacao?: number;
  dataReferencia?: string;
}

/**
 * Servico autonomo de Redes de Fornecedores & Parceiros B2B (parceiros-service).
 *
 * - Suporta cadastro previo de parceiros sem conta ativa (status `AGUARDANDO_CADASTRO`),
 *   mantendo historico completo de fornecimentos, entregas e avaliacoes.
 * - Escuta `DocumentoReivindicadoNaRede` (tipo `CNPJ`), promove automaticamente todos
 *   os vinculos previos daquele CNPJ para `VINCULO_ATIVO` com visibilidade mutua e
 *   publica `HistoricoRetroativoSincronizado`.
 */
export class ParceirosService {
  private readonly db: ParceirosDatabase;
  private readonly broker: DurableBrokerPort;
  private outboxTimer: ReturnType<typeof setInterval> | null = null;
  private unsubscribers: Array<() => Promise<void>> = [];

  constructor(db: ParceirosDatabase, broker: DurableBrokerPort) {
    this.db = db;
    this.broker = broker;
  }

  async start(outboxIntervalMs = 250): Promise<void> {
    const unsubDocClaimed = await this.broker.subscribe(
      'DocumentoReivindicadoNaRede',
      'parceiros-service.documento-reivindicado',
      async (event) => {
        await this.handleDocumentClaimed(event);
      }
    );

    this.unsubscribers.push(unsubDocClaimed);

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
    let count = 0;
    for (const record of pending) {
      try {
        await this.broker.publish(record.event);
        this.db.markOutboxPublished(record.id);
        count += 1;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        this.db.markOutboxFailed(record.id, msg);
      }
    }
    return count;
  }

  createRelationship(input: CreateB2BRelationshipInput): B2BRelationshipRecord {
    const contratanteCompanyId = Math.trunc(Number(input.contratanteCompanyId || 0));
    const parceiroCnpj = normalizeCnpjDigits(input.parceiroCnpj);
    const parceiroNomeFantasia = String(input.parceiroNomeFantasia || '').trim();
    const categoriaServico = String(input.categoriaServico || '').trim();

    if (contratanteCompanyId <= 0) {
      throw new Error('contratanteCompanyId obrigatorio.');
    }
    if (parceiroCnpj.length !== 14) {
      throw new Error('CNPJ do parceiro deve conter exatamente 14 digitos.');
    }
    if (!parceiroNomeFantasia || !categoriaServico) {
      throw new Error('Nome fantasia e categoria de servico sao obrigatorios.');
    }

    const tipoRelacionamento: B2BRelationshipType =
      input.tipoRelacionamento === 'PARCEIRO_OPERACIONAL'
        ? 'PARCEIRO_OPERACIONAL'
        : 'FORNECEDOR';

    const existing = this.db.findDuplicateRelationship(
      contratanteCompanyId,
      parceiroCnpj,
      tipoRelacionamento
    );
    if (existing) {
      return existing;
    }

    const activeCompany = this.db.findActiveCompanyByCnpj(parceiroCnpj);
    const now = new Date().toISOString();
    const historico: B2BInteractionRecord[] = [];
    if (input.observacaoInicial && String(input.observacaoInicial).trim()) {
      historico.push({
        id: `int_${crypto.randomUUID()}`,
        tipo: 'observacao',
        descricao: String(input.observacaoInicial).trim(),
        registradoPorCompanyId: contratanteCompanyId,
        dataReferencia: now.slice(0, 10),
        criadoEm: now
      });
    }

    const record: B2BRelationshipRecord = {
      id: `b2b_${crypto.randomUUID()}`,
      contratanteCompanyId,
      contratanteNomeFantasia:
        String(input.contratanteNomeFantasia || `Empresa #${contratanteCompanyId}`).trim(),
      contratanteCnpj: input.contratanteCnpj
        ? normalizeCnpjDigits(input.contratanteCnpj)
        : undefined,
      parceiroCompanyId: activeCompany?.companyId,
      parceiroCnpj,
      parceiroNomeFantasia: activeCompany?.nomeFantasia || parceiroNomeFantasia,
      tipoRelacionamento,
      categoriaServico,
      status: activeCompany ? 'VINCULO_ATIVO' : 'AGUARDANDO_CADASTRO',
      reivindicadoRetroativamente: false,
      historico,
      arquivadoLegal: false,
      criadoEm: now,
      atualizadoEm: now
    };

    return this.db.upsertRelationship(record);
  }

  addInteraction(input: AddB2BInteractionInput): B2BRelationshipRecord {
    const rel = this.db.getRelationshipById(input.relationshipId);
    if (!rel) throw new Error('Relacionamento B2B nao encontrado.');

    const isParticipant =
      rel.contratanteCompanyId === input.actorCompanyId ||
      (rel.parceiroCompanyId === input.actorCompanyId && rel.status === 'VINCULO_ATIVO');
    if (!isParticipant) {
      throw new Error('Empresa sem permissao para registrar interacao neste vinculo B2B.');
    }

    const descricao = String(input.descricao || '').trim();
    if (!descricao) throw new Error('Descricao obrigatoria para registrar no historico B2B.');

    const now = new Date().toISOString();
    const interaction: B2BInteractionRecord = {
      id: `int_${crypto.randomUUID()}`,
      tipo: input.tipo,
      descricao,
      valorCentavos:
        typeof input.valorCentavos === 'number'
          ? Math.max(0, Math.round(input.valorCentavos))
          : undefined,
      notaAvaliacao:
        typeof input.notaAvaliacao === 'number'
          ? Math.min(5, Math.max(1, Math.round(input.notaAvaliacao)))
          : undefined,
      registradoPorCompanyId: input.actorCompanyId,
      dataReferencia: String(input.dataReferencia || now.slice(0, 10)).slice(0, 10),
      criadoEm: now
    };

    const updated = this.db.appendInteraction(rel.id, interaction);
    if (!updated) throw new Error('Falha ao atualizar relacionamento B2B.');
    return updated;
  }

  archiveRelationship(relationshipId: string, actorCompanyId: number) {
    return this.db.archiveRelationship(relationshipId, actorCompanyId);
  }

  listRelationships(companyId: number) {
    return this.db.listRelationshipsForCompany(companyId);
  }

  getVerifiedTimeline(companyId: number) {
    const { todos } = this.db.listRelationshipsForCompany(companyId);
    const items: Array<{
      id: string;
      relationshipId: string;
      titulo: string;
      subtitulo: string;
      status: string;
      retroativo: boolean;
      tipoRelacionamento: B2BRelationshipType;
      ocorridoEm: string;
    }> = [];

    for (const rel of todos) {
      items.push({
        id: `tl_rel_${rel.id}`,
        relationshipId: rel.id,
        titulo: `${rel.parceiroNomeFantasia} (${rel.tipoRelacionamento === 'FORNECEDOR' ? 'Fornecedor' : 'Parceiro Operacional'})`,
        subtitulo: `Categoria: ${rel.categoriaServico} • Contratante: ${rel.contratanteNomeFantasia} • ${rel.historico.length} registros no historico`,
        status: rel.status,
        retroativo: rel.reivindicadoRetroativamente,
        tipoRelacionamento: rel.tipoRelacionamento,
        ocorridoEm: rel.reivindicadoEm || rel.criadoEm
      });

      for (const h of rel.historico) {
        items.push({
          id: `tl_int_${h.id}`,
          relationshipId: rel.id,
          titulo: `${h.tipo.toUpperCase()} — ${rel.parceiroNomeFantasia}`,
          subtitulo: h.descricao,
          status: rel.status,
          retroativo: rel.reivindicadoRetroativamente,
          tipoRelacionamento: rel.tipoRelacionamento,
          ocorridoEm: h.criadoEm
        });
      }
    }

    return items.sort((a, b) => b.ocorridoEm.localeCompare(a.ocorridoEm));
  }

  async handleDocumentClaimed(event: DomainEvent<'DocumentoReivindicadoNaRede'>): Promise<void> {
    if (event.payload.tipo !== 'CNPJ') return;
    const cnpjDigits = normalizeCnpjDigits(event.payload.documento);
    if (cnpjDigits.length !== 14) return;
    const companyId = Math.trunc(Number(event.payload.entityId));
    if (!Number.isFinite(companyId) || companyId <= 0) return;

    const now = new Date().toISOString();
    const { alreadyProcessed, reconciled } = this.db.reconcileCnpjClaimWithOutbox(
      event.eventId,
      cnpjDigits,
      companyId,
      event.payload.nome,
      event.payload.reivindicadoEm || now,
      (matched) => {
        if (matched.length === 0) return [];
        const syncEvent: DomainEvent<'HistoricoRetroativoSincronizado'> = {
          eventId: crypto.randomUUID(),
          eventType: 'HistoricoRetroativoSincronizado',
          schemaVersion: 1,
          occurredAt: now,
          tenantId: companyId,
          correlationId: event.correlationId,
          producer: 'parceiros-service',
          payload: {
            origemServico: 'parceiros-service',
            tipo: 'CNPJ',
            documento: cnpjDigits,
            entityId: String(companyId),
            registrosReconciliados: matched.length,
            resumoItens: matched.map(
              (r) =>
                `Vinculo ${r.tipoRelacionamento} com ${r.contratanteNomeFantasia} (${r.categoriaServico}) — ${r.historico.length} registros recuperados`
            ),
            sincronizadoEm: now
          }
        };
        return [syncEvent];
      }
    );

    if (!alreadyProcessed && reconciled.length > 0) {
      await this.flushOutbox();
    }
  }
}
