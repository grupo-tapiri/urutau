// ==============================================================================
// ARQUIVO AUTOCONTIDO DE CONTRATOS DE EVENTOS (SINCRONIZADO VIA npm run sync:services)
// Desacoplado de packages/shared-events para deploy Docker isolado (Easypanel).
// ==============================================================================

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
  | 'compras-service'
  | 'caixa-service'
  | 'escala-service'
  | 'reservas-service'
  | 'rh-service'
  | 'governanca-service'
  | 'fiscal-service'
  | 'agendamento-service'
  | 'talentos-service'
  | 'parceiros-service'
  | 'financeiro-service'
  | 'rh-escalas-service'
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

export interface PdvProductSavedPayload {
  produtoId: string;
  codigo: string;
  nome: string;
  categoria: string;
  precoCentavos: number;
  setorImpressao: 'cozinha' | 'bar' | 'caixa' | 'nenhum';
  disponivel: boolean;
  acao: 'criado' | 'atualizado' | 'arquivado';
}

export interface PdvPrinterUpdatedPayload {
  impressoraId: string;
  nome: string;
  setor: 'cozinha' | 'bar' | 'caixa';
  tipoConexao: 'rede_tcp_9100' | 'usb_caixa_windows';
  ativa: boolean;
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

export interface ComprasItemSolicitadoPayload {
  itemId: string;
  opUuid?: string;
  unidadeId: number;
  produtoId?: number;
  nome: string;
  quantidadeSolicitada: number;
  unidadeMedida: string;
  custoEstimadoCentavos: number;
  prioridade: 'normal' | 'alta' | 'urgente';
  origem: 'manual' | 'ruptura_estoque';
  origemEventoId?: string;
  fornecedorSugerido?: string;
}

export interface ComprasOrdemConcluidaPayload {
  itemId: string;
  opUuid?: string;
  unidadeId: number;
  produtoId?: number;
  nome: string;
  quantidadeComprada: number;
  custoUnitarioCentavos: number;
  valorTotalCentavos: number;
  fornecedor: string;
  concluidoEm: string;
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
// 7. RESERVAS & SALAO (reservas-service)
// ============================================================================
export interface ReservationsBookingConfirmedPayload {
  reservaId: string;
  unidadeId: number;
  clienteNome: string;
  clienteTelefone: string;
  dataHora: string;
  pessoas: number;
  mesa?: string;
  setorId?: number;
}

export interface ReservationsBookingCanceledPayload {
  reservaId: string;
  unidadeId: number;
  dataHora: string;
  motivo: string;
}

export interface ReservationsBookingSeatedPayload {
  reservaId: string;
  unidadeId: number;
  mesa: string;
  pessoas: number;
  sentadoEm: string;
}

export interface ReservationsFloorMapUpdatedPayload {
  unidadeId: number;
  totalMesas: number;
  atualizadoPorUsuarioId: number;
}

// ============================================================================
// 8. RH, CARGOS, COLABORADORES & PONTO (rh-service)
// ============================================================================
export interface RhRoleSavedPayload {
  cargoId: string;
  nome: string;
  setorId: number;
  nivelHierarquia: number;
  salarioBaseCentavos: number;
  acao: 'criado' | 'atualizado';
}

export interface RhRoleArchivedPayload {
  cargoId: string;
  nome: string;
  motivo: string;
}

export interface RhEmployeeSavedPayload {
  colaboradorId: number;
  nome: string;
  cargo: string;
  unidadeId: number;
  ativo: boolean;
  acao: 'criado' | 'atualizado';
}

export interface RhEmployeeArchivedPayload {
  colaboradorId: number;
  nome: string;
  motivo: string;
}

export interface RhAttendanceRecordedPayload {
  registroId: string;
  colaboradorId: number;
  unidadeId: number;
  tipo: 'entrada' | 'saida' | 'intervalo_inicio' | 'intervalo_fim';
  registradoEm: string;
  validadoPorGeofence: boolean;
}

// ============================================================================
// 9. GOVERNANCA, AUDITORIA IMUTAVEL & PERIMETRO (governanca-service)
// ============================================================================
export interface GovernancaAuditRecordedPayload {
  auditId: string;
  ator: string;
  acao: string;
  detalhes: string;
  origemServico: ServiceName;
  hashAnterior: string;
  hashAtual: string;
}

export interface GovernancaPerimeterUpdatedPayload {
  unidadeId: number;
  latitude: number;
  longitude: number;
  allowedRadiusMeters: number;
  allowedIps: string[];
  atualizadoPorUsuarioId: number;
}

export interface GovernancaAccessRequestCreatedPayload {
  requestId: string;
  solicitanteId: number;
  recurso: string;
  acaoSolicitada: string;
}

export interface GovernancaAccessRequestDecidedPayload {
  requestId: string;
  aprovado: boolean;
  decididoPorUsuarioId: number;
  motivo: string;
}

export interface GovernancaSessionRevokedPayload {
  usuarioId: number;
  motivo: string;
  revogadoPorUsuarioId: number;
  novaSessionVersion: number;
}

// ============================================================================
// 10. COMUNICACAO & WHATSAPP (comunicacao-wpp-service)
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
// 11. AUDITORIA, LGPD & BACKUPS (compliance-auditoria-service / governanca-service)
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
// 12. MOTOR FISCAL NFC-e / NF-e / NFS-e SOB DEMANDA (fiscal-service — 100% NUVEM)
// ============================================================================
export type FiscalCloudProvider = 'focus_nfe' | 'plugnotas';
export type FiscalProviderType = 'focus' | 'plugnotas' | 'enotas' | 'none';
export type FiscalEnvironment = 'homologacao' | 'producao';
export type FiscalDocumentKind = 'NFCE' | 'NFE' | 'NFSE';

export interface FiscalProviderConfig {
  provider: FiscalProviderType;
  apiKey: string;
  environment: FiscalEnvironment;
  tipoNota: FiscalDocumentKind;
}

export type FiscalNotaStatusInterno =
  | 'Pendente'
  | 'Autorizada'
  | 'Contingencia_Pendente'
  | 'Rejeitada'
  | 'Cancelada'
  | 'Dispensada';

export interface FiscalItemNotaContract {
  produtoId: number;
  sku?: string;
  descricao: string;
  ncm?: string;
  cfop?: string;
  codigoServicoMunicipal?: string;
  quantidade: number;
  valorUnitarioCentavos: number;
  valorTotalCentavos: number;
}

export interface EmissaoFiscalAvulsaSolicitadaPayload {
  solicitacaoId: string;
  opUuid?: string;
  comandaId: string;
  numeroMesaOuComanda: string;
  unidadeId: number;
  operadorId: number;
  formaPagamento: 'pix' | 'credito' | 'debito' | 'dinheiro' | 'misto';
  valorTotalCentavos: number;
  itens: FiscalItemNotaContract[];
  /** CPF (11 digitos) ou CNPJ (14 digitos) opcional do consumidor na NFC-e / NFS-e */
  documentoCliente?: string;
  /** Nome ou razao social opcional do consumidor na NFC-e / NFS-e */
  nomeCliente?: string;
  provedorPreferencial?: FiscalCloudProvider;
  /** Configuracao dinamica BYOK definida pelo cliente na Governanca (Strategy Pattern) */
  providerConfig?: FiscalProviderConfig;
}

export interface EmissaoFiscalLoteItemPayload {
  comandaId: string;
  numeroMesaOuComanda: string;
  unidadeId: number;
  formaPagamento: 'pix' | 'credito' | 'debito' | 'dinheiro' | 'misto';
  valorTotalCentavos: number;
  itens: FiscalItemNotaContract[];
  /** CPF (11 digitos) ou CNPJ (14 digitos) opcional do consumidor na NFC-e / NFS-e */
  documentoCliente?: string;
  /** Nome ou razao social opcional do consumidor na NFC-e / NFS-e */
  nomeCliente?: string;
}

export interface EmissaoFiscalEmLoteSolicitadaPayload {
  loteId: string;
  opUuid?: string;
  unidadeId: number;
  gerenteId: number;
  provedorPreferencial?: FiscalCloudProvider;
  /** Configuracao dinamica BYOK definida pelo cliente na Governanca (Strategy Pattern) */
  providerConfig?: FiscalProviderConfig;
  notas: EmissaoFiscalLoteItemPayload[];
}

export interface LoteFiscalNotaResultado {
  notaFiscalId: string;
  comandaId: string;
  numeroMesaOuComanda: string;
  status: 'Sucesso' | 'Falha';
  statusInterno: FiscalNotaStatusInterno;
  tipoNota?: FiscalDocumentKind;
  provedorEstrategia?: FiscalProviderType;
  documentoCliente?: string;
  nomeCliente?: string;
  chaveAcesso?: string;
  protocoloAutorizacao?: string;
  urlDanfe?: string;
  motivoFalha?: string;
}

export interface LoteFiscalProcessadoPayload {
  loteId: string;
  unidadeId: number;
  gerenteId: number;
  provedor: FiscalCloudProvider | FiscalProviderType;
  tipoNota?: FiscalDocumentKind;
  totalSolicitadas: number;
  totalSucesso: number;
  totalFalha: number;
  totalContingenciaPendente: number;
  resultados: LoteFiscalNotaResultado[];
  processadoEm: string;
}

// ============================================================================
// 13. ERP MULTI-SEGMENTO ADAPTATIVO & IDENTIDADE GLOBAL (governanca-service)
// ============================================================================
export type BusinessSegment = 'restaurante' | 'mercado' | 'clinica' | 'autonomo';

export type AdaptiveModuleId =
  | 'pdv'
  | 'mesas'
  | 'reservas'
  | 'agendamento'
  | 'caixa'
  | 'estoque'
  | 'escala'
  | 'rh'
  | 'fiscal'
  | 'parceiros';

export type AdaptiveModulesMap = Record<AdaptiveModuleId, boolean>;

export type WorkerContractType = 'CLT' | 'FREELANCER' | 'TEMPORARIO';

export interface GovernancaBusinessProfileUpdatedPayload {
  businessSegment: BusinessSegment;
  enabledModules: AdaptiveModulesMap;
  atualizadoPorUsuarioId: number;
}

export interface GovernancaFiscalConfigUpdatedPayload {
  provider: FiscalProviderType;
  environment: FiscalEnvironment;
  tipoNota: FiscalDocumentKind;
  hasApiKey: boolean;
  atualizadoPorUsuarioId: number;
}

// ============================================================================
// 14. AGENDAMENTO DE CONSULTAS & SERVICOS (agendamento-service)
// ============================================================================
export interface AgendamentoConfirmadoPayload {
  agendamentoId: string;
  unidadeId: number;
  clienteNome: string;
  clienteTelefone?: string;
  documentoCliente?: string;
  profissionalNome: string;
  procedimento: string;
  dataHoraInicio: string;
  duracaoMinutos: number;
  valorCentavos: number;
}

export interface AgendamentoConcluidoPayload {
  agendamentoId: string;
  unidadeId: number;
  clienteNome: string;
  documentoCliente?: string;
  procedimento: string;
  valorCentavos: number;
  concluidoEm: string;
}

export interface AgendamentoCanceladoPayload {
  agendamentoId: string;
  unidadeId: number;
  motivo: string;
  canceladoEm: string;
}

// ============================================================================
// 15. ECOSSISTEMA EMPRESAS <-> TRABALHADORES (rh-service <-> talentos-service <-> governanca-service)
// ============================================================================
export interface VagaOuDiariaPublicadaPayload {
  vagaId: string;
  companyId: number;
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
  publicadaEm: string;
}

export interface CandidaturaTrabalhadorEnviadaPayload {
  candidaturaId: string;
  vagaId: string;
  companyId: number;
  workerId: string;
  workerNome: string;
  workerEmail?: string;
  workerTelefone?: string;
  areaPrincipal?: string;
  habilidades: string[];
  certificadosCount: number;
  selosVerificadosCount: number;
  mensagem?: string;
  enviadaEm: string;
}

export interface VinculoTrabalhadorAprovadoPayload {
  vinculoId: string;
  candidaturaId?: string;
  vagaId?: string;
  companyId: number;
  companyName: string;
  workerId: string;
  workerNome: string;
  contractType: WorkerContractType;
  cargo: string;
  allowedModules: AdaptiveModuleId[];
  aprovadoPorUsuarioId: number;
  aprovadoEm: string;
}

// ============================================================================
// 16. REDES B2B (parceiros-service) & REIVINDICACAO RETROATIVA (SHADOW PROFILES)
// ============================================================================
export type B2BRelationshipType = 'FORNECEDOR' | 'PARCEIRO_OPERACIONAL';
export type B2BRelationshipStatus =
  | 'AGUARDANDO_CADASTRO'
  | 'VINCULO_ATIVO'
  | 'PAUSADO'
  | 'ENCERRADO';
export type ShadowAccountStatus = 'SHADOW_NAO_REGISTRADO' | 'VINCULO_ATIVO';

export interface DocumentoReivindicadoNaRedePayload {
  tipo: 'CPF' | 'CNPJ';
  /** Documento normalizado contendo apenas digitos (11 para CPF, 14 para CNPJ) */
  documento: string;
  /** workerId (quando CPF) ou companyId em string (quando CNPJ) */
  entityId: string;
  nome: string;
  reivindicadoEm: string;
}

export interface HistoricoRetroativoSincronizadoPayload {
  origemServico: ServiceName;
  tipo: 'CPF' | 'CNPJ';
  documento: string;
  entityId: string;
  registrosReconciliados: number;
  resumoItens: string[];
  sincronizadoEm: string;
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
  'pdv.product.saved': PdvProductSavedPayload;
  'pdv.printer.updated': PdvPrinterUpdatedPayload;
  'inventory.stock.debited': InventoryStockDebitedPayload;
  'inventory.stock.insufficient': InventoryStockInsufficientPayload;
  'inventory.stock.replenished': InventoryStockReplenishedPayload;
  'compras.item.solicitado': ComprasItemSolicitadoPayload;
  'compras.ordem.concluida': ComprasOrdemConcluidaPayload;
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
  'reservations.booking.canceled': ReservationsBookingCanceledPayload;
  'reservations.booking.seated': ReservationsBookingSeatedPayload;
  'reservations.floor_map.updated': ReservationsFloorMapUpdatedPayload;
  'rh.role.saved': RhRoleSavedPayload;
  'rh.role.archived': RhRoleArchivedPayload;
  'rh.employee.saved': RhEmployeeSavedPayload;
  'rh.employee.archived': RhEmployeeArchivedPayload;
  'rh.attendance.recorded': RhAttendanceRecordedPayload;
  'governanca.audit.recorded': GovernancaAuditRecordedPayload;
  'governanca.perimeter.updated': GovernancaPerimeterUpdatedPayload;
  'governanca.access_request.created': GovernancaAccessRequestCreatedPayload;
  'governanca.access_request.decided': GovernancaAccessRequestDecidedPayload;
  'governanca.session.revoked': GovernancaSessionRevokedPayload;
  'governanca.business_profile.updated': GovernancaBusinessProfileUpdatedPayload;
  'governanca.fiscal_config.updated': GovernancaFiscalConfigUpdatedPayload;
  'messaging.whatsapp.dispatch_requested': MessagingWhatsappDispatchRequestedPayload;
  'messaging.whatsapp.delivered': MessagingWhatsappDeliveredPayload;
  'compliance.lgpd.anonymization_requested': ComplianceLgpdAnonymizationRequestedPayload;
  'compliance.backup.completed': ComplianceBackupCompletedPayload;
  'agendamento.consulta.confirmada': AgendamentoConfirmadoPayload;
  'agendamento.consulta.concluida': AgendamentoConcluidoPayload;
  'agendamento.consulta.cancelada': AgendamentoCanceladoPayload;
  EmissaoFiscalAvulsaSolicitada: EmissaoFiscalAvulsaSolicitadaPayload;
  EmissaoFiscalEmLoteSolicitada: EmissaoFiscalEmLoteSolicitadaPayload;
  LoteFiscalProcessado: LoteFiscalProcessadoPayload;
  VagaOuDiariaPublicada: VagaOuDiariaPublicadaPayload;
  CandidaturaTrabalhadorEnviada: CandidaturaTrabalhadorEnviadaPayload;
  VinculoTrabalhadorAprovado: VinculoTrabalhadorAprovadoPayload;
  DocumentoReivindicadoNaRede: DocumentoReivindicadoNaRedePayload;
  HistoricoRetroativoSincronizado: HistoricoRetroativoSincronizadoPayload;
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
