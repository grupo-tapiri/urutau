import fs from 'node:fs';
import path from 'node:path';

export interface StockItemRecord {
  tenantId: number;
  produtoId: number;
  nome: string;
  saldo: number;
  estoqueMinimo: number;
  custoUnitarioCentavos: number;
  atualizadoEm: string;
}

export interface StockMovementRecord {
  id: string;
  tenantId: number;
  produtoId: number;
  tipo: 'entrada' | 'saida_venda' | 'estorno';
  quantidade: number;
  saldoApos: number;
  origemEventoId: string;
  referencia: string;
  criadoEm: string;
}

interface EstoqueDbSchema {
  items: StockItemRecord[];
  movements: StockMovementRecord[];
  /** Inbox Idempotente: garante que o mesmo eventId nunca baixe estoque duas vezes */
  processedEventIds: string[];
}

/**
 * Database-per-Service do Estoque & CMV.
 * 100% isolado: nenhum outro microsservico acessa este banco diretamente.
 * Em producao, aponta para um banco PostgreSQL exclusivo (ESTOQUE_DATABASE_URL).
 */
export class EstoqueDatabase {
  private readonly dbFilePath: string;
  private state: EstoqueDbSchema;

  constructor(dbFilePath: string) {
    this.dbFilePath = dbFilePath;
    fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
    this.state = this.load();
  }

  private load(): EstoqueDbSchema {
    if (!fs.existsSync(this.dbFilePath)) {
      return { items: [], movements: [], processedEventIds: [] };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.dbFilePath, 'utf-8')) as Partial<EstoqueDbSchema>;
      return {
        items: Array.isArray(parsed.items) ? parsed.items : [],
        movements: Array.isArray(parsed.movements) ? parsed.movements : [],
        processedEventIds: Array.isArray(parsed.processedEventIds) ? parsed.processedEventIds : []
      };
    } catch {
      return { items: [], movements: [], processedEventIds: [] };
    }
  }

  private persist(): void {
    const tmpPath = `${this.dbFilePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), 'utf-8');
    fs.renameSync(tmpPath, this.dbFilePath);
  }

  upsertItem(item: StockItemRecord): StockItemRecord {
    const idx = this.state.items.findIndex(
      (i) => i.tenantId === item.tenantId && i.produtoId === item.produtoId
    );
    if (idx >= 0) this.state.items[idx] = item;
    else this.state.items.push(item);
    this.persist();
    return item;
  }

  getItem(tenantId: number, produtoId: number): StockItemRecord | undefined {
    return this.state.items.find((i) => i.tenantId === tenantId && i.produtoId === produtoId);
  }

  listItems(tenantId: number): StockItemRecord[] {
    return this.state.items.filter((i) => i.tenantId === tenantId);
  }

  listMovements(tenantId: number): StockMovementRecord[] {
    return this.state.movements.filter((m) => m.tenantId === tenantId);
  }

  hasProcessedEvent(eventId: string): boolean {
    return this.state.processedEventIds.includes(eventId);
  }

  /**
   * Commit atomico da baixa de estoque + registro do eventId no Inbox Idempotente.
   */
  commitEventMutations(
    eventId: string,
    updatedItems: StockItemRecord[],
    newMovements: StockMovementRecord[]
  ): boolean {
    if (this.state.processedEventIds.includes(eventId)) {
      return false;
    }

    for (const item of updatedItems) {
      const idx = this.state.items.findIndex(
        (i) => i.tenantId === item.tenantId && i.produtoId === item.produtoId
      );
      if (idx >= 0) this.state.items[idx] = item;
      else this.state.items.push(item);
    }

    this.state.movements.push(...newMovements);
    this.state.processedEventIds.push(eventId);
    this.persist();
    return true;
  }
}
