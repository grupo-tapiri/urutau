import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import { createPortal } from 'react-dom';
import {
  Percent,
  Calendar,
  CheckSquare,
  Utensils,
  Globe,
  MessageSquare,
  Wallet,
  Package,
  ShoppingCart,
  PieChart,
  Users,
  UserPlus,
  ShieldCheck,
  Building2,
  Layers,
  ClipboardCheck,
  Bell,
  Settings,
  AlertTriangle,
  Copy,
  Check,
  X,
  Save,
  Archive,
  Network,
  Sparkles,
  FileSearch,
  Briefcase,
  Truck,
  CreditCard,
  BarChart3,
  Award,
  Clock,
  Store,
  Receipt,
  Landmark,
  Headphones,
  Wrench,
  FolderKanban,
  Boxes,
  Coins,
  BadgeCheck,
  TrendingUp,
  MapPin,
  FileText,
  KeyRound,
  Server,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  List as ListIcon,
  Columns,
  Plus,
  Filter,
  Search,
  Volume2,
  VolumeX,
  Play,
  Upload,
  Mic,
  Square,
  RotateCcw,
  Trash2,
  Sun,
  Moon
} from 'lucide-react';
import {
  BrandIdentityConfig,
  CustomSoundItem,
  SoundSystemConfig,
  SystemSoundSlotId,
  SystemSoundSourceId,
  TabId
} from '../types/erp';

export type UrutauPosturaState =
  | 'vazado'
  | 'camuflagem'
  | 'olhos_fechados'
  | 'sentinela'
  | 'canto'
  | 'canto_suave'
  | 'canto_intenso'
  | 'comunicacao'
  | 'totem'
  | 'octogono'
  | 'favicon'
  | 'voando';

export type UrutauPose =
  | 'camouflage'
  | 'sentinel'
  | 'blinking'
  | 'singing'
  | 'flying'
  | 'outline';

export const URUTAU_DAY_BROWN_HEX = '#F59E0B';
export const URUTAU_NIGHT_GREEN_HEX = '#10B981';

let manualNightFactorOverride: number | null = null;

export function hslToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(100, s)) / 100;
  const light = Math.max(0, Math.min(100, l)) / 100;

  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - c / 2;

  let rPrime = 0;
  let gPrime = 0;
  let bPrime = 0;

  if (hue < 60) {
    rPrime = c;
    gPrime = x;
  } else if (hue < 120) {
    rPrime = x;
    gPrime = c;
  } else if (hue < 180) {
    gPrime = c;
    bPrime = x;
  } else if (hue < 240) {
    gPrime = x;
    bPrime = c;
  } else if (hue < 300) {
    rPrime = x;
    bPrime = c;
  } else {
    rPrime = c;
    bPrime = x;
  }

  return {
    r: Math.round((rPrime + m) * 255),
    g: Math.round((gPrime + m) * 255),
    b: Math.round((bPrime + m) * 255)
  };
}

export function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rNorm = r / 255;
  const gNorm = g / 255;
  const bNorm = b / 255;

  const max = Math.max(rNorm, gNorm, bNorm);
  const min = Math.min(rNorm, gNorm, bNorm);
  const delta = max - min;

  let h = 0;
  if (delta !== 0) {
    if (max === rNorm) {
      h = 60 * (((gNorm - bNorm) / delta) % 6);
    } else if (max === gNorm) {
      h = 60 * ((bNorm - rNorm) / delta + 2);
    } else {
      h = 60 * ((rNorm - gNorm) / delta + 4);
    }
  }
  if (h < 0) h += 360;

  const l = (max + min) / 2;
  const s = delta === 0 ? 0 : delta / (1 - Math.abs(2 * l - 1));

  return {
    h,
    s: s * 100,
    l: l * 100
  };
}

export function computeNaturalNightFactor(date: Date = new Date()): number {
  const hours = date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
  if (hours >= 7 && hours < 16) {
    return 0;
  }
  if (hours >= 16 && hours < 19.5) {
    const t = (hours - 16) / 3.5;
    return Number((t * t * (3 - 2 * t)).toFixed(3));
  }
  if (hours >= 19.5 || hours < 5) {
    return 1;
  }
  const t = 1 - (hours - 5) / 2;
  return Number((t * t * (3 - 2 * t)).toFixed(3));
}

export function getUrutauNightFactor(): number {
  if (manualNightFactorOverride !== null) {
    return manualNightFactorOverride;
  }
  return computeNaturalNightFactor();
}

export function getUrutauManualNightFactor(): number | null {
  return manualNightFactorOverride;
}

export function setUrutauManualNightFactor(factor: number | null): void {
  manualNightFactorOverride =
    factor === null ? null : Math.max(0, Math.min(1, Number(factor.toFixed(3))));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('urutau-circadian-change', {
        detail: {
          nightFactor: getUrutauNightFactor(),
          isManual: manualNightFactorOverride !== null
        }
      })
    );
  }
}

export function getCircadianUrutauRgb(nightFactor: number = getUrutauNightFactor()): {
  r: number;
  g: number;
  b: number;
} {
  const t = Math.max(0, Math.min(1, nightFactor));
  const stops = [
    { pos: 0.0, h: 38, s: 94, l: 52 },
    { pos: 0.3, h: 52, s: 95, l: 49 },
    { pos: 0.65, h: 138, s: 86, l: 46 },
    { pos: 1.0, h: 160, s: 86, l: 41 }
  ];

  let lower = stops[0];
  let upper = stops[stops.length - 1];
  for (let i = 0; i < stops.length - 1; i++) {
    if (t >= stops[i].pos && t <= stops[i + 1].pos) {
      lower = stops[i];
      upper = stops[i + 1];
      break;
    }
  }

  const span = Math.max(0.0001, upper.pos - lower.pos);
  const localT = (t - lower.pos) / span;
  const h = lower.h + (upper.h - lower.h) * localT;
  const s = lower.s + (upper.s - lower.s) * localT;
  const l = lower.l + (upper.l - lower.l) * localT;

  return hslToRgb(h, s, l);
}

export function getCircadianUrutauHex(nightFactor: number = getUrutauNightFactor()): string {
  const { r, g, b } = getCircadianUrutauRgb(nightFactor);
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${[clamp(r), clamp(g), clamp(b)]
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`;
}

export function useUrutauNightFactor(): {
  nightFactor: number;
  isManual: boolean;
  circadianHex: string;
  setManualFactor: (val: number | null) => void;
} {
  const [nightFactor, setNightFactor] = useState<number>(() => getUrutauNightFactor());
  const [isManual, setIsManual] = useState<boolean>(() => manualNightFactorOverride !== null);

  useEffect(() => {
    const handleCustom = () => {
      setNightFactor(getUrutauNightFactor());
      setIsManual(manualNightFactorOverride !== null);
    };
    window.addEventListener('urutau-circadian-change', handleCustom);
    const interval = window.setInterval(() => {
      if (manualNightFactorOverride === null) {
        setNightFactor(computeNaturalNightFactor());
      }
    }, 30000);
    return () => {
      window.removeEventListener('urutau-circadian-change', handleCustom);
      window.clearInterval(interval);
    };
  }, []);

  return {
    nightFactor,
    isManual,
    circadianHex: getCircadianUrutauHex(nightFactor),
    setManualFactor: setUrutauManualNightFactor
  };
}


let globalNetworkInFlight = 0;
let globalBusyUntilTs = 0;
let globalFetchIntercepted = false;
const globalBusySubscribers = new Set<() => void>();

function notifyGlobalBusySubscribers() {
  globalBusySubscribers.forEach((cb) => cb());
}

function pulseGlobalBusyActivity(durationMs = 750) {
  const nextUntil = Date.now() + durationMs;
  if (nextUntil > globalBusyUntilTs) {
    globalBusyUntilTs = nextUntil;
  }
  notifyGlobalBusySubscribers();
}

function ensureGlobalFetchInterceptor() {
  if (globalFetchIntercepted || typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }
  globalFetchIntercepted = true;
  const origFetch = window.fetch.bind(window);
  window.fetch = async (...args: Parameters<typeof fetch>) => {
    globalNetworkInFlight += 1;
    pulseGlobalBusyActivity(650);
    try {
      const response = await origFetch(...args);
      pulseGlobalBusyActivity(520);
      return response;
    } finally {
      globalNetworkInFlight = Math.max(0, globalNetworkInFlight - 1);
      notifyGlobalBusySubscribers();
    }
  };
  window.addEventListener('urutau:data-refresh', () => pulseGlobalBusyActivity(780));
  window.addEventListener('urutau:offline-sync', () => pulseGlobalBusyActivity(780));
  window.addEventListener('urutau:recalculating', () => pulseGlobalBusyActivity(780));
}

export function useUrutauBusyBlink(externalBusy = false): {
  isBusy: boolean;
  isBlinkClosed: boolean;
} {
  const [isBusy, setIsBusy] = useState<boolean>(externalBusy);
  const [isBlinkClosed, setIsBlinkClosed] = useState<boolean>(false);

  useEffect(() => {
    ensureGlobalFetchInterceptor();
    const checkBusy = () => {
      const active = externalBusy || globalNetworkInFlight > 0 || Date.now() < globalBusyUntilTs;
      setIsBusy(active);
    };
    checkBusy();
    globalBusySubscribers.add(checkBusy);
    const poll = window.setInterval(checkBusy, 160);
    return () => {
      globalBusySubscribers.delete(checkBusy);
      window.clearInterval(poll);
    };
  }, [externalBusy]);

  useEffect(() => {
    if (!isBusy) {
      setIsBlinkClosed(false);
      return;
    }
    setIsBlinkClosed(true);
    const interval = window.setInterval(() => {
      setIsBlinkClosed((prev) => !prev);
    }, 220);
    return () => {
      window.clearInterval(interval);
      setIsBlinkClosed(false);
    };
  }, [isBusy]);

  return { isBusy, isBlinkClosed };
}

export type UrutauSingingStage = 'comunicacao' | 'canto_suave' | 'canto_intenso';

const URUTAU_SONG_SEQUENCE: UrutauSingingStage[] = [
  'comunicacao',
  'canto_suave',
  'canto_intenso',
  'canto_suave'
];

export function useUrutauAlertSongStage(active: boolean): UrutauSingingStage {
  const [stepIndex, setStepIndex] = useState<number>(0);

  useEffect(() => {
    if (!active) {
      setStepIndex(0);
      return;
    }
    const interval = window.setInterval(() => {
      setStepIndex((prev) => (prev + 1) % URUTAU_SONG_SEQUENCE.length);
    }, 260);
    return () => {
      window.clearInterval(interval);
      setStepIndex(0);
    };
  }, [active]);

  return URUTAU_SONG_SEQUENCE[stepIndex] || 'comunicacao';
}

export function useUrutauAlertSongAlternation(active: boolean): boolean {
  const stage = useUrutauAlertSongStage(active);
  return stage !== 'comunicacao';
}

export function MarajoaraDividerSVG({ className = 'w-full h-3' }: { className?: string }) {
  return (
    <div className={`w-full overflow-hidden flex items-center select-none ${className}`} aria-hidden="true">
      <svg
        viewBox="0 0 400 12"
        preserveAspectRatio="none"
        className="w-full h-full opacity-75"
        xmlns="http://www.w3.org/2000/svg"
      >
        <line x1="0" y1="2" x2="400" y2="2" stroke="#556333" strokeWidth="1" strokeOpacity="0.6" />
        <line x1="0" y1="10" x2="400" y2="10" stroke="#556333" strokeWidth="1" strokeOpacity="0.6" />
        <path
          d="M0,6 L10,2 L20,10 L30,2 L40,10 L50,2 L60,10 L70,2 L80,10 L90,2 L100,10 L110,2 L120,10 L130,2 L140,10 L150,2 L160,10 L170,2 L180,10 L190,2 L200,6 L210,2 L220,10 L230,2 L240,10 L250,2 L260,10 L270,2 L280,10 L290,2 L300,10 L310,2 L320,10 L330,2 L340,10 L350,2 L360,10 L370,2 L380,10 L390,2 L400,6"
          fill="none"
          stroke="#10B981"
          strokeWidth="1.2"
          strokeOpacity="0.45"
        />
        <polygon points="196,6 200,2 204,6 200,10" fill="#D9381E" fillOpacity="0.85" />
        <polygon points="186,6 190,3 194,6 190,9" fill="#F5B041" fillOpacity="0.85" />
        <polygon points="206,6 210,3 214,6 210,9" fill="#F5B041" fillOpacity="0.85" />
      </svg>
    </div>
  );
}

export function CestariaGrafismoSVG({
  expanded = false,
  className = 'w-3.5 h-3.5'
}: {
  expanded?: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`${className} cestaria-grafismo ${
        expanded ? 'cestaria-grafismo-open text-[#10B981]' : 'text-[#94A3B8]'
      }`}
      aria-hidden="true"
    >
      <path
        d="M9 6L15 12L9 18"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export const AVAILABLE_MENU_ICONS: { name: string; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { name: 'LayoutGrid', label: 'Início / Painel Geral', Icon: LayoutGrid },
  { name: 'Utensils', label: 'Restaurante / PDV & Salão', Icon: Utensils },
  { name: 'ClipboardCheck', label: 'Checklist / Rotinas', Icon: ClipboardCheck },
  { name: 'MessageSquare', label: 'Chat / WhatsApp', Icon: MessageSquare },
  { name: 'Clock', label: 'Relógio / Escalas e Turnos', Icon: Clock },
  { name: 'Calendar', label: 'Calendário / Agenda', Icon: Calendar },
  { name: 'Store', label: 'Salão / Reservas & Mesas', Icon: Store },
  { name: 'Globe', label: 'Portais / Web', Icon: Globe },
  { name: 'Wallet', label: 'Carteira / Caixa', Icon: Wallet },
  { name: 'Boxes', label: 'Estoque / Almoxarifado', Icon: Boxes },
  { name: 'PieChart', label: 'Gráfico / CMV', Icon: PieChart },
  { name: 'Briefcase', label: 'Maleta / RH & Vagas', Icon: Briefcase },
  { name: 'UserPlus', label: 'Cadastros / Pessoas', Icon: UserPlus },
  { name: 'KeyRound', label: 'Chave / Acessos', Icon: KeyRound },
  { name: 'Users', label: 'Equipe / Colaboradores', Icon: Users },
  { name: 'Building2', label: 'Prédio / Unidades', Icon: Building2 },
  { name: 'Layers', label: 'Camadas / Setores', Icon: Layers },
  { name: 'BadgeCheck', label: 'Selo / Cargos & Funções', Icon: BadgeCheck },
  { name: 'Settings', label: 'Engrenagem / Ajustes', Icon: Settings },
  { name: 'Percent', label: 'Porcentagem / Rateio', Icon: Percent },
  { name: 'CheckSquare', label: 'Tarefas / Concluído', Icon: CheckSquare },
  { name: 'Package', label: 'Pacote / Insumos', Icon: Package },
  { name: 'ShoppingCart', label: 'Carrinho / Compras', Icon: ShoppingCart },
  { name: 'ShieldCheck', label: 'Escudo / Governança', Icon: ShieldCheck },
  { name: 'Bell', label: 'Sino / Alertas', Icon: Bell },
  { name: 'FileSearch', label: 'Busca / Logs', Icon: FileSearch },
  { name: 'Network', label: 'Rede / Multi-Empresa', Icon: Network },
  { name: 'Sparkles', label: 'Estrelas / Talentos', Icon: Sparkles },
  { name: 'Truck', label: 'Caminhão / Entregas', Icon: Truck },
  { name: 'CreditCard', label: 'Cartão / Pagamentos', Icon: CreditCard },
  { name: 'BarChart3', label: 'Indicadores / Metas', Icon: BarChart3 },
  { name: 'Award', label: 'Premiação / Qualidade', Icon: Award },
  { name: 'Receipt', label: 'Cupom / Fiscal', Icon: Receipt },
  { name: 'Landmark', label: 'Banco / Tesouraria', Icon: Landmark },
  { name: 'Headphones', label: 'Atendimento / Suporte', Icon: Headphones },
  { name: 'Wrench', label: 'Manutenção / Ajustes', Icon: Wrench },
  { name: 'FolderKanban', label: 'Projetos / Quadro', Icon: FolderKanban },
  { name: 'Coins', label: 'Moedas / Comissões', Icon: Coins },
  { name: 'TrendingUp', label: 'Crescimento / Vendas', Icon: TrendingUp },
  { name: 'MapPin', label: 'Localização / Região', Icon: MapPin },
  { name: 'FileText', label: 'Documentos / Contratos', Icon: FileText },
  { name: 'Server', label: 'Servidor / VPS', Icon: Server }
];

export function TabIconSVG({
  tab,
  iconName,
  iconColor,
  className = 'w-4 h-4'
}: {
  tab: TabId;
  iconName?: string;
  iconColor?: string;
  className?: string;
}) {
  const colorStyle = iconColor ? { color: iconColor } : undefined;

  if (iconName) {
    const found = AVAILABLE_MENU_ICONS.find((i) => i.name === iconName);
    if (found) {
      const CustomIcon = found.Icon;
      return (
        <span style={colorStyle} className="inline-flex items-center justify-center shrink-0">
          <CustomIcon className={className} />
        </span>
      );
    }
  }

  const renderBaseIcon = () => {
    switch (tab) {
      case 'home':
        return <LayoutGrid className={className} />;
      case 'aprovacoes':
        return <ShieldCheck className={className} />;
      case 'empresas':
        return <Network className={className} />;
      case 'freelancers':
        return <Sparkles className={className} />;
      case 'rateio':
        return <Percent className={className} />;
      case 'escalas':
        return <Clock className={className} />;
      case 'agenda':
        return <Calendar className={className} />;
      case 'pdv':
        return <Utensils className={className} />;
      case 'reservas':
        return <Store className={className} />;
      case 'portais':
        return <Globe className={className} />;
      case 'chat':
        return <MessageSquare className={className} />;
      case 'caixa':
        return <Wallet className={className} />;
      case 'estoque':
        return <Boxes className={className} />;
      case 'compras':
        return <ShoppingCart className={className} />;
      case 'cmv':
        return <PieChart className={className} />;
      case 'cadastros':
        return <UserPlus className={className} />;
      case 'cargos':
        return <BadgeCheck className={className} />;
      case 'equipe':
        return <Users className={className} />;
      case 'selecao':
        return <UserPlus className={className} />;
      case 'rh':
        return <Briefcase className={className} />;
      case 'unidades':
        return <Building2 className={className} />;
      case 'setores':
        return <Layers className={className} />;
      case 'checklists':
        return <ClipboardCheck className={className} />;
      case 'modulos':
        return <Boxes className={className} />;
      case 'notificacoes':
        return <Bell className={className} />;
      case 'auditoria':
        return <FileSearch className={className} />;
      case 'permissoes':
        return <KeyRound className={className} />;
      case 'servidor_ia':
        return <Server className={className} />;
      case 'config':
        return <Settings className={className} />;
      default:
        return <LayoutGrid className={className} />;
    }
  };

  if (colorStyle) {
    return (
      <span style={colorStyle} className="inline-flex items-center justify-center shrink-0">
        {renderBaseIcon()}
      </span>
    );
  }

  return renderBaseIcon();
}

export function CategorySymbolSVG({
  categoryId,
  colorHex,
  className = 'w-4 h-4'
}: {
  categoryId: string;
  colorHex?: string;
  className?: string;
}) {
  const stroke = colorHex || '#26A69A';
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`${className} shrink-0`}
      style={{ color: stroke }}
      aria-hidden="true"
    >
      {categoryId === 'salao_atendimento' || categoryId === 'atendimento' ? (
        <>
          <circle cx="8.5" cy="9.5" r="2.2" stroke="currentColor" strokeWidth="1.6" />
          <circle cx="15.5" cy="9.5" r="2.2" stroke="currentColor" strokeWidth="1.6" />
          <path d="M5 15.5L12 19.5L19 15.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : categoryId === 'operacao_escalas' || categoryId === 'operacao' ? (
        <>
          <polygon points="12,3 21,12 12,21 3,12" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          <polygon points="10,10 14,10 12,14.5" fill="currentColor" />
        </>
      ) : categoryId === 'financeiro_caixa' || categoryId === 'financeiro' ? (
        <>
          <polygon points="8,3 16,3 21,8 21,16 16,21 8,21 3,16 3,8" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M8 10.5L12 14L16 10.5M9.5 14.5L12 17L14.5 14.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : categoryId === 'estoque_suprimentos' ? (
        <>
          <polygon points="12,3 20,7.5 20,16.5 12,21 4,16.5 4,7.5" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M4.5 8L12 12.5L19.5 8M12 12.5V20.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : categoryId === 'pessoas_equipe' || categoryId === 'pessoas' ? (
        <>
          <circle cx="12" cy="6.5" r="2" stroke="currentColor" strokeWidth="1.6" />
          <path d="M4 13L12 17.5L20 13M6.5 17.5L12 20.5L17.5 17.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : categoryId === 'rh_selecao' ? (
        <>
          <polygon points="12,3 19,7 17,18 12,21 7,18 5,7" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          <circle cx="9.5" cy="10.5" r="1.2" fill="currentColor" />
          <circle cx="14.5" cy="10.5" r="1.2" fill="currentColor" />
          <path d="M8.5 14.5L12 17L15.5 14.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : categoryId === 'governanca_sistema' || categoryId === 'governanca' || categoryId === 'admin' ? (
        <>
          <polygon points="12,3 20,8 18,18 12,21 6,18 4,8" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M5 8.5L12 12.5L19 8.5" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
          <circle cx="12" cy="15.5" r="2" stroke="currentColor" strokeWidth="1.6" />
        </>
      ) : (
        <>
          <polygon points="12,3 21,19 3,19" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M7.5 13.5L12 16.5L16.5 13.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  );
}

export function VisualAvatar({
  name,
  role,
  size = 'md',
  highlight = false
}: {
  name: string;
  role?: string;
  size?: 'sm' | 'md' | 'lg';
  highlight?: boolean;
}) {
  const initials = String(name || 'UR')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((n) => n[0]?.toUpperCase())
    .join('');

  const rLower = String(role || '').toLowerCase();
  const isAdmin = rLower.includes('admin') || rLower.includes('diretor') || rLower.includes('gerente');
  const isChef = rLower.includes('chef') || rLower.includes('cozinha');
  const isBar = rLower.includes('bar') || rLower.includes('sommelier');

  const dims =
    size === 'sm'
      ? 'w-7 h-7 text-[10px]'
      : size === 'lg'
      ? 'w-11 h-11 text-sm'
      : 'w-9 h-9 text-xs';

  return (
    <div
      className={`relative rounded-xl flex items-center justify-center font-mono font-bold shrink-0 select-none border transition-transform ${dims} ${
        highlight || isAdmin
          ? 'bg-gradient-to-br from-[#10B981]/30 via-[#0A1F17] to-[#F59E0B]/30 border-[#F59E0B]/60 text-[#F8FAFC] shadow-sm'
          : isChef
          ? 'bg-gradient-to-br from-[#F43F5E]/25 to-[#0A1F17] border-[#F43F5E]/50 text-[#F8FAFC]'
          : isBar
          ? 'bg-gradient-to-br from-[#8B5CF6]/25 to-[#0A1F17] border-[#8B5CF6]/50 text-[#F8FAFC]'
          : 'bg-gradient-to-br from-[#10B981]/20 to-[#0A1F17] border-[#10B981]/40 text-[#F8FAFC]'
      }`}
      title={`${name}${role ? ` • ${role}` : ''}`}
    >
      <span>{initials}</span>
      <span
        className={`absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full flex items-center justify-center text-[8px] border border-[#05100C] ${
          isAdmin
            ? 'bg-[#F59E0B] text-[#05100C]'
            : isChef
            ? 'bg-[#F43F5E] text-white'
            : isBar
            ? 'bg-[#8B5CF6] text-white'
            : 'bg-[#10B981] text-[#05100C]'
        }`}
      >
        {isAdmin ? '' : isChef ? '' : isBar ? '' : '●'}
      </span>
    </div>
  );
}

export function TableVisualSVG({
  mesa,
  adultosPag = 0,
  adultosFreq = 0,
  kidsPag = 0,
  kidsFreq = 0,
  totalPax: totalPaxProp,
  status = 'Confirmada'
}: {
  mesa: string;
  adultosPag?: number;
  adultosFreq?: number;
  kidsPag?: number;
  kidsFreq?: number;
  totalPax?: number;
  status?: string;
}) {
  const totalPag = Number(adultosPag) + Number(kidsPag);
  const totalFreq = Number(adultosFreq) + Number(kidsFreq);
  const totalPax = totalPaxProp !== undefined ? Number(totalPaxProp) : totalPag + totalFreq;
  const effectivePag = totalPag > 0 ? totalPag : totalPax;
  const maxSeats = Math.max(4, Math.min(8, totalPax || 4));
  const seats = Array.from({ length: maxSeats }, (_, idx) => {
    if (idx < effectivePag) return 'pagante';
    if (idx < effectivePag + totalFreq) return 'cortesia';
    return 'vazio';
  });

  const isConfirmed = String(status).toLowerCase().includes('confirm');

  return (
    <div className="relative w-16 h-16 sm:w-20 sm:h-20 flex items-center justify-center shrink-0 select-none">
      <svg viewBox="0 0 100 100" className="w-full h-full">
        
        {seats.map((seatType, i) => {
          const angle = (i * 2 * Math.PI) / seats.length - Math.PI / 2;
          const cx = 50 + 38 * Math.cos(angle);
          const cy = 50 + 38 * Math.sin(angle);
          const fill =
            seatType === 'pagante'
              ? '#10B981'
              : seatType === 'cortesia'
              ? '#F59E0B'
              : '#113025';
          const stroke =
            seatType === 'pagante'
              ? '#34D399'
              : seatType === 'cortesia'
              ? '#FBBF24'
              : '#1E3A2F';
          return (
            <circle
              key={i}
              cx={cx}
              cy={cy}
              r="7.5"
              fill={fill}
              stroke={stroke}
              strokeWidth="1.8"
            />
          );
        })}
        
        <circle
          cx="50"
          cy="50"
          r="25"
          fill="#071712"
          stroke={isConfirmed ? '#10B981' : '#F59E0B'}
          strokeWidth="2.5"
        />
        <circle
          cx="50"
          cy="50"
          r="20"
          fill="none"
          stroke="rgba(245, 158, 11, 0.25)"
          strokeWidth="1"
          strokeDasharray="3 2"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
        <span className="font-mono text-[10px] font-black text-white leading-none">{mesa}</span>
        <span className="font-mono text-[9px] text-[#10B981] font-bold mt-0.5">{totalPax}p</span>
      </div>
    </div>
  );
}

export function ProductVisualThumbSVG({
  category = '',
  categoria = '',
  nome = '',
  critical = false
}: {
  category?: string;
  categoria?: string;
  nome?: string;
  critical?: boolean;
}) {
  const catLower = `${category} ${categoria} ${nome}`.toLowerCase();
  const isProtein = catLower.includes('prote') || catLower.includes('pesc') || catLower.includes('carn') || catLower.includes('pirarucu') || catLower.includes('filhote');
  const isDrink = catLower.includes('bebid') || catLower.includes('bar') || catLower.includes('destil') || catLower.includes('vinho') || catLower.includes('gin');
  const isAmaz = catLower.includes('amaz') || catLower.includes('tucupi') || catLower.includes('hort') || catLower.includes('jambu') || catLower.includes('acai');

  return (
    <div
      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border relative overflow-hidden ${
        critical
          ? 'bg-gradient-to-br from-[#F43F5E]/25 to-[#071712] border-[#F43F5E]/50'
          : isProtein
          ? 'bg-gradient-to-br from-[#F59E0B]/20 to-[#071712] border-[#F59E0B]/40'
          : isDrink
          ? 'bg-gradient-to-br from-[#8B5CF6]/20 to-[#071712] border-[#8B5CF6]/40'
          : 'bg-gradient-to-br from-[#10B981]/20 to-[#071712] border-[#10B981]/40'
      }`}
    >
      <svg viewBox="0 0 36 36" className="w-6 h-6" fill="none">
        {isProtein ? (
          <>
            <path
              d="M6 18C10 11 20 11 26 18C20 25 10 25 6 18Z"
              fill="#F59E0B"
              fillOpacity="0.3"
              stroke="#F59E0B"
              strokeWidth="2"
            />
            <polygon points="26,18 32,13 31,23" fill="#F59E0B" />
            <circle cx="12" cy="17" r="1.5" fill="#FEF08A" />
          </>
        ) : isDrink ? (
          <>
            <path
              d="M11 8H25L20 18V27H24V29H12V27H16V18L11 8Z"
              fill="#8B5CF6"
              fillOpacity="0.3"
              stroke="#C4B5FD"
              strokeWidth="1.8"
            />
            <circle cx="18" cy="13" r="2" fill="#F59E0B" />
          </>
        ) : isAmaz ? (
          <>
            <path
              d="M18 6C24 10 27 18 18 30C9 18 12 10 18 6Z"
              fill="#10B981"
              fillOpacity="0.3"
              stroke="#10B981"
              strokeWidth="2"
            />
            <line x1="18" y1="10" x2="18" y2="27" stroke="#F59E0B" strokeWidth="1.5" />
          </>
        ) : (
          <>
            <rect
              x="8"
              y="9"
              width="20"
              height="18"
              rx="3"
              fill="#10B981"
              fillOpacity="0.25"
              stroke="#10B981"
              strokeWidth="2"
            />
            <line x1="8" y1="15" x2="28" y2="15" stroke="#F59E0B" strokeWidth="1.5" />
          </>
        )}
      </svg>
      {critical && (
        <span className="absolute top-0.5 right-0.5 w-2 h-2 rounded-full bg-[#F43F5E]" />
      )}
    </div>
  );
}

export function CircularGaugeSVG({
  value,
  percent,
  max = 100,
  label,
  color,
  colorHex,
  size = 52
}: {
  value?: number;
  percent?: number;
  max?: number;
  label?: string;
  color?: string;
  colorHex?: string;
  size?: number;
}) {
  const rawVal = percent !== undefined ? percent : value ?? 0;
  const strokeColor = colorHex || color || '#10B981';
  const pct = Math.max(0, Math.min(100, max > 0 ? (rawVal / max) * 100 : 0));
  const r = 18;
  const circ = 2 * Math.PI * r;
  const dash = (pct / 100) * circ;

  return (
    <div
      style={{ width: size, height: size }}
      className="relative flex items-center justify-center shrink-0 select-none"
    >
      <svg viewBox="0 0 44 44" className="w-full h-full -rotate-90">
        <circle
          cx="22"
          cy="22"
          r={r}
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth="4"
        />
        <circle
          cx="22"
          cy="22"
          r={r}
          fill="none"
          stroke={strokeColor}
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circ}`}
        />
      </svg>
      <span className="absolute font-mono text-[10px] font-bold text-white tabular-nums">
        {label ?? `${Math.round(pct)}%`}
      </span>
    </div>
  );
}

export interface ResolvedWhatsappInfo {
  numeroCompleto: string;
  formatado: string;
  dddInferido: string;
  paisInferido: string;
  encontradoNoBanco: boolean;
  nomeEncontrado?: string;
  explicacao: string;
}

export function resolverWhatsappInteligente(
  inputRaw: string,
  data?: any,
  usuarioLogado?: any
): ResolvedWhatsappInfo {
  const digits = String(inputRaw || '').replace(/\D/g, '');
  if (!digits) {
    return {
      numeroCompleto: '',
      formatado: '',
      dddInferido: '91',
      paisInferido: '55',
      encontradoNoBanco: false,
      explicacao: ''
    };
  }

  const registrosBanco: { nome: string; tel: string }[] = [];
  const pushTel = (nome: string, rawTel: any) => {
    const clean = String(rawTel || '').replace(/\D/g, '');
    if (clean.length >= 10) {
      registrosBanco.push({ nome: nome || 'Registro', tel: clean.startsWith('55') ? clean : `55${clean}` });
    }
  };

  (data?.usuarios || []).forEach((u: any) => pushTel(u.nome, u.telefone));
  (data?.cadastrosPessoas || []).forEach((p: any) => pushTel(p.nome, p.whatsapp));
  (data?.empresas || []).forEach((e: any) => pushTel(e.nome, e.waha_numero));
  (data?.reservas || []).forEach((r: any) => pushTel(r.cliente, r.whatsapp));
  (data?.freelancers || []).forEach((f: any) => pushTel(f.nome, f.whatsapp));

  const paisPadrao = '55';

  const extrairDdd = (numLimpo: string): string | null => {
    const d = numLimpo.replace(/\D/g, '');
    if (d.startsWith('55') && d.length >= 12) return d.slice(2, 4);
    if (d.length === 10 || d.length === 11) return d.slice(0, 2);
    return null;
  };

  const dddColaborador = usuarioLogado?.telefone ? extrairDdd(String(usuarioLogado.telefone)) : null;
  const empresaAtiva = (data?.empresas || []).find(
    (e: any) => Number(e.id) === Number(data?.empresaAtivaId || usuarioLogado?.empresas_ids?.[0] || 1)
  );
  const dddEmpresa = empresaAtiva?.waha_numero ? extrairDdd(String(empresaAtiva.waha_numero)) : null;

  const contagemDdds: Record<string, number> = {};
  registrosBanco.forEach((r) => {
    const d = extrairDdd(r.tel);
    if (d) contagemDdds[d] = (contagemDdds[d] || 0) + 1;
  });
  const dddsNoBanco = Object.keys(contagemDdds);
  const dddPredominante =
    dddsNoBanco.sort((a, b) => (contagemDdds[b] || 0) - (contagemDdds[a] || 0))[0] || '91';

  const dddPreferencial = dddColaborador || dddEmpresa || dddPredominante || '91';

  if (digits.length === 8 || digits.length === 9) {
    const sufixo8 = digits.slice(-8);
    const candidatos = registrosBanco.filter((r) => r.tel.endsWith(sufixo8));

    if (candidatos.length > 0) {
      const matchIdeal =
        candidatos.find((c) => extrairDdd(c.tel) === dddPreferencial) || candidatos[0];
      const dddAchado = extrairDdd(matchIdeal.tel) || dddPreferencial;
      const numLocal = matchIdeal.tel.slice(4);
      return {
        numeroCompleto: matchIdeal.tel,
        formatado: `+55 (${dddAchado}) ${numLocal.slice(0, -4)}-${numLocal.slice(-4)}`,
        dddInferido: dddAchado,
        paisInferido: paisPadrao,
        encontradoNoBanco: true,
        nomeEncontrado: matchIdeal.nome,
        explicacao: `Localizado no banco (${matchIdeal.nome}) • +55 e DDD (${dddAchado}) aplicados automaticamente`
      };
    }

    const numCom9 = digits.length === 8 ? `9${digits}` : digits;
    const completo = `${paisPadrao}${dddPreferencial}${numCom9}`;
    return {
      numeroCompleto: completo,
      formatado: `+55 (${dddPreferencial}) ${numCom9.slice(0, -4)}-${numCom9.slice(-4)}`,
      dddInferido: dddPreferencial,
      paisInferido: paisPadrao,
      encontradoNoBanco: false,
      explicacao: `+55 (único país no banco) + DDD (${dddPreferencial}) inferido do colaborador/unidade`
    };
  }

  if (digits.length === 10 || digits.length === 11) {
    const dddDigitado = digits.slice(0, 2);
    const numLocal = digits.slice(2);
    const completo = `${paisPadrao}${digits}`;
    const matchBanco = registrosBanco.find((r) => r.tel.endsWith(digits.slice(-8)) && extrairDdd(r.tel) === dddDigitado);
    return {
      numeroCompleto: completo,
      formatado: `+55 (${dddDigitado}) ${numLocal.slice(0, -4)}-${numLocal.slice(-4)}`,
      dddInferido: dddDigitado,
      paisInferido: paisPadrao,
      encontradoNoBanco: Boolean(matchBanco),
      nomeEncontrado: matchBanco?.nome,
      explicacao: matchBanco
        ? `Localizado no banco (${matchBanco.nome}) • +55 automático`
        : `+55 aplicado automaticamente (único código de país no banco)`
    };
  }

  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
    const dddDigitado = digits.slice(2, 4);
    const numLocal = digits.slice(4);
    const matchBanco = registrosBanco.find((r) => r.tel === digits || r.tel.endsWith(digits.slice(-8)));
    return {
      numeroCompleto: digits,
      formatado: `+55 (${dddDigitado}) ${numLocal.slice(0, -4)}-${numLocal.slice(-4)}`,
      dddInferido: dddDigitado,
      paisInferido: '55',
      encontradoNoBanco: Boolean(matchBanco),
      nomeEncontrado: matchBanco?.nome,
      explicacao: matchBanco ? `Localizado no banco (${matchBanco.nome})` : 'Formato completo +55'
    };
  }

  return {
    numeroCompleto: digits.startsWith('55') ? digits : `55${digits}`,
    formatado: `+55 ${digits}`,
    dddInferido: dddPreferencial,
    paisInferido: '55',
    encontradoNoBanco: false,
    explicacao: `Digite apenas os 8/9 dígitos ou DDD + número (+55 e DDD ${dddPreferencial} automáticos)`
  };
}

export function isSuperAdminUser(user: any): boolean {
  if (!user) return false;
  const id = Number(user.id || 0);
  const nome = String(user.nome || '').toLowerCase().trim();
  const tipo = String(user.tipo || '').toLowerCase().trim();
  if (id === 1 && nome === 'admin master') return true;
  return id === 1 && tipo === 'super admin';
}

export function isGestorEmpresaUser(user: any): boolean {
  if (!user) return false;
  if (isSuperAdminUser(user)) return true;
  const tipo = String(user.tipo || '').toLowerCase().trim();
  const cargo = String(user.cargo || '').toLowerCase().trim();
  const termosGestao = [
    'gerente',
    'gestor',
    'empresário',
    'empresario',
    'administrador',
    'admin',
    'diretor',
    'supervisor',
    'coordenador',
    'líder',
    'lider',
    'autônomo',
    'autonomo',
    'independente'
  ];
  if (termosGestao.some((t) => tipo.includes(t))) return true;
  if (
    termosGestao.some((t) => cargo.includes(t)) ||
    cargo.includes('sóci') ||
    cargo.includes('soci') ||
    cargo.includes('propriet') ||
    cargo.includes('maître') ||
    cargo.includes('maitre')
  ) {
    return true;
  }
  if (
    user.permissoes_json?.total ||
    user.permissoes_json?.gerenciar_subordinados ||
    user.permissoes_json?.mudar_aparencia ||
    user.permissoes_json?.modulos?.equipe?.editar ||
    user.permissoes_json?.modulos?.config?.editar
  ) {
    return true;
  }
  return false;
}

export function podeMudarAparenciaSistema(user: any): boolean {
  if (!user) return false;
  if (isGestorEmpresaUser(user)) return true;
  return Boolean(
    user.permissoes_json?.mudar_aparencia ||
    user.permissoes_json?.modulos?.config?.editar ||
    user.permissoes_json?.config
  );
}

export function getNivelHierarquicoUsuario(user: any): number {
  if (!user) return 0;
  if (isSuperAdminUser(user)) return 100;
  const tipo = String(user.tipo || '').toLowerCase();
  const cargo = String(user.cargo || '').toLowerCase();
  if (
    tipo.includes('empres') ||
    tipo.includes('autônomo') ||
    tipo.includes('autonomo') ||
    tipo.includes('independente') ||
    cargo.includes('sóci') ||
    cargo.includes('soci') ||
    cargo.includes('diretor') ||
    cargo.includes('propriet')
  ) {
    return 80;
  }
  if (
    tipo.includes('gerente') ||
    tipo.includes('gestor') ||
    tipo.includes('admin') ||
    cargo.includes('gerente') ||
    cargo.includes('gestor')
  ) {
    return 60;
  }
  if (
    tipo.includes('supervisor') ||
    tipo.includes('coordenador') ||
    tipo.includes('líder') ||
    cargo.includes('supervisor') ||
    cargo.includes('coordenador') ||
    cargo.includes('chefe') ||
    cargo.includes('sênior')
  ) {
    return 40;
  }
  if (user.permissoes_json?.gerenciar_subordinados) {
    return 50;
  }
  return 10; 
}

export function isSubordinadoDoGestor(
  gestor: any,
  alvo: any,
  empresaAtivaId?: number | null
): boolean {
  if (!gestor || !alvo) return false;
  if (Number(gestor.id) === Number(alvo.id)) return false;
  if (isSuperAdminUser(alvo)) return false;
  if (isSuperAdminUser(gestor)) return true;
  if (!isGestorEmpresaUser(gestor)) return false;

  if (alvo.gestor_id && Number(alvo.gestor_id) === Number(gestor.id)) {
    return true;
  }

  const tipoAlvo = String(alvo.tipo || '').toLowerCase();
  const cargoAlvo = String(alvo.cargo || '').toLowerCase();
  const ehAutonomoSemGestor =
    !alvo.gestor_id &&
    (tipoAlvo.includes('autônomo') ||
      tipoAlvo.includes('autonomo') ||
      tipoAlvo.includes('independente') ||
      tipoAlvo.includes('empres') ||
      cargoAlvo.includes('autônomo') ||
      cargoAlvo.includes('autonomo') ||
      cargoAlvo.includes('propriet'));
  if (ehAutonomoSemGestor) return false;

  const empresasAlvoRaw = Array.isArray(alvo.empresas_ids)
    ? alvo.empresas_ids.map(Number).filter((n: number) => n > 0)
    : alvo.empresa_id && Number(alvo.empresa_id) > 0
    ? [Number(alvo.empresa_id)]
    : [];
  if (empresasAlvoRaw.length === 0 && !alvo.gestor_id) {
    return false;
  }

  const empresasGestor: number[] =
    Array.isArray(gestor.empresas_ids) && gestor.empresas_ids.length > 0
      ? gestor.empresas_ids.map(Number)
      : empresaAtivaId
      ? [Number(empresaAtivaId)]
      : [1];
  const empresasAlvo: number[] = empresasAlvoRaw.length > 0 ? empresasAlvoRaw : [1];

  const mesmaEmpresa = empresasAlvo.some((empId) => empresasGestor.includes(empId));
  if (!mesmaEmpresa) return false;

  const nivelGestor = getNivelHierarquicoUsuario(gestor);
  const nivelAlvo = getNivelHierarquicoUsuario(alvo);
  return nivelGestor > nivelAlvo || tipoAlvo === 'colaborador';
}

export function getUnidadesPermitidasUsuario(data: any, currentUser?: any): any[] {
  const todasUnidades: any[] = Array.isArray(data?.unidades) ? data.unidades : [];
  if (todasUnidades.length === 0) return [];
  if (!currentUser) return todasUnidades.slice(0, 1);
  if (isSuperAdminUser(currentUser)) return todasUnidades;

  const rels: any[] = data?.relacionamentos?.rel_usuario_unidade || [];
  const idsRel = rels
    .filter((r: any) => Number(r.usuario_id) === Number(currentUser.id))
    .map((r: any) => Number(r.unidade_id));

  const idsUser = Array.isArray(currentUser.unidades_ids)
    ? currentUser.unidades_ids.map((id: any) => Number(id))
    : Array.isArray(currentUser.empresas_ids)
    ? currentUser.empresas_ids.map((id: any) => Number(id))
    : [];

  const combinedIds = Array.from(new Set([...idsRel, ...idsUser])).filter((id) => id > 0);
  const permitidas = todasUnidades.filter((u: any) => combinedIds.includes(Number(u.id)));

  if (permitidas.length > 0) return permitidas;
  return todasUnidades.slice(0, 1);
}

export function UnidadesMultiSelectControl({
  unidadesPermitidas,
  selectedUnidadesIds,
  onChangeSelectedIds,
  label = 'Unidades',
  compact = false
}: {
  unidadesPermitidas: any[];
  selectedUnidadesIds: number[];
  onChangeSelectedIds: (ids: number[]) => void;
  label?: string;
  compact?: boolean;
}) {
  if (!Array.isArray(unidadesPermitidas) || unidadesPermitidas.length <= 1) {
    return null;
  }

  const allIds = unidadesPermitidas.map((u) => Number(u.id));
  const effectiveSelected =
    selectedUnidadesIds.length === 0
      ? allIds
      : selectedUnidadesIds.filter((id) => allIds.includes(Number(id)));
  const allChecked = effectiveSelected.length === allIds.length;

  const toggleUnit = (unitId: number) => {
    const exists = effectiveSelected.includes(unitId);
    if (exists) {
      const next = effectiveSelected.filter((id) => id !== unitId);
      onChangeSelectedIds(next.length > 0 ? next : [unitId]);
    } else {
      onChangeSelectedIds([...effectiveSelected, unitId]);
    }
  };

  return (
    <div
      className={`flex flex-wrap items-center gap-2 ${
        compact
          ? 'px-2.5 py-1.5 rounded-lg bg-[#0B131B] border border-[#10B981]/30'
          : 'px-3 py-2 rounded-xl bg-[#0B131B] border border-[#10B981]/30'
      }`}
    >
      <span className="text-[10px] font-mono uppercase tracking-wider text-emerald-300 font-bold flex items-center gap-1">
        <Building2 className="w-3.5 h-3.5 text-[#10B981]" />
        <span>{label}:</span>
      </span>

      <label className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#131B24] hover:bg-[#192430] border border-white/10 text-[11px] text-slate-200 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={allChecked}
          onChange={() => {
            if (allChecked) {
              onChangeSelectedIds([allIds[0]]);
            } else {
              onChangeSelectedIds(allIds);
            }
          }}
          className="w-3.5 h-3.5 accent-[#10B981] rounded cursor-pointer"
        />
        <span className="font-semibold">Todas ({allIds.length})</span>
      </label>

      {unidadesPermitidas.map((u: any) => {
        const uid = Number(u.id);
        const checked = effectiveSelected.includes(uid);
        return (
          <label
            key={uid}
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] cursor-pointer select-none transition-colors ${
              checked
                ? 'bg-[#10B981]/20 border-[#10B981]/50 text-emerald-200 font-semibold'
                : 'bg-[#131B24]/70 border-white/10 text-slate-400 hover:text-slate-200'
            }`}
          >
            <input
              type="checkbox"
              checked={checked}
              onChange={() => toggleUnit(uid)}
              className="w-3.5 h-3.5 accent-[#10B981] rounded cursor-pointer"
            />
            <span>{u.nome}</span>
          </label>
        );
      })}
    </div>
  );
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = String(hex || '#10B981').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 16, g: 185, b: 129 };
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${[clamp(r), clamp(g), clamp(b)]
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`;
}

export function blendCompanyWithUrutau(
  companyHex: string,
  urutauHex = '#10B981',
  ratio = 0.72,
  nightFactorOverride?: number
): {
  effectiveHex: string;
  rgb: { r: number; g: number; b: number };
  sidebarBgTop: string;
  sidebarBgBottom: string;
} {
  const nf = nightFactorOverride !== undefined ? nightFactorOverride : getUrutauNightFactor();
  const circadianHex = getCircadianUrutauHex(nf);
  const upperComp = String(companyHex || '#10B981').toUpperCase();
  const isNaturalUrutauColor =
    upperComp === '#10B981' || upperComp === '#C28448' || upperComp === '#F59E0B';

  const resolvedCompanyHex = isNaturalUrutauColor ? circadianHex : companyHex;
  const resolvedUrutauHex =
    String(urutauHex || '#10B981').toUpperCase() === '#10B981' ||
    String(urutauHex || '').toUpperCase() === '#C28448' ||
    String(urutauHex || '').toUpperCase() === '#F59E0B'
      ? circadianHex
      : urutauHex;

  const compRgb = hexToRgb(resolvedCompanyHex);
  const uruRgb = hexToRgb(resolvedUrutauHex);
  const compHsl = rgbToHsl(compRgb.r, compRgb.g, compRgb.b);
  const uruHsl = rgbToHsl(uruRgb.r, uruRgb.g, uruRgb.b);

  const wComp = Math.max(0, Math.min(1, ratio));
  const wUru = 1 - wComp;

  let hueDiff = uruHsl.h - compHsl.h;
  if (hueDiff > 180) hueDiff -= 360;
  if (hueDiff < -180) hueDiff += 360;

  const huePull = isNaturalUrutauColor
    ? wUru
    : wComp >= 0.35
      ? 0
      : ((0.35 - wComp) / 0.35) * 0.65;
  const blendedHue = (compHsl.h + hueDiff * huePull + 360) % 360;

  const targetSat = isNaturalUrutauColor
    ? compHsl.s * wComp + uruHsl.s * wUru
    : Math.max(compHsl.s, Math.min(94, compHsl.s * (0.85 + wComp * 0.22)));
  const blendedSat = Math.max(68, Math.min(96, targetSat));

  const baseLight = isNaturalUrutauColor
    ? compHsl.l * wComp + uruHsl.l * wUru
    : compHsl.l * (0.78 + wComp * 0.22) + 50 * (1 - (0.78 + wComp * 0.22));
  const blendedLight = Math.max(44, Math.min(60, baseLight));

  const { r, g, b } = hslToRgb(blendedHue, blendedSat, blendedLight);
  const effectiveHex = rgbToHex(r, g, b);

  const sideTopR = Math.round(r * 0.1 + 5);
  const sideTopG = Math.round(g * 0.13 + 14);
  const sideTopB = Math.round(b * 0.11 + 11);

  const sideBotR = Math.round(r * 0.07 + 4);
  const sideBotG = Math.round(g * 0.09 + 10);
  const sideBotB = Math.round(b * 0.07 + 8);

  return {
    effectiveHex,
    rgb: { r, g, b },
    sidebarBgTop: rgbToHex(sideTopR, sideTopG, sideTopB),
    sidebarBgBottom: rgbToHex(sideBotR, sideBotG, sideBotB)
  };
}

export interface SystemDialogState {
  open: boolean;
  type: 'info' | 'error' | 'confirm';
  title: string;
  message: string;
  technicalDetails?: string;
  onConfirm?: () => void;
}

export interface UrutauClientErrorLogEntry {
  id: string;
  origem: string;
  titulo: string;
  mensagem: string;
  detalhesTecnicos?: string;
  criadoEm: string;
  title?: string;
  message?: string;
  details?: string;
  source?: string;
  timestamp?: string;
}

export function registerClientErrorLog(entry: {
  title?: string;
  message?: string;
  details?: string;
  source?: string;
  titulo?: string;
  mensagem?: string;
  detalhesTecnicos?: string;
  origem?: string;
}) {
  try {
    const raw = localStorage.getItem('urutau_error_logs_v1');
    const list = raw ? JSON.parse(raw) : [];
    const safeList = Array.isArray(list) ? list : [];
    const finalTitle = entry.titulo || entry.title || 'Erro de Execução';
    const finalMsg = entry.mensagem || entry.message || '';
    const finalDetails = entry.detalhesTecnicos || entry.details || '';
    const finalSource =
      entry.origem ||
      entry.source ||
      (typeof window !== 'undefined' ? window.location.pathname : '') ||
      'Sistema';
    const nowIso = new Date().toISOString();
    const newItem: UrutauClientErrorLogEntry = {
      id: `cli-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      origem: finalSource,
      titulo: finalTitle,
      mensagem: finalMsg,
      detalhesTecnicos: finalDetails,
      criadoEm: nowIso,
      title: finalTitle,
      message: finalMsg,
      details: finalDetails,
      source: finalSource,
      timestamp: nowIso
    };
    const updated = [newItem, ...safeList].slice(0, 120);
    localStorage.setItem('urutau_error_logs_v1', JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent('urutau:error-logged', { detail: newItem }));
  } catch {}
}

export function UrutauSystemDialog({
  dialog,
  onClose,
  brandConfig
}: {
  dialog: SystemDialogState;
  onClose: () => void;
  brandConfig?: BrandIdentityConfig;
}) {
  const [copied, setCopied] = useState(false);
  const isErrorLike =
    dialog.type === 'error' ||
    /erro|falha|inválid|bloqueio|proibid|negad/i.test(`${dialog.title} ${dialog.message}`);

  useEffect(() => {
    if (dialog.open) {
      if (isErrorLike) {
        registerClientErrorLog({
          title: dialog.title,
          message: dialog.message,
          details: dialog.technicalDetails
        });
      }
      window.dispatchEvent(
        new CustomEvent('urutau-focus-presence', {
          detail: {
            active: true,
            kind: isErrorLike ? 'error' : dialog.type === 'confirm' ? 'confirm' : 'warning',
            title: dialog.title
          }
        })
      );
      return () => {
        window.dispatchEvent(
          new CustomEvent('urutau-focus-presence', {
            detail: { active: false, kind: 'dialog', title: dialog.title }
          })
        );
      };
    }
  }, [dialog.open, dialog.type, dialog.title, dialog.message, dialog.technicalDetails, isErrorLike]);

  if (!dialog.open) return null;

  const handleCopyError = () => {
    const fullText = `[URUTAU — SUPORTE]\nTítulo: ${dialog.title}\nMensagem: ${dialog.message}\nDetalhes: ${dialog.technicalDetails || 'N/A'}\nTimestamp: ${new Date().toISOString()}`;
    navigator.clipboard?.writeText(fullText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return createPortal(
    <div
      className="fixed top-0 left-0 w-screen h-[100dvh] z-[120] flex items-center justify-center penumbra-da-mata-backdrop p-4 overflow-hidden"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-lg urutau-gold-turquoise-outer p-4 sm:p-5 relative">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-3 right-3 p-1.5 text-[#94A3B8] hover:text-[#F8FAFC] rounded transition-colors cursor-pointer"
          aria-label="Fechar modal"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="urutau-gold-turquoise-inner p-5 space-y-4">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-lg bg-[#11151C] border border-white/10 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5 text-[#F5B041]" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-[#20E3B2]">
                <AlertTriangle className="w-3.5 h-3.5 text-[#F5B041] shrink-0" />
                <span>
                  {isErrorLike
                    ? 'Alerta de Erro • Comunicação Urutau'
                    : dialog.type === 'confirm'
                    ? 'Confirmação de Ação • Urutau Presente'
                    : 'Aviso do Sistema • Comunicação Interna'}
                </span>
              </div>
              <h3 className="text-base font-bold text-[#F8FAFC] tracking-tight truncate">
                {dialog.title}
              </h3>
            </div>
          </div>

          <p className="text-sm text-[#F8FAFC] leading-relaxed">{dialog.message}</p>

          {(isErrorLike || dialog.technicalDetails) && (
            <div className="p-3 bg-[#11151C] border border-rose-500/35 rounded-lg font-mono text-xs text-[#F5B041] break-words">
              {dialog.technicalDetails || dialog.message}
            </div>
          )}

          <div
            className={`pt-3 border-t border-white/10 grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 ${
              isErrorLike || dialog.technicalDetails ? 'sm:justify-between' : 'sm:justify-end'
            }`}
          >
            {(isErrorLike || dialog.technicalDetails) && (
              <div className="col-span-2 sm:col-span-1 grid grid-cols-2 sm:flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyError}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold text-[#F5B041] bg-[#F5B041]/10 hover:bg-[#F5B041]/20 border border-[#F5B041]/40 rounded-lg transition-colors cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 shrink-0" /> : <Copy className="w-3.5 h-3.5 shrink-0" />}
                  <span>{copied ? 'Copiado!' : 'Copiar Erro'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    window.dispatchEvent(new CustomEvent('urutau:open-error-logs'));
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold text-rose-200 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 rounded-lg transition-colors cursor-pointer"
                >
                  <FileSearch className="w-3.5 h-3.5 shrink-0" />
                  <span>Ver Logs de Erros</span>
                </button>
              </div>
            )}

            <div className="col-span-2 sm:col-span-1 flex items-center justify-end gap-2">
              {dialog.type === 'confirm' && (
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 sm:flex-initial px-4 py-2 min-h-[40px] text-xs font-medium text-[#F8FAFC] pill-status-dark rounded-lg hover:text-white transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (dialog.onConfirm) dialog.onConfirm();
                  onClose();
                }}
                className="flex-1 sm:flex-initial px-5 py-2 min-h-[40px] text-xs rounded-lg btn-turquoise-pill cursor-pointer"
              >
                {dialog.type === 'confirm' ? 'Confirmar' : 'OK'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

export function FocusFormModal({
  open,
  title,
  onClose,
  onSave,
  onArchive,
  saving = false,
  maxWidthClass = 'max-w-3xl',
  zIndexClass = 'z-[110]',
  children
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  onSave?: () => void;
  onArchive?: () => void;
  saving?: boolean;
  maxWidthClass?: string;
  zIndexClass?: string;
  children: React.ReactNode;
}) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [canScrollUp, setCanScrollUp] = useState(false);
  const [canScrollDown, setCanScrollDown] = useState(false);
  const [focusMascotPostura, setFocusMascotPostura] = useState<UrutauPosturaState>('voando');
  const [confirmingArchive, setConfirmingArchive] = useState(false);

  const checkScrollIndicators = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    setCanScrollUp(el.scrollTop > 12);
    setCanScrollDown(el.scrollTop + el.clientHeight < el.scrollHeight - 12);
  };

  useEffect(() => {
    setConfirmingArchive(false);
    if (open) {
      setTimeout(checkScrollIndicators, 60);
    }
  }, [open, children]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    setFocusMascotPostura('voando');
    window.dispatchEvent(
      new CustomEvent('urutau-focus-presence', {
        detail: { active: true, kind: 'focus', title }
      })
    );
    const tLand = setTimeout(() => {
      setFocusMascotPostura('favicon');
    }, 380);
    const blinkInterval = setInterval(() => {
      setFocusMascotPostura('olhos_fechados');
      setTimeout(() => {
        setFocusMascotPostura('favicon');
      }, 260);
    }, 4200);
    return () => {
      document.body.style.overflow = prevOverflow;
      clearTimeout(tLand);
      clearInterval(blinkInterval);
      window.dispatchEvent(
        new CustomEvent('urutau-focus-presence', {
          detail: { active: false, kind: 'focus', title }
        })
      );
    };
  }, [open, title]);

  if (!open) return null;

  const scrollByStep = (delta: number) => {
    scrollContainerRef.current?.scrollBy({ top: delta, behavior: 'smooth' });
  };

  return createPortal(
    <div
      className={`fixed top-0 left-0 w-screen h-[100dvh] ${zIndexClass} flex items-center justify-center penumbra-da-mata-backdrop p-2 sm:p-6 overflow-hidden`}
      role="dialog"
      aria-modal="true"
    >
      
      <div className={`w-full ${maxWidthClass} max-h-[92vh] urutau-gold-turquoise-outer p-2 sm:p-3.5 flex flex-col relative overflow-hidden`}>
        <div className="w-full flex-1 overflow-hidden urutau-gold-turquoise-inner flex flex-col">
          
          <div className="shrink-0 z-30 penumbra-sticky-bar px-3 sm:px-5 py-2.5 sm:py-3.5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 w-full max-w-full">
            <div className="min-w-0 flex-1 flex items-center gap-2.5">
              <h2 className="text-sm sm:text-base font-bold text-[#F8FAFC] truncate">{title}</h2>
            </div>

            <div className="flex flex-wrap items-center justify-between sm:justify-end gap-1.5 sm:gap-2 w-full sm:w-auto min-w-0">
              <div
                className="flex items-center bg-[#061A1C] border border-[#10B981]/35 rounded-full px-2 py-1 gap-1 shrink-0"
                title="Orientação vertical do formulário"
              >
                <button
                  type="button"
                  onClick={() => scrollByStep(-220)}
                  disabled={!canScrollUp}
                  className={`px-1.5 py-0.5 text-xs font-mono rounded-full transition-colors ${
                    canScrollUp
                      ? 'text-[#10B981] bg-[#10B981]/15 hover:bg-[#10B981]/25 cursor-pointer'
                      : 'text-[#94A3B8]/40 cursor-default'
                  }`}
                  aria-label="Rolar para campos superiores"
                >
                  ▲
                </button>
                <button
                  type="button"
                  onClick={() => scrollByStep(220)}
                  disabled={!canScrollDown}
                  className={`px-1.5 py-0.5 text-xs font-mono rounded-full transition-colors ${
                    canScrollDown
                      ? 'text-[#10B981] bg-[#10B981]/15 hover:bg-[#10B981]/25 cursor-pointer'
                      : 'text-[#94A3B8]/40 cursor-default'
                  }`}
                  aria-label="Rolar para campos inferiores"
                >
                  ▼
                </button>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-medium pill-status-dark hover:text-white rounded-full transition-colors min-w-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Cancelar</span>
              </button>

              {onSave && (
                <div className="relative flex-1 sm:flex-initial inline-flex items-center">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={onSave}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs rounded-full btn-turquoise-pill disabled:opacity-50 min-w-0 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{saving ? 'Salvando...' : 'Salvar'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          
          <div
            ref={scrollContainerRef}
            onScroll={checkScrollIndicators}
            className="p-4 sm:p-6 space-y-5 flex-1 overflow-y-auto overflow-x-hidden"
          >
            {children}

            {onArchive && (
              <div className="mt-6 pt-4 border-t border-rose-500/25">
                {!confirmingArchive ? (
                  <div className="p-3.5 rounded-xl bg-rose-950/20 border border-rose-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="text-xs font-bold text-rose-300">
                        Zona de Arquivamento Seguro (Proteção Contra Clique Acidental)
                      </div>
                      <p className="text-[11px] text-slate-400">
                        O registro não é apagado: ele vai para a lista de Arquivados e pode ser restaurado a qualquer momento.
                      </p>
                    </div>
                    <button
                      type="button"
                      data-no-confirm="true"
                      onClick={() => setConfirmingArchive(true)}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/40 shrink-0 cursor-pointer"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      <span>Arquivar Este Registro...</span>
                    </button>
                  </div>
                ) : (
                  <div className="p-4 rounded-xl bg-rose-950/40 border-2 border-rose-500/70 space-y-3">
                    <div className="text-xs font-bold text-rose-200">
                      Confirmação de Segurança: Tem certeza que deseja arquivar "{title}"?
                    </div>
                    <p className="text-[11px] text-rose-200/80">
                      Se você clicou por engano, basta tocar em "Não, Manter Ativo". Caso arquive, você poderá restaurá-lo facilmente no botão "Arquivados / Restaurar".
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        data-no-confirm="true"
                        onClick={() => setConfirmingArchive(false)}
                        className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold cursor-pointer"
                      >
                        Não, Manter Ativo
                      </button>
                      <button
                        type="button"
                        data-no-confirm="true"
                        onClick={() => {
                          setConfirmingArchive(false);
                          onArchive();
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black cursor-pointer"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        <span>Sim, Confirmar Arquivamento</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          
          <div className="shrink-0 z-30 bg-[#061A1C]/95 backdrop-blur-md border-t border-[#10B981]/30 p-3 sm:hidden flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 text-xs font-medium pill-status-dark rounded-full flex items-center justify-center gap-1.5 min-h-[44px]"
            >
              <X className="w-4 h-4" />
              <span>Cancelar</span>
            </button>
            {onSave && (
              <button
                type="button"
                disabled={saving}
                onClick={onSave}
                className="flex-1 py-2.5 text-xs rounded-full btn-turquoise-pill disabled:opacity-50 flex items-center justify-center gap-1.5 min-h-[44px]"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Salvando...' : 'Salvar'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

export function evaluateMathExpression(expr: string): { valid: boolean; value: number } {
  if (!expr || !String(expr).trim()) return { valid: false, value: 0 };
  try {
    let normalized = String(expr)
      .replace(/,/g, '.')
      .replace(/(\d+(?:\.\d+)?)\s*%/g, '($1/100)');

    if (!/^[0-9+\-*/().\s]+$/.test(normalized)) {
      return { valid: false, value: 0 };
    }
    const result = Function(`"use strict"; return (${normalized});`)();
    if (typeof result === 'number' && Number.isFinite(result)) {
      return { valid: true, value: Number(result.toFixed(2)) };
    }
    return { valid: false, value: 0 };
  } catch {
    return { valid: false, value: 0 };
  }
}

export function TriangularRGBPicker({
  currentHex,
  onSelectColor
}: {
  currentHex: string;
  onSelectColor: (hex: string, rgb: { r: number; g: number; b: number }) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number }>({ x: 110, y: 95 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);

    const v1 = { x: width / 2, y: 14 }; 
    const v2 = { x: 18, y: height - 16 }; 
    const v3 = { x: width - 18, y: height - 16 }; 

    const imgData = ctx.createImageData(width, height);
    const data = imgData.data;

    const denom = (v2.y - v3.y) * (v1.x - v3.x) + (v3.x - v2.x) * (v1.y - v3.y);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const w1 = ((v2.y - v3.y) * (x - v3.x) + (v3.x - v2.x) * (y - v3.y)) / denom;
        const w2 = ((v3.y - v1.y) * (x - v3.x) + (v1.x - v3.x) * (y - v3.y)) / denom;
        const w3 = 1 - w1 - w2;

        if (w1 >= 0 && w2 >= 0 && w3 >= 0) {
          const idx = (y * width + x) * 4;
          const r = Math.min(255, Math.round(w1 * 245 + w2 * 32 + w3 * 255));
          const g = Math.min(255, Math.round(w1 * 176 + w2 * 227 + w3 * 107));
          const b = Math.min(255, Math.round(w1 * 65 + w2 * 178 + w3 * 87));
          data[idx] = r;
          data[idx + 1] = g;
          data[idx + 2] = b;
          data[idx + 3] = 255;
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);

    ctx.beginPath();
    ctx.moveTo(v1.x, v1.y);
    ctx.lineTo(v2.x, v2.y);
    ctx.lineTo(v3.x, v3.y);
    ctx.closePath();
    ctx.strokeStyle = 'rgba(32, 227, 178, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cursorPos.x, cursorPos.y, 6, 0, Math.PI * 2);
    ctx.strokeStyle = '#F8FAFC';
    ctx.lineWidth = 2;
    ctx.stroke();
  }, [cursorPos]);

  const pickAtEvent = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * canvas.width);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * canvas.height);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pixel = ctx.getImageData(x, y, 1, 1).data;
    if (pixel[3] < 128) return;

    setCursorPos({ x, y });
    const r = pixel[0];
    const g = pixel[1];
    const b = pixel[2];
    const hex = `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
    onSelectColor(hex, { r, g, b });
  };

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <canvas
        ref={canvasRef}
        width={220}
        height={190}
        onClick={pickAtEvent}
        onMouseMove={(e) => {
          if (e.buttons === 1) pickAtEvent(e);
        }}
        className="cursor-crosshair bg-[#11151C] border border-[#20E3B2]/35 rounded-xl p-1"
      />
      
      <div className="space-y-3 text-xs w-full sm:w-auto">
        <div className="grid grid-cols-4 gap-2.5">
          {[
            { label: 'Turquesa', hex: '#10B981', rgb: { r: 16, g: 185, b: 129 }, className: 'bg-[#10B981] border-[#10B981]' },
            { label: 'Ouro Sol', hex: '#F59E0B', rgb: { r: 245, g: 158, b: 11 }, className: 'btn-metallic-gold' },
            { label: 'Urucum', hex: '#F43F5E', rgb: { r: 244, g: 63, b: 94 }, className: 'bg-[#F43F5E] border-[#F43F5E]' },
            { label: 'Açaí', hex: '#8B5CF6', rgb: { r: 139, g: 92, b: 246 }, className: 'bg-[#8B5CF6] border-[#8B5CF6]' }
          ].map((sw) => (
            <button
              key={sw.hex}
              type="button"
              onClick={() => onSelectColor(sw.hex, sw.rgb)}
              className={`h-24 w-14 rounded-xl border transition-transform hover:scale-105 cursor-pointer flex items-end justify-center pb-2 shadow-lg ${sw.className}`}
              title={`${sw.label} (${sw.hex})`}
            >
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-black/55 text-white">
                {sw.label}
              </span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 text-[#94A3B8] font-mono text-xs">
          <span>Cor Ativa:</span>
          <span className="text-[#F8FAFC] font-bold">{currentHex}</span>
        </div>
      </div>
    </div>
  );
}

export interface DateMultiViewCriterion {
  id: string;
  label: string;
  value: string;
  onChange: (val: string) => void;
  options: { value: string; label: string }[];
  multiSelect?: boolean;
  selectedValues?: string[];
  onMultiChange?: (vals: string[]) => void;
}

export type CalendarThemeColor = 'indigo' | 'blue' | 'emerald' | 'amber';

export interface UrutauDateMultiViewProps<T = any> {
  title: string;
  items: T[];
  getDateISO: (item: T) => string;
  getTitle: (item: T) => string;
  getSubtitle?: (item: T) => string;
  getBadge?: (item: T) => { text: string; colorClass?: string };
  getRightMeta?: (item: T) => string;
  onEditItem: (item: T) => void;
  onCreateAtDate?: (dateISO: string) => void;
  createButtonLabel?: string;
  criteriaFilters?: DateMultiViewCriterion[];
  defaultView?: 'calendario_mes' | 'kanban_semana' | 'lista';
  initialDateISO?: string;
  onSelectedDateChange?: (dateISO: string) => void;
  emptyListMessage?: string;
  themeColor?: CalendarThemeColor;
}

const CALENDAR_THEME_TOKENS: Record<
  CalendarThemeColor,
  {
    containerBorder: string;
    headerAccentBar: string;
    activeBtn: string;
    primaryCta: string;
    todayJumpBtn: string;
    todayJumpBtnActive: string;
    filterActiveBtn: string;
    todayWeekdayText: string;
    todayWeekdayUnderline: string;
    todayCellPill: string;
    selectedCellBg: string;
    selectedDayTag: string;
    accentText: string;
    hoverAccentText: string;
    weekTodayCard: string;
    checkboxAccent: string;
    multiSelectActive: string;
    fabBtn: string;
  }
> = {
  indigo: {
    containerBorder: 'border-indigo-500/35',
    headerAccentBar: 'border-b-indigo-500/30',
    activeBtn: 'bg-indigo-500 text-white font-bold',
    primaryCta: 'bg-indigo-500 hover:bg-indigo-400 text-white',
    todayJumpBtn:
      'bg-indigo-500/15 hover:bg-indigo-500/25 border-indigo-400/45 text-indigo-200',
    todayJumpBtnActive: 'bg-indigo-500 border-indigo-400 text-white',
    filterActiveBtn: 'bg-indigo-500/15 border-indigo-500/45 text-indigo-300',
    todayWeekdayText: 'text-indigo-300 font-semibold',
    todayWeekdayUnderline: 'bg-indigo-400',
    todayCellPill: 'bg-indigo-500 text-white font-bold shadow-sm',
    selectedCellBg: 'bg-indigo-950/55 ring-1 ring-inset ring-indigo-400/50',
    selectedDayTag: 'text-indigo-300',
    accentText: 'text-indigo-300',
    hoverAccentText: 'group-hover:text-indigo-300',
    weekTodayCard: 'bg-indigo-950/35 border-indigo-500/50',
    checkboxAccent: 'accent-indigo-500',
    multiSelectActive: 'bg-indigo-500/20 border-indigo-500/50 text-indigo-200 font-semibold',
    fabBtn: 'bg-indigo-500 hover:bg-indigo-400 text-white'
  },
  blue: {
    containerBorder: 'border-sky-500/35',
    headerAccentBar: 'border-b-sky-500/30',
    activeBtn: 'bg-sky-500 text-slate-950 font-bold',
    primaryCta: 'bg-sky-500 hover:bg-sky-400 text-slate-950',
    todayJumpBtn:
      'bg-sky-500/15 hover:bg-sky-500/25 border-sky-400/45 text-sky-200',
    todayJumpBtnActive: 'bg-sky-500 border-sky-400 text-slate-950',
    filterActiveBtn: 'bg-sky-500/15 border-sky-500/45 text-sky-300',
    todayWeekdayText: 'text-sky-300 font-semibold',
    todayWeekdayUnderline: 'bg-sky-400',
    todayCellPill: 'bg-sky-500 text-slate-950 font-bold shadow-sm',
    selectedCellBg: 'bg-sky-950/55 ring-1 ring-inset ring-sky-400/50',
    selectedDayTag: 'text-sky-300',
    accentText: 'text-sky-300',
    hoverAccentText: 'group-hover:text-sky-300',
    weekTodayCard: 'bg-sky-950/35 border-sky-500/50',
    checkboxAccent: 'accent-sky-500',
    multiSelectActive: 'bg-sky-500/20 border-sky-500/50 text-sky-200 font-semibold',
    fabBtn: 'bg-sky-500 hover:bg-sky-400 text-slate-950'
  },
  emerald: {
    containerBorder: 'border-emerald-500/35',
    headerAccentBar: 'border-b-emerald-500/30',
    activeBtn: 'bg-[#10B981] text-[#05100C] font-bold',
    primaryCta: 'bg-[#10B981] hover:bg-emerald-400 text-[#05100C]',
    todayJumpBtn:
      'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-400/45 text-emerald-200',
    todayJumpBtnActive: 'bg-[#10B981] border-emerald-400 text-[#05100C]',
    filterActiveBtn: 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300',
    todayWeekdayText: 'text-emerald-300 font-semibold',
    todayWeekdayUnderline: 'bg-[#10B981]',
    todayCellPill: 'bg-[#10B981] text-[#05100C] font-bold shadow-sm',
    selectedCellBg: 'bg-emerald-950/45 ring-1 ring-inset ring-emerald-400/50',
    selectedDayTag: 'text-[#10B981]',
    accentText: 'text-[#10B981]',
    hoverAccentText: 'group-hover:text-[#10B981]',
    weekTodayCard: 'bg-[#121B18] border-[#10B981]/50',
    checkboxAccent: 'accent-[#10B981]',
    multiSelectActive: 'bg-[#10B981]/20 border-[#10B981]/50 text-emerald-200 font-semibold',
    fabBtn: 'bg-[#10B981] hover:bg-emerald-400 text-[#05100C]'
  },
  amber: {
    containerBorder: 'border-amber-500/35',
    headerAccentBar: 'border-b-amber-500/30',
    activeBtn: 'bg-amber-500 text-slate-950 font-bold',
    primaryCta: 'bg-amber-500 hover:bg-amber-400 text-slate-950',
    todayJumpBtn:
      'bg-amber-500/15 hover:bg-amber-500/25 border-amber-400/45 text-amber-200',
    todayJumpBtnActive: 'bg-amber-500 border-amber-400 text-slate-950',
    filterActiveBtn: 'bg-amber-500/15 border-amber-500/45 text-amber-300',
    todayWeekdayText: 'text-amber-300 font-semibold',
    todayWeekdayUnderline: 'bg-amber-400',
    todayCellPill: 'bg-amber-500 text-slate-950 font-bold shadow-sm',
    selectedCellBg: 'bg-amber-950/45 ring-1 ring-inset ring-amber-400/50',
    selectedDayTag: 'text-amber-300',
    accentText: 'text-amber-300',
    hoverAccentText: 'group-hover:text-amber-300',
    weekTodayCard: 'bg-amber-950/30 border-amber-500/50',
    checkboxAccent: 'accent-amber-500',
    multiSelectActive: 'bg-amber-500/20 border-amber-500/50 text-amber-200 font-semibold',
    fabBtn: 'bg-amber-500 hover:bg-amber-400 text-slate-950'
  }
};

const DIAS_SEMANA_EXPLORER = [
  { idx: 0, curto: 'dom.', longo: 'Domingo' },
  { idx: 1, curto: 'seg.', longo: 'Segunda' },
  { idx: 2, curto: 'ter.', longo: 'Terça' },
  { idx: 3, curto: 'qua.', longo: 'Quarta' },
  { idx: 4, curto: 'qui.', longo: 'Quinta' },
  { idx: 5, curto: 'sex.', longo: 'Sexta' },
  { idx: 6, curto: 'sáb.', longo: 'Sábado' }
];

const MESES_NOMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro'
];

const CALENDAR_EVENT_CHIP_PALETTE = [
  'bg-[#38BDF8] text-[#04131C]',
  'bg-[#A78BFA] text-[#110926]',
  'bg-[#FB7185] text-[#22060B]',
  'bg-[#34D399] text-[#041C13]',
  'bg-[#FBBF24] text-[#211402]',
  'bg-[#94A3B8] text-[#0B0E14]'
];

function resolveCalendarChipTone(badgeColorClass: string | undefined, idx: number): string {
  const c = String(badgeColorClass || '').toLowerCase();
  if (c.includes('emerald') || c.includes('green') || c.includes('teal')) {
    return 'bg-[#34D399] text-[#041C13]';
  }
  if (c.includes('rose') || c.includes('red') || c.includes('pink')) {
    return 'bg-[#F87171] text-[#260707]';
  }
  if (c.includes('amber') || c.includes('yellow') || c.includes('orange')) {
    return 'bg-[#FB923C] text-[#240F02]';
  }
  if (c.includes('sky') || c.includes('blue') || c.includes('cyan')) {
    return 'bg-[#38BDF8] text-[#04131C]';
  }
  if (c.includes('purple') || c.includes('violet') || c.includes('indigo')) {
    return 'bg-[#A78BFA] text-[#110926]';
  }
  return CALENDAR_EVENT_CHIP_PALETTE[idx % CALENDAR_EVENT_CHIP_PALETTE.length];
}

function parseISODateSafe(iso: string): Date {
  const clean = String(iso || '').split('T')[0];
  const [y, m, d] = clean.split('-').map(Number);
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d, 12, 0, 0);
}

function toISODateString(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDateBR(iso: string): string {
  const clean = String(iso || '').split('T')[0];
  const parts = clean.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function UrutauDateMultiView<T = any>({
  title,
  items,
  getDateISO,
  getTitle,
  getSubtitle,
  getBadge,
  getRightMeta,
  onEditItem,
  onCreateAtDate,
  createButtonLabel = 'Novo Registro',
  criteriaFilters = [],
  defaultView = 'calendario_mes',
  initialDateISO,
  onSelectedDateChange,
  emptyListMessage = 'Nenhum registro encontrado para os filtros selecionados.',
  themeColor = 'emerald'
}: UrutauDateMultiViewProps<T>) {
  const theme = CALENDAR_THEME_TOKENS[themeColor] || CALENDAR_THEME_TOKENS.emerald;
  const todayObj = new Date();
  const todayISO = toISODateString(todayObj);
  const todayDayNum = todayObj.getDate();
  const todayDow = todayObj.getDay();
  const [viewMode, setViewMode] = useState<'lista' | 'kanban_semana' | 'calendario_mes'>(defaultView);
  const [cursorDateISO, setCursorDateISO] = useState<string>(initialDateISO || todayISO);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [escopoPeriodoLista, setEscopoPeriodoLista] = useState<'mes' | 'semana' | 'todos'>('mes');
  const [mostrarDiasEmBranco, setMostrarDiasEmBranco] = useState<boolean>(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState<boolean>(false);

  useEffect(() => {
    if (initialDateISO && initialDateISO !== cursorDateISO) {
      setCursorDateISO(initialDateISO);
    }
  }, [initialDateISO]);

  const updateCursorDate = (nextISO: string) => {
    setCursorDateISO(nextISO);
    if (onSelectedDateChange) onSelectedDateChange(nextISO);
  };

  const handleJumpToToday = () => {
    const nowISO = toISODateString(new Date());
    updateCursorDate(nowISO);
  };

  const stepDays = (deltaDays: number) => {
    const dt = parseISODateSafe(cursorDateISO);
    dt.setDate(dt.getDate() + deltaDays);
    updateCursorDate(toISODateString(dt));
  };

  const stepMonths = (deltaMonths: number) => {
    const dt = parseISODateSafe(cursorDateISO);
    dt.setMonth(dt.getMonth() + deltaMonths);
    updateCursorDate(toISODateString(dt));
  };

  const diasDaSemanaAtiva = React.useMemo(() => {
    const base = parseISODateSafe(cursorDateISO);
    const dow = base.getDay();
    const domingo = new Date(base);
    domingo.setDate(base.getDate() - dow);
    const list: { iso: string; dayNum: number; monthNum: number; dowIdx: number; curto: string; longo: string }[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(domingo);
      d.setDate(domingo.getDate() + i);
      list.push({
        iso: toISODateString(d),
        dayNum: d.getDate(),
        monthNum: d.getMonth() + 1,
        dowIdx: i,
        curto: DIAS_SEMANA_EXPLORER[i].curto,
        longo: DIAS_SEMANA_EXPLORER[i].longo
      });
    }
    return list;
  }, [cursorDateISO]);

  const dadosMesAtivo = React.useMemo(() => {
    const base = parseISODateSafe(cursorDateISO);
    const year = base.getFullYear();
    const month = base.getMonth();
    const firstDay = new Date(year, month, 1, 12, 0, 0);
    const lastDay = new Date(year, month + 1, 0, 12, 0, 0);
    const daysInMonth = lastDay.getDate();
    const startDow = firstDay.getDay();

    const allMonthDaysISO: string[] = [];
    for (let d = 1; d <= daysInMonth; d++) {
      allMonthDaysISO.push(toISODateString(new Date(year, month, d, 12, 0, 0)));
    }

    const cells: { iso: string; dayNum: number; isCurrentMonth: boolean }[] = [];
    for (let i = startDow - 1; i >= 0; i--) {
      const prevDt = new Date(year, month, -i, 12, 0, 0);
      cells.push({
        iso: toISODateString(prevDt),
        dayNum: prevDt.getDate(),
        isCurrentMonth: false
      });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = toISODateString(new Date(year, month, d, 12, 0, 0));
      cells.push({ iso, dayNum: d, isCurrentMonth: true });
    }
    let trailingDay = 1;
    while (cells.length % 7 !== 0 || cells.length < 35) {
      const nextDt = new Date(year, month + 1, trailingDay, 12, 0, 0);
      cells.push({
        iso: toISODateString(nextDt),
        dayNum: nextDt.getDate(),
        isCurrentMonth: false
      });
      trailingDay += 1;
    }

    const isViewingCurrentMonth =
      year === todayObj.getFullYear() && month === todayObj.getMonth();

    return {
      year,
      month,
      monthShortLabel: MESES_NOMES[month],
      monthLabel: `${MESES_NOMES[month]} de ${year}`,
      isViewingCurrentMonth,
      allMonthDaysISO,
      cells
    };
  }, [cursorDateISO]);

  const filteredItems = React.useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return (items || []).filter((item) => {
      if (!q) return true;
      const t = String(getTitle(item) || '').toLowerCase();
      const s = String(getSubtitle ? getSubtitle(item) : '').toLowerCase();
      const b = String(getBadge ? getBadge(item)?.text : '').toLowerCase();
      const d = String(getDateISO(item) || '').toLowerCase();
      return t.includes(q) || s.includes(q) || b.includes(q) || d.includes(q);
    });
  }, [items, searchTerm, getTitle, getSubtitle, getBadge, getDateISO]);

  const itemsByDateMap = React.useMemo(() => {
    const map: Record<string, T[]> = {};
    filteredItems.forEach((it) => {
      const rawDate = String(getDateISO(it) || '').split('T')[0];
      if (!rawDate) return;
      if (!map[rawDate]) map[rawDate] = [];
      map[rawDate].push(it);
    });
    return map;
  }, [filteredItems, getDateISO]);

  const datasParaLista = React.useMemo(() => {
    const weekISOs = diasDaSemanaAtiva.map((d) => d.iso);
    const monthISOs = dadosMesAtivo.allMonthDaysISO;

    if (mostrarDiasEmBranco) {
      if (escopoPeriodoLista === 'semana') return weekISOs;
      return monthISOs;
    }

    const todasDatasComItens = Object.keys(itemsByDateMap).sort((a, b) => b.localeCompare(a));
    if (escopoPeriodoLista === 'semana') {
      const setSem = new Set(weekISOs);
      return todasDatasComItens.filter((d) => setSem.has(d));
    }
    if (escopoPeriodoLista === 'mes') {
      const prefix = `${dadosMesAtivo.year}-${String(dadosMesAtivo.month + 1).padStart(2, '0')}`;
      return todasDatasComItens.filter((d) => d.startsWith(prefix));
    }
    return todasDatasComItens;
  }, [
    mostrarDiasEmBranco,
    escopoPeriodoLista,
    diasDaSemanaAtiva,
    dadosMesAtivo,
    itemsByDateMap
  ]);

  const selectedDayItems = itemsByDateMap[cursorDateISO] || [];
  const selectedDayDateObj = parseISODateSafe(cursorDateISO);
  const selectedDayDowLabel = DIAS_SEMANA_EXPLORER[selectedDayDateObj.getDay()]?.longo || '';
  const hasActiveFilters =
    Boolean(searchTerm.trim()) ||
    criteriaFilters.some((cf) =>
      cf.multiSelect
        ? Boolean(cf.selectedValues && cf.selectedValues.length > 0)
        : cf.value !== 'TODOS' && cf.value !== 'todos' && cf.value !== '0' && cf.value !== ''
    );

  return (
    <div className={`bg-[#12161F] border ${theme.containerBorder} rounded-xl overflow-hidden space-y-0 relative w-full max-w-full`}>
      <div className={`px-2.5 sm:px-4 py-2.5 sm:py-3 border-b ${theme.headerAccentBar} bg-[#0E1117] flex flex-col gap-2.5`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <button
              type="button"
              onClick={() => (viewMode === 'kanban_semana' ? stepDays(-7) : stepMonths(-1))}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.06] cursor-pointer shrink-0"
              title="Período anterior"
              aria-label="Período anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="min-w-0">
              <div className="flex items-baseline gap-1.5">
                <h3 className="text-base sm:text-sm font-bold text-white truncate">
                  {dadosMesAtivo.monthShortLabel}
                </h3>
                <span className={`text-xs font-mono shrink-0 ${theme.accentText}`}>
                  {dadosMesAtivo.year}
                </span>
              </div>
              <div className="hidden sm:block text-[11px] text-slate-400 truncate">
                {title}
              </div>
            </div>

            <button
              type="button"
              onClick={() => (viewMode === 'kanban_semana' ? stepDays(7) : stepMonths(1))}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.06] cursor-pointer shrink-0"
              title="Próximo período"
              aria-label="Próximo período"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setMobileFiltersOpen((prev) => !prev)}
              className={`sm:hidden p-2 rounded-lg border text-xs inline-flex items-center justify-center cursor-pointer transition-colors ${
                mobileFiltersOpen || hasActiveFilters
                  ? theme.filterActiveBtn
                  : 'bg-[#181D28] border-white/[0.08] text-slate-300'
              }`}
              title="Buscar e filtrar"
              aria-label="Buscar e filtrar"
            >
              <Search className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleJumpToToday}
              className={`h-8 min-w-[34px] px-2.5 rounded-lg border text-xs font-mono font-bold tabular-nums inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                cursorDateISO === todayISO ? theme.todayJumpBtnActive : theme.todayJumpBtn
              }`}
              title="Voltar para hoje"
              aria-label={`Voltar para hoje (dia ${todayDayNum})`}
            >
              <span>{todayDayNum}</span>
              <span className="hidden sm:inline font-sans font-semibold">Hoje</span>
            </button>

            <div className="inline-flex items-center p-0.5 rounded-lg bg-[#181D28] border border-white/[0.08]">
              <button
                type="button"
                onClick={() => setViewMode('calendario_mes')}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                  viewMode === 'calendario_mes'
                    ? theme.activeBtn
                    : 'text-slate-300 hover:text-white'
                }`}
                title="Calendário Mensal"
              >
                <Calendar className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Mês</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('kanban_semana')}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                  viewMode === 'kanban_semana'
                    ? theme.activeBtn
                    : 'text-slate-300 hover:text-white'
                }`}
                title="Visualização Semanal"
              >
                <Columns className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Semana</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('lista')}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                  viewMode === 'lista'
                    ? theme.activeBtn
                    : 'text-slate-300 hover:text-white'
                }`}
                title="Visualização em Lista"
              >
                <ListIcon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Lista</span>
              </button>
            </div>

            <input
              type="date"
              value={cursorDateISO}
              onChange={(e) => e.target.value && updateCursorDate(e.target.value)}
              className="hidden lg:block px-2.5 py-1.5 bg-[#12161F] border border-white/[0.1] rounded-lg text-xs font-mono text-slate-100"
            />

            {onCreateAtDate && (
              <button
                type="button"
                onClick={() => onCreateAtDate(cursorDateISO)}
                className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${theme.primaryCta}`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{createButtonLabel}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      <div
        className={`${
          mobileFiltersOpen ? 'flex' : 'hidden sm:flex'
        } px-3 sm:px-4 py-2.5 bg-[#0E1117]/80 border-b border-white/[0.08] flex-wrap items-center justify-between gap-2`}
      >
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
          <div className="relative flex-1 min-w-[160px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filtrar por texto, pessoa, status..."
              className="w-full pl-8 pr-3 py-1.5 bg-[#12161F] border border-white/[0.1] rounded-lg text-xs text-slate-100"
            />
          </div>

          {criteriaFilters.map((cf) => {
            if (cf.multiSelect && cf.onMultiChange) {
              const nonAllOptions = cf.options.filter((o) => o.value !== 'TODOS');
              const currentVals = cf.selectedValues || [];
              const allSelected =
                currentVals.length === 0 || currentVals.length === nonAllOptions.length;

              const toggleVal = (val: string) => {
                if (currentVals.length === 0) {
                  cf.onMultiChange!([val]);
                } else if (currentVals.includes(val)) {
                  const next = currentVals.filter((v) => v !== val);
                  cf.onMultiChange!(next);
                } else {
                  cf.onMultiChange!([...currentVals, val]);
                }
              };

              return (
                <div
                  key={cf.id}
                  className="flex flex-wrap items-center gap-1.5 bg-[#12161F] border border-white/[0.08] rounded-lg px-2.5 py-1.5"
                >
                  <Filter className="w-3 h-3 text-slate-400 shrink-0" />
                  <span className="text-[10px] font-mono uppercase text-slate-300 font-semibold mr-1">
                    {cf.label}:
                  </span>
                  <label className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#181D28] border border-white/[0.08] text-[10px] text-slate-200 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={() => cf.onMultiChange!([])}
                      className="w-3 h-3 accent-[#10B981] rounded cursor-pointer"
                    />
                    <span>Todos</span>
                  </label>
                  {nonAllOptions.map((opt) => {
                    const isChecked = !allSelected && currentVals.includes(opt.value);
                    return (
                      <label
                        key={opt.value}
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] cursor-pointer select-none transition-colors ${
                          isChecked
                            ? 'bg-[#10B981]/20 border-[#10B981]/50 text-emerald-200 font-semibold'
                            : 'bg-[#181D28]/60 border-white/[0.08] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleVal(opt.value)}
                          className="w-3 h-3 accent-[#10B981] rounded cursor-pointer"
                        />
                        <span>{opt.label}</span>
                      </label>
                    );
                  })}
                </div>
              );
            }

            return (
              <div key={cf.id} className="inline-flex items-center gap-1.5">
                <span className="text-[11px] text-slate-400 font-medium">{cf.label}:</span>
                <select
                  value={cf.value}
                  onChange={(e) => cf.onChange(e.target.value)}
                  className="px-2.5 py-1.5 bg-[#12161F] border border-white/[0.1] rounded-lg text-xs text-slate-100"
                >
                  {cf.options.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {viewMode === 'lista' && (
            <>
              <div className="inline-flex items-center rounded-lg bg-[#12161F] border border-white/[0.08] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setEscopoPeriodoLista('semana')}
                  className={`px-2 py-1 rounded cursor-pointer ${
                    escopoPeriodoLista === 'semana'
                      ? 'bg-[#10B981] text-slate-950 font-bold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Semana
                </button>
                <button
                  type="button"
                  onClick={() => setEscopoPeriodoLista('mes')}
                  className={`px-2 py-1 rounded cursor-pointer ${
                    escopoPeriodoLista === 'mes'
                      ? 'bg-[#10B981] text-slate-950 font-bold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Mês
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEscopoPeriodoLista('todos');
                    setMostrarDiasEmBranco(false);
                  }}
                  className={`px-2 py-1 rounded cursor-pointer ${
                    escopoPeriodoLista === 'todos'
                      ? 'bg-[#10B981] text-slate-950 font-bold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Tudo
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  const next = !mostrarDiasEmBranco;
                  setMostrarDiasEmBranco(next);
                  if (next && escopoPeriodoLista === 'todos') {
                    setEscopoPeriodoLista('mes');
                  }
                }}
                className={`px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  mostrarDiasEmBranco
                    ? 'bg-[#10B981]/20 border-[#10B981] text-[#10B981]'
                    : 'bg-[#12161F] border-white/[0.08] text-slate-400 hover:text-slate-200'
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>Ver dias em branco</span>
              </button>
            </>
          )}

          <input
            type="date"
            value={cursorDateISO}
            onChange={(e) => e.target.value && updateCursorDate(e.target.value)}
            className="lg:hidden px-2 py-1 bg-[#12161F] border border-white/[0.1] rounded-lg text-xs font-mono text-slate-100"
          />

          <span className="hidden md:inline text-[11px] font-mono text-slate-400">
            {viewMode === 'kanban_semana'
              ? `Semana: ${formatDateBR(diasDaSemanaAtiva[0].iso)} a ${formatDateBR(diasDaSemanaAtiva[6].iso)}`
              : dadosMesAtivo.monthLabel}
          </span>
        </div>
      </div>

      {viewMode === 'lista' && (
        <div className="divide-y divide-white/[0.06] max-h-[620px] overflow-y-auto">
          {datasParaLista.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400 space-y-2">
              <div>{emptyListMessage}</div>
              <button
                type="button"
                onClick={() => {
                  setEscopoPeriodoLista('todos');
                  setMostrarDiasEmBranco(true);
                }}
                className="px-3 py-1.5 rounded-lg bg-[#181D28] text-emerald-300 text-xs font-semibold cursor-pointer"
              >
                Mostrar Todos os Períodos / Dias em Branco
              </button>
            </div>
          ) : (
            datasParaLista.map((dateISO) => {
              const dayItems = itemsByDateMap[dateISO] || [];
              const dtObj = parseISODateSafe(dateISO);
              const dowLabel = DIAS_SEMANA_EXPLORER[dtObj.getDay()]?.longo || '';
              const isToday = dateISO === todayISO;

              if (dayItems.length === 0) {
                return (
                  <div
                    key={dateISO}
                    onClick={() => onCreateAtDate && onCreateAtDate(dateISO)}
                    className="px-4 py-2.5 bg-[#0E1117]/70 hover:bg-white/[0.03] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono text-xs text-slate-500">
                        {formatDateBR(dateISO)}
                      </span>
                      <span className="text-xs text-slate-500 truncate">{dowLabel}</span>
                      <span className="text-[11px] italic text-slate-500 hidden sm:inline">
                        — Sem lançamentos
                      </span>
                    </div>
                    {onCreateAtDate && (
                      <span className="text-[11px] font-mono text-[#10B981] shrink-0">
                        + Lançar
                      </span>
                    )}
                  </div>
                );
              }

              return (
                <div key={dateISO} className="bg-[#12161F]">
                  <div className="px-3 sm:px-4 py-2 bg-[#0E1117] border-b border-white/[0.06] flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-200">
                        {formatDateBR(dateISO)}
                      </span>
                      <span className="text-slate-400">· {dowLabel}</span>
                      {isToday && (
                        <span className="text-[10px] font-mono uppercase text-[#10B981] font-bold">
                          • HOJE
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-[11px] font-mono text-slate-400">
                        {dayItems.length}
                      </span>
                      {onCreateAtDate && (
                        <button
                          type="button"
                          onClick={() => onCreateAtDate(dateISO)}
                          className="text-[11px] font-mono text-[#10B981] hover:underline cursor-pointer"
                        >
                          + Adicionar
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="divide-y divide-white/[0.05]">
                    {dayItems.map((it, idx) => {
                      const badge = getBadge ? getBadge(it) : null;
                      const rightMeta = getRightMeta ? getRightMeta(it) : null;
                      return (
                        <div
                          key={idx}
                          onClick={() => onEditItem(it)}
                          className="px-3 sm:px-4 py-3 hover:bg-white/[0.03] transition-colors cursor-pointer flex items-center justify-between gap-3 group"
                          title="Clique para editar este registro"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold text-slate-100 group-hover:text-[#10B981] transition-colors">
                                {getTitle(it)}
                              </span>
                              {badge && (
                                <span
                                  className={`text-[11px] font-mono ${
                                    badge.colorClass || 'text-amber-400'
                                  }`}
                                >
                                  · {badge.text}
                                </span>
                              )}
                            </div>
                            {getSubtitle && (
                              <div className="text-xs text-slate-400 truncate">
                                {getSubtitle(it)}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            {rightMeta && (
                              <span className="text-xs font-mono font-bold text-slate-200 tabular-nums">
                                {rightMeta}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {viewMode === 'kanban_semana' && (
        <div className="p-2.5 sm:p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
            {diasDaSemanaAtiva.map((dia) => {
              const dayItems = itemsByDateMap[dia.iso] || [];
              const isToday = dia.iso === todayISO;
              const isSelected = dia.iso === cursorDateISO;
              return (
                <div
                  key={dia.iso}
                  className={`rounded-xl border flex flex-col min-h-[160px] lg:min-h-[300px] transition-colors ${
                    isToday
                      ? 'bg-[#121B18] border-[#10B981]/50'
                      : isSelected
                      ? 'bg-[#181D28] border-white/20'
                      : 'bg-[#0E1117] border-white/[0.08]'
                  }`}
                >
                  <div
                    onClick={() => updateCursorDate(dia.iso)}
                    className="p-2.5 border-b border-white/[0.06] flex items-center justify-between cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold uppercase text-slate-200">
                        {dia.curto}
                      </span>
                      <span
                        className={`text-[11px] font-mono ${
                          isToday
                            ? 'px-1.5 py-0.5 rounded-full bg-[#10B981] text-[#05100C] font-bold'
                            : 'text-slate-400'
                        }`}
                      >
                        {String(dia.dayNum).padStart(2, '0')}/{String(dia.monthNum).padStart(2, '0')}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-mono text-slate-400">
                        ({dayItems.length})
                      </span>
                      {onCreateAtDate && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onCreateAtDate(dia.iso);
                          }}
                          className="p-1 rounded bg-[#181D28] hover:bg-[#10B981] text-slate-200 hover:text-slate-950 transition-colors cursor-pointer"
                          title={`Adicionar em ${formatDateBR(dia.iso)}`}
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="p-2 space-y-1.5 flex-1 overflow-y-auto max-h-[340px]">
                    {dayItems.length === 0 ? (
                      <div
                        onClick={() => onCreateAtDate && onCreateAtDate(dia.iso)}
                        className="h-20 rounded-lg border border-dashed border-white/[0.08] flex flex-col items-center justify-center text-center p-2 text-[11px] text-slate-500 hover:text-slate-300 cursor-pointer"
                      >
                        <span>Sem registros</span>
                      </div>
                    ) : (
                      dayItems.map((it, idx) => {
                        const badge = getBadge ? getBadge(it) : null;
                        const rightMeta = getRightMeta ? getRightMeta(it) : null;
                        return (
                          <div
                            key={idx}
                            onClick={() => onEditItem(it)}
                            className="p-2 rounded-lg bg-[#181D28] border border-white/[0.08] hover:border-white/25 transition-all cursor-pointer space-y-1 group"
                            title="Clique para editar"
                          >
                            <div className="text-xs font-semibold text-slate-100 group-hover:text-[#10B981] line-clamp-2">
                              {getTitle(it)}
                            </div>
                            {getSubtitle && (
                              <div className="text-[11px] text-slate-400 line-clamp-2">
                                {getSubtitle(it)}
                              </div>
                            )}
                            <div className="pt-1 flex items-center justify-between gap-1 text-[10px] font-mono border-t border-white/[0.06]">
                              <span className={badge?.colorClass || 'text-slate-400'}>
                                {badge?.text || 'Editar'}
                              </span>
                              {rightMeta && (
                                <span className="font-bold text-slate-200">{rightMeta}</span>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {viewMode === 'calendario_mes' && (
        <div className="w-full">
          <div className="grid grid-cols-7 w-full bg-[#0E1117] border-b border-white/[0.08]">
            {DIAS_SEMANA_EXPLORER.map((d) => {
              const isTodayCol = dadosMesAtivo.isViewingCurrentMonth && d.idx === todayDow;
              return (
                <div
                  key={d.idx}
                  className={`py-1.5 sm:py-2 text-center text-[11px] sm:text-xs font-medium relative select-none ${
                    isTodayCol ? theme.todayWeekdayText : 'text-slate-400'
                  }`}
                >
                  <span>{d.curto}</span>
                  {isTodayCol && (
                    <span className={`absolute bottom-0 left-0 right-0 h-[2px] ${theme.todayWeekdayUnderline}`} />
                  )}
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-7 w-full gap-px bg-white/[0.07]">
            {dadosMesAtivo.cells.map((cell) => {
              const dayItems = itemsByDateMap[cell.iso] || [];
              const isToday = cell.iso === todayISO;
              const isSelected = cell.iso === cursorDateISO;
              const maxVisibleChips = 5;
              const visibleItems = dayItems.slice(0, maxVisibleChips);
              const overflowCount = Math.max(0, dayItems.length - maxVisibleChips);

              return (
                <div
                  key={cell.iso}
                  onClick={() => updateCursorDate(cell.iso)}
                  className={`min-w-0 overflow-hidden min-h-[92px] sm:min-h-[122px] p-[2px] sm:p-1.5 flex flex-col cursor-pointer transition-colors ${
                    !cell.isCurrentMonth
                      ? 'bg-[#0C0F16]'
                      : isSelected
                      ? theme.selectedCellBg
                      : 'bg-[#12161F] hover:bg-[#161B26]'
                  }`}
                >
                  <div className="flex items-center justify-center sm:justify-between mb-1 shrink-0">
                    {isToday ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleJumpToToday();
                        }}
                        title="Voltar para hoje"
                        className={`inline-flex items-center justify-center leading-none text-[11px] sm:text-xs rounded-full px-2 py-[3px] min-w-[24px] cursor-pointer transition-transform active:scale-95 ${theme.todayCellPill}`}
                      >
                        {cell.dayNum}
                      </button>
                    ) : (
                      <span
                        className={`inline-flex items-center justify-center leading-none text-[11px] sm:text-xs font-semibold transition-colors ${
                          isSelected
                            ? 'bg-white/15 text-white rounded-full px-1.5 py-[3px] min-w-[22px]'
                            : cell.isCurrentMonth
                            ? 'text-slate-200 py-[2px]'
                            : 'text-slate-500 py-[2px]'
                        }`}
                      >
                        {cell.dayNum}
                      </span>
                    )}

                    {onCreateAtDate && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onCreateAtDate(cell.iso);
                        }}
                        className="hidden sm:inline-flex items-center justify-center w-5 h-5 rounded text-slate-500 hover:text-[#10B981] hover:bg-white/[0.06] text-xs font-mono cursor-pointer"
                        title={`Novo registro em ${formatDateBR(cell.iso)}`}
                      >
                        +
                      </button>
                    )}
                  </div>

                  <div className="space-y-[2px] sm:space-y-1 flex-1 min-w-0 overflow-hidden">
                    {visibleItems.map((it, idx) => {
                      const badge = getBadge ? getBadge(it) : null;
                      const chipTone = resolveCalendarChipTone(badge?.colorClass, idx);
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditItem(it);
                          }}
                          className={`w-full max-w-full block text-left px-1 sm:px-1.5 py-[1.5px] sm:py-[2px] rounded-[3px] text-[9px] sm:text-[10.5px] font-semibold leading-[1.2] truncate cursor-pointer transition-opacity hover:opacity-90 ${chipTone}`}
                          title={`${getTitle(it)}${badge?.text ? ` (${badge.text})` : ''}`}
                        >
                          {getTitle(it)}
                        </button>
                      );
                    })}
                    {overflowCount > 0 && (
                      <div className="text-[10px] font-bold text-slate-400 leading-none px-0.5 pt-0.5 tracking-widest">
                        •••
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="border-t border-white/[0.08] bg-[#0E1117] px-3 sm:px-4 py-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white flex items-center gap-2">
                  <span>{formatDateBR(cursorDateISO)}</span>
                  <span className="text-slate-400 font-normal">· {selectedDayDowLabel}</span>
                  {cursorDateISO === todayISO && (
                    <span className={`text-[10px] font-mono font-bold ${theme.selectedDayTag}`}>HOJE</span>
                  )}
                </div>
                <div className="text-[11px] text-slate-400">
                  {selectedDayItems.length === 0
                    ? 'Nenhum registro nesta data'
                    : `${selectedDayItems.length} ${
                        selectedDayItems.length === 1 ? 'registro' : 'registros'
                      }`}
                </div>
              </div>

              {onCreateAtDate && (
                <button
                  type="button"
                  onClick={() => onCreateAtDate(cursorDateISO)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 transition-colors ${theme.primaryCta}`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{createButtonLabel}</span>
                </button>
              )}
            </div>

            {selectedDayItems.length > 0 && (
              <div className="divide-y divide-white/[0.06] rounded-lg bg-[#12161F] border border-white/[0.08] overflow-hidden">
                {selectedDayItems.map((it, idx) => {
                  const badge = getBadge ? getBadge(it) : null;
                  const rightMeta = getRightMeta ? getRightMeta(it) : null;
                  const chipTone = resolveCalendarChipTone(badge?.colorClass, idx);
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => onEditItem(it)}
                      className="w-full text-left px-3 py-2.5 hover:bg-white/[0.04] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <span className={`w-1.5 self-stretch rounded-full shrink-0 ${chipTone}`} />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-white truncate">
                            {getTitle(it)}
                          </div>
                          {getSubtitle && (
                            <div className="text-[11px] text-slate-400 truncate">
                              {getSubtitle(it)}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="text-right shrink-0 space-y-0.5">
                        {badge?.text && (
                          <div className={`text-[10px] font-mono font-semibold ${badge.colorClass || 'text-slate-300'}`}>
                            {badge.text}
                          </div>
                        )}
                        {rightMeta && (
                          <div className="text-[11px] font-mono text-slate-300">{rightMeta}</div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {onCreateAtDate && (
            <button
              type="button"
              onClick={() => onCreateAtDate(cursorDateISO)}
              className={`sm:hidden fixed bottom-5 right-5 z-40 w-14 h-14 rounded-2xl shadow-xl flex items-center justify-center cursor-pointer active:scale-95 transition-transform ${theme.fabBtn}`}
              aria-label={createButtonLabel}
              title={createButtonLabel}
            >
              <Plus className="w-6 h-6 stroke-[2.5]" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export const SYSTEM_SOUND_SLOTS_META: {
  id: SystemSoundSlotId;
  label: string;
  descricao: string;
  defaultSource: SystemSoundSourceId;
  iconeEmoji: string;
}[] = [
  {
    id: 'salvamento',
    label: 'Salvamentos & Cadastros',
    descricao: 'Toca ao salvar registros, configurações, fichas técnicas, escalas e cadastros',
    defaultSource: 'amazonia_flauta',
    iconeEmoji: ''
  },
  {
    id: 'notificacao',
    label: 'Notificações & Avisos',
    descricao: 'Toca ao receber alertas operacionais, confirmações de ações e lembretes',
    defaultSource: 'amazonia_kalimba',
    iconeEmoji: ''
  },
  {
    id: 'erro',
    label: 'Erros, Exclusões & Bloqueios',
    descricao: 'Toca em validações pendentes, exclusões críticas, falhas ou bloqueio de perímetro',
    defaultSource: 'urutau_pio_alerta',
    iconeEmoji: ''
  },
  {
    id: 'mensagem',
    label: 'Mensagens & Chat WhatsApp',
    descricao: 'Toca ao enviar ou receber mensagens de atendimento, comunidade ou mural da equipe',
    defaultSource: 'amazonia_igarape',
    iconeEmoji: ''
  },
  {
    id: 'evento_sse',
    label: 'Eventos em Tempo Real (Sync)',
    descricao: 'Toca quando chega atualização multiplataforma ao vivo de outro dispositivo',
    defaultSource: 'urutau_solar',
    iconeEmoji: ''
  },
  {
    id: 'transicao_voo',
    label: 'Voo do Urutau & Transição de Tela',
    descricao: 'Toca sutilmente quando o Urutau levanta voo entre login, painel, menu e telas',
    defaultSource: 'urutau_voo',
    iconeEmoji: ''
  },
  {
    id: 'login_acesso',
    label: 'Login & Desbloqueio de Turno',
    descricao: 'Toca ao desbloquear sessão com Token WhatsApp ou Senha Argon2id',
    defaultSource: 'urutau_alvorada',
    iconeEmoji: ''
  },
  {
    id: 'alerta_caixa_estoque',
    label: 'Alertas de Caixa & Estoque',
    descricao: 'Toca em sangrias, fechamento de caixa, estoque mínimo ou divergência de CMV',
    defaultSource: 'amazonia_marimba',
    iconeEmoji: ''
  }
];

export const BUILTIN_SYSTEM_SOUNDS_META: {
  id: SystemSoundSourceId;
  label: string;
  resumo: string;
  wavFile?: string;
}[] = [
  {
    id: 'urutau_solar',
    label: 'Urutau Solar',
    resumo: 'Sinal sonoro padrão de evento'
  },
  {
    id: 'urutau_alvorada',
    label: 'Urutau Alvorada',
    resumo: 'Sinal sonoro de acesso'
  },
  {
    id: 'urutau_voo',
    label: 'Urutau Voo',
    resumo: 'Sinal sonoro de transição'
  },
  {
    id: 'urutau_pio_alerta',
    label: 'Urutau Alerta',
    resumo: 'Sinal sonoro de atenção'
  },
  {
    id: 'amazonia_marimba',
    label: 'Amazônia Marimba',
    resumo: 'Sinal sonoro de alerta operacional'
  },
  {
    id: 'amazonia_igarape',
    label: 'Amazônia Igarapé',
    resumo: 'Sinal sonoro de mensagem'
  },
  {
    id: 'amazonia_flauta',
    label: 'Amazônia Flauta',
    resumo: 'Sinal sonoro de salvamento'
  },
  {
    id: 'amazonia_kalimba',
    label: 'Amazônia Kalimba',
    resumo: 'Sinal sonoro de notificação'
  },
  {
    id: 'silencioso',
    label: 'Silencioso (Desativar som neste evento)',
    resumo: 'Não reproduz nenhum som quando este evento ocorrer'
  }
];

export const DEFAULT_SOUND_SYSTEM_CONFIG: SoundSystemConfig = {
  enabled: true,
  masterVolume: 0.75,
  soundPlacements: {
    salvamento: 'amazonia_flauta',
    notificacao: 'amazonia_kalimba',
    erro: 'urutau_pio_alerta',
    mensagem: 'amazonia_igarape',
    evento_sse: 'urutau_solar',
    transicao_voo: 'urutau_voo',
    login_acesso: 'urutau_alvorada',
    alerta_caixa_estoque: 'amazonia_marimba'
  },
  customSounds: []
};

export function playUrutauSystemSound(
  _slot: SystemSoundSlotId,
  _brandConfig?: BrandIdentityConfig,
  _overrideSourceId?: SystemSoundSourceId
) {
  return;
}

export function UrutauSoundStudioSection({
  brandConfig,
  onUpdateBrandConfig
}: {
  brandConfig: BrandIdentityConfig;
  onUpdateBrandConfig: (next: BrandIdentityConfig) => void;
}) {
  const soundCfg: SoundSystemConfig = React.useMemo(
    () => ({
      ...DEFAULT_SOUND_SYSTEM_CONFIG,
      ...(brandConfig.soundConfig || {}),
      soundPlacements: {
        ...DEFAULT_SOUND_SYSTEM_CONFIG.soundPlacements,
        ...(brandConfig.soundConfig?.soundPlacements || {})
      },
      customSounds: brandConfig.soundConfig?.customSounds || []
    }),
    [brandConfig.soundConfig]
  );

  const [recordingSlot, setRecordingSlot] = useState<SystemSoundSlotId | 'galeria' | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const [filterMode, setFilterMode] = useState<'nao_usados' | 'todos'>('todos');
  const [statusFeedback, setStatusFeedback] = useState<string>('');
  const [pendingConfirmAction, setPendingConfirmAction] = useState<{
    titulo: string;
    descricao: string;
    tipo: 'salvar' | 'excluir' | 'redefinir';
    execute: () => void;
  } | null>(null);

  const commitSoundConfig = (nextSoundConfig: SoundSystemConfig, feedbackMsg?: string) => {
    onUpdateBrandConfig({
      ...brandConfig,
      soundConfig: nextSoundConfig
    });
    if (feedbackMsg) {
      setStatusFeedback(feedbackMsg);
      setTimeout(() => setStatusFeedback(''), 3500);
    }
  };

  const handleDirectSlotAudioUpload = (slotId: SystemSoundSlotId, file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const slotMeta = SYSTEM_SOUND_SLOTS_META.find((s) => s.id === slotId);
      const cleanName =
        file.name.replace(/\.[^/.]+$/, '').slice(0, 32) ||
        `Som ${slotMeta?.label || slotId}`;
      const newSoundId = `custom_snd_${Date.now()}`;
      const newCustomItem: CustomSoundItem = {
        id: newSoundId,
        nome: cleanName,
        dataUrl,
        criadoEm: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
      };

      setPendingConfirmAction({
        titulo: 'Confirmar Salvamento de Novo Som Personalizado',
        descricao: `Deseja salvar o áudio "${cleanName}" e aplicá-lo ao evento "${slotMeta?.label || slotId}"?`,
        tipo: 'salvar',
        execute: () => {
          const nextCfg: SoundSystemConfig = {
            ...soundCfg,
            customSounds: [...(soundCfg.customSounds || []), newCustomItem],
            soundPlacements: {
              ...(soundCfg.soundPlacements || {}),
              [slotId]: newSoundId
            }
          };
          commitSoundConfig(
            nextCfg,
            `Som "${cleanName}" salvo e vinculado a "${slotMeta?.label}"!`
          );
          setTimeout(() => {
            playUrutauSystemSound(slotId, { ...brandConfig, soundConfig: nextCfg }, newSoundId);
          }, 120);
        }
      });
    };
    reader.readAsDataURL(file);
  };

  const handleMultiGalleryAudioUpload = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const fileArray = Array.from(files);
    const loaded: CustomSoundItem[] = [];
    let count = 0;

    fileArray.forEach((file, idx) => {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        const cleanName =
          file.name.replace(/\.[^/.]+$/, '').slice(0, 32) || `Áudio Galeria #${idx + 1}`;
        loaded.push({
          id: `custom_snd_${Date.now()}_${idx}`,
          nome: cleanName,
          dataUrl,
          criadoEm: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
        });
        count += 1;
        if (count === fileArray.length) {
          setPendingConfirmAction({
            titulo: 'Confirmar Salvamento na Galeria Sonora',
            descricao: `Deseja salvar ${loaded.length} arquivo(s) de áudio no acervo da Galeria Sonora?`,
            tipo: 'salvar',
            execute: () => {
              commitSoundConfig(
                {
                  ...soundCfg,
                  customSounds: [...(soundCfg.customSounds || []), ...loaded]
                },
                `${loaded.length} som(ns) guardado(s) na Galeria Sonora!`
              );
              playUrutauSystemSound('salvamento', brandConfig);
            }
          });
        }
      };
      reader.readAsDataURL(file);
    });
  };

  const startMicRecording = async (target: SystemSoundSlotId | 'galeria') => {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setStatusFeedback('Navegador sem permissão de microfone neste ambiente. Use o botão + Enviar Som.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recordedChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          recordedChunksRef.current.push(e.data);
        }
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordedChunksRef.current, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = String(reader.result || '');
          const slotMeta =
            target === 'galeria'
              ? null
              : SYSTEM_SOUND_SLOTS_META.find((s) => s.id === target);
          const newId = `custom_mic_${Date.now()}`;
          const nome = slotMeta
            ? `Gravação ${slotMeta.label.split(' ')[0]} (${new Date().toLocaleTimeString('pt-BR', {
                hour: '2-digit',
                minute: '2-digit'
              })})`
            : `Gravação Gestor (${new Date().toLocaleTimeString('pt-BR', {
                hour: '2-digit',
                minute: '2-digit'
              })})`;
          const newCustom: CustomSoundItem = {
            id: newId,
            nome,
            dataUrl,
            criadoEm: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
          };

          setPendingConfirmAction({
            titulo: 'Confirmar Salvamento de Gravação de Áudio',
            descricao: slotMeta
              ? `Deseja salvar a gravação "${nome}" e vinculá-la ao evento "${slotMeta.label}"?`
              : `Deseja salvar a gravação "${nome}" na Galeria Sonora?`,
            tipo: 'salvar',
            execute: () => {
              const nextCfg: SoundSystemConfig = {
                ...soundCfg,
                customSounds: [...(soundCfg.customSounds || []), newCustom],
                soundPlacements:
                  target === 'galeria'
                    ? soundCfg.soundPlacements
                    : {
                        ...(soundCfg.soundPlacements || {}),
                        [target]: newId
                      }
              };
              commitSoundConfig(nextCfg, `Gravação "${nome}" salva com sucesso!`);
              setTimeout(() => {
                playUrutauSystemSound(
                  target === 'galeria' ? 'salvamento' : target,
                  { ...brandConfig, soundConfig: nextCfg },
                  newId
                );
              }, 100);
            }
          });
        };
        reader.readAsDataURL(blob);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingSlot(target);
    } catch {
      setStatusFeedback('Não foi possível acessar o microfone. Use o botão + Enviar Som para subir um arquivo de áudio.');
    }
  };

  const stopMicRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setRecordingSlot(null);
  };

  const activeSlotsBySound = React.useMemo(() => {
    const map: Record<string, string[]> = {};
    SYSTEM_SOUND_SLOTS_META.forEach((slot) => {
      const src = soundCfg.soundPlacements?.[slot.id] || slot.defaultSource;
      if (!map[src]) map[src] = [];
      map[src].push(slot.label);
    });
    return map;
  }, [soundCfg.soundPlacements]);

  const allGallerySounds = React.useMemo(() => {
    const items: {
      id: SystemSoundSourceId;
      nome: string;
      resumo: string;
      isCustom: boolean;
      usedInSlots: string[];
    }[] = [];

    (soundCfg.customSounds || []).forEach((c) => {
      items.push({
        id: c.id,
        nome: c.nome,
        resumo: `Áudio próprio do gestor ${c.criadoEm ? `• enviado às ${c.criadoEm}` : ''}`,
        isCustom: true,
        usedInSlots: activeSlotsBySound[c.id] || []
      });
    });

    BUILTIN_SYSTEM_SOUNDS_META.filter((b) => b.id !== 'silencioso').forEach((b) => {
      items.push({
        id: b.id,
        nome: b.label,
        resumo: b.resumo,
        isCustom: false,
        usedInSlots: activeSlotsBySound[b.id] || []
      });
    });

    return items;
  }, [soundCfg.customSounds, activeSlotsBySound]);

  const visibleGallerySounds =
    filterMode === 'nao_usados'
      ? allGallerySounds.filter((s) => s.usedInSlots.length === 0)
      : allGallerySounds;

  const unusedSoundsCount = allGallerySounds.filter((s) => s.usedInSlots.length === 0).length;

  return (
    <div className="bg-[#0C1117] border border-white/10 rounded-xl p-4 sm:p-5 space-y-5">
      
      {pendingConfirmAction && (
        <div className="fixed inset-0 z-[120] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#091410] border border-[#10B981]/50 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-[#11151C] border border-white/10 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-[#F5B041]" />
              </div>
              <div className="min-w-0 flex-1">
                <span
                  className={`inline-block px-2 py-0.5 rounded text-[10px] font-mono uppercase font-bold mb-1 ${
                    pendingConfirmAction.tipo === 'excluir'
                      ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                      : pendingConfirmAction.tipo === 'redefinir'
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                      : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  }`}
                >
                  {pendingConfirmAction.tipo === 'excluir'
                    ? 'Confirmação de Exclusão'
                    : pendingConfirmAction.tipo === 'redefinir'
                    ? 'Confirmação de Redefinição'
                    : 'Confirmação de Alteração'}
                </span>
                <h4 className="text-sm font-bold text-white">{pendingConfirmAction.titulo}</h4>
                <p className="text-xs text-slate-300 mt-1">{pendingConfirmAction.descricao}</p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                data-no-confirm="true"
                onClick={() => setPendingConfirmAction(null)}
                className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-no-confirm="true"
                onClick={() => {
                  const fn = pendingConfirmAction.execute;
                  setPendingConfirmAction(null);
                  fn();
                }}
                className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                  pendingConfirmAction.tipo === 'excluir'
                    ? 'bg-rose-600 hover:bg-rose-500 text-white'
                    : pendingConfirmAction.tipo === 'redefinir'
                    ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                    : 'bg-[#10B981] hover:bg-emerald-400 text-[#05100C]'
                }`}
              >
                Sim, Confirmar
              </button>
            </div>
          </div>
        </div>
      )}

      
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-[#F59E0B]" />
            <span> Sistema Sonoro Personalizável Urutau (Sons do Gestor & Eventos)</span>
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Escolha ou envie seus próprios sons (MP3, WAV, OGG, M4A ou gravação de voz) para salvamentos, notificações, erros, mensagens, transição de voo e eventos em tempo real.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          
          <button
            type="button"
            data-no-confirm="true"
            onClick={() => {
              const nextEnabled = !soundCfg.enabled;
              commitSoundConfig(
                { ...soundCfg, enabled: nextEnabled },
                nextEnabled ? 'Sistema sonoro ativado!' : 'Sistema sonoro silenciado.'
              );
              if (nextEnabled) {
                playUrutauSystemSound('notificacao', {
                  ...brandConfig,
                  soundConfig: { ...soundCfg, enabled: true }
                });
              }
            }}
            className={`px-3 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              soundCfg.enabled
                ? 'bg-[#10B981]/20 border-[#10B981]/50 text-emerald-300'
                : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
            }`}
          >
            {soundCfg.enabled ? (
              <>
                <Volume2 className="w-3.5 h-3.5" />
                <span>Som Ativo</span>
              </>
            ) : (
              <>
                <VolumeX className="w-3.5 h-3.5" />
                <span>Silenciado</span>
              </>
            )}
          </button>

          
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#131B24] border border-white/10">
            <span className="text-[11px] font-mono text-slate-300">
              Volume: {Math.round((soundCfg.masterVolume ?? 0.75) * 100)}%
            </span>
            <input
              type="range"
              min={5}
              max={100}
              step={5}
              value={Math.round((soundCfg.masterVolume ?? 0.75) * 100)}
              onChange={(e) => {
                const nextVol = Number(e.target.value) / 100;
                commitSoundConfig({ ...soundCfg, masterVolume: nextVol });
              }}
              className="w-20 accent-[#10B981] cursor-pointer"
            />
          </div>

          
          <button
            type="button"
            data-no-confirm="true"
            onClick={() => {
              setPendingConfirmAction({
                titulo: 'Confirmar Redefinição dos Sons Padrão',
                descricao:
                  'Deseja redefinir todos os 8 eventos sonoros para os sons originais da floresta Urutau? (Seus áudios enviados continuarão guardados na Galeria Sonora).',
                tipo: 'redefinir',
                execute: () => {
                  commitSoundConfig(
                    {
                      ...soundCfg,
                      enabled: true,
                      soundPlacements: { ...DEFAULT_SOUND_SYSTEM_CONFIG.soundPlacements }
                    },
                    'Sons redefinidos para o padrão original Urutau!'
                  );
                  playUrutauSystemSound('salvamento', {
                    ...brandConfig,
                    soundConfig: {
                      ...soundCfg,
                      enabled: true,
                      soundPlacements: { ...DEFAULT_SOUND_SYSTEM_CONFIG.soundPlacements }
                    }
                  });
                }
              });
            }}
            className="px-3 py-1.5 rounded-lg bg-[#0B2219] hover:bg-[#113326] border border-[#10B981]/40 text-xs font-semibold text-emerald-300 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Redefinir Sons Padrão</span>
          </button>
        </div>
      </div>

      {statusFeedback && (
        <div className="px-3.5 py-2 rounded-lg bg-[#10B981]/15 border border-[#10B981]/40 text-xs text-emerald-300 font-semibold flex items-center justify-between">
          <span> {statusFeedback}</span>
          <button
            type="button"
            data-no-confirm="true"
            onClick={() => setStatusFeedback('')}
            className="text-emerald-200 hover:text-white text-xs cursor-pointer"
          >
            
          </button>
        </div>
      )}

      
      <div className="p-3.5 rounded-xl bg-[#071712] border border-[#10B981]/35 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
            <Volume2 className="w-3.5 h-3.5 text-[#F59E0B]" />
            <span>Sons do Sistema</span>
          </div>
          <span className="text-[10px] font-mono text-slate-400">
            /public/sons
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {SYSTEM_SOUND_SLOTS_META.map((slot) => {
            const currentSource = soundCfg.soundPlacements?.[slot.id] || slot.defaultSource;
            return (
              <div
                key={slot.id}
                className="p-2.5 rounded-lg bg-[#09120E] border border-white/10 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white truncate">{slot.label}</span>
                  <select
                    value={currentSource}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      commitSoundConfig({
                        ...soundCfg,
                        soundPlacements: {
                          ...(soundCfg.soundPlacements || {}),
                          [slot.id]: nextVal
                        }
                      });
                    }}
                    className="px-2 py-1 rounded bg-[#05100C] border border-white/15 text-[10px] text-emerald-300"
                  >
                    {BUILTIN_SYSTEM_SOUNDS_META.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label}
                      </option>
                    ))}
                    {(soundCfg.customSounds || []).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nome}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-1.5">
                  <label className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-[10px] text-slate-300 cursor-pointer">
                    Enviar
                    <input
                      type="file"
                      accept="audio/*"
                      onChange={(e) => handleDirectSlotAudioUpload(slot.id, e.target.files?.[0])}
                      className="hidden"
                    />
                  </label>
                  {recordingSlot === slot.id ? (
                    <button
                      type="button"
                      onClick={stopMicRecording}
                      className="px-2 py-1 rounded bg-rose-500/20 text-rose-300 text-[10px] cursor-pointer"
                    >
                      Parar ({unusedSoundsCount})
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => startMicRecording(slot.id)}
                      className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-slate-300 text-[10px] cursor-pointer"
                    >
                      Gravar
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {visibleGallerySounds.length > 0 && (
          <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
            <span className="text-[10px] text-slate-400">
              Sons na galeria: {visibleGallerySounds.length}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFilterMode(filterMode === 'todos' ? 'nao_usados' : 'todos')}
                className="px-2 py-1 rounded bg-white/5 text-[10px] text-slate-300 cursor-pointer"
              >
                {filterMode === 'todos' ? 'Ver não usados' : 'Ver todos'}
              </button>
              <label className="px-2 py-1 rounded bg-[#10B981]/20 text-[10px] text-emerald-300 cursor-pointer">
                Adicionar Áudios
                <input
                  type="file"
                  accept="audio/*"
                  multiple
                  onChange={(e) => handleMultiGalleryAudioUpload(e.target.files)}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function UrutauGlobalSelectSystem(_props?: {
  onRefreshErp?: () => void | Promise<void>;
}) {
  return null;
}

export interface ValidatedStateEntry {
  sigla: string;
  nome: string;
  cidades: string[];
}

export interface ValidatedCountryEntry {
  codigo: string;
  nome: string;
  estados: ValidatedStateEntry[];
}

export const VALIDATED_LOCATIONS_CATALOG: ValidatedCountryEntry[] = [
  {
    codigo: 'BR',
    nome: 'Brasil',
    estados: [
      { sigla: 'AC', nome: 'Acre', cidades: ['Rio Branco', 'Cruzeiro do Sul', 'Sena Madureira', 'Tarauacá', 'Feijó', 'Brasiléia', 'Epitaciolândia'] },
      { sigla: 'AL', nome: 'Alagoas', cidades: ['Maceió', 'Arapiraca', 'Rio Largo', 'Palmeira dos Índios', 'Marechal Deodoro', 'Penedo', 'Maragogi'] },
      { sigla: 'AP', nome: 'Amapá', cidades: ['Macapá', 'Santana', 'Laranjal do Jari', 'Oiapoque', 'Mazagão', 'Porto Grande'] },
      { sigla: 'AM', nome: 'Amazonas', cidades: ['Manaus', 'Parintins', 'Itacoatiara', 'Manacapuru', 'Coari', 'Tefé', 'Tabatinga', 'Presidente Figueiredo', 'Iranduba'] },
      { sigla: 'BA', nome: 'Bahia', cidades: ['Salvador', 'Feira de Santana', 'Vitória da Conquista', 'Camaçari', 'Juazeiro', 'Itabuna', 'Ilhéus', 'Porto Seguro', 'Lauro de Freitas', 'Barreiras'] },
      { sigla: 'CE', nome: 'Ceará', cidades: ['Fortaleza', 'Caucaia', 'Juazeiro do Norte', 'Maracanaú', 'Sobral', 'Crato', 'Itapipoca', 'Aquiraz', 'Jijoca de Jericoacoara'] },
      { sigla: 'DF', nome: 'Distrito Federal', cidades: ['Brasília', 'Taguatinga', 'Águas Claras', 'Ceilândia', 'Guará', 'Sobradinho', 'Gama'] },
      { sigla: 'ES', nome: 'Espírito Santo', cidades: ['Vitória', 'Vila Velha', 'Serra', 'Cariacica', 'Cachoeiro de Itapemirim', 'Linhares', 'Guarapari', 'Colatina'] },
      { sigla: 'GO', nome: 'Goiás', cidades: ['Goiânia', 'Aparecida de Goiânia', 'Anápolis', 'Rio Verde', 'Luziânia', 'Águas Lindas de Goiás', 'Caldas Novas', 'Pirenópolis'] },
      { sigla: 'MA', nome: 'Maranhão', cidades: ['São Luís', 'Imperatriz', 'São José de Ribamar', 'Timon', 'Caxias', 'Paço do Lumiar', 'Codó', 'Barreirinhas', 'Balsas'] },
      { sigla: 'MT', nome: 'Mato Grosso', cidades: ['Cuiabá', 'Várzea Grande', 'Rondonópolis', 'Sinop', 'Tangará da Serra', 'Sorriso', 'Lucas do Rio Verde', 'Chapada dos Guimarães'] },
      { sigla: 'MS', nome: 'Mato Grosso do Sul', cidades: ['Campo Grande', 'Dourados', 'Três Lagoas', 'Corumbá', 'Ponta Porã', 'Bonito', 'Naviraí'] },
      { sigla: 'MG', nome: 'Minas Gerais', cidades: ['Belo Horizonte', 'Uberlândia', 'Contagem', 'Juiz de Fora', 'Betim', 'Montes Claros', 'Uberaba', 'Poços de Caldas', 'Ouro Preto', 'Tiradentes'] },
      { sigla: 'PA', nome: 'Pará', cidades: ['Belém', 'Ananindeua', 'Santarém', 'Marabá', 'Parauapebas', 'Castanhal', 'Abaetetuba', 'Cametá', 'Marituba', 'Bragança', 'Altamira', 'Tucuruí', 'Paragominas', 'Barcarena', 'Salinópolis', 'Capanema', 'Redenção', 'Itaituba', 'Oriximiná', 'Soure', 'Salvaterra'] },
      { sigla: 'PB', nome: 'Paraíba', cidades: ['João Pessoa', 'Campina Grande', 'Santa Rita', 'Patos', 'Bayeux', 'Sousa', 'Cabedelo', 'Conde'] },
      { sigla: 'PR', nome: 'Paraná', cidades: ['Curitiba', 'Londrina', 'Maringá', 'Ponta Grossa', 'Cascavel', 'São José dos Pinhais', 'Foz do Iguaçu', 'Colombo', 'Guarapuava', 'Paranaguá'] },
      { sigla: 'PE', nome: 'Pernambuco', cidades: ['Recife', 'Jaboatão dos Guararapes', 'Olinda', 'Caruaru', 'Petrolina', 'Paulista', 'Cabo de Santo Agostinho', 'Garanhuns', 'Ipojuca'] },
      { sigla: 'PI', nome: 'Piauí', cidades: ['Teresina', 'Parnaíba', 'Picos', 'Piripiri', 'Floriano', 'Campo Maior', 'Luís Correia'] },
      { sigla: 'RJ', nome: 'Rio de Janeiro', cidades: ['Rio de Janeiro', 'São Gonçalo', 'Duque de Caxias', 'Nova Iguaçu', 'Niterói', 'Belford Roxo', 'Campos dos Goytacazes', 'Petrópolis', 'Volta Redonda', 'Macaé', 'Cabo Frio', 'Armação dos Búzios', 'Paraty', 'Angra dos Reis'] },
      { sigla: 'RN', nome: 'Rio Grande do Norte', cidades: ['Natal', 'Mossoró', 'Parnamirim', 'São Gonçalo do Amarante', 'Macaíba', 'Ceará-Mirim', 'Caicó', 'Tibau do Sul'] },
      { sigla: 'RS', nome: 'Rio Grande do Sul', cidades: ['Porto Alegre', 'Caxias do Sul', 'Canoas', 'Pelotas', 'Santa Maria', 'Gravataí', 'Novo Hamburgo', 'São Leopoldo', 'Passo Fundo', 'Gramado', 'Canela', 'Bento Gonçalves'] },
      { sigla: 'RO', nome: 'Rondônia', cidades: ['Porto Velho', 'Ji-Paraná', 'Ariquemes', 'Vilhena', 'Cacoal', 'Rolim de Moura', 'Guajará-Mirim'] },
      { sigla: 'RR', nome: 'Roraima', cidades: ['Boa Vista', 'Rorainópolis', 'Caracaraí', 'Pacaraima', 'Cantá', 'Alto Alegre'] },
      { sigla: 'SC', nome: 'Santa Catarina', cidades: ['Florianópolis', 'Joinville', 'Blumenau', 'São José', 'Chapecó', 'Itajaí', 'Criciúma', 'Jaraguá do Sul', 'Balneário Camboriú', 'Palhoça', 'Lages'] },
      { sigla: 'SP', nome: 'São Paulo', cidades: ['São Paulo', 'Guarulhos', 'Campinas', 'São Bernardo do Campo', 'Santo André', 'Osasco', 'São José dos Campos', 'Ribeirão Preto', 'Sorocaba', 'Santos', 'Jundiaí', 'Piracicaba', 'Bauru', 'São José do Rio Preto', 'Barueri', 'Campos do Jordão', 'Ubatuba', 'Ilhabela'] },
      { sigla: 'SE', nome: 'Sergipe', cidades: ['Aracaju', 'Nossa Senhora do Socorro', 'Lagarto', 'Itabaiana', 'São Cristóvão', 'Estância'] },
      { sigla: 'TO', nome: 'Tocantins', cidades: ['Palmas', 'Araguaína', 'Gurupi', 'Porto Nacional', 'Paraíso do Tocantins', 'Colinas do Tocantins'] }
    ]
  },
  {
    codigo: 'PT',
    nome: 'Portugal',
    estados: [
      { sigla: 'LIS', nome: 'Lisboa', cidades: ['Lisboa', 'Sintra', 'Cascais', 'Loures', 'Oeiras', 'Amadora', 'Mafra'] },
      { sigla: 'PRT', nome: 'Porto', cidades: ['Porto', 'Vila Nova de Gaia', 'Matosinhos', 'Maia', 'Gondomar', 'Póvoa de Varzim'] },
      { sigla: 'BRG', nome: 'Braga', cidades: ['Braga', 'Guimarães', 'Barcelos', 'Vila Nova de Famalicão'] },
      { sigla: 'FAR', nome: 'Faro (Algarve)', cidades: ['Faro', 'Albufeira', 'Portimão', 'Loulé', 'Lagos', 'Tavira'] },
      { sigla: 'COI', nome: 'Coimbra', cidades: ['Coimbra', 'Figueira da Foz', 'Cantanhede'] }
    ]
  },
  {
    codigo: 'US',
    nome: 'Estados Unidos',
    estados: [
      { sigla: 'FL', nome: 'Florida', cidades: ['Miami', 'Orlando', 'Tampa', 'Jacksonville', 'Fort Lauderdale', 'Boca Raton'] },
      { sigla: 'NY', nome: 'New York', cidades: ['New York', 'Buffalo', 'Rochester', 'Albany', 'Syracuse'] },
      { sigla: 'CA', nome: 'California', cidades: ['Los Angeles', 'San Francisco', 'San Diego', 'San Jose', 'Sacramento'] },
      { sigla: 'TX', nome: 'Texas', cidades: ['Houston', 'Austin', 'Dallas', 'San Antonio', 'Fort Worth'] },
      { sigla: 'MA', nome: 'Massachusetts', cidades: ['Boston', 'Cambridge', 'Worcester', 'Somerville'] }
    ]
  },
  {
    codigo: 'AR',
    nome: 'Argentina',
    estados: [
      { sigla: 'CABA', nome: 'Buenos Aires', cidades: ['Buenos Aires', 'La Plata', 'Mar del Plata', 'Tigre', 'San Isidro'] },
      { sigla: 'COR', nome: 'Córdoba', cidades: ['Córdoba', 'Villa Carlos Paz', 'Río Cuarto'] },
      { sigla: 'MDZ', nome: 'Mendoza', cidades: ['Mendoza', 'San Rafael', 'Godoy Cruz', 'Luján de Cuyo'] },
      { sigla: 'SF', nome: 'Santa Fe', cidades: ['Rosario', 'Santa Fe', 'Rafaela'] }
    ]
  },
  {
    codigo: 'UY',
    nome: 'Uruguai',
    estados: [
      { sigla: 'MVD', nome: 'Montevidéu', cidades: ['Montevidéu', 'Ciudad de la Costa'] },
      { sigla: 'MAL', nome: 'Maldonado', cidades: ['Punta del Este', 'Maldonado', 'Piriápolis', 'José Ignacio'] },
      { sigla: 'COL', nome: 'Colonia', cidades: ['Colonia del Sacramento', 'Carmelo'] }
    ]
  },
  {
    codigo: 'PY',
    nome: 'Paraguai',
    estados: [
      { sigla: 'ASU', nome: 'Assunção', cidades: ['Assunção', 'Luque', 'San Lorenzo', 'Lambaré'] },
      { sigla: 'AAP', nome: 'Alto Paraná', cidades: ['Ciudad del Este', 'Hernandarias', 'Presidente Franco'] },
      { sigla: 'ITA', nome: 'Itapúa', cidades: ['Encarnación', 'Hohenau'] }
    ]
  }
];

const ibgeCitiesCache: Record<string, string[]> = {};

function parseFormattedCityStateCountry(rawValue: string): {
  countryCode: string;
  stateSigla: string;
  cityName: string;
} {
  const clean = String(rawValue || '').trim();
  if (!clean) {
    return { countryCode: 'BR', stateSigla: 'PA', cityName: 'Belém' };
  }

  const parts = clean.split(' - ').map((s) => s.trim());
  if (parts.length >= 2) {
    const rawCity = parts[0];
    const rightPart = parts[1];
    const countryMatch = rightPart.match(/^([A-Z0-9]+)\s*\(([A-Z]{2})\)$/i);
    if (countryMatch) {
      const st = countryMatch[1].toUpperCase();
      const ct = countryMatch[2].toUpperCase();
      const foundCountry = VALIDATED_LOCATIONS_CATALOG.find((c) => c.codigo === ct);
      if (foundCountry) {
        const foundState =
          foundCountry.estados.find((e) => e.sigla.toUpperCase() === st) || foundCountry.estados[0];
        return {
          countryCode: foundCountry.codigo,
          stateSigla: foundState.sigla,
          cityName: rawCity || foundState.cidades[0]
        };
      }
    }

    const stUpper = rightPart.toUpperCase();
    for (const country of VALIDATED_LOCATIONS_CATALOG) {
      const stObj = country.estados.find(
        (e) => e.sigla.toUpperCase() === stUpper || e.nome.toLowerCase() === rightPart.toLowerCase()
      );
      if (stObj) {
        return {
          countryCode: country.codigo,
          stateSigla: stObj.sigla,
          cityName: rawCity || stObj.cidades[0]
        };
      }
    }
  }

  for (const country of VALIDATED_LOCATIONS_CATALOG) {
    for (const st of country.estados) {
      const matchedCity = st.cidades.find((c) => c.toLowerCase() === clean.toLowerCase());
      if (matchedCity) {
        return {
          countryCode: country.codigo,
          stateSigla: st.sigla,
          cityName: matchedCity
        };
      }
    }
  }

  return { countryCode: 'BR', stateSigla: 'PA', cityName: 'Belém' };
}

function formatValidatedCityStateCountry(
  countryCode: string,
  stateSigla: string,
  cityName: string
): string {
  if (countryCode === 'BR') {
    return `${cityName} - ${stateSigla}`;
  }
  return `${cityName} - ${stateSigla} (${countryCode})`;
}

export function UrutauValidatedCityStateSelector({
  value,
  onChange,
  variant = 'dark'
}: {
  value: string;
  onChange: (formattedCityState: string) => void;
  variant?: 'dark' | 'emerald';
}) {
  const parsed = useMemo(() => parseFormattedCityStateCountry(value), [value]);
  const [countryCode, setCountryCode] = useState<string>(parsed.countryCode);
  const [stateSigla, setStateSigla] = useState<string>(parsed.stateSigla);
  const [cityName, setCityName] = useState<string>(parsed.cityName);
  const [dynamicBrCities, setDynamicBrCities] = useState<string[] | null>(null);

  useEffect(() => {
    const p = parseFormattedCityStateCountry(value);
    setCountryCode(p.countryCode);
    setStateSigla(p.stateSigla);
    setCityName(p.cityName);
  }, [value]);

  const currentCountry = useMemo(
    () =>
      VALIDATED_LOCATIONS_CATALOG.find((c) => c.codigo === countryCode) ||
      VALIDATED_LOCATIONS_CATALOG[0],
    [countryCode]
  );

  const currentState = useMemo(
    () =>
      currentCountry.estados.find((e) => e.sigla === stateSigla) ||
      currentCountry.estados[0],
    [currentCountry, stateSigla]
  );

  useEffect(() => {
    let active = true;
    if (currentCountry.codigo !== 'BR') {
      setDynamicBrCities(null);
      return;
    }
    const uf = currentState.sigla.toUpperCase();
    if (ibgeCitiesCache[uf]) {
      setDynamicBrCities(ibgeCitiesCache[uf]);
      return;
    }
    fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${uf}/municipios?orderBy=nome`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!active || !Array.isArray(json) || json.length === 0) return;
        const names = Array.from(
          new Set(
            json
              .map((item: any) => String(item?.nome || '').trim())
              .filter(Boolean)
          )
        );
        if (names.length > 0) {
          ibgeCitiesCache[uf] = names;
          setDynamicBrCities(names);
        }
      })
      .catch(() => {
        if (active) setDynamicBrCities(null);
      });
    return () => {
      active = false;
    };
  }, [currentCountry.codigo, currentState.sigla]);

  const validatedCities = useMemo(() => {
    const baseCities =
      currentCountry.codigo === 'BR' && dynamicBrCities && dynamicBrCities.length > 0
        ? dynamicBrCities
        : currentState.cidades;
    if (cityName && !baseCities.includes(cityName)) {
      return [cityName, ...baseCities];
    }
    return baseCities;
  }, [currentCountry.codigo, currentState.cidades, dynamicBrCities, cityName]);

  const selectClass =
    variant === 'emerald'
      ? 'w-full px-2.5 py-2.5 rounded-xl bg-[#041417] border border-[#10B981]/35 text-xs text-white focus:outline-none focus:border-[#10B981]'
      : 'w-full px-2.5 py-2 bg-[#0B0D11] border border-slate-800 rounded-lg text-xs text-slate-100 focus:outline-none focus:border-[#10B981]';

  const handleCountryChange = (nextCountryCode: string) => {
    const nextCountry =
      VALIDATED_LOCATIONS_CATALOG.find((c) => c.codigo === nextCountryCode) ||
      VALIDATED_LOCATIONS_CATALOG[0];
    const nextState = nextCountry.estados[0];
    const nextCity = nextState.cidades[0];
    setCountryCode(nextCountry.codigo);
    setStateSigla(nextState.sigla);
    setCityName(nextCity);
    onChange(formatValidatedCityStateCountry(nextCountry.codigo, nextState.sigla, nextCity));
  };

  const handleStateChange = (nextStateSigla: string) => {
    const nextState =
      currentCountry.estados.find((e) => e.sigla === nextStateSigla) ||
      currentCountry.estados[0];
    const cachedList =
      currentCountry.codigo === 'BR' ? ibgeCitiesCache[nextState.sigla] : undefined;
    const nextCity =
      cachedList && cachedList.length > 0
        ? nextState.cidades[0] && cachedList.includes(nextState.cidades[0])
          ? nextState.cidades[0]
          : cachedList[0]
        : nextState.cidades[0];
    setStateSigla(nextState.sigla);
    setCityName(nextCity);
    onChange(formatValidatedCityStateCountry(currentCountry.codigo, nextState.sigla, nextCity));
  };

  const handleCityChange = (nextCityName: string) => {
    setCityName(nextCityName);
    onChange(formatValidatedCityStateCountry(currentCountry.codigo, currentState.sigla, nextCityName));
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
      <div>
        <label className="block text-[10px] font-semibold text-slate-400 mb-1">País</label>
        <select
          value={currentCountry.codigo}
          onChange={(e) => handleCountryChange(e.target.value)}
          className={selectClass}
        >
          {VALIDATED_LOCATIONS_CATALOG.map((c) => (
            <option key={c.codigo} value={c.codigo}>
              {c.nome}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="block text-[10px] font-semibold text-slate-400 mb-1">Estado</label>
        <select
          value={currentState.sigla}
          onChange={(e) => handleStateChange(e.target.value)}
          className={selectClass}
        >
          {currentCountry.estados.map((st) => (
            <option key={st.sigla} value={st.sigla}>
              {st.nome} ({st.sigla})
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="block text-[10px] font-semibold text-slate-400 mb-1">Cidade</label>
        <select
          value={cityName}
          onChange={(e) => handleCityChange(e.target.value)}
          className={selectClass}
        >
          {validatedCities.map((cName) => (
            <option key={cName} value={cName}>
              {cName}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

export const DEFAULT_ADMIN_MASTER_BRIGHTNESS = 45;

export const BACKGROUND_BRIGHTNESS_PRESETS: Array<{
  value: number;
  label: string;
  shortLabel: string;
  desc: string;
}> = [
  {
    value: 10,
    label: 'Igapó Profundo',
    shortLabel: 'Igapó',
    desc: 'Penumbra noturna amazônica em tom petróleo-esmeralda profundo para ambientes com pouca luz'
  },
  {
    value: 45,
    label: 'Noite Amazônica Conforto',
    shortLabel: 'Conforto',
    desc: 'Equilíbrio noturno esmeralda-azulado dessaturado para uso prolongado sem cansar a vista'
  },
  {
    value: 85,
    label: 'Luar na Copa',
    shortLabel: 'Luar Noturno',
    desc: 'Penumbra noturna iluminada pelo luar na copa da floresta com alto contraste de leitura'
  }
];

export function clampBrightness(
  raw: unknown,
  fallback: number = DEFAULT_ADMIN_MASTER_BRIGHTNESS
): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

export function describeBrightnessLevel(val: number): string {
  const b = clampBrightness(val);
  if (b <= 25) return 'Igapó Profundo';
  if (b <= 68) return 'Noite Amazônica Conforto';
  return 'Luar na Copa';
}

function mixRgbHex(
  c1: [number, number, number],
  c2: [number, number, number],
  t: number
): string {
  const clamped = Math.max(0, Math.min(1, t));
  const r = Math.round(c1[0] + (c2[0] - c1[0]) * clamped);
  const g = Math.round(c1[1] + (c2[1] - c1[1]) * clamped);
  const b = Math.round(c1[2] + (c2[2] - c1[2]) * clamped);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b
    .toString(16)
    .padStart(2, '0')}`.toUpperCase();
}

export function applyBackgroundBrightnessToDom(rawBrightness: number): void {
  if (typeof document === 'undefined') return;
  const b = clampBrightness(rawBrightness);
  const root = document.documentElement;
  const t = b / 100;

  const canvasHex = mixRgbHex([6, 13, 16], [16, 30, 36], t);
  const surfaceHex = mixRgbHex([10, 20, 25], [22, 40, 48], t);
  const elevatedHex = mixRgbHex([15, 28, 35], [30, 52, 62], t);
  const recessedHex = mixRgbHex([4, 9, 12], [12, 22, 27], t);
  const inputFocusHex = mixRgbHex([8, 17, 22], [18, 33, 40], t);
  const sidebarHex = mixRgbHex([5, 11, 15], [14, 26, 32], t);
  const borderSubtle = `rgba(148, 184, 198, ${(0.12 + t * 0.09).toFixed(3)})`;
  const borderStrong = `rgba(56, 189, 178, ${(0.19 + t * 0.11).toFixed(3)})`;
  const textPrimary = '#F1F5F9';
  const textSecondary = t >= 0.35 ? '#CBD5E1' : '#B6C5D4';
  const textMuted = t >= 0.35 ? '#8899A8' : '#738696';

  document.body.classList.remove('urutau-theme-claro');

  root.style.setProperty('--urutau-bg-canvas', canvasHex);
  root.style.setProperty('--urutau-bg-surface', surfaceHex);
  root.style.setProperty('--urutau-bg-elevated', elevatedHex);
  root.style.setProperty('--urutau-bg-recessed', recessedHex);
  root.style.setProperty('--urutau-bg-input', recessedHex);
  root.style.setProperty('--urutau-bg-input-focus', inputFocusHex);
  root.style.setProperty('--urutau-bg-sidebar', sidebarHex);
  root.style.setProperty('--urutau-bg-header', sidebarHex);
  root.style.setProperty('--urutau-border-subtle', borderSubtle);
  root.style.setProperty('--urutau-border-strong', borderStrong);
  root.style.setProperty('--urutau-text-primary', textPrimary);
  root.style.setProperty('--urutau-text-secondary', textSecondary);
  root.style.setProperty('--urutau-text-muted', textMuted);

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', canvasHex);
  }
}

export function BackgroundBrightnessControlPanel({
  effectiveBrightness,
  adminMasterBrightness,
  userBrightnessOverride,
  isAdminMaster,
  userName,
  onChangeBrightness,
  compact = false
}: {
  effectiveBrightness: number;
  adminMasterBrightness: number;
  userBrightnessOverride: number | null;
  isAdminMaster: boolean;
  userName?: string;
  onChangeBrightness: (next: number | null) => void;
  compact?: boolean;
}) {
  const safeVal = clampBrightness(effectiveBrightness);
  const safeMaster = clampBrightness(adminMasterBrightness);
  const usingMasterDefault = isAdminMaster || userBrightnessOverride === null || userBrightnessOverride === undefined;

  return (
    <div className={compact ? 'space-y-3' : 'space-y-4'}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5 min-w-0">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-400">
            <Moon className="w-4 h-4 shrink-0 text-emerald-400" />
            <span>Luminosidade Noturna da Floresta</span>
          </div>
          <p className="text-[11px] text-slate-400 leading-snug">
            {isAdminMaster ? (
              <>
                Você está como <strong className="text-slate-100">Admin Master</strong>: o tom noturno escolhido aqui define o{' '}
                <strong className="text-emerald-400">padrão automático de todos os usuários</strong>.
              </>
            ) : usingMasterDefault ? (
              <>
                Usando o <strong className="text-emerald-400">padrão do Admin Master ({safeMaster}%)</strong>. Ajuste abaixo se quiser personalizar para{' '}
                <strong className="text-slate-100">{userName || 'seu usuário'}</strong>.
              </>
            ) : (
              <>
                Luminosidade noturna personalizada ativa para <strong className="text-slate-100">{userName || 'seu usuário'}</strong> ({safeVal}%). O padrão atual do Admin Master é{' '}
                <strong className="text-slate-200">{safeMaster}%</strong>.
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="px-2.5 py-1 rounded-md bg-slate-800 border border-slate-700 text-xs font-mono font-bold text-slate-100 tabular-nums">
            {safeVal}% • {describeBrightnessLevel(safeVal)}
          </span>
          {!isAdminMaster && !usingMasterDefault && (
            <button
              type="button"
              onClick={() => onChangeBrightness(null)}
              className="px-2.5 py-1 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
              title="Voltar a seguir automaticamente o padrão definido pelo Admin Master"
            >
              <RotateCcw className="w-3 h-3 shrink-0" />
              <span>Usar Padrão Admin ({safeMaster}%)</span>
            </button>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center gap-3">
          <span className="text-[10px] font-mono uppercase text-slate-400 shrink-0">Penumbra</span>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={safeVal}
            onChange={(e) => onChangeBrightness(clampBrightness(e.target.value))}
            className="w-full accent-[#10B981] h-2 rounded-lg cursor-pointer"
            aria-label="Ajustar luminosidade noturna do fundo"
          />
          <span className="text-[10px] font-mono uppercase text-slate-400 shrink-0">Luar na Copa</span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {BACKGROUND_BRIGHTNESS_PRESETS.map((preset) => {
          const isSelected = Math.abs(safeVal - preset.value) <= 6;
          return (
            <button
              key={preset.value}
              type="button"
              onClick={() => onChangeBrightness(preset.value)}
              className={`px-2.5 py-2 rounded-lg border text-left transition-all cursor-pointer ${
                isSelected
                  ? 'bg-[#10B981]/20 border-[#10B981] text-slate-100 ring-1 ring-[#10B981]/40'
                  : 'bg-slate-800/70 hover:bg-slate-800 border-slate-700 text-slate-300'
              }`}
              title={preset.desc}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-bold truncate">
                  {compact ? preset.shortLabel : preset.label}
                </span>
                <span className="text-[10px] font-mono font-semibold text-emerald-400 tabular-nums">
                  {preset.value}%
                </span>
              </div>
              {!compact && (
                <div className="text-[10px] text-slate-400 leading-tight mt-0.5 line-clamp-2">
                  {preset.desc}
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}