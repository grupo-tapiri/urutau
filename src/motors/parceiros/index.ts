import { safeMotorCallSync } from '../../shared/motorRuntime';

export interface B2BPartnerInteractionView {
  id: string;
  tipo: 'fornecimento' | 'entrega' | 'avaliacao' | 'observacao';
  descricao: string;
  valorCentavos?: number;
  notaAvaliacao?: number;
  dataReferencia: string;
}

export interface B2BPartnerRelationshipView {
  id: string;
  parceiroCnpj: string;
  parceiroNomeFantasia: string;
  tipoRelacionamento: 'FORNECEDOR' | 'PARCEIRO_OPERACIONAL';
  categoriaServico: string;
  status: 'AGUARDANDO_CADASTRO' | 'VINCULO_ATIVO' | 'PAUSADO' | 'ENCERRADO';
  reivindicadoRetroativamente: boolean;
  direcao: 'contratante' | 'parceiro_mutuo';
  historico: B2BPartnerInteractionView[];
}

export function selectIsolatedParceirosData(rawErpData: any): {
  parceiros: B2BPartnerRelationshipView[];
} {
  return safeMotorCallSync(
    'parceiros',
    () => ({
      parceiros: Array.isArray(rawErpData?.parceirosB2B) ? rawErpData.parceirosB2B : []
    }),
    { parceiros: [] }
  ).data;
}

export { ParceirosMotorView } from './ParceirosMotorView';
