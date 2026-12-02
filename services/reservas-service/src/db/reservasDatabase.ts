import fs from 'node:fs';
import path from 'node:path';

export interface ReservaRecord {
  id: string;
  opUuid: string;
  tenantId: number;
  unidadeId: number;
  setorId: number;
  clienteNome: string;
  clienteTelefone: string;
  dataHora: string;
  pessoas: number;
  mesa?: string;
  observacoes: string;
  status: 'confirmada' | 'sentada' | 'cancelada' | 'no_show';
  motivoCancelamento?: string;
  arquivadoLegal: boolean;
  criadoEm: string;
  atualizadoEm: string;
}

export interface SalonSectorRecord {
  id: string;
  tenantId: number;
  unidadeId: number;
  nome: string;
  capacidadePessoas: number;
  arquivadoLegal: boolean;
  atualizadoEm: string;
}

export interface FloorMapConfigRecord {
  tenantId: number;
  unidadeId: number;
  mesas: Array<{ id: string; nome: string; lugares: number; x: number; y: number; setorId?: string }>;
  atualizadoPorUsuarioId: number;
  atualizadoEm: string;
}

export interface ReservaCoverageAlertRecord {
  id: string;
  tenantId: number;
  unidadeId: number;
  dataReferencia: string;
  origemReservaId?: string;
  pessoasPrevistas: number;
  colaboradoresEscalados: number;
  nivelAlerta: 'atencao' | 'critico';
  recebidoEm: string;
}

export interface ReservasOutboxRecord {
  id: string;
  event: any;
  status: 'pending' | 'published' | 'failed';
  attempts: number;
  lastError?: string;
  createdAt: string;
  publishedAt?: string;
}

interface ReservasDbSchema {
  reservas: ReservaRecord[];
  setoresSalao: SalonSectorRecord[];
  mapasSalao: FloorMapConfigRecord[];
  alertasCobertura: ReservaCoverageAlertRecord[];
  processedEventIds: string[];
  processedOpUuids: string[];
  outbox: ReservasOutboxRecord[];
}

/**
 * Database-per-Service de Reservas & Mapa de Salao (reservas-service).
 * 100% isolado: se este container cair, Escala, PDV, Caixa, RH e Governanca continuam operando intactos.
 */
export class ReservasDatabase {
  private readonly dbFilePath: string;
  private state: ReservasDbSchema;

  constructor(dbFilePath: string) {
    this.dbFilePath = dbFilePath;
    fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
    this.state = this.load();
  }

  private load(): ReservasDbSchema {
    if (!fs.existsSync(this.dbFilePath)) {
      return {
        reservas: [],
        setoresSalao: [],
        mapasSalao: [],
        alertasCobertura: [],
        processedEventIds: [],
        processedOpUuids: [],
        outbox: []
      };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.dbFilePath, 'utf-8')) as Partial<ReservasDbSchema>;
      return {
        reservas: Array.isArray(parsed.reservas) ? parsed.reservas : [],
        setoresSalao: Array.isArray(parsed.setoresSalao) ? parsed.setoresSalao : [],
        mapasSalao: Array.isArray(parsed.mapasSalao) ? parsed.mapasSalao : [],
        alertasCobertura: Array.isArray(parsed.alertasCobertura) ? parsed.alertasCobertura : [],
        processedEventIds: Array.isArray(parsed.processedEventIds) ? parsed.processedEventIds : [],
        processedOpUuids: Array.isArray(parsed.processedOpUuids) ? parsed.processedOpUuids : [],
        outbox: Array.isArray(parsed.outbox) ? parsed.outbox : []
      };
    } catch {
      return {
        reservas: [],
        setoresSalao: [],
        mapasSalao: [],
        alertasCobertura: [],
        processedEventIds: [],
        processedOpUuids: [],
        outbox: []
      };
    }
  }

  private persist(): void {
    const tmpPath = `${this.dbFilePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), 'utf-8');
    fs.renameSync(tmpPath, this.dbFilePath);
  }

  hasProcessedEvent(eventId: string): boolean {
    return this.state.processedEventIds.includes(eventId);
  }

  findBookingByOpUuid(tenantId: number, opUuid: string): ReservaRecord | undefined {
    return this.state.reservas.find((r) => r.tenantId === tenantId && r.opUuid === opUuid);
  }

  getBookingById(tenantId: number, bookingId: string): ReservaRecord | undefined {
    return this.state.reservas.find(
      (r) => r.tenantId === tenantId && r.id === bookingId && !r.arquivadoLegal
    );
  }

  listBookings(tenantId: number, unidadeId?: number): ReservaRecord[] {
    return this.state.reservas.filter(
      (r) =>
        r.tenantId === tenantId &&
        !r.arquivadoLegal &&
        (!unidadeId || r.unidadeId === unidadeId)
    );
  }

  listSectors(tenantId: number, unidadeId?: number): SalonSectorRecord[] {
    return this.state.setoresSalao.filter(
      (s) =>
        s.tenantId === tenantId &&
        !s.arquivadoLegal &&
        (!unidadeId || s.unidadeId === unidadeId)
    );
  }

  getFloorMap(tenantId: number, unidadeId = 1): FloorMapConfigRecord | null {
    return (
      this.state.mapasSalao.find(
        (m) => m.tenantId === tenantId && m.unidadeId === unidadeId
      ) || null
    );
  }

  listCoverageAlerts(tenantId: number, unidadeId?: number): ReservaCoverageAlertRecord[] {
    return this.state.alertasCobertura.filter(
      (a) => a.tenantId === tenantId && (!unidadeId || a.unidadeId === unidadeId)
    );
  }

  commitBookingWithOutbox(booking: ReservaRecord, events: any[]): ReservaRecord {
    const idx = this.state.reservas.findIndex(
      (r) => r.tenantId === booking.tenantId && r.id === booking.id
    );
    if (idx >= 0) {
      this.state.reservas[idx] = { ...this.state.reservas[idx], ...booking };
    } else {
      this.state.reservas.unshift(booking);
    }

    if (!this.state.processedOpUuids.includes(booking.opUuid)) {
      this.state.processedOpUuids.push(booking.opUuid);
    }

    const now = new Date().toISOString();
    for (const ev of events) {
      this.state.outbox.push({
        id: ev.eventId,
        event: ev,
        status: 'pending',
        attempts: 0,
        createdAt: now
      });
    }

    this.persist();
    return booking;
  }

  saveSector(sector: SalonSectorRecord): SalonSectorRecord {
    const idx = this.state.setoresSalao.findIndex(
      (s) => s.tenantId === sector.tenantId && s.id === sector.id
    );
    if (idx >= 0) this.state.setoresSalao[idx] = sector;
    else this.state.setoresSalao.push(sector);
    this.persist();
    return sector;
  }

  commitFloorMapWithOutbox(floorMap: FloorMapConfigRecord, events: any[]): FloorMapConfigRecord {
    const idx = this.state.mapasSalao.findIndex(
      (m) => m.tenantId === floorMap.tenantId && m.unidadeId === floorMap.unidadeId
    );
    if (idx >= 0) this.state.mapasSalao[idx] = floorMap;
    else this.state.mapasSalao.push(floorMap);

    const now = new Date().toISOString();
    for (const ev of events) {
      this.state.outbox.push({
        id: ev.eventId,
        event: ev,
        status: 'pending',
        attempts: 0,
        createdAt: now
      });
    }

    this.persist();
    return floorMap;
  }

  recordCoverageAlertIdempotent(eventId: string, alert: ReservaCoverageAlertRecord): boolean {
    if (this.state.processedEventIds.includes(eventId)) return false;
    this.state.processedEventIds.push(eventId);
    this.state.alertasCobertura.unshift(alert);
    this.persist();
    return true;
  }

  getPendingOutbox(): ReservasOutboxRecord[] {
    return this.state.outbox.filter((o) => o.status === 'pending' || o.status === 'failed');
  }

  markOutboxPublished(id: string): void {
    const rec = this.state.outbox.find((o) => o.id === id);
    if (!rec) return;
    rec.status = 'published';
    rec.publishedAt = new Date().toISOString();
    this.persist();
  }

  markOutboxFailed(id: string, errorMessage: string): void {
    const rec = this.state.outbox.find((o) => o.id === id);
    if (!rec) return;
    rec.status = 'failed';
    rec.attempts += 1;
    rec.lastError = errorMessage;
    this.persist();
  }
}
