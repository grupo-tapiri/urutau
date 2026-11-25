import fs from 'fs';
import path from 'path';
import { logBootError, logBootInfo, logBootWarn } from './bootLogger.ts';

const TENANT_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

export const DEFAULT_BASE_STORAGE_DIRS: readonly string[] = [
  '/app/data',
  '/app/backups/tenants',
  '/app/uploads/hot-storage'
];

export interface StorageDirectoryFailure {
  dir: string;
  code: string;
}

export interface StorageInitResult {
  status: 'ok' | 'degraded';
  failedDirs: StorageDirectoryFailure[];
}

export function resolveTenantStoragePath(
  baseDir: string,
  tenantId: string,
  relativePath = ''
): string {
  const normalizedBase = String(baseDir ?? '').trim();
  if (!normalizedBase) {
    throw new Error('INVALID_BASE_DIR: Diretorio base de storage obrigatorio.');
  }

  const normalizedTenant = String(tenantId ?? '');
  if (!normalizedTenant || !TENANT_ID_REGEX.test(normalizedTenant)) {
    throw new Error(
      'INVALID_TENANT_ID: Identificador de tenant invalido; permitido apenas [a-zA-Z0-9_-].'
    );
  }

  const normalizedRelative = String(relativePath ?? '');
  if (normalizedRelative.includes('\0')) {
    throw new Error('PATH_TRAVERSAL_BLOCKED: Caractere nulo nao permitido no caminho.');
  }

  const resolvedBase = path.resolve(normalizedBase);
  const tenantRoot = path.resolve(resolvedBase, normalizedTenant);

  if (!tenantRoot.startsWith(resolvedBase + path.sep)) {
    throw new Error('PATH_TRAVERSAL_BLOCKED: Diretorio raiz do tenant fora do diretorio base.');
  }

  const targetPath = path.resolve(tenantRoot, normalizedRelative);
  if (targetPath !== tenantRoot && !targetPath.startsWith(tenantRoot + path.sep)) {
    throw new Error(
      'PATH_TRAVERSAL_BLOCKED: Caminho solicitado escapa do diretorio isolado do tenant.'
    );
  }

  return targetPath;
}

export async function initializeBaseStorageDirectories(
  dirs?: string[]
): Promise<StorageInitResult> {
  const targetDirs =
    Array.isArray(dirs) && dirs.length > 0
      ? dirs
      : [
          '/app/data',
          String(process.env.TENANT_BACKUP_DIR || '/app/backups/tenants').trim(),
          String(process.env.HOT_STORAGE_DIR || '/app/uploads/hot-storage').trim()
        ];

  const failedDirs: StorageDirectoryFailure[] = [];

  for (const dir of targetDirs) {
    try {
      await fs.promises.mkdir(dir, { recursive: true });
      await fs.promises.access(dir, fs.constants.R_OK | fs.constants.W_OK);
    } catch (err: unknown) {
      const code = String((err as NodeJS.ErrnoException)?.code || 'STORAGE_INIT_ERROR');
      failedDirs.push({ dir, code });
      logBootWarn('storage_init', 'Falha ao inicializar ou validar permissao em diretorio de storage.', {
        details: { dir, code }
      });
    }
  }

  if (failedDirs.length > 0) {
    logBootError(
      'storage_init',
      'Subsistema de storage operando em modo degradado devido a falha de permissao ou acesso.',
      {
        details: { failedCount: failedDirs.length, failedDirs }
      }
    );
    return {
      status: 'degraded',
      failedDirs
    };
  }

  logBootInfo('storage_init', 'Diretorios base de storage validados com permissao de leitura e escrita.', {
    details: { directories: targetDirs }
  });

  return {
    status: 'ok',
    failedDirs: []
  };
}
