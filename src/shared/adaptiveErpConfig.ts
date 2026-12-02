import type {
  AdaptiveModuleId,
  AdaptiveModulesMap,
  BusinessSegment,
  FiscalDocumentKind,
  FiscalEnvironment,
  FiscalProviderType,
  WorkerContractType
} from '../../packages/shared-events/src/index';

export type {
  AdaptiveModuleId,
  AdaptiveModulesMap,
  BusinessSegment,
  FiscalDocumentKind,
  FiscalEnvironment,
  FiscalProviderType,
  WorkerContractType
};

export interface AdaptiveSegmentMeta {
  id: BusinessSegment;
  label: string;
  resumo: string;
  documentoFiscalRecomendado: FiscalDocumentKind;
  documentoFiscalLabel: string;
  provedoresRecomendados: FiscalProviderType[];
  defaultModules: AdaptiveModulesMap;
}

export const DEFAULT_MODULES_BY_SEGMENT: Record<BusinessSegment, AdaptiveModulesMap> = {
  restaurante: {
    pdv: true,
    mesas: true,
    reservas: true,
    agendamento: false,
    caixa: true,
    estoque: true,
    escala: true,
    rh: true,
    fiscal: true,
    parceiros: true
  },
  mercado: {
    pdv: true,
    mesas: false,
    reservas: false,
    agendamento: false,
    caixa: true,
    estoque: true,
    escala: true,
    rh: true,
    fiscal: true,
    parceiros: true
  },
  clinica: {
    pdv: false,
    mesas: false,
    reservas: false,
    agendamento: true,
    caixa: true,
    estoque: false,
    escala: true,
    rh: true,
    fiscal: true,
    parceiros: true
  },
  autonomo: {
    pdv: false,
    mesas: false,
    reservas: false,
    agendamento: true,
    caixa: true,
    estoque: false,
    escala: false,
    rh: false,
    fiscal: true,
    parceiros: false
  }
};

export const BUSINESS_SEGMENT_CATALOG: AdaptiveSegmentMeta[] = [
  {
    id: 'restaurante',
    label: 'Restaurante / Pizzaria',
    resumo: 'Salão completo com PDV, mapa de mesas, reservas, caixa, estoque, escala, RH, fiscal e rede de parceiros.',
    documentoFiscalRecomendado: 'NFCE',
    documentoFiscalLabel: 'NFC-e (Modelo 65 — Consumidor)',
    provedoresRecomendados: ['focus', 'plugnotas'],
    defaultModules: DEFAULT_MODULES_BY_SEGMENT.restaurante
  },
  {
    id: 'mercado',
    label: 'Mercado / Varejo',
    resumo: 'PDV em modo balcão/caixa rápido sem mapa de mesas, foco em giro de estoque, caixa, escala, RH e NFC-e.',
    documentoFiscalRecomendado: 'NFCE',
    documentoFiscalLabel: 'NFC-e (Modelo 65 — Varejo)',
    provedoresRecomendados: ['focus', 'plugnotas'],
    defaultModules: DEFAULT_MODULES_BY_SEGMENT.mercado
  },
  {
    id: 'clinica',
    label: 'Clínica / Consultório',
    resumo: 'Agenda de consultas e pacientes (sem PDV/mesas por padrão), caixa, escala clínica, RH, NFS-e e fornecedores.',
    documentoFiscalRecomendado: 'NFSE',
    documentoFiscalLabel: 'NFS-e (Nota Fiscal de Serviços)',
    provedoresRecomendados: ['enotas', 'plugnotas'],
    defaultModules: DEFAULT_MODULES_BY_SEGMENT.clinica
  },
  {
    id: 'autonomo',
    label: 'Trabalhador Autônomo',
    resumo: 'Operação enxuta com agendamento de clientes, caixa simplificado e emissão de NFS-e sob demanda.',
    documentoFiscalRecomendado: 'NFSE',
    documentoFiscalLabel: 'NFS-e (Prestação de Serviços)',
    provedoresRecomendados: ['enotas', 'plugnotas'],
    defaultModules: DEFAULT_MODULES_BY_SEGMENT.autonomo
  }
];

export const ADAPTIVE_MODULE_METADATA: Array<{
  id: AdaptiveModuleId;
  label: string;
  descricao: string;
}> = [
  { id: 'pdv', label: 'PDV / Vendas', descricao: 'Lançamento de vendas, balcão ou comandas' },
  { id: 'mesas', label: 'Mapa de Mesas', descricao: 'Controle visual de mesas e salão no PDV' },
  { id: 'reservas', label: 'Reservas de Salão', descricao: 'Fila de espera e reserva de mesas' },
  { id: 'agendamento', label: 'Agendamento', descricao: 'Consultas, pacientes e atendimentos agendados' },
  { id: 'caixa', label: 'Caixa', descricao: 'Fluxo financeiro, recebimentos e fechamento' },
  { id: 'estoque', label: 'Estoque & CMV', descricao: 'Insumos, lotes, validade e compras' },
  { id: 'escala', label: 'Escala de Turnos', descricao: 'Jornadas, reforços e cobertura operacional' },
  { id: 'rh', label: 'RH & Vagas', descricao: 'Colaboradores, cargos, freelancers e vagas' },
  { id: 'fiscal', label: 'Motor Fiscal', descricao: 'Emissão sob demanda de NFC-e, NF-e e NFS-e' },
  { id: 'parceiros', label: 'Parceiros B2B', descricao: 'Rede de fornecedores e parceiros operacionais' }
];

export interface FiscalProviderTutorial {
  provider: FiscalProviderType;
  nome: string;
  subtitulo: string;
  tiposSuportados: FiscalDocumentKind[];
  signupUrl: string;
  menuPathToken: string;
  checklist: string[];
  passos: string[];
}

export const FISCAL_PROVIDER_TUTORIALS: Record<FiscalProviderType, FiscalProviderTutorial> = {
  focus: {
    provider: 'focus',
    nome: 'Focus NFe',
    subtitulo: 'Especialista em NFC-e (Modelo 65) e NF-e para restaurantes e varejo',
    tiposSuportados: ['NFCE', 'NFE', 'NFSE'],
    signupUrl: 'https://focusnfe.com.br/',
    menuPathToken: 'Painel Focus NFe → Minha Empresa → Tokens de Acesso → Token de Produção / Homologação',
    checklist: [
      'CNPJ ativo com Inscrição Estadual habilitada para emissão de NFC-e',
      'Certificado Digital A1 (arquivo .pfx e senha) válido',
      'Código CSC (Código de Segurança do Contribuinte) e ID do Token da SEFAZ'
    ],
    passos: [
      'Crie sua conta na Focus NFe usando o link oficial e cadastre o CNPJ da empresa.',
      'No menu Certificados da Focus NFe, envie seu arquivo Certificado Digital A1 (.pfx).',
      'Cadastre o CSC da SEFAZ nas configurações de NFC-e da sua empresa.',
      'Acesse Minha Empresa → Tokens de Acesso, copie o Token de Homologação (testes) ou Produção e cole no Passo 3.'
    ]
  },
  plugnotas: {
    provider: 'plugnotas',
    nome: 'PlugNotas (TecnoSpeed)',
    subtitulo: 'API unificada para NFC-e, NF-e e NFS-e em mais de 1.800 prefeituras',
    tiposSuportados: ['NFCE', 'NFE', 'NFSE'],
    signupUrl: 'https://plugnotas.com.br/',
    menuPathToken: 'Painel PlugNotas → Configurações → Integração API → Chave X-API-KEY',
    checklist: [
      'CNPJ e Inscrição Municipal (para NFS-e) ou Estadual (para NFC-e)',
      'Certificado Digital A1 (.pfx) enviado na área da empresa no PlugNotas',
      'Dados de regime tributário (Simples Nacional, Lucro Presumido ou MEI)'
    ],
    passos: [
      'Acesse o painel do PlugNotas e conclua o cadastro da empresa com CNPJ.',
      'Faça upload do Certificado Digital A1 (.pfx) na aba Certificados.',
      'Ative o módulo desejado (NFC-e ou NFS-e) e informe o código da prefeitura ou CSC.',
      'Abra Configurações → Integração API, copie a chave X-API-KEY e cole no Passo 3.'
    ]
  },
  enotas: {
    provider: 'enotas',
    nome: 'eNotas',
    subtitulo: 'Ideal para clínicas, consultórios e prestadores autônomos (NFS-e)',
    tiposSuportados: ['NFSE'],
    signupUrl: 'https://enotas.com.br/',
    menuPathToken: 'Painel eNotas → Configurações → API / Integrações → Chave de API (API Key)',
    checklist: [
      'CNPJ (MEI, ME ou LTDA) com Inscrição Municipal ativa na prefeitura',
      'Certificado Digital A1 (.pfx) ou login/senha da prefeitura conforme exigência local',
      'Código CNAE e código de serviço municipal (LC 116) configurados'
    ],
    passos: [
      'Crie sua conta no eNotas e cadastre a empresa prestadora de serviços.',
      'Conecte sua prefeitura enviando o Certificado Digital A1 (.pfx) ou credenciais municipais.',
      'Valide a alíquota de ISS e o código de serviço padrão no painel do eNotas.',
      'Vá em Configurações → API / Integrações, copie sua API Key e cole no Passo 3.'
    ]
  },
  none: {
    provider: 'none',
    nome: 'Não emitir notas agora',
    subtitulo: 'Mantém o sistema operacional sem disparos fiscais externos até você ativar',
    tiposSuportados: ['NFCE', 'NFSE', 'NFE'],
    signupUrl: '',
    menuPathToken: 'Nenhuma credencial necessária no momento',
    checklist: [
      'Você poderá configurar Focus NFe, PlugNotas ou eNotas a qualquer momento em Governança → Assistente Fiscal.'
    ],
    passos: [
      'Salve a preferência como "Não emitir notas agora".',
      'Seu caixa, PDV e agendamentos continuarão operando normalmente sem cobranças de terceiros.'
    ]
  }
};

export interface CompanyFiscalByokConfig {
  provider: FiscalProviderType;
  environment: FiscalEnvironment;
  tipoNota: FiscalDocumentKind;
  apiKeyMasked: string;
  hasApiKey: boolean;
  testedAt?: string;
}

export interface AdaptiveTenantProfileState {
  companyId: number;
  businessSegment: BusinessSegment;
  enabledModules: AdaptiveModulesMap;
  fiscalConfig: CompanyFiscalByokConfig;
  updatedAt: string;
}

export interface WorkerCompanyMembershipView {
  vinculoId: string;
  companyId: number;
  companyName: string;
  contractType: WorkerContractType;
  cargo: string;
  allowedModules: AdaptiveModuleId[];
  ativo: boolean;
}

export type WorkspacePortalContext = 'personal' | 'company';

const STORAGE_KEY_PROFILES = 'urutau_adaptive_profiles_v1';
const STORAGE_KEY_CONTEXT = 'urutau_portal_context_v1';

export function loadAdaptiveProfileForCompany(
  companyId: number,
  fallbackSegment: BusinessSegment = 'restaurante'
): AdaptiveTenantProfileState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PROFILES);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, AdaptiveTenantProfileState>;
      const found = parsed[String(companyId)];
      if (found && found.enabledModules) {
        return {
          ...found,
          enabledModules: {
            ...DEFAULT_MODULES_BY_SEGMENT[found.businessSegment || fallbackSegment],
            ...found.enabledModules
          }
        };
      }
    }
  } catch {}

  const segMeta =
    BUSINESS_SEGMENT_CATALOG.find((s) => s.id === fallbackSegment) || BUSINESS_SEGMENT_CATALOG[0];
  return {
    companyId,
    businessSegment: fallbackSegment,
    enabledModules: { ...DEFAULT_MODULES_BY_SEGMENT[fallbackSegment] },
    fiscalConfig: {
      provider: 'none',
      environment: 'homologacao',
      tipoNota: segMeta.documentoFiscalRecomendado,
      apiKeyMasked: '',
      hasApiKey: false
    },
    updatedAt: new Date().toISOString()
  };
}

export function saveAdaptiveProfileForCompany(profile: AdaptiveTenantProfileState): void {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PROFILES);
    const parsed = raw ? (JSON.parse(raw) as Record<string, AdaptiveTenantProfileState>) : {};
    parsed[String(profile.companyId)] = {
      ...profile,
      updatedAt: new Date().toISOString()
    };
    localStorage.setItem(STORAGE_KEY_PROFILES, JSON.stringify(parsed));
  } catch {}
}

export function loadSavedPortalContext(): WorkspacePortalContext | null {
  try {
    const val = localStorage.getItem(STORAGE_KEY_CONTEXT);
    if (val === 'personal' || val === 'company') return val;
  } catch {}
  return null;
}

export function savePortalContext(ctx: WorkspacePortalContext): void {
  try {
    localStorage.setItem(STORAGE_KEY_CONTEXT, ctx);
  } catch {}
}

export function isTabAllowedByAdaptiveModules(
  tabId: string,
  enabledModules: AdaptiveModulesMap
): boolean {
  switch (tabId) {
    case 'pdv':
      return enabledModules.pdv;
    case 'reservas':
      return enabledModules.reservas;
    case 'agendamento':
      return enabledModules.agendamento;
    case 'caixa':
    case 'rateio':
      return enabledModules.caixa;
    case 'estoque':
    case 'compras':
    case 'cmv':
      return enabledModules.estoque;
    case 'escalas':
    case 'agenda':
      return enabledModules.escala;
    case 'rh':
    case 'cargos':
    case 'equipe':
    case 'selecao':
    case 'freelancers':
      return enabledModules.rh;
    case 'fiscal':
      return enabledModules.fiscal;
    case 'parceiros':
      return enabledModules.parceiros;
    default:
      return true;
  }
}
