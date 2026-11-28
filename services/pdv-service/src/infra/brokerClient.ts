import fs from 'node:fs';
import path from 'node:path';
import type {
  DomainEvent,
  DomainEventName,
  DurableBrokerPort
} from '../../../../packages/shared-events/src/index.ts';

interface TopicBindingsFile {
  queues: string[];
}

/**
 * Cliente independente de Message Broker do pdv-service.
 *
 * Implementa semantica de Topic Exchange + Filas Duraveis por Consumidor (modelo RabbitMQ / Redis Streams):
 * - Quando publica um evento em um topico, grava uma copia duravel em cada fila assinante registrada.
 * - Mesmo que o servico consumidor esteja 100% offline, a mensagem permanece segura em disco na fila dele.
 * - Em producao, basta substituir o transporte interno por `amqplib` (RabbitMQ) ou `ioredis` (Redis Streams)
 *   mantendo exatamente a interface `DurableBrokerPort`.
 */
export class PdvDurableBrokerClient implements DurableBrokerPort {
  private readonly brokerDir: string;
  private readonly pollIntervalMs: number;
  private readonly activeTimers = new Set<ReturnType<typeof setInterval>>();

  constructor(brokerDir: string, pollIntervalMs = 150) {
    this.brokerDir = brokerDir;
    this.pollIntervalMs = pollIntervalMs;
    fs.mkdirSync(path.join(brokerDir, 'bindings'), { recursive: true });
    fs.mkdirSync(path.join(brokerDir, 'queues'), { recursive: true });
    fs.mkdirSync(path.join(brokerDir, 'dlq'), { recursive: true });
  }

  private sanitize(name: string): string {
    return name.replace(/[^a-zA-Z0-9._-]/g, '_');
  }

  private getBindingPath(eventType: string): string {
    return path.join(this.brokerDir, 'bindings', `${this.sanitize(eventType)}.json`);
  }

  private getQueueDir(queueName: string): string {
    return path.join(this.brokerDir, 'queues', this.sanitize(queueName));
  }

  private getDlqDir(queueName: string): string {
    return path.join(this.brokerDir, 'dlq', this.sanitize(queueName));
  }

  /**
   * Declara o binding duravel entre um topico e uma fila (equivalente a `channel.bindQueue` no RabbitMQ).
   * Pode ser provisionado previamente na topologia do broker para que filas existam mesmo antes do consumidor subir.
   */
  ensureQueueBinding(eventType: DomainEventName, consumerQueueName: string): void {
    const bindingFile = this.getBindingPath(eventType);
    const queueDir = this.getQueueDir(consumerQueueName);
    fs.mkdirSync(queueDir, { recursive: true });
    fs.mkdirSync(this.getDlqDir(consumerQueueName), { recursive: true });

    let current: TopicBindingsFile = { queues: [] };
    if (fs.existsSync(bindingFile)) {
      try {
        current = JSON.parse(fs.readFileSync(bindingFile, 'utf-8')) as TopicBindingsFile;
      } catch {
        current = { queues: [] };
      }
    }
    if (!current.queues.includes(consumerQueueName)) {
      current.queues.push(consumerQueueName);
      const tmp = `${bindingFile}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(current, null, 2), 'utf-8');
      fs.renameSync(tmp, bindingFile);
    }
  }

  async publish<K extends DomainEventName>(event: DomainEvent<K>): Promise<void> {
    const bindingFile = this.getBindingPath(event.eventType);
    if (!fs.existsSync(bindingFile)) {
      return;
    }

    let bindings: TopicBindingsFile = { queues: [] };
    try {
      bindings = JSON.parse(fs.readFileSync(bindingFile, 'utf-8')) as TopicBindingsFile;
    } catch {
      return;
    }

    const serialized = JSON.stringify(event, null, 2);
    for (const queueName of bindings.queues) {
      const queueDir = this.getQueueDir(queueName);
      fs.mkdirSync(queueDir, { recursive: true });
      const msgFile = path.join(queueDir, `${Date.now()}-${event.eventId}.json`);
      const tmpFile = `${msgFile}.tmp`;
      fs.writeFileSync(tmpFile, serialized, 'utf-8');
      fs.renameSync(tmpFile, msgFile);
    }
  }

  async subscribe<K extends DomainEventName>(
    eventType: K,
    consumerQueueName: string,
    handler: (event: DomainEvent<K>) => Promise<void>
  ): Promise<() => Promise<void>> {
    this.ensureQueueBinding(eventType, consumerQueueName);
    const queueDir = this.getQueueDir(consumerQueueName);
    const dlqDir = this.getDlqDir(consumerQueueName);
    let processing = false;

    const drain = async () => {
      if (processing) return;
      processing = true;
      try {
        const files = fs
          .readdirSync(queueDir)
          .filter((f) => f.endsWith('.json'))
          .sort();

        for (const file of files) {
          const fullPath = path.join(queueDir, file);
          if (!fs.existsSync(fullPath)) continue;
          try {
            const event = JSON.parse(fs.readFileSync(fullPath, 'utf-8')) as DomainEvent<K>;
            if (event.eventType !== eventType) continue;
            await handler(event);
            // ACK: remove da fila apenas apos processamento bem-sucedido
            fs.unlinkSync(fullPath);
          } catch (err) {
            // NACK -> Dead-Letter Queue (DLQ) para inspecao/replay sem travar a fila
            const dlqPath = path.join(dlqDir, file);
            if (fs.existsSync(fullPath)) {
              fs.renameSync(fullPath, dlqPath);
            }
            console.error(`[pdv-service][broker] Evento movido para DLQ (${file}):`, err);
          }
        }
      } finally {
        processing = false;
      }
    };

    await drain();
    const timer = setInterval(() => {
      void drain();
    }, this.pollIntervalMs);
    this.activeTimers.add(timer);

    return async () => {
      clearInterval(timer);
      this.activeTimers.delete(timer);
    };
  }

  async close(): Promise<void> {
    for (const timer of this.activeTimers) {
      clearInterval(timer);
    }
    this.activeTimers.clear();
  }
}
