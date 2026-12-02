import { safeMotorCallSync } from '../../shared/motorRuntime';

export interface IsolatedAgendamentoItem {
  id: string;
  clienteNome: string;
  clienteTelefone?: string;
  documentoCliente?: string;
  profissionalNome: string;
  procedimento: string;
  dataHoraInicio: string;
  duracaoMinutos: number;
  valorCentavos: number;
  status: 'agendado' | 'confirmado' | 'em_atendimento' | 'concluido' | 'cancelado';
  observacoes?: string;
}

export interface IsolatedAgendamentoSnapshot {
  agendamentos: IsolatedAgendamentoItem[];
}

export function selectIsolatedAgendamentoData(rawErpData: any): IsolatedAgendamentoSnapshot {
  return safeMotorCallSync(
    'agendamento',
    () => ({
      agendamentos: Array.isArray(rawErpData?.agendamentos) ? rawErpData.agendamentos : []
    }),
    { agendamentos: [] }
  ).data;
}

export { AgendamentoMotorView } from './AgendamentoMotorView';
