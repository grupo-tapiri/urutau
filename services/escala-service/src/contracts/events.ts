/**
 * Contratos locais e autocontidos de eventos do escala-service.
 *
 * Desacoplado de `packages/shared-events` para permitir build e deploy Docker
 * 100% independentes a partir da diretoria `services/escala-service/`.
 * Mantem compatibilidade estrutural integral com o protocolo do Message Broker.
 */

export type ServiceName =
  | 'identity-access-service'
  | 'organization-service'
  | 'pdv-service'
  | 'estoque-service'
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

export type EscalaMovementType =
  | 'reforco'
  | 'excecao'
  | 'folga'
  | 'transferencia_temporaria'
  | 'troca_turno';

export type ShadowAccountStatus = 'SHADOW_NAO_REGISTRADO' | 'VINCULO_ATIVO';

export interface IdentityUserProvisionedPayload {
  userId: number;
  nome: string;
  cargo: string;
  empresasIds: number[];
}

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

export interface DocumentoReivindicadoNaRedePayload {
  tipo: 'CPF' | 'CNPJ';
  documento: string;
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

export interface DomainEventMap {
  'identity.user.provisioned': IdentityUserProvisionedPayload;
  'workforce.schedule.updated': WorkforceScheduleUpdatedPayload;
  'workforce.freelancer.hired': WorkforceFreelancerHiredPayload;
  'escala.movimento.registrado': EscalaMovementRecordedPayload;
  'escala.movimento.arquivado': EscalaMovementArchivedPayload;
  'escala.fixa.atualizada': EscalaFixedScheduleUpdatedPayload;
  'escala.turno.alerta_cobertura': EscalaShiftCoverageAlertPayload;
  'reservations.booking.confirmed': ReservationsBookingConfirmedPayload;
  DocumentoReivindicadoNaRede: DocumentoReivindicadoNaRedePayload;
  HistoricoRetroativoSincronizado: HistoricoRetroativoSincronizadoPayload;
}

export type DomainEventName = keyof DomainEventMap;

export interface EventEnvelope<
  TType extends DomainEventName = DomainEventName,
  TPayload = unknown
> {
  eventId: string;
  eventType: TType;
  schemaVersion: 1;
  occurredAt: string;
  tenantId: number;
  correlationId: string;
  producer: ServiceName;
  payload: TPayload;
}

export type DomainEvent<K extends DomainEventName = DomainEventName> = EventEnvelope<
  K,
  DomainEventMap[K]
>;

export interface DurableBrokerPort {
  publish<K extends DomainEventName>(event: DomainEvent<K>): Promise<void>;
  subscribe<K extends DomainEventName>(
    eventType: K,
    consumerQueueName: string,
    handler: (event: DomainEvent<K>) => Promise<void>
  ): Promise<() => Promise<void>>;
  close(): Promise<void>;
}
