import { Router, Request, Response } from 'express';
import { sanitizeString } from './bootLogger.ts';

export type SubsystemName = 'storage' | 'backup_worker';
export type SubsystemState = 'ok' | 'degraded' | 'starting';

export interface SubsystemHealthRecord {
  state: SubsystemState;
  reason?: string;
  updatedAt: string;
}

export type SubsystemsSnapshot = Record<SubsystemName, SubsystemHealthRecord>;

const MAX_HEALTH_DB_TIMEOUT_MS = 3000;

function createInitialSubsystemsState(): SubsystemsSnapshot {
  const now = new Date().toISOString();
  return {
    storage: { state: 'starting', updatedAt: now },
    backup_worker: { state: 'starting', updatedAt: now }
  };
}

let subsystemsState: SubsystemsSnapshot = createInitialSubsystemsState();

export function setSubsystemHealth(
  name: SubsystemName,
  state: SubsystemState,
  reason?: string
): void {
  const record: SubsystemHealthRecord = {
    state,
    updatedAt: new Date().toISOString()
  };
  if (reason && reason.trim()) {
    record.reason = sanitizeString(reason.trim());
  }
  subsystemsState[name] = record;
}

export function getSubsystemsSnapshot(): SubsystemsSnapshot {
  return {
    storage: { ...subsystemsState.storage },
    backup_worker: { ...subsystemsState.backup_worker }
  };
}

export function resetSubsystemsHealth(): void {
  subsystemsState = createInitialSubsystemsState();
}

async function runDbCheckWithTimeout(
  checkDbConnection: () => Promise<boolean>,
  timeoutMs: number
): Promise<boolean> {
  const boundedTimeoutMs = Math.min(Math.max(100, timeoutMs), MAX_HEALTH_DB_TIMEOUT_MS);
  let timer: NodeJS.Timeout | undefined;

  try {
    const result = await Promise.race<boolean>([
      Promise.resolve()
        .then(() => checkDbConnection())
        .then((ok) => Boolean(ok))
        .catch(() => false),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), boundedTimeoutMs);
        timer.unref?.();
      })
    ]);
    return result;
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export function createHealthRouter(
  checkDbConnection: () => Promise<boolean>,
  timeoutMs: number = MAX_HEALTH_DB_TIMEOUT_MS
): Router {
  const router = Router();

  const handleHealthRequest = async (_req: Request, res: Response): Promise<void> => {
    const dbHealthy = await runDbCheckWithTimeout(checkDbConnection, timeoutMs);
    const subsystems = getSubsystemsSnapshot();
    const uptimeSeconds = Math.floor(process.uptime());

    if (!dbHealthy) {
      res.status(503).json({
        status: 'unhealthy',
        database: 'error',
        subsystems,
        uptimeSeconds
      });
      return;
    }

    const allSubsystemsOk =
      subsystems.storage.state === 'ok' && subsystems.backup_worker.state === 'ok';

    res.status(200).json({
      status: allSubsystemsOk ? 'ok' : 'degraded',
      database: 'ok',
      subsystems,
      uptimeSeconds
    });
  };

  router.get('/health', handleHealthRequest);
  router.get('/api/health', handleHealthRequest);

  return router;
}
