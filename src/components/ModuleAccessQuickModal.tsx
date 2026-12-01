import React, { useEffect, useMemo, useState } from 'react';
import { Check, KeyRound, Loader2, Search, X } from 'lucide-react';
import { DEFAULT_TAB_META, ERPCompleteData, TabId } from '../types/erp';
import {
  VisualAvatar,
  isGestorEmpresaUser,
  isSubordinadoDoGestor,
  isSuperAdminUser
} from './UrutauShared';
import {
  requestSensitiveChangeConfirm,
  SensitiveChangeDiffItem
} from './SensitiveChangeConfirm';

const ADMIN_EXCLUSIVE_TABS: TabId[] = ['servidor_ia'];

const GESTOR_GOVERNANCE_TABS: TabId[] = [
  'aprovacoes',
  'permissoes',
  'auditoria',
  'notificacoes',
  'empresas',
  'modulos'
];

const HUB_RELATED_MODULES: Partial<Record<TabId, { id: TabId; label: string }[]>> = {
  cadastros: [
    { id: 'cadastros', label: 'Pessoas' },
    { id: 'equipe', label: 'Equipe' },
    { id: 'empresas', label: 'Empresas' },
    { id: 'unidades', label: 'Unidades' },
    { id: 'setores', label: 'Setores' },
    { id: 'cargos', label: 'Cargos' },
    { id: 'freelancers', label: 'Freelancers' }
  ],
  caixa: [
    { id: 'caixa', label: 'Caixa' },
    { id: 'rateio', label: 'Rateio 10%' }
  ],
  estoque: [
    { id: 'estoque', label: 'Estoque' },
    { id: 'compras', label: 'Compras' }
  ],
  rh: [
    { id: 'rh', label: 'RH & Prontuários' },
    { id: 'selecao', label: 'Seleção' }
  ],
  config: [
    { id: 'config', label: 'Ajustes & Marca' },
    { id: 'auditoria', label: 'Logs & Auditoria' },
    { id: 'notificacoes', label: 'Alertas' }
  ]
};

export interface ResolvedModuleAccess {
  ver: boolean;
  editar: boolean;
  isMaster: boolean;
  escopo: 'todos' | 'subordinados' | 'pessoal';
}

export function resolveUserModuleAccess(user: any, moduleId: TabId): ResolvedModuleAccess {
  if (!user) {
    return { ver: false, editar: false, isMaster: false, escopo: 'todos' };
  }
  const isMaster = isSuperAdminUser(user) || Boolean(user.permissoes_json?.total);
  if (isMaster) {
    return { ver: true, editar: true, isMaster: true, escopo: 'todos' };
  }

  if (ADMIN_EXCLUSIVE_TABS.includes(moduleId)) {
    return { ver: false, editar: false, isMaster: false, escopo: 'todos' };
  }

  const modPerm = user.permissoes_json?.modulos?.[moduleId];
  if (modPerm && (typeof modPerm.ver === 'boolean' || typeof modPerm.editar === 'boolean')) {
    const ver = Boolean(modPerm.ver);
    const editar = ver && Boolean(modPerm.editar);
    const escopo =
      modPerm.escopo === 'subordinados' || modPerm.escopo === 'pessoal' ? modPerm.escopo : 'todos';
    return { ver, editar, isMaster: false, escopo };
  }

  if (GESTOR_GOVERNANCE_TABS.includes(moduleId)) {
    const isGestor = isGestorEmpresaUser(user);
    return { ver: isGestor, editar: isGestor, isMaster: false, escopo: 'todos' };
  }

  if (typeof user.permissoes_json?.[moduleId] === 'boolean') {
    const v = Boolean(user.permissoes_json[moduleId]);
    return { ver: v, editar: v, isMaster: false, escopo: 'todos' };
  }

  return {
    ver: true,
    editar: isGestorEmpresaUser(user),
    isMaster: false,
    escopo: 'todos'
  };
}

function canCallerManagePermissions(caller: any): boolean {
  if (!caller) return false;
  if (isSuperAdminUser(caller)) return true;
  if (isGestorEmpresaUser(caller)) return true;
  return Boolean(
    caller.permissoes_json?.gerenciar_subordinados ||
      caller.permissoes_json?.modulos?.permissoes?.editar ||
      caller.permissoes_json?.modulos?.equipe?.editar
  );
}

function usersShareCompany(a: any, b: any, empresaAtivaId?: number | null): boolean {
  const getEmps = (u: any): number[] => {
    const raw = Array.isArray(u?.empresas_ids)
      ? u.empresas_ids.map(Number).filter((n: number) => n > 0)
      : u?.empresa_id && Number(u.empresa_id) > 0
      ? [Number(u.empresa_id)]
      : [];
    return raw;
  };
  const aEmps = getEmps(a);
  const bEmps = getEmps(b);
  if (aEmps.length > 0 && bEmps.length > 0) {
    return bEmps.some((id) => aEmps.includes(id));
  }
  if (empresaAtivaId && Number(empresaAtivaId) > 0) {
    return bEmps.includes(Number(empresaAtivaId));
  }
  return false;
}

export interface ModuleAccessQuickModalProps {
  open: boolean;
  onClose: () => void;
  activeTab: TabId;
  moduleTitle: string;
  data?: ERPCompleteData | null;
  currentUser?: any;
  onRefresh?: () => Promise<void>;
  onOpenFullPermissions?: () => void;
}

export const ModuleAccessQuickModal: React.FC<ModuleAccessQuickModalProps> = ({
  open,
  onClose,
  activeTab,
  moduleTitle,
  data,
  currentUser,
  onRefresh,
  onOpenFullPermissions
}) => {
  const relatedModules = HUB_RELATED_MODULES[activeTab];
  const [selectedModuleId, setSelectedModuleId] = useState<TabId>(activeTab);
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'com_acesso' | 'editam' | 'todos'>('com_acesso');
  const [savingUserId, setSavingUserId] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [localPermsOverride, setLocalPermsOverride] = useState<Record<number, any>>({});

  useEffect(() => {
    if (open) {
      setSelectedModuleId(activeTab);
      setSearch('');
      setErrorMsg('');
      setLocalPermsOverride({});
    }
  }, [open, activeTab]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const isSuper = isSuperAdminUser(currentUser);
  const callerCanManage = canCallerManagePermissions(currentUser);
  const empresaAtivaId = Number(data?.empresaAtivaId || currentUser?.empresas_ids?.[0] || 0);

  const canEditTargetUser = (target: any): boolean => {
    if (!callerCanManage || !target) return false;
    if (isSuper) {
      // Protect primary Admin Master account (id=1) from accidental lockout
      if (Number(target.id) === 1) return false;
      return true;
    }
    if (isSuperAdminUser(target)) return false;
    if (Number(target.id) === Number(currentUser?.id)) return false;
    if (isSubordinadoDoGestor(currentUser, target, empresaAtivaId)) return true;
    if (
      Boolean(currentUser?.permissoes_json?.modulos?.permissoes?.editar) &&
      usersShareCompany(currentUser, target, empresaAtivaId)
    ) {
      return true;
    }
    return false;
  };

  const scopedUsers = useMemo(() => {
    const rawUsers = Array.isArray(data?.usuarios) ? data.usuarios : [];
    return rawUsers
      .filter((u: any) => {
        if (!u || u.arquivado_legal) return false;
        if (!isSuper && (isSuperAdminUser(u) || Number(u.id) === 1)) return false;
        if (empresaAtivaId > 0) {
          if (isSuperAdminUser(u)) return true;
          const empIds = Array.isArray(u.empresas_ids)
            ? u.empresas_ids.map(Number).filter((n: number) => n > 0)
            : u.empresa_id && Number(u.empresa_id) > 0
            ? [Number(u.empresa_id)]
            : [];
          if (Number(u.id) !== Number(currentUser?.id) && empIds.length > 0 && !empIds.includes(empresaAtivaId)) {
            return false;
          }
          if (!isSuper && Number(u.id) !== Number(currentUser?.id) && empIds.length === 0) {
            return false;
          }
        }
        return true;
      })
      .map((u: any) => {
        const effectiveUser = localPermsOverride[u.id]
          ? { ...u, permissoes_json: localPermsOverride[u.id] }
          : u;
        const access = resolveUserModuleAccess(effectiveUser, selectedModuleId);
        return {
          user: effectiveUser,
          access,
          editable: canEditTargetUser(effectiveUser)
        };
      })
      .sort((a, b) => {
        const score = (x: ResolvedModuleAccess) => (x.editar ? 2 : x.ver ? 1 : 0);
        const diff = score(b.access) - score(a.access);
        if (diff !== 0) return diff;
        return String(a.user.nome || '').localeCompare(String(b.user.nome || ''), 'pt-BR');
      });
  }, [data?.usuarios, empresaAtivaId, isSuper, currentUser, selectedModuleId, localPermsOverride]);

  const counts = useMemo(() => {
    let viewCount = 0;
    let editCount = 0;
    scopedUsers.forEach((entry) => {
      if (entry.access.ver) viewCount += 1;
      if (entry.access.editar) editCount += 1;
    });
    return { total: scopedUsers.length, viewCount, editCount };
  }, [scopedUsers]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedUsers.filter((entry) => {
      if (q) {
        const hay = `${entry.user.nome || ''} ${entry.user.cargo || ''} ${entry.user.tipo || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (filterMode === 'com_acesso') return entry.access.ver;
      if (filterMode === 'editam') return entry.access.editar;
      return true;
    });
  }, [scopedUsers, search, filterMode]);

  const handleToggleAccess = async (targetUser: any, field: 'ver' | 'editar') => {
    if (!canEditTargetUser(targetUser)) return;
    setErrorMsg('');

    const currentAccess = resolveUserModuleAccess(targetUser, selectedModuleId);
    let nextVer = currentAccess.ver;
    let nextEditar = currentAccess.editar;

    if (field === 'ver') {
      nextVer = !currentAccess.ver;
      if (!nextVer) nextEditar = false;
    } else {
      nextEditar = !currentAccess.editar;
      if (nextEditar) nextVer = true;
    }

    const diffItems: SensitiveChangeDiffItem[] = [];
    if (currentAccess.ver !== nextVer) {
      diffItems.push({
        label: 'Visualizar tela',
        before: currentAccess.ver ? 'Permitido' : 'Sem acesso',
        after: nextVer ? 'Permitido' : 'Sem acesso',
        tone: nextVer ? 'grant' : 'revoke'
      });
    }
    if (currentAccess.editar !== nextEditar) {
      diffItems.push({
        label: 'Editar dados',
        before: currentAccess.editar ? 'Pode editar' : 'Bloqueado',
        after: nextEditar ? 'Pode editar' : 'Bloqueado',
        tone: nextEditar ? 'grant' : 'revoke'
      });
    }

    const activeModuleLabelForConfirm =
      relatedModules?.find((m) => m.id === selectedModuleId)?.label ||
      DEFAULT_TAB_META[selectedModuleId]?.label ||
      moduleTitle;

    const confirmed = await requestSensitiveChangeConfirm({
      title: 'Confirmar alteração de permissão',
      targetName: `${targetUser.nome || 'Usuário'} · ${activeModuleLabelForConfirm}`,
      summary:
        'Revise o antes e o depois abaixo antes de aplicar a mudança de acesso.',
      severity: !nextVer ? 'warning' : 'normal',
      changes: diffItems,
      confirmLabel: 'Confirmar e salvar'
    });
    if (!confirmed) return;

    const baseModulos: Record<string, any> = { ...(targetUser.permissoes_json?.modulos || {}) };
    if (targetUser.permissoes_json?.total) {
      (Object.keys(DEFAULT_TAB_META) as TabId[]).forEach((tId) => {
        if (!baseModulos[tId]) {
          baseModulos[tId] = { ver: true, editar: true, escopo: 'todos' };
        }
      });
    }

    const novasPermissoes = {
      ...(targetUser.permissoes_json || {}),
      total: false,
      modulos: {
        ...baseModulos,
        [selectedModuleId]: {
          ver: nextVer,
          editar: nextEditar,
          escopo: currentAccess.escopo || 'todos'
        }
      },
      [selectedModuleId]: nextVer
    };

    const previousOverride = localPermsOverride[targetUser.id];
    setLocalPermsOverride((prev) => ({ ...prev, [targetUser.id]: novasPermissoes }));
    setSavingUserId(Number(targetUser.id));

    try {
      const res = await fetch('/api/acessos/salvar-completo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...targetUser,
          gestor_id: targetUser.gestor_id ?? null,
          escalaFixa: data?.escalaFixa?.[targetUser.id] || [1, 2, 3, 4, 5],
          permissoes: novasPermissoes
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.erro || 'Não foi possível salvar a permissão.');
      }
      if (onRefresh) {
        await onRefresh();
      }
    } catch (err: any) {
      setLocalPermsOverride((prev) => {
        const copy = { ...prev };
        if (previousOverride !== undefined) {
          copy[targetUser.id] = previousOverride;
        } else {
          delete copy[targetUser.id];
        }
        return copy;
      });
      setErrorMsg(err?.message || 'Erro ao atualizar permissão.');
    } finally {
      setSavingUserId(null);
    }
  };

  if (!open) return null;

  const selectedLabel =
    relatedModules?.find((m) => m.id === selectedModuleId)?.label ||
    (selectedModuleId === activeTab ? moduleTitle : DEFAULT_TAB_META[selectedModuleId]?.label || selectedModuleId);

  const canOpenFullPanel =
    Boolean(onOpenFullPermissions) &&
    (isSuper ||
      isGestorEmpresaUser(currentUser) ||
      Boolean(currentUser?.permissoes_json?.modulos?.permissoes?.ver));

  return (
    <div
      className="fixed inset-0 z-[95] penumbra-da-mata-backdrop flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Acessos de ${selectedLabel}`}
    >
      <div
        className="w-full max-w-2xl max-h-[85vh] bg-[#12161F] border border-slate-800 rounded-xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <KeyRound className="w-4 h-4 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white truncate">
                Acessos · {selectedLabel}
              </h2>
              <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                {counts.viewCount} visualizam · {counts.editCount} editam
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] cursor-pointer transition-colors shrink-0"
            aria-label="Fechar janela de acessos"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {relatedModules && relatedModules.length > 1 && (
          <div className="px-4 sm:px-5 pt-2 border-b border-slate-800/80 flex items-center gap-1 overflow-x-auto shrink-0">
            {relatedModules.map((mod) => {
              const active = selectedModuleId === mod.id;
              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => setSelectedModuleId(mod.id)}
                  className={`px-3 py-2 text-xs font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                    active
                      ? 'border-emerald-500 text-white'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {mod.label}
                </button>
              );
            })}
          </div>
        )}

        <div className="px-4 sm:px-5 py-3 border-b border-slate-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar pessoa ou cargo..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-[#0E1117] border border-slate-800 text-slate-100"
            />
          </div>

          <div className="flex items-center gap-1 bg-[#0E1117] p-0.5 rounded-lg border border-slate-800 shrink-0">
            {(
              [
                { id: 'com_acesso', label: `Com acesso (${counts.viewCount})` },
                { id: 'editam', label: `Editam (${counts.editCount})` },
                { id: 'todos', label: `Todos (${counts.total})` }
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilterMode(opt.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors tabular-nums ${
                  filterMode === opt.id
                    ? 'bg-[#181D28] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {errorMsg && (
          <div className="mx-4 sm:mx-5 mt-3 px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 shrink-0">
            {errorMsg}
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-4 sm:px-5">
          {filteredUsers.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-xs text-slate-400">
                {search.trim()
                  ? 'Nenhuma pessoa encontrada com este filtro.'
                  : filterMode === 'editam'
                  ? 'Nenhuma pessoa com permissão de edição nesta funcionalidade.'
                  : 'Nenhuma pessoa com acesso a esta funcionalidade.'}
              </p>
              {filterMode !== 'todos' && counts.total > 0 && (
                <button
                  type="button"
                  onClick={() => setFilterMode('todos')}
                  className="text-xs font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer"
                >
                  Ver todas as pessoas ({counts.total})
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-800/70">
              {filteredUsers.map(({ user, access, editable }) => {
                const isSaving = savingUserId === Number(user.id);
                const isSelf = Number(user.id) === Number(currentUser?.id);

                return (
                  <div
                    key={user.id}
                    className="py-2.5 flex items-center justify-between gap-3 min-h-[52px]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <VisualAvatar
                        name={user.nome}
                        role={user.cargo || user.tipo}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-100 truncate">
                          {user.nome}
                          {isSelf && (
                            <span className="text-[11px] text-emerald-400 font-normal ml-1.5">
                              você
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {user.cargo || user.tipo || 'Colaborador'}
                          {access.isMaster && (
                            <>
                              <span className="mx-1.5 text-slate-600" aria-hidden="true">·</span>
                              <span className="text-amber-300">Acesso total</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {editable ? (
                      <div className="flex items-center gap-2 shrink-0">
                        {isSaving && (
                          <Loader2 className="w-3.5 h-3.5 text-emerald-400 animate-spin shrink-0" />
                        )}
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => handleToggleAccess(user, 'ver')}
                          className={`px-2.5 py-1.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors disabled:opacity-60 ${
                            access.ver
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/20'
                              : 'bg-[#0E1117] border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                          }`}
                          title={access.ver ? 'Remover visualização' : 'Liberar visualização'}
                        >
                          {access.ver && <Check className="w-3 h-3 shrink-0" />}
                          <span>Visualizar</span>
                        </button>

                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => handleToggleAccess(user, 'editar')}
                          className={`px-2.5 py-1.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors disabled:opacity-60 ${
                            access.editar
                              ? 'bg-emerald-500 border-emerald-500 text-[#061014] hover:bg-emerald-400'
                              : 'bg-[#0E1117] border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                          }`}
                          title={access.editar ? 'Remover edição' : 'Liberar edição'}
                        >
                          {access.editar && <Check className="w-3 h-3 shrink-0" />}
                          <span>Editar</span>
                        </button>
                      </div>
                    ) : (
                      <div className="text-[11px] font-medium shrink-0 text-right">
                        {access.editar ? (
                          <span className="text-emerald-400">Visualiza e edita</span>
                        ) : access.ver ? (
                          <span className="text-slate-300">Somente leitura</span>
                        ) : (
                          <span className="text-slate-500">Sem acesso</span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="px-4 sm:px-5 py-3 border-t border-slate-800/80 flex items-center justify-between gap-3 shrink-0">
          <div>
            {canOpenFullPanel ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenFullPermissions?.();
                }}
                className="text-xs font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer"
              >
                Abrir painel completo de Acessos
              </button>
            ) : (
              <span className="text-[11px] text-slate-500">
                Visualização de acessos desta tela
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg bg-[#181D28] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
