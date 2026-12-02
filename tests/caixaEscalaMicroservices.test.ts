import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

import { PdvDatabase } from '../services/pdv-service/src/db/pdvDatabase.ts';
import { PdvDurableBrokerClient } from '../services/pdv-service/src/infra/brokerClient.ts';
import { PdvService } from '../services/pdv-service/src/pdvService.ts';

import { CaixaDatabase } from '../services/caixa-service/src/db/caixaDatabase.ts';
import { CaixaDurableBrokerClient } from '../services/caixa-service/src/infra/brokerClient.ts';
import { CaixaService } from '../services/caixa-service/src/caixaService.ts';
import { createCaixaApp } from '../services/caixa-service/src/index.ts';

import { EscalaDatabase } from '../services/escala-service/src/db/escalaDatabase.ts';
import { EscalaDurableBrokerClient } from '../services/escala-service/src/infra/brokerClient.ts';
import { EscalaService } from '../services/escala-service/src/escalaService.ts';
import { createEscalaApp } from '../services/escala-service/src/index.ts';

async function waitUntil(check: () => boolean, timeoutMs = 3000, stepMs = 40): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, stepMs));
  }
  throw new Error('Tempo limite excedido aguardando processamento assincrono.');
}

describe('Microsservicos Isolados: caixa-service & escala-service (Event-Driven + Zero-Trust)', () => {
  it('caixa-service: consome pdv.order.paid apos ficar offline com idempotencia, centavos inteiros, fechamento diario e bloqueio de DELETE fisico (405)', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'urutau-caixa-svc-'));
    const brokerDir = path.join(tmpRoot, 'broker');
    const pdvDbPath = path.join(tmpRoot, 'pdv.db.json');
    const caixaDbPath = path.join(tmpRoot, 'caixa.db.json');

    try {
      // 1. Registra bindings duraveis do caixa-service e desliga-o para testar resiliencia offline
      const caixaBoot = new CaixaService(
        new CaixaDatabase(caixaDbPath),
        new CaixaDurableBrokerClient(brokerDir, 40)
      );
      await caixaBoot.start(40);
      await caixaBoot.stop();

      // 2. PDV vende com o caixa-service 100% offline
      const pdvService = new PdvService(
        new PdvDatabase(pdvDbPath),
        new PdvDurableBrokerClient(brokerDir, 40)
      );
      await pdvService.start(40);

      const order = pdvService.openOrder({
        tenantId: 1,
        unidadeId: 2,
        numeroMesaOuComanda: 'Mesa 12',
        operadorId: 7,
        itens: [
          { produtoId: 201, nome: 'Picanha na Brasa', quantidade: 2, precoUnitarioCentavos: 8950 }
        ]
      });
      const paid = await pdvService.payOrder({
        tenantId: 1,
        orderId: order.id,
        formaPagamento: 'pix',
        gorjetaCentavos: 1790
      });

      // 3. Religa o caixa-service de forma independente e drena a fila duravel
      const caixaService = new CaixaService(
        new CaixaDatabase(caixaDbPath),
        new CaixaDurableBrokerClient(brokerDir, 40)
      );
      await caixaService.start(40);

      await waitUntil(() => caixaService.listEntries(1).length === 2);

      // Valida centavos exatos (2 * 8950 = 17900 + gorjeta 1790 = 19690)
      const snapshot = caixaService.getSnapshot(1);
      assert.equal(snapshot.resumoFinanceiro.totalEntradasCentavos, 19690);
      assert.equal(snapshot.resumoFinanceiro.saldoLiquidoCentavos, 19690);
      // Isolamento multi-tenant: tenant 2 nao ve lancamentos do tenant 1
      assert.equal(caixaService.listEntries(2).length, 0);

      // Reentrega duplicada do mesmo evento PDV e absorvida pela Inbox Idempotente
      await caixaService.handlePdvOrderPaid(paid.event);
      assert.equal(caixaService.listEntries(1).length, 2);

      // Comando HTTP / API: idempotencia por opUuid + fechamento diario em centavos
      const manual1 = await caixaService.recordEntry({
        opUuid: 'OP-CAIXA-FIXO-01',
        tenantId: 1,
        unidadeId: 2,
        tipo: 'Saída',
        categoria: 'Insumos',
        descricao: 'Compra gelo emergencia',
        valorReais: 45.5,
        usuarioId: 7
      });
      const manualReplay = await caixaService.recordEntry({
        opUuid: 'OP-CAIXA-FIXO-01',
        tenantId: 1,
        unidadeId: 2,
        tipo: 'Saída',
        categoria: 'Insumos',
        descricao: 'Compra gelo emergencia',
        valorReais: 45.5,
        usuarioId: 7
      });
      assert.equal(manual1.entry.valorCentavos, 4550);
      assert.equal(manualReplay.idempotentReplay, true);
      assert.equal(manualReplay.entry.id, manual1.entry.id);

      const closing = await caixaService.saveDailyClosing({
        tenantId: 1,
        unidadeId: 2,
        dataReferencia: '2026-12-01',
        operadorId: 7,
        operadorNome: 'Caixa Teste',
        registrarEmMassaNoCaixa: true,
        itens: [
          {
            categoriaId: 'cat_dinheiro',
            nome: 'Dinheiro Balcao',
            tipo: 'Entrada',
            modoPreenchimento: 'manual',
            valorManualReais: 320.25,
            lancarNoCaixa: true
          }
        ]
      });
      assert.equal(closing.fechamento.totalEntradasCentavos, 32025);
      assert.equal(closing.qtdLancamentosGerados, 1);

      // Valida servidor HTTP do caixa-service + Art. 1o (DELETE -> 405)
      const app = createCaixaApp(caixaService);
      const server = app.listen(0);
      const port = (server.address() as AddressInfo).port;
      try {
        const healthRes = await fetch(`http://127.0.0.1:${port}/health`);
        assert.equal(healthRes.status, 200);
        const healthJson = (await healthRes.json()) as { service: string; status: string };
        assert.equal(healthJson.service, 'caixa-service');

        const delRes = await fetch(`http://127.0.0.1:${port}/caixa/lancamentos`, { method: 'DELETE' });
        assert.equal(delRes.status, 405);
      } finally {
        server.close();
      }

      await caixaService.stop();
      await pdvService.stop();
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('escala-service: reage a freelancer contratado (em paralelo ao caixa-service) e reserva grande gerando alerta de cobertura, respeitando soft-delete e 405 em DELETE', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'urutau-escala-svc-'));
    const brokerDir = path.join(tmpRoot, 'broker');
    const escalaDbPath = path.join(tmpRoot, 'escala.db.json');
    const caixaDbPath = path.join(tmpRoot, 'caixa.db.json');

    try {
      const escalaBroker = new EscalaDurableBrokerClient(brokerDir, 40);
      const escalaService = new EscalaService(new EscalaDatabase(escalaDbPath), escalaBroker);
      await escalaService.start(40);

      const caixaService = new CaixaService(
        new CaixaDatabase(caixaDbPath),
        new CaixaDurableBrokerClient(brokerDir, 40)
      );
      await caixaService.start(40);

      // Escutador externo de alerta de cobertura emitido pelo escala-service
      const receivedAlerts: any[] = [];
      const unsubAlert = await escalaBroker.subscribe(
        'escala.turno.alerta_cobertura',
        'test-listener.escala-coverage-alert',
        async (ev) => {
          receivedAlerts.push(ev);
        }
      );

      // 1. Publica evento `workforce.freelancer.hired`: ambos escala-service e caixa-service reagem sem HTTP!
      await escalaBroker.publish({
        eventId: crypto.randomUUID(),
        eventType: 'workforce.freelancer.hired',
        schemaVersion: 1,
        occurredAt: new Date().toISOString(),
        tenantId: 1,
        correlationId: crypto.randomUUID(),
        producer: 'rh-escalas-service',
        payload: {
          contratoId: 'CTR-FREELA-99',
          freelancerId: 55,
          unidadeId: 1,
          dataDiaria: '2026-12-05',
          valorDiariaCentavos: 18000
        }
      });

      await waitUntil(() => escalaService.listMovements(1).length === 1);
      await waitUntil(() => caixaService.listEntries(1).length === 1);

      assert.equal(escalaService.listMovements(1)[0].tipo, 'reforco');
      assert.equal(escalaService.listMovements(1)[0].colaboradorId, 55);
      assert.equal(caixaService.listEntries(1)[0].tipo, 'Saída');
      assert.equal(caixaService.listEntries(1)[0].valorCentavos, 18000);

      // 2. Publica `reservations.booking.confirmed` para 48 pessoas (exige 4 colaboradores; so ha 1 reforco)
      await escalaBroker.publish({
        eventId: crypto.randomUUID(),
        eventType: 'reservations.booking.confirmed',
        schemaVersion: 1,
        occurredAt: new Date().toISOString(),
        tenantId: 1,
        correlationId: crypto.randomUUID(),
        producer: 'reservas-service',
        payload: {
          reservaId: 'RES-VIP-48',
          unidadeId: 1,
          clienteNome: 'Confraternizacao Empresa X',
          clienteTelefone: '11999990000',
          dataHora: '2026-12-05T20:00:00.000Z',
          pessoas: 48
        }
      });

      await waitUntil(() => receivedAlerts.length === 1);
      assert.equal(receivedAlerts[0].payload.nivelAlerta, 'critico');
      assert.equal(receivedAlerts[0].payload.colaboradoresEscalados, 1);

      // 3. Testa arquivamento legal (soft-delete Art. 1o) e idempotencia opUuid + HTTP 405
      const saved = await escalaService.saveMovements({
        opUuid: 'OP-ESCALA-LOTE-01',
        tenantId: 1,
        tipo: 'folga',
        usuariosLote: [10, 11],
        dataReferencia: '2026-12-06',
        unidadeId: 1,
        motivo: 'Folga semanal'
      });
      assert.equal(saved.ids.length, 2);

      const replay = await escalaService.saveMovements({
        opUuid: 'OP-ESCALA-LOTE-01',
        tenantId: 1,
        tipo: 'folga',
        usuariosLote: [10, 11],
        dataReferencia: '2026-12-06',
        unidadeId: 1,
        motivo: 'Folga semanal'
      });
      assert.equal(replay.idempotentReplay, true);

      const archived = await escalaService.archiveMovement(1, saved.ids[0], 'Ajuste de escala');
      assert.ok(archived?.arquivadoLegal);
      assert.equal(
        escalaService.listMovements(1).some((m) => m.id === saved.ids[0]),
        false
      );

      // Isolamento multi-tenant
      assert.equal(escalaService.listMovements(2).length, 0);

      const app = createEscalaApp(escalaService);
      const server = app.listen(0);
      const port = (server.address() as AddressInfo).port;
      try {
        const statusRes = await fetch(`http://127.0.0.1:${port}/escala/status?empresa_id=1`);
        assert.equal(statusRes.status, 200);
        const statusJson = (await statusRes.json()) as { service: string; ok: boolean };
        assert.equal(statusJson.service, 'escala-service');
        assert.equal(statusJson.ok, true);

        const delRes = await fetch(`http://127.0.0.1:${port}/escala/movimentos`, { method: 'DELETE' });
        assert.equal(delRes.status, 405);
      } finally {
        server.close();
      }

      await unsubAlert();
      await caixaService.stop();
      await escalaService.stop();
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
