import { Express, Request, Response } from 'express';
import { getPostgresEngine } from '../db/postgresEngine.ts';
import { HybridStorageService } from './hybridStorageService.ts';
import { AuthenticatedOperatorContext } from './zeroTrustCommerceService.ts';

export interface EffectiveBrandingPayload {
  companyId: number | null;
  global_logo_url: string;
  global_background_url: string;
  company_logo_url: string;
  company_background_url: string;
  effective_logo_url: string;
  effective_background_url: string;
  updated_at_utc: string;
}

const SAFE_HOT_STORAGE_URL_RE = /^\/uploads\/hot-storage\/[a-zA-Z0-9._-]+\.(?:webp|png|jpg|jpeg)$/i;

export function sanitizeBrandingAssetUrl(raw: unknown): string {
  const val = String(raw ?? '').trim();
  if (!val) return '';
  if (val.includes('..') || val.includes('\\') || val.includes('\0')) {
    return '';
  }
  if (SAFE_HOT_STORAGE_URL_RE.test(val)) {
    return val;
  }
  return '';
}

function isCompanyOwnerOrManager(
  sessao: AuthenticatedOperatorContext | undefined,
  targetCompanyId: number,
  legacyDb: any
): boolean {
  if (!sessao) return false;
  if (sessao.super) return true;

  const belongsToCompany =
    Number(sessao.emp) === targetCompanyId ||
    (Array.isArray(sessao.emps) && sessao.emps.map(Number).includes(targetCompanyId));
  if (!belongsToCompany) return false;

  const userRecord = Array.isArray(legacyDb?.usuarios)
    ? legacyDb.usuarios.find((u: any) => Number(u?.id) === Number(sessao.uid))
    : null;
  const role = String(userRecord?.role || '').trim().toLowerCase();
  const tipo = String(userRecord?.tipo || sessao.tipo || '').trim().toLowerCase();
  const cargo = String(userRecord?.cargo || sessao.cargo || '').trim().toLowerCase();

  return (
    role === 'company_owner' ||
    role === 'admin_master' ||
    tipo.includes('gestor') ||
    tipo.includes('admin') ||
    cargo.includes('propriet') ||
    cargo.includes('empres') ||
    cargo.includes('dono') ||
    cargo.includes('gerente') ||
    cargo.includes('diretor')
  );
}

export async function loadGlobalBranding(legacyDb: any): Promise<{
  global_logo_url: string;
  global_background_url: string;
  updated_at_utc: string;
}> {
  let globalLogo = sanitizeBrandingAssetUrl(legacyDb?.system_settings?.global_logo_url);
  let globalBg = sanitizeBrandingAssetUrl(legacyDb?.system_settings?.global_background_url);
  let updatedAt = String(legacyDb?.system_settings?.updated_at_utc || new Date().toISOString());

  const engine = getPostgresEngine();
  if (engine.isConfigured()) {
    try {
      if (await engine.ensureReady()) {
        const res = await engine.query<{
          global_logo_url: string | null;
          global_background_url: string | null;
          updated_at_utc: Date | string | null;
        }>(
          'SELECT global_logo_url, global_background_url, updated_at_utc FROM system_settings WHERE id = 1 LIMIT 1'
        );
        if (res.rows.length > 0) {
          const row = res.rows[0];
          globalLogo = sanitizeBrandingAssetUrl(row.global_logo_url);
          globalBg = sanitizeBrandingAssetUrl(row.global_background_url);
          if (row.updated_at_utc) {
            updatedAt =
              row.updated_at_utc instanceof Date
                ? row.updated_at_utc.toISOString()
                : String(row.updated_at_utc);
          }
        }
      }
    } catch {}
  }

  return {
    global_logo_url: globalLogo,
    global_background_url: globalBg,
    updated_at_utc: updatedAt
  };
}

export async function loadCompanyBranding(
  companyId: number | null,
  legacyDb: any
): Promise<{
  company_logo_url: string;
  company_background_url: string;
}> {
  if (!companyId || !Number.isInteger(companyId) || companyId <= 0) {
    return { company_logo_url: '', company_background_url: '' };
  }

  const legacyEmp = Array.isArray(legacyDb?.empresas)
    ? legacyDb.empresas.find((e: any) => Number(e?.id) === companyId)
    : null;

  let companyLogo = sanitizeBrandingAssetUrl(legacyEmp?.company_logo_url);
  let companyBg = sanitizeBrandingAssetUrl(legacyEmp?.company_background_url);

  const engine = getPostgresEngine();
  if (engine.isConfigured()) {
    try {
      if (await engine.ensureReady()) {
        const res = await engine.query<{
          company_logo_url: string | null;
          company_background_url: string | null;
        }>(
          'SELECT company_logo_url, company_background_url FROM empresas WHERE id = $1 LIMIT 1',
          [companyId]
        );
        if (res.rows.length > 0) {
          const row = res.rows[0];
          const pgLogo = sanitizeBrandingAssetUrl(row.company_logo_url);
          const pgBg = sanitizeBrandingAssetUrl(row.company_background_url);
          if (row.company_logo_url !== null && row.company_logo_url !== undefined) {
            companyLogo = pgLogo;
          }
          if (row.company_background_url !== null && row.company_background_url !== undefined) {
            companyBg = pgBg;
          }
        }
      }
    } catch {}
  }

  return {
    company_logo_url: companyLogo,
    company_background_url: companyBg
  };
}

export async function resolveEffectiveBranding(
  companyId: number | null,
  legacyDb: any
): Promise<EffectiveBrandingPayload> {
  const [globalCfg, companyCfg] = await Promise.all([
    loadGlobalBranding(legacyDb),
    loadCompanyBranding(companyId, legacyDb)
  ]);

  const effectiveLogo = companyCfg.company_logo_url || globalCfg.global_logo_url || '';
  const effectiveBg = companyCfg.company_background_url || globalCfg.global_background_url || '';

  return {
    companyId,
    global_logo_url: globalCfg.global_logo_url,
    global_background_url: globalCfg.global_background_url,
    company_logo_url: companyCfg.company_logo_url,
    company_background_url: companyCfg.company_background_url,
    effective_logo_url: effectiveLogo,
    effective_background_url: effectiveBg,
    updated_at_utc: globalCfg.updated_at_utc
  };
}

async function persistGlobalBranding(params: {
  global_logo_url?: string;
  global_background_url?: string;
  legacyDb: any;
  saveLegacyDb: () => void;
}): Promise<void> {
  const { legacyDb, saveLegacyDb } = params;
  const current = await loadGlobalBranding(legacyDb);
  const nextLogo =
    params.global_logo_url !== undefined
      ? sanitizeBrandingAssetUrl(params.global_logo_url)
      : current.global_logo_url;
  const nextBg =
    params.global_background_url !== undefined
      ? sanitizeBrandingAssetUrl(params.global_background_url)
      : current.global_background_url;
  const nowIso = new Date().toISOString();

  if (legacyDb) {
    legacyDb.system_settings = {
      ...(legacyDb.system_settings || {}),
      id: 1,
      global_logo_url: nextLogo || null,
      global_background_url: nextBg || null,
      updated_at_utc: nowIso
    };
    saveLegacyDb();
  }

  const engine = getPostgresEngine();
  if (engine.isConfigured()) {
    try {
      if (await engine.ensureReady()) {
        await engine.query(
          `INSERT INTO system_settings (id, global_logo_url, global_background_url, updated_at_utc)
           VALUES (1, $1, $2, NOW())
           ON CONFLICT (id) DO UPDATE SET
             global_logo_url = EXCLUDED.global_logo_url,
             global_background_url = EXCLUDED.global_background_url,
             updated_at_utc = NOW()`,
          [nextLogo || null, nextBg || null]
        );
      }
    } catch {}
  }
}

async function persistCompanyBranding(params: {
  companyId: number;
  company_logo_url?: string;
  company_background_url?: string;
  legacyDb: any;
  saveLegacyDb: () => void;
}): Promise<void> {
  const { companyId, legacyDb, saveLegacyDb } = params;
  const current = await loadCompanyBranding(companyId, legacyDb);
  const nextLogo =
    params.company_logo_url !== undefined
      ? sanitizeBrandingAssetUrl(params.company_logo_url)
      : current.company_logo_url;
  const nextBg =
    params.company_background_url !== undefined
      ? sanitizeBrandingAssetUrl(params.company_background_url)
      : current.company_background_url;

  const legacyEmp = Array.isArray(legacyDb?.empresas)
    ? legacyDb.empresas.find((e: any) => Number(e?.id) === companyId)
    : null;
  if (legacyEmp) {
    legacyEmp.company_logo_url = nextLogo || null;
    legacyEmp.company_background_url = nextBg || null;
    saveLegacyDb();
  }

  const engine = getPostgresEngine();
  if (engine.isConfigured()) {
    try {
      if (await engine.ensureReady()) {
        const empNome = String(legacyEmp?.nome || `Empresa #${companyId}`);
        await engine.query(
          `INSERT INTO empresas (id, nome, company_logo_url, company_background_url)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (id) DO UPDATE SET
             company_logo_url = EXCLUDED.company_logo_url,
             company_background_url = EXCLUDED.company_background_url`,
          [companyId, empNome, nextLogo || null, nextBg || null]
        );
      }
    } catch {}
  }
}

export function registerDynamicBrandingRoutes(deps: {
  app: Express;
  getStorageService: () => HybridStorageService;
  getLegacyDb: () => any;
  saveLegacyDb: () => void;
  registerAuditLog?: (
    usuario: string,
    acao: string,
    detalhes: string,
    ip?: string,
    papel?: string
  ) => Promise<unknown> | unknown;
}): void {
  const { app, getLegacyDb, saveLegacyDb, registerAuditLog } = deps;

  app.get('/api/branding/effective', async (req: Request, res: Response) => {
    try {
      const legacyDb = getLegacyDb();
      const sessao = (req as any).urutauAuthSession as AuthenticatedOperatorContext | undefined;

      let targetCompanyId: number | null = null;
      const queryCompanyId = Number(req.query.companyId || req.query.empresa_id || 0);
      if (Number.isInteger(queryCompanyId) && queryCompanyId > 0) {
        targetCompanyId = queryCompanyId;
      } else if (req.query.slug) {
        const cleanSlug = String(req.query.slug || '')
          .trim()
          .toLowerCase();
        const foundEmp = Array.isArray(legacyDb?.empresas)
          ? legacyDb.empresas.find((e: any) => {
              const sub = String(e?.subdominio || '')
                .trim()
                .toLowerCase();
              return sub && sub === cleanSlug;
            })
          : null;
        if (foundEmp) {
          targetCompanyId = Number(foundEmp.id);
        }
      } else if (sessao && Number.isInteger(Number(sessao.emp)) && Number(sessao.emp) > 0) {
        targetCompanyId = Number(sessao.emp);
      }

      const branding = await resolveEffectiveBranding(targetCompanyId, legacyDb);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, branding });
    } catch (err: any) {
      res.status(500).json({
        ok: false,
        erro: err?.message || 'Erro ao carregar branding dinamico.'
      });
    }
  });

  app.put('/api/branding/global', async (req: Request, res: Response) => {
    try {
      const sessao = (req as any).urutauAuthSession as AuthenticatedOperatorContext | undefined;
      if (!sessao) {
        res.status(401).json({ ok: false, erro: 'Sessao autenticada obrigatoria.' });
        return;
      }
      if (!sessao.super) {
        res.status(403).json({
          ok: false,
          erro: 'Acesso negado: apenas o Admin Master pode alterar o Branding Global do Sistema.'
        });
        return;
      }

      const legacyDb = getLegacyDb();
      const rawLogo = req.body?.global_logo_url;
      const rawBg = req.body?.global_background_url;

      if (rawLogo !== undefined && String(rawLogo || '').trim() && !sanitizeBrandingAssetUrl(rawLogo)) {
        res.status(400).json({
          ok: false,
          erro: 'global_logo_url invalida. Envie a imagem pelo Hot Storage (/uploads/hot-storage/...).'
        });
        return;
      }
      if (rawBg !== undefined && String(rawBg || '').trim() && !sanitizeBrandingAssetUrl(rawBg)) {
        res.status(400).json({
          ok: false,
          erro: 'global_background_url invalida. Envie a imagem pelo Hot Storage (/uploads/hot-storage/...).'
        });
        return;
      }

      await persistGlobalBranding({
        global_logo_url: rawLogo !== undefined ? String(rawLogo || '') : undefined,
        global_background_url: rawBg !== undefined ? String(rawBg || '') : undefined,
        legacyDb,
        saveLegacyDb
      });

      const branding = await resolveEffectiveBranding(sessao.emp || null, legacyDb);
      if (registerAuditLog) {
        await registerAuditLog(
          sessao.nome || 'Admin Master',
          'BRANDING_GLOBAL_ATUALIZADO',
          `Branding global atualizado (logo=${branding.global_logo_url || 'vazio'}, background=${branding.global_background_url || 'vazio'})`,
          req.ip,
          'Admin Master'
        );
      }

      res.json({ ok: true, branding });
    } catch (err: any) {
      res.status(500).json({
        ok: false,
        erro: err?.message || 'Erro ao atualizar branding global.'
      });
    }
  });

  app.put('/api/branding/company/:companyId', async (req: Request, res: Response) => {
    try {
      const sessao = (req as any).urutauAuthSession as AuthenticatedOperatorContext | undefined;
      if (!sessao) {
        res.status(401).json({ ok: false, erro: 'Sessao autenticada obrigatoria.' });
        return;
      }

      const companyId = Number(req.params.companyId);
      if (!Number.isInteger(companyId) || companyId <= 0) {
        res.status(400).json({ ok: false, erro: 'companyId invalido.' });
        return;
      }

      const legacyDb = getLegacyDb();
      if (!isCompanyOwnerOrManager(sessao, companyId, legacyDb)) {
        res.status(403).json({
          ok: false,
          erro: 'Acesso negado: apenas o Proprietario/Gestor da empresa ou Admin Master pode alterar a identidade visual desta unidade.'
        });
        return;
      }

      const rawLogo = req.body?.company_logo_url;
      const rawBg = req.body?.company_background_url;

      if (rawLogo !== undefined && String(rawLogo || '').trim() && !sanitizeBrandingAssetUrl(rawLogo)) {
        res.status(400).json({
          ok: false,
          erro: 'company_logo_url invalida. Envie a imagem pelo Hot Storage (/uploads/hot-storage/...).'
        });
        return;
      }
      if (rawBg !== undefined && String(rawBg || '').trim() && !sanitizeBrandingAssetUrl(rawBg)) {
        res.status(400).json({
          ok: false,
          erro: 'company_background_url invalida. Envie a imagem pelo Hot Storage (/uploads/hot-storage/...).'
        });
        return;
      }

      await persistCompanyBranding({
        companyId,
        company_logo_url: rawLogo !== undefined ? String(rawLogo || '') : undefined,
        company_background_url: rawBg !== undefined ? String(rawBg || '') : undefined,
        legacyDb,
        saveLegacyDb
      });

      const branding = await resolveEffectiveBranding(companyId, legacyDb);
      if (registerAuditLog) {
        await registerAuditLog(
          sessao.nome || `UID ${sessao.uid}`,
          'BRANDING_EMPRESA_ATUALIZADO',
          `Identidade visual da empresa #${companyId} atualizada (logo=${branding.company_logo_url || 'vazio'}, background=${branding.company_background_url || 'vazio'})`,
          req.ip,
          sessao.super ? 'Admin Master' : 'Proprietario'
        );
      }

      res.json({ ok: true, branding });
    } catch (err: any) {
      res.status(500).json({
        ok: false,
        erro: err?.message || 'Erro ao atualizar branding da empresa.'
      });
    }
  });
}
