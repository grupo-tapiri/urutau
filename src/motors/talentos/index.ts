import { safeMotorCallSync } from '../../shared/motorRuntime';

export interface TalentosVerifiedTimelineItem {
  id: string;
  titulo: string;
  subtitulo: string;
  categoria: 'vinculo' | 'turno_retroativo' | 'certificado' | 'avaliacao';
  companyName?: string;
  retroativo: boolean;
  origemServico: string;
  ocorridoEm: string;
}

export interface TalentosPortalSnapshot {
  vagas: any[];
  cursos: any[];
  orientacoes: any[];
  linhaDoTempo: TalentosVerifiedTimelineItem[];
}

export function selectIsolatedTalentosData(rawErpData: any): TalentosPortalSnapshot {
  return safeMotorCallSync(
    'talentos',
    () => ({
      vagas: Array.isArray(rawErpData?.vagasRH) ? rawErpData.vagasRH : [],
      cursos: Array.isArray(rawErpData?.talentosCursos) ? rawErpData.talentosCursos : [],
      orientacoes: Array.isArray(rawErpData?.talentosOrientacoes)
        ? rawErpData.talentosOrientacoes
        : [],
      linhaDoTempo: Array.isArray(rawErpData?.talentosLinhaDoTempo)
        ? rawErpData.talentosLinhaDoTempo
        : []
    }),
    { vagas: [], cursos: [], orientacoes: [], linhaDoTempo: [] }
  ).data;
}

export { TalentosMotorView } from './TalentosMotorView';
