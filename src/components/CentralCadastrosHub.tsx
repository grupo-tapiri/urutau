import React, { useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  Building2,
  Layers,
  Network,
  UserPlus,
  Users
} from 'lucide-react';
import { CommonTabProps, SecurityGeofenceTurnoConfig } from '../types/erp';
import { isSuperAdminUser } from './UrutauShared';
import {
  CadastrosPessoasTab,
  EquipeTab,
  SetoresTab,
  UnidadesTab
} from './OperationalTabsPart2';
import { EmpresasTab } from './MultiCompanyTabs';
import { CargosTab } from './CargosTab';

export type CentralCadastrosSection =
  | 'cadastros'
  | 'equipe'
  | 'empresas'
  | 'unidades'
  | 'setores'
  | 'cargos';

interface CentralCadastrosHubProps extends CommonTabProps {
  initialSection?: CentralCadastrosSection;
  securityGeofenceConfig?: SecurityGeofenceTurnoConfig;
  onUpdateSecurityGeofenceConfig?: (cfg: SecurityGeofenceTurnoConfig) => void;
  userGpsLocation?: { latitude: number; longitude: number; accuracy: number; simulated: boolean; label: string };
  onCalibrateGpsToCoords?: (lat: number, lng: number, label: string) => void;
}

export function CentralCadastrosHub({
  initialSection = 'cadastros',
  securityGeofenceConfig,
  onUpdateSecurityGeofenceConfig,
  userGpsLocation,
  onCalibrateGpsToCoords,
  ...commonProps
}: CentralCadastrosHubProps) {
  const { data, currentUser } = commonProps;
  const [section, setSection] = useState<CentralCadastrosSection>(initialSection);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  const counts = useMemo(() => {
    const isSuper = isSuperAdminUser(currentUser);
    const empAtiva = Number(data.empresaAtivaId || currentUser?.empresas_ids?.[0] || 0);

    const equipeCount = (data.usuarios || []).filter((u: any) => {
      if (u.arquivado_legal) return false;
      if (!isSuper && (isSuperAdminUser(u) || Number(u.id) === 1)) return false;
      if (!isSuper && empAtiva > 0) {
        const empIds = Array.isArray(u.empresas_ids)
          ? u.empresas_ids.map(Number).filter((n: number) => n > 0)
          : [];
        if (Number(u.id) !== Number(currentUser?.id) && !empIds.includes(empAtiva)) return false;
      }
      return true;
    }).length;

    const pessoasIds = new Set<string>();
    (data.cadastrosPessoas || []).forEach((c: any) => {
      if (c.arquivado_legal || c.natureza === 'EMPRESA') return;
      if (!isSuper && empAtiva > 0 && c.empresa_id && Number(c.empresa_id) !== empAtiva) return;
      pessoasIds.add(String(c.nome || c.id).trim().toLowerCase());
    });
    (data.usuarios || []).forEach((u: any) => {
      if (u.arquivado_legal) return;
      if (!isSuper && (isSuperAdminUser(u) || Number(u.id) === 1)) return;
      if (!isSuper && empAtiva > 0) {
        const empIds = Array.isArray(u.empresas_ids)
          ? u.empresas_ids.map(Number).filter((n: number) => n > 0)
          : [];
        if (Number(u.id) !== Number(currentUser?.id) && !empIds.includes(empAtiva)) return;
      }
      pessoasIds.add(String(u.nome || u.id).trim().toLowerCase());
    });

    const empresasCount = (data.empresas || []).filter((e: any) => !e.arquivado_legal).length;
    const unidadesCount = (data.unidades || []).filter((u: any) => !u.arquivado_legal).length;
    const setoresCount = (data.setores || []).filter((s: any) => !s.arquivado_legal).length;
    const cargosCount = (data.cargos || []).filter((c: any) => !c.arquivado_legal).length;

    return {
      cadastros: pessoasIds.size,
      equipe: equipeCount,
      empresas: empresasCount,
      unidades: unidadesCount,
      setores: setoresCount,
      cargos: cargosCount
    };
  }, [data, currentUser]);

  const sections: {
    id: CentralCadastrosSection;
    label: string;
    count: number;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'cadastros', label: 'Pessoas', count: counts.cadastros, icon: UserPlus },
    { id: 'equipe', label: 'Equipe', count: counts.equipe, icon: Users },
    { id: 'empresas', label: 'Empresas', count: counts.empresas, icon: Network },
    { id: 'unidades', label: 'Unidades', count: counts.unidades, icon: Building2 },
    { id: 'setores', label: 'Setores', count: counts.setores, icon: Layers },
    { id: 'cargos', label: 'Cargos e Funções', count: counts.cargos, icon: BadgeCheck }
  ];

  return (
    <div className="space-y-4 w-full">
      <nav
        aria-label="Seções da Central de Cadastros"
        className="flex items-center gap-1 overflow-x-auto pb-1 border-b border-slate-800/80"
      >
        {sections.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                active
                  ? 'border-[#10B981] text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-200 hover:border-slate-700'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#10B981]' : 'text-slate-500'}`} />
              <span>{item.label}</span>
              <span className={`font-mono text-[11px] tabular-nums ${active ? 'text-[#10B981]' : 'text-slate-500'}`}>
                {item.count}
              </span>
            </button>
          );
        })}
      </nav>

      <div>
        {section === 'cadastros' && (
          <CadastrosPessoasTab {...commonProps} currentUser={currentUser} />
        )}
        {section === 'equipe' && <EquipeTab {...commonProps} />}
        {section === 'empresas' && <EmpresasTab {...commonProps} />}
        {section === 'unidades' && (
          <UnidadesTab
            {...commonProps}
            securityGeofenceConfig={securityGeofenceConfig}
            onUpdateSecurityGeofenceConfig={onUpdateSecurityGeofenceConfig}
            userGpsLocation={userGpsLocation}
            onCalibrateGpsToCoords={onCalibrateGpsToCoords}
          />
        )}
        {section === 'setores' && <SetoresTab {...commonProps} />}
        {section === 'cargos' && <CargosTab {...commonProps} />}
      </div>
    </div>
  );
}
