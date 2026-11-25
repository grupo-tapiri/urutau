import type { Worker } from 'node:worker_threads';
import { logBootError, logBootInfo, logBootWarn } from './bootLogger.ts';
import { setSubsystemHealth } from './healthMonitor.ts';

export type BackupWorkerStarter = () => Worker | null | void | Promise<Worker | null | void>;

function isWorkerLike(value: unknown): value is Worker {
  return Boolean(value && typeof value === 'object' && typeof (value as Worker).on === 'function');
}

export async function launchBackupWorkerSafely(
  startWorkerFn: BackupWorkerStarter
): Promise<Worker | null> {
  try {
    const worker = await startWorkerFn();

    if (!isWorkerLike(worker)) {
      setSubsystemHealth('backup_worker', 'ok', 'disabled_or_not_scheduled');
      logBootInfo('backup_worker', 'Worker de backup nao agendado neste ambiente.');
      return null;
    }

    worker.on('error', (err: Error) => {
      logBootError('backup_worker', 'Erro isolado no worker de backup PostgreSQL.', {
        error: err
      });
      setSubsystemHealth('backup_worker', 'degraded', 'worker_runtime_error');
    });

    worker.on('exit', (code: number) => {
      if (code !== 0) {
        logBootWarn('backup_worker', 'Worker de backup encerrou com codigo diferente de zero.', {
          details: { exitCode: code }
        });
        setSubsystemHealth('backup_worker', 'degraded', `worker_exit_${code}`);
      }
    });

    setSubsystemHealth('backup_worker', 'ok');
    logBootInfo('backup_worker', 'Worker de backup PostgreSQL iniciado sob supervisao isolada.');
    return worker;
  } catch (err: unknown) {
    logBootError(
      'backup_worker',
      'Falha ao iniciar worker de backup; mantendo servidor ERP operacional em modo degradado.',
      { error: err }
    );
    setSubsystemHealth('backup_worker', 'degraded', 'worker_start_failed');
    return null;
  }
}
