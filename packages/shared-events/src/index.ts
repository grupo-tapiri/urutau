/**
 * @shared/events
 *
 * CONTRATOS PUROS DE EVENTOS (ZERO REGRA DE NEGOCIO, ZERO CODIGO DE BANCO OU SERVICO).
 * Este pacote existe exclusivamente para garantir que microsservicos independentes
 * falem o mesmo contrato tipado via Message Broker (RabbitMQ / Redis Streams / Kafka).
 */

export interface EventEnvelope<TType extends DomainEventName = DomainEventName, TPayload = unknown> {
  /** UUID unico do evento (usado para idempotencia / Inbox nos consumidores) */
  eventId: string;
  /** Nome semantico no padrao <dominio>.<entidade>.<acao_passado> */
  eventType: TType;
  /** Versao do contrato para evolucao sem quebrar consumidores */
  schemaVersion: 1;
  /** Timestamp ISO-8601 UTC de emissao */
  occurredAt: string;
  /** Identificador do tenant (isolamento multi-empresa obrigatorio) */
  tenantId: number;
  /** ID de correlacao distribuida para rastreamento ponta a ponta */
  correlationId: string;
  /** Nome do microsservico produtor */
  producer: ServiceName;
  /** Carga util fortemente tipada do evento */
  payload: TPayload;
}

export type ServiceName =
  | 'identity-access-service'
  | 'organization-service'
  | 'pdv-service'
  | 'estoque-service'
  | 'caixa-service'
  | 'escala-service'
  | 'financeiro-service'
  | 'rh-escalas-service'
  | 'reservas-service'
  | 'comunicacao-wpp-service'
  | 'compliance-auditoria-service';

// ============================================================================
// 1. IDENTIDADE, ACESSO & MULTI-TENANT (identity-access-service)
// ============================================================================
export interface IdentityUserProvisionedPayload {
  userId: number;
  nome: string;
  cargo: string;
  empresasIds: number[];
}

export interface IdentityPermissionsUpdatedPayload {
  userId: number;
  updatedByUserId: number;
  roles: string[];
}

// ============================================================================
// 2. ESTRUTURA ORGANIZACIONAL (organization-service)
// ============================================================================
export interface OrganizationCompanyCreatedPayload {
  empresaId: number;
  nomeFantasia: string;
  controladorEmail: string;
}

export interface OrganizationUnitUpdatedPayload {
  unidadeId: number;
  nome: string;
  latitude?: number;
  longitude?: number;
  raioMetros?: number;
}

// ============================================================================
// 3. PDV, COMANDAS & IMPRESSAO (pdv-service)
// ============================================================================
export interface PdvOrderItemContract {
  produtoId: number;
  sku?: string;
  nome: string;
  quantidade: number;
  precoUnitarioCentavos: number;
}

export interface PdvOrderPaidPayload {
  comandaId: string;
  numeroMesaOuComanda: string;
  unidadeId: number;
  operadorId: number;
  formaPagamento: 'pix' | 'credito' | 'debito' | 'dinheiro' | 'misto';
  totalCentavos: number;
  gorjetaCentavos: number;
  itens: PdvOrderItemContract[];
  pagoEm: string;
}

export interface PdvOrderCanceledPayload {
  comandaId: string;
  motivo: string;
  operadorId: number;
  itensEstornados: PdvOrderItemContract[];
}

// ============================================================================
// 4. ESTOQUE, COMPRAS & CMV (estoque-service)
// ============================================================================
export interface InventoryStockDebitedPayload {
  origemComandaId: string;
  itensBaixados: Array<{
    produtoId: number;
    quantidadeBaixada: number;
    saldoRestante: number;
    custoUnitarioCentavos: number;
  }>;
  custoTotalCmvCentavos: number;
}

export interface InventoryStockInsufficientPayload {
  origemComandaId: string;
  itensEmRuptura: Array<{
    produtoId: number;
    nome: string;
    solicitado: number;
    disponivel: number;
  }>;
}

export interface InventoryStockReplenishedPayload {
  produtoId: number;
  quantidadeAdicionada: number;
  novoSaldo: number;
  custoUnitarioCentavos: number;
  fornecedor: string;
}

// ============================================================================
// 5. CAIXA & FECHAMENTO DIARIO (caixa-service / financeiro-service)
// ============================================================================
export interface FinanceCashflowRecordedPayload {
  lancamentoId: string;
  origemEventoId: string;
  tipo: 'entrada' | 'saida';
  categoria: string;
  valorCentavos: number;
  formaPagamento: string;
}

export interface FinanceDailyClosingCompletedPayload {
  fechamentoId: string;
  unidadeId: number;
  dataReferencia: string;
  receitaBrutaCentavos: number;
  despesasCentavos: number;
  saldoLiquidoCentavos: number;
}

export interface CaixaEntryRecordedPayload {
  lancamentoId: string;
  opUuid: string;
  unidadeId: number;
  dataReferencia: string;
  tipo: 'Entrada' | 'Saída';
  categoria: string;
  descricao: string;
  valorCentavos: number;
  formaPagamento: string;
  usuarioId: number;
  responsavel: string;
  origemEventoId?: string;
  origemComandaId?: string;
}

export interface CaixaClosingCategoryUpdatedPayload {
  categoriaId: string;
  unidadeId: number;
  nome: string;
  tipo: 'Entrada' | 'Saída';
  acao: 'criada' | 'atualizada' | 'arquivada';
}

export interface CaixaDailyClosingCompletedPayload {
  fechamentoId: string;
  opUuid: string;
  unidadeId: number;
  dataReferencia: string;
  turno: string;
  operadorId: number;
  operadorNome: string;
  totalEntradasCentavos: number;
  totalSaidasCentavos: number;
  saldoLiquidoCentavos: number;
  totalSistemaCentavos: number;
  totalManualCentavos: number;
  qtdLancamentosGerados: number;
}

export interface CaixaTipPoolClosedPayload {
  rateioId: string;
  opUuid: string;
  unidadeId: number;
  dataReferencia: string;
  faturamentoBrutoCentavos: number;
  percentualPool: number;
  valorPoolCentavos: number;
}

// ============================================================================
// 6. ESCALAS, TURNOS & RH (escala-service / rh-escalas-service)
// ============================================================================
export interface WorkforceScheduleUpdatedPayload {
  colaboradorId: number;
  unidadeId: number;
  dataReferencia: string;
  tipoMovimento: 'reforco' | 'excecao' | 'folga' | 'transferencia_temporaria';
}

export interface WorkforceFreelancerHiredPayload {
  contratoId: string;
  freelancerId: number;
  unidadeId: number;
  dataDiaria: string;
  valorDiariaCentavos: number;
}

export type EscalaMovementType =
  | 'reforco'
  | 'excecao'
  | 'folga'
  | 'transferencia_temporaria'
  | 'troca_turno';

export interface EscalaMovementRecordedPayload {
  movimentoId: string;
  opUuid: string;
  colaboradorId: number;
  unidadeId: number;
  setorId: number;
  dataReferencia: string;
  tipo: EscalaMovementType;
  motivo: string;
  origemEventoId?: string;
}

export interface EscalaMovementArchivedPayload {
  movimentoId: string;
  colaboradorId: number;
  unidadeId: number;
  dataReferencia: string;
  motivoArquivamento: string;
}

export interface EscalaFixedScheduleUpdatedPayload {
  colaboradorId: number;
  unidadeId: number;
  diasSemana: number[];
  atualizadoPorUsuarioId: number;
}

export interface EscalaShiftCoverageAlertPayload {
  unidadeId: number;
  dataReferencia: string;
  origemReservaId?: string;
  pessoasPrevistas: number;
  colaboradoresEscalados: number;
  nivelAlerta: 'atencao' | 'critico';
}

// ============================================================================
// 7. RESERVAS & PORTAL CLIENTE (reservas-service)
// ============================================================================
export interface ReservationsBookingConfirmedPayload {
  reservaId: string;
  unidadeId: number;
  clienteNome: string;
  clienteTelefone: string;
  dataHora: string;
  pessoas: number;
}

// ============================================================================
// 8. COMUNICACAO & WHATSAPP (comunicacao-wpp-service)
// ============================================================================
export interface MessagingWhatsappDispatchRequestedPayload {
  destinatarioTelefone: string;
  template: string;
  mensagem: string;
  referenciaExternaId?: string;
}

export interface MessagingWhatsappDeliveredPayload {
  mensagemId: string;
  destinatarioTelefone: string;
  entregueEm: string;
}

// ============================================================================
// 9. AUDITORIA, LGPD & BACKUPS (compliance-auditoria-service)
// ============================================================================
export interface ComplianceLgpdAnonymizationRequestedPayload {
  titularId: number;
  solicitadoPorUsuarioId: number;
  motivo: string;
}

export interface ComplianceBackupCompletedPayload {
  backupId: string;
  tamanhoBytes: number;
  criptografado: boolean;
}

// ============================================================================
// MAPA GLOBAL DE CONTRATOS DE EVENTOS
// ============================================================================
export interface DomainEventMap {
  'identity.user.provisioned': IdentityUserProvisionedPayload;
  'identity.permissions.updated': IdentityPermissionsUpdatedPayload;
  'organization.company.created': OrganizationCompanyCreatedPayload;
  'organization.unit.updated': OrganizationUnitUpdatedPayload;
  'pdv.order.paid': PdvOrderPaidPayload;
  'pdv.order.canceled': PdvOrderCanceledPayload;
  'inventory.stock.debited': InventoryStockDebitedPayload;
  'inventory.stock.insufficient': InventoryStockInsufficientPayload;
  'inventory.stock.replenished': InventoryStockReplenishedPayload;
  'finance.cashflow.recorded': FinanceCashflowRecordedPayload;
  'finance.daily_closing.completed': FinanceDailyClosingCompletedPayload;
  'caixa.lancamento.registrado': CaixaEntryRecordedPayload;
  'caixa.categoria_fechamento.atualizada': CaixaClosingCategoryUpdatedPayload;
  'caixa.fechamento_diario.concluido': CaixaDailyClosingCompletedPayload;
  'caixa.rateio.fechado': CaixaTipPoolClosedPayload;
  'workforce.schedule.updated': WorkforceScheduleUpdatedPayload;
  'workforce.freelancer.hired': WorkforceFreelancerHiredPayload;
  'escala.movimento.registrado': EscalaMovementRecordedPayload;
  'escala.movimento.arquivado': EscalaMovementArchivedPayload;
  'escala.fixa.atualizada': EscalaFixedScheduleUpdatedPayload;
  'escala.turno.alerta_cobertura': EscalaShiftCoverageAlertPayload;
  'reservations.booking.confirmed': ReservationsBookingConfirmedPayload;
  'messaging.whatsapp.dispatch_requested': MessagingWhatsappDispatchRequestedPayload;
  'messaging.whatsapp.delivered': MessagingWhatsappDeliveredPayload;
  'compliance.lgpd.anonymization_requested': ComplianceLgpdAnonymizationRequestedPayload;
  'compliance.backup.completed': ComplianceBackupCompletedPayload;
}

export type DomainEventName = keyof DomainEventMap;

export type DomainEvent<K extends DomainEventName = DomainEventName> = EventEnvelope<
  K,
  DomainEventMap[K]
>;

/**
 * Contrato abstrato de Message Broker (implementado independentemente por cada servico
 * sobre RabbitMQ AMQP, Redis Streams, NATS JetStream ou fila duravel local).
 */
export interface DurableBrokerPort {
  publish<K extends DomainEventName>(event: DomainEvent<K>): Promise<void>;
  subscribe<K extends DomainEventName>(
    eventType: K,
    consumerQueueName: string,
    handler: (event: DomainEvent<K>) => Promise<void>
  ): Promise<() => Promise<void>>;
  close(): Promise<void>;
}
