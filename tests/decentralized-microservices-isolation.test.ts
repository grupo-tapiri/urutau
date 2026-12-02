import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

process.env.NODE_ENV = 'test';

import { app as webShellApp } from '../server.ts';

import { PdvDatabase } from '../services/pdv-service/src/db/pdvDatabase.ts';
import { PdvDurableBrokerClient } from '../services/pdv-service/src/infra/brokerClient.ts';
import { PdvService } from '../services/pdv-service/src/pdvService.ts';
import { createPdvApp } from '../services/pdv-service/src/index.ts';

import { EstoqueDatabase } from '../services/estoque-service/src/db/estoqueDatabase.ts';
import { EstoqueDurableBrokerClient } from '../services/estoque-service/src/infra/brokerClient.ts';
import { EstoqueService } from '../services/estoque-service/src/estoqueService.ts';

import { CaixaDatabase } from '../services/caixa-service/src/db/caixaDatabase.ts';
import { CaixaDurableBrokerClient } from '../services/caixa-service/src/infra/brokerClient.ts';
import { CaixaService } from '../services/caixa-service/src/caixaService.ts';
import { createCaixaApp } from '../services/caixa-service/src/index.ts';

import { EscalaDatabase } from '../services/escala-service/src/db/escalaDatabase.ts';
import { EscalaDurableBrokerClient } from '../services/escala-service/src/infra/brokerClient.ts';
import { EscalaService } from '../services/escala-service/src/escalaService.ts';
import { createEscalaApp } from '../services/escala-service/src/index.ts';

import { ReservasDatabase } from '../services/reservas-service/src/db/reservasDatabase.ts';
import { ReservasDurableBrokerClient } from '../services/reservas-service/src/infra/brokerClient.ts';
import { ReservasService } from '../services/reservas-service/src/reservasService.ts';
import { createReservasApp } from '../services/reservas-service/src/index.ts';

import { RhDatabase } from '../services/rh-service/src/db/rhDatabase.ts';
import { RhDurableBrokerClient } from '../services/rh-service/src/infra/brokerClient.ts';
import { RhService } from '../services/rh-service/src/rhService.ts';
import { createRhApp } from '../services/rh-service/src/index.ts';

import { GovernancaDatabase } from '../services/governanca-service/src/db/governancaDatabase.ts';
import { GovernancaDurableBrokerClient } from '../services/governanca-service/src/infra/brokerClient.ts';
import { GovernancaService } from '../services/governanca-service/src/governancaService.ts';
import { createGovernancaApp } from '../services/governanca-service/src/index.ts';

import {
  clearGpsCheckpointsForTests,
  stampAuditEntryWithChain,
  strictSalvarCaixaSchema,
  validateSafeExternalUrl,
  verifyAuditLogChain
} from '../src/server/services/securityHardeningService.ts';
import {
  calculateDistanceInMeters,
  evaluatePerimeterAccess
} from '../src/shared/utils/geofencingUtils.ts';
import { computeWebhookHmacHex } from '../src/server/services/webhookAndHardLimitService.ts';
import { computeSmartRetentionPlan } from '../scripts/postgres-gdrive-backup.ts';

async function waitUntil(check: () => boolean, timeoutMs = 4000, stepMs = 40): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, stepMs));
  }
  throw new Error('Tempo limite excedido aguardando coreografia assincrona entre microsservicos.');
}

describe('Arquitetura 100% Descentralizada: Isolamento Total de Falhas, Coreografia de 7 Servicos & Zero-Trust', () => {
  it('1. Isolamento Absoluto: se reservas-service cair completamente, escala-service, pdv-service, caixa-service, estoque-service, rh-service e governanca-service continuam operando intactos', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'urutau-decentralized-'));
    const brokerDir = path.join(tmpRoot, 'broker');

    const pdvService = new PdvService(
      new PdvDatabase(path.join(tmpRoot, 'pdv.db.json')),
      new PdvDurableBrokerClient(brokerDir, 40)
    );
    const estoqueService = new EstoqueService(
      new EstoqueDatabase(path.join(tmpRoot, 'estoque.db.json')),
      new EstoqueDurableBrokerClient(brokerDir, 40)
    );
    const caixaService = new CaixaService(
      new CaixaDatabase(path.join(tmpRoot, 'caixa.db.json')),
      new CaixaDurableBrokerClient(brokerDir, 40)
    );
    const escalaService = new EscalaService(
      new EscalaDatabase(path.join(tmpRoot, 'escala.db.json')),
      new EscalaDurableBrokerClient(brokerDir, 40)
    );
    const reservasService = new ReservasService(
      new ReservasDatabase(path.join(tmpRoot, 'reservas.db.json')),
      new ReservasDurableBrokerClient(brokerDir, 40)
    );
    const rhService = new RhService(
      new RhDatabase(path.join(tmpRoot, 'rh.db.json')),
      new RhDurableBrokerClient(brokerDir, 40)
    );
    const governancaService = new GovernancaService(
      new GovernancaDatabase(path.join(tmpRoot, 'governanca.db.json')),
      new GovernancaDurableBrokerClient(brokerDir, 40)
    );

    try {
      await Promise.all([
        pdvService.start(40),
        estoqueService.start(),
        caixaService.start(40),
        escalaService.start(40),
        reservasService.start(40),
        rhService.start(40),
        governancaService.start(40)
      ]);

      // Repoe estoque inicial
      await estoqueService.replenishStock({
        tenantId: 1,
        produtoId: 501,
        nome: 'Costela Assada',
        quantidadeAdicionada: 10,
        custoUnitarioCentavos: 3500,
        fornecedor: 'Frigorifico Sul'
      });

      // SIMULA QUEDA TOTAL DO DOMINIO DE RESERVAS (container morto)
      await reservasService.stop();

      // 1) RH cadastra colaborador -> Escala provisiona escala fixa automaticamente (sem Reservas!)
      const emp = await rhService.saveEmployee({
        tenantId: 1,
        unidadeId: 1,
        nome: 'Carla Garconete',
        cargo: 'Garcom'
      });
      await waitUntil(() => escalaService.listFixedSchedules(1).some((s) => s.colaboradorId === emp.id));

      // 2) RH contrata freelancer -> Escala agenda reforco E Caixa provisiona diaria em centavos!
      await rhService.hireFreelancer({
        tenantId: 1,
        freelancerId: 77,
        nome: 'Diego Freela',
        unidadeId: 1,
        dataDiaria: '2026-12-10',
        valorDiariaCentavos: 22000
      });
      await waitUntil(() => escalaService.listMovements(1).some((m) => m.colaboradorId === 77));
      await waitUntil(() => caixaService.listEntries(1).some((e) => e.valorCentavos === 22000));

      // 3) PDV cadastra produto, abre e paga comanda com Reservas 100% OFFLINE
      await pdvService.saveProduct({
        tenantId: 1,
        codigo: 'COST-01',
        nome: 'Costela Assada',
        precoCentavos: 9500,
        setorImpressao: 'cozinha'
      });
      const order = pdvService.openOrder({
        tenantId: 1,
        unidadeId: 1,
        numeroMesaOuComanda: 'Mesa 03',
        operadorId: emp.id,
        itens: [{ produtoId: 501, nome: 'Costela Assada', quantidade: 2, precoUnitarioCentavos: 9500 }]
      });
      await pdvService.payOrder({
        tenantId: 1,
        orderId: order.id,
        formaPagamento: 'pix',
        gorjetaCentavos: 1900
      });

      // Estoque debita, Caixa credita venda + gorjeta e Governanca encadeia auditoria SHA-256!
      await waitUntil(() => estoqueService.listItems(1).find((i) => i.produtoId === 501)?.saldo === 8);
      await waitUntil(() => caixaService.listEntries(1).some((e) => e.origemComandaId === order.id));
      await waitUntil(() => governancaService.listAuditLogs(1).some((l) => l.acao === 'PDV_VENDA_PAGA'));

      // 4) RH arquiva colaborador -> Governanca revoga sessoes imediatamente e audita!
      await rhService.archiveEmployee(1, emp.id, 1, 'Desligamento imediato');
      await waitUntil(() => governancaService.listRevokedSessions(1).some((s) => s.usuarioId === emp.id));
      await waitUntil(() => governancaService.listAuditLogs(1).some((l) => l.acao === 'RH_COLABORADOR_ARQUIVADO'));

      // Valida integridade criptografica SHA-256 de toda a cadeia de auditoria
      const chainOk = governancaService.verifyAuditChain(1);
      assert.equal(chainOk.valido, true);
      assert.ok(chainOk.totalVerificados >= 4);

      // 5) Religa o reservas-service depois e confirma reserva grande (48 pessoas)
      const reservasRecovered = new ReservasService(
        new ReservasDatabase(path.join(tmpRoot, 'reservas.db.json')),
        new ReservasDurableBrokerClient(brokerDir, 40)
      );
      await reservasRecovered.start(40);

      const booking = await reservasRecovered.confirmBooking({
        tenantId: 1,
        unidadeId: 1,
        clienteNome: 'Festa Corporativa',
        clienteTelefone: '11988887777',
        dataHora: '2026-12-10T20:00:00.000Z',
        pessoas: 48,
        mesa: 'Salao VIP'
      });

      // PDV recebe projecao da reserva, Escala emite alerta de cobertura, Reservas recebe o alerta!
      await waitUntil(() => pdvService.listActiveReservationsProjection(1).some((r) => r.reservaId === booking.booking.id));
      await waitUntil(() => escalaService.listCoverageAlerts(1).length >= 1);
      await waitUntil(() => reservasRecovered.listCoverageAlerts(1).length >= 1);
      await waitUntil(() => governancaService.listAuditLogs(1).some((l) => l.acao === 'RESERVA_CONFIRMADA'));

      // Isolamento Multi-Tenant absoluto: Tenant 2 nao enxerga nenhum dado do Tenant 1
      assert.equal(pdvService.listOrders(2).length, 0);
      assert.equal(caixaService.listEntries(2).length, 0);
      assert.equal(escalaService.listMovements(2).length, 0);
      assert.equal(reservasRecovered.listBookings(2).length, 0);
      assert.equal(rhService.listEmployees(2).length, 0);
      assert.equal(governancaService.listAuditLogs(2).length, 0);

      await reservasRecovered.stop();
    } finally {
      await Promise.all([
        pdvService.stop(),
        estoqueService.stop(),
        caixaService.stop(),
        escalaService.stop(),
        rhService.stop(),
        governancaService.stop()
      ]);
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('2. Contratos HTTP, Bloqueio de DELETE Fisico (405), Auditoria Append-Only e Web Shell sem Monolito', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'urutau-http-contracts-'));
    const brokerDir = path.join(tmpRoot, 'broker');

    const pdvSvc = new PdvService(new PdvDatabase(path.join(tmpRoot, 'pdv.json')), new PdvDurableBrokerClient(brokerDir, 50));
    const caixaSvc = new CaixaService(new CaixaDatabase(path.join(tmpRoot, 'caixa.json')), new CaixaDurableBrokerClient(brokerDir, 50));
    const escalaSvc = new EscalaService(new EscalaDatabase(path.join(tmpRoot, 'escala.json')), new EscalaDurableBrokerClient(brokerDir, 50));
    const reservasSvc = new ReservasService(new ReservasDatabase(path.join(tmpRoot, 'reservas.json')), new ReservasDurableBrokerClient(brokerDir, 50));
    const rhSvc = new RhService(new RhDatabase(path.join(tmpRoot, 'rh.json')), new RhDurableBrokerClient(brokerDir, 50));
    const govSvc = new GovernancaService(new GovernancaDatabase(path.join(tmpRoot, 'gov.json')), new GovernancaDurableBrokerClient(brokerDir, 50));

    const servers = [
      { name: 'web-shell', server: webShellApp.listen(0), healthPath: '/health', deletePath: null },
      { name: 'pdv-service', server: createPdvApp(pdvSvc).listen(0), healthPath: '/health', deletePath: '/orders' },
      { name: 'caixa-service', server: createCaixaApp(caixaSvc).listen(0), healthPath: '/health', deletePath: '/caixa/lancamentos' },
      { name: 'escala-service', server: createEscalaApp(escalaSvc).listen(0), healthPath: '/health', deletePath: '/escala/movimentos' },
      { name: 'reservas-service', server: createReservasApp(reservasSvc).listen(0), healthPath: '/health', deletePath: '/reservas' },
      { name: 'rh-service', server: createRhApp(rhSvc).listen(0), healthPath: '/health', deletePath: '/rh/cargos' },
      { name: 'governanca-service', server: createGovernancaApp(govSvc).listen(0), healthPath: '/health', deletePath: '/governanca/audit' }
    ];

    try {
      for (const entry of servers) {
        const port = (entry.server.address() as AddressInfo).port;
        const healthRes = await fetch(`http://127.0.0.1:${port}${entry.healthPath}`);
        assert.equal(healthRes.status, 200);
        const healthJson = (await healthRes.json()) as any;
        assert.equal(healthJson.status, 'ok');
        if (entry.name === 'web-shell') {
          assert.equal(healthJson.monolithActive, false);
          assert.equal(healthJson.architecture, 'decentralized-event-driven-microservices');
        }
        if (entry.deletePath) {
          const delRes = await fetch(`http://127.0.0.1:${port}${entry.deletePath}`, { method: 'DELETE' });
          assert.equal(delRes.status, 405, `Esperava 405 em DELETE para ${entry.name}`);
        }
      }

      // Auditoria do governanca-service deve bloquear PUT/PATCH (append-only Art. 20o)
      const govPort = (servers[servers.length - 1].server.address() as AddressInfo).port;
      const putAudit = await fetch(`http://127.0.0.1:${govPort}/governanca/audit`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'x-tenant-id': '1' },
        body: JSON.stringify({ acao: 'ADULTERACAO' })
      });
      assert.equal(putAudit.status, 405);

      // Deteccao criptografica de adulteracao de 1 byte no arquivo de auditoria
      await govSvc.recordAuditLog({ tenantId: 1, ator: 'Admin', acao: 'TESTE_1', detalhes: 'Valor R$ 100,00' });
      await govSvc.recordAuditLog({ tenantId: 1, ator: 'Admin', acao: 'TESTE_2', detalhes: 'Valor R$ 200,00' });
      assert.equal(govSvc.verifyAuditChain(1).valido, true);

      const raw = JSON.parse(fs.readFileSync(path.join(tmpRoot, 'gov.json'), 'utf-8'));
      raw.auditLogs[0].detalhes = 'Valor R$ 100,01'; // 1 byte adulterado
      fs.writeFileSync(path.join(tmpRoot, 'gov.json'), JSON.stringify(raw, null, 2), 'utf-8');
      const reloadedGov = new GovernancaService(
        new GovernancaDatabase(path.join(tmpRoot, 'gov.json')),
        new GovernancaDurableBrokerClient(brokerDir, 50)
      );
      const tamperedCheck = reloadedGov.verifyAuditChain(1);
      assert.equal(tamperedCheck.valido, false);
      assert.equal(tamperedCheck.primeiroIndiceCorrompido, 0);
    } finally {
      for (const entry of servers) {
        entry.server.close();
      }
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('3. Primitivas Zero-Trust (Geofencing, Anti-SSRF, Zod .strict(), Cadeia SHA-256, HMAC e Retencao de Backups)', async () => {
    clearGpsCheckpointsForTests();

    // Geofencing Haversine
    const dist = calculateDistanceInMeters(-23.5505, -46.6333, -23.5505, -46.6333);
    assert.equal(dist, 0);
    const decisionInside = evaluatePerimeterAccess(-23.5506, -46.6333, {
      latitude: -23.5505,
      longitude: -46.6333,
      allowedRadiusMeters: 150
    });
    assert.equal(decisionInside.allowed, true);

    // Anti-SSRF bloqueia metadata cloud e loopback
    const ssrfMeta = await validateSafeExternalUrl('http://169.254.169.254/latest/meta-data/', {
      allowedHosts: ['app.ifood.com.br'],
      skipDnsLookupInTests: true
    });
    assert.equal(ssrfMeta.allowed, false);
    const ssrfLoop = await validateSafeExternalUrl('http://127.0.0.1:5432/', {
      allowedHosts: ['127.0.0.1'],
      skipDnsLookupInTests: true
    });
    assert.equal(ssrfLoop.allowed, false);

    // Zod .strict() bloqueia Mass Assignment
    const parsed = strictSalvarCaixaSchema.safeParse({
      empresa_id: 1,
      tipo: 'Entrada',
      descricao: 'Teste',
      valor: 10,
      super: true
    });
    assert.equal(parsed.success, false);

    // Cadeia SHA-256 utilitaria (lista ordenada do mais recente para o mais antigo)
    const logs: any[] = [];
    logs.unshift(stampAuditEntryWithChain({ id: 1, usuario: 'A', acao: 'B', detalhes: 'C', criado_em: '2026-12-01T00:00:00Z' }, logs));
    logs.unshift(stampAuditEntryWithChain({ id: 2, usuario: 'A', acao: 'D', detalhes: 'E', criado_em: '2026-12-01T00:01:00Z' }, logs));
    assert.equal(verifyAuditLogChain(logs).valid, true);

    // HMAC assinatura deterministica
    assert.equal(computeWebhookHmacHex('payload', 'segredo'), computeWebhookHmacHex('payload', 'segredo'));

    // Retencao inteligente de backups
    const nowMs = Date.parse('2026-12-05T12:00:00Z');
    const plan = computeSmartRetentionPlan(
      [
        { id: '1', name: 'urutau-pg-backup-2026-12-05_11h.sql.gz', createdTime: '2026-12-05T11:00:00Z', mimeType: 'application/gzip', size: '1024' },
        { id: '2', name: 'urutau-pg-backup-2026-12-01_10h.sql.gz', createdTime: '2026-12-01T10:00:00Z', mimeType: 'application/gzip', size: '1024' },
        { id: '3', name: 'urutau-pg-backup-2026-12-01_22h.sql.gz', createdTime: '2026-12-01T22:00:00Z', mimeType: 'application/gzip', size: '1024' }
      ],
      nowMs
    );
    assert.equal(plan.keepIds.size, 2);
    assert.equal(plan.deleteIds.length, 1);
  });
});
