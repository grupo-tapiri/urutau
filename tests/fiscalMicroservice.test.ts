import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import type {
  DomainEvent,
  LoteFiscalProcessadoPayload
} from '../packages/shared-events/src/index.ts';
import { FiscalDatabase } from '../services/fiscal-service/src/db/fiscalDatabase.ts';
import { FiscalDurableBrokerClient } from '../services/fiscal-service/src/infra/brokerClient.ts';
import {
  CloudFiscalPartnerClient,
  FiscalService,
  validarDocumentoFiscalCliente,
  validatePartnerBaseUrl
} from '../services/fiscal-service/src/fiscalService.ts';
import { createFiscalApp } from '../services/fiscal-service/src/index.ts';

async function waitUntil(
  predicate: () => boolean,
  timeoutMs = 3000,
  stepMs = 25
): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, stepMs));
  }
  throw new Error(`Timeout aguardando condicao apos ${timeoutMs}ms`);
}

function makeTempEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'urutau-fiscal-test-'));
  return {
    root,
    brokerDir: path.join(root, 'broker'),
    dbPath: path.join(root, 'fiscal-service.db.json'),
    cleanup: () => fs.rmSync(root, { recursive: true, force: true })
  };
}

describe('Microsservico Isolado: fiscal-service (NFC-e 100% Nuvem sob Demanda)', () => {
  it('1. NAO emite NFC-e automaticamente ao fechar venda (pdv.order.paid); reage apenas a EmissaoFiscalAvulsaSolicitada com CPF/CNPJ e nomeCliente', async () => {
    const env = makeTempEnv();
    const db = new FiscalDatabase(env.dbPath);
    const broker = new FiscalDurableBrokerClient(env.brokerDir, 30);
    const partner = new CloudFiscalPartnerClient({ simulatedLatencyMs: 5 });
    const service = new FiscalService(db, broker, {
      defaultProvider: 'focus_nfe',
      partnerClient: partner,
      outboxPollIntervalMs: 30
    });

    await service.start();
    try {
      // Publica pdv.order.paid no broker: fiscal-service DEVE ignorar completamente
      const pdvEvent: DomainEvent<'pdv.order.paid'> = {
        eventId: crypto.randomUUID(),
        eventType: 'pdv.order.paid',
        schemaVersion: 1,
        occurredAt: new Date().toISOString(),
        tenantId: 1,
        correlationId: crypto.randomUUID(),
        producer: 'pdv-service',
        payload: {
          comandaId: 'cmd-001',
          numeroMesaOuComanda: 'Mesa 01',
          unidadeId: 1,
          operadorId: 10,
          formaPagamento: 'pix',
          totalCentavos: 8500,
          gorjetaCentavos: 850,
          itens: [
            { produtoId: 1, nome: 'Picanha na Chapa', quantidade: 1, precoUnitarioCentavos: 8500 }
          ],
          pagoEm: new Date().toISOString()
        }
      };
      await broker.publish(pdvEvent);
      await new Promise((resolve) => setTimeout(resolve, 120));

      assert.equal(service.listNotasFiscais(1).length, 0);

      // Agora dispara EmissaoFiscalAvulsaSolicitada com CPF e nomeCliente
      const avulsaEvent: DomainEvent<'EmissaoFiscalAvulsaSolicitada'> = {
        eventId: crypto.randomUUID(),
        eventType: 'EmissaoFiscalAvulsaSolicitada',
        schemaVersion: 1,
        occurredAt: new Date().toISOString(),
        tenantId: 1,
        correlationId: crypto.randomUUID(),
        producer: 'pdv-service',
        payload: {
          solicitacaoId: 'sol-mesa-01',
          opUuid: 'op-avulsa-001',
          comandaId: 'cmd-001',
          numeroMesaOuComanda: 'Mesa 01',
          unidadeId: 1,
          operadorId: 10,
          formaPagamento: 'pix',
          valorTotalCentavos: 8500,
          documentoCliente: '529.982.247-25',
          nomeCliente: 'Maria da Silva',
          provedorPreferencial: 'focus_nfe',
          itens: [
            {
              produtoId: 1,
              descricao: 'Picanha na Chapa',
              quantidade: 1,
              valorUnitarioCentavos: 8500,
              valorTotalCentavos: 8500
            }
          ]
        }
      };

      await broker.publish(avulsaEvent);
      await waitUntil(() => service.listNotasFiscais(1).length === 1);

      const [nota] = service.listNotasFiscais(1);
      assert.equal(nota.status, 'Autorizada');
      assert.equal(nota.origemSolicitacao, 'avulsa');
      assert.equal(nota.documentoCliente, '52998224725');
      assert.equal(nota.tipoDocumentoCliente, 'CPF');
      assert.equal(nota.nomeCliente, 'Maria da Silva');
      assert.equal(nota.chaveAcesso?.length, 44);
      assert.ok(nota.protocoloAutorizacao);
      assert.ok(nota.urlDanfe?.includes('api.focusnfe.com.br'));

      // Reentrega duplicada do mesmo evento nao gera nota duplicada (idempotencia)
      await broker.publish(avulsaEvent);
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(service.listNotasFiscais(1).length, 1);
    } finally {
      await service.stop();
      env.cleanup();
    }
  });

  it('2. Processa EmissaoFiscalEmLoteSolicitada em background e emite LoteFiscalProcessado com Sucesso/Falha por mesa', async () => {
    const env = makeTempEnv();
    const db = new FiscalDatabase(env.dbPath);
    const broker = new FiscalDurableBrokerClient(env.brokerDir, 30);
    const consumerBroker = new FiscalDurableBrokerClient(env.brokerDir, 30);
    const partner = new CloudFiscalPartnerClient({ simulatedLatencyMs: 5 });
    const service = new FiscalService(db, broker, {
      defaultProvider: 'plugnotas',
      partnerClient: partner,
      outboxPollIntervalMs: 30
    });

    const receivedBatches: Array<DomainEvent<'LoteFiscalProcessado'>> = [];
    const unsubListener = await consumerBroker.subscribe(
      'LoteFiscalProcessado',
      'test.listener.lote_fiscal',
      async (ev) => {
        receivedBatches.push(ev);
      }
    );

    await service.start();
    try {
      const loteEvent: DomainEvent<'EmissaoFiscalEmLoteSolicitada'> = {
        eventId: crypto.randomUUID(),
        eventType: 'EmissaoFiscalEmLoteSolicitada',
        schemaVersion: 1,
        occurredAt: new Date().toISOString(),
        tenantId: 1,
        correlationId: 'corr-lote-noite-01',
        producer: 'caixa-service',
        payload: {
          loteId: 'lote-fim-noite-01',
          opUuid: 'op-lote-01',
          unidadeId: 1,
          gerenteId: 99,
          provedorPreferencial: 'plugnotas',
          notas: [
            {
              comandaId: 'cmd-10',
              numeroMesaOuComanda: 'Mesa 10',
              unidadeId: 1,
              formaPagamento: 'credito',
              valorTotalCentavos: 12000,
              documentoCliente: '52998224725',
              nomeCliente: 'Joao Cliente CPF',
              itens: [
                {
                  produtoId: 10,
                  descricao: 'Combo Executivo',
                  quantidade: 2,
                  valorUnitarioCentavos: 6000,
                  valorTotalCentavos: 12000
                }
              ]
            },
            {
              comandaId: 'cmd-12',
              numeroMesaOuComanda: 'Mesa 12',
              unidadeId: 1,
              formaPagamento: 'pix',
              valorTotalCentavos: 25000,
              documentoCliente: '11.222.333/0001-81',
              nomeCliente: 'Empresa Corporativa LTDA',
              itens: [
                {
                  produtoId: 11,
                  descricao: 'Jantar Corporativo',
                  quantidade: 1,
                  valorUnitarioCentavos: 25000,
                  valorTotalCentavos: 25000
                }
              ]
            },
            {
              comandaId: 'cmd-15',
              numeroMesaOuComanda: 'Mesa 15',
              unidadeId: 1,
              formaPagamento: 'dinheiro',
              valorTotalCentavos: 4500,
              documentoCliente: '111.111.111-11', // CPF invalido -> rejeicao fiscal
              nomeCliente: 'Documento Invalido',
              itens: [
                {
                  produtoId: 12,
                  descricao: 'Porcao Fritas',
                  quantidade: 1,
                  valorUnitarioCentavos: 4500,
                  valorTotalCentavos: 4500
                }
              ]
            }
          ]
        }
      };

      await broker.publish(loteEvent);
      await waitUntil(() => receivedBatches.length === 1);

      const batchPayload: LoteFiscalProcessadoPayload = receivedBatches[0].payload;
      assert.equal(batchPayload.loteId, 'lote-fim-noite-01');
      assert.equal(batchPayload.provedor, 'plugnotas');
      assert.equal(batchPayload.totalSolicitadas, 3);
      assert.equal(batchPayload.totalSucesso, 2);
      assert.equal(batchPayload.totalFalha, 1);
      assert.equal(batchPayload.totalContingenciaPendente, 0);

      const resMesa10 = batchPayload.resultados.find((r) => r.comandaId === 'cmd-10');
      const resMesa12 = batchPayload.resultados.find((r) => r.comandaId === 'cmd-12');
      const resMesa15 = batchPayload.resultados.find((r) => r.comandaId === 'cmd-15');

      assert.equal(resMesa10?.status, 'Sucesso');
      assert.equal(resMesa10?.documentoCliente, '52998224725');
      assert.equal(resMesa12?.status, 'Sucesso');
      assert.equal(resMesa12?.documentoCliente, '11222333000181');
      assert.equal(resMesa12?.nomeCliente, 'Empresa Corporativa LTDA');
      assert.equal(resMesa15?.status, 'Falha');
      assert.equal(resMesa15?.statusInterno, 'Rejeitada');
      assert.ok(resMesa15?.motivoFalha);
    } finally {
      await unsubListener();
      await consumerBroker.close();
      await service.stop();
      env.cleanup();
    }
  });

  it('3. Contingencia_Pendente quando SEFAZ/API terceira esta offline, reenvio posterior e blindagens HTTP/Multi-Tenant/Anti-SSRF', async () => {
    const env = makeTempEnv();
    const db = new FiscalDatabase(env.dbPath);
    const broker = new FiscalDurableBrokerClient(env.brokerDir, 30);
    const partner = new CloudFiscalPartnerClient({
      simulatedLatencyMs: 5,
      simulateNetworkOutage: true
    });
    const service = new FiscalService(db, broker, {
      defaultProvider: 'focus_nfe',
      partnerClient: partner,
      outboxPollIntervalMs: 30
    });

    await service.start();
    const app = createFiscalApp(service);
    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // Art. 1o: DELETE fisico retorna 405
      const delRes = await fetch(`${baseUrl}/fiscal/notas`, { method: 'DELETE' });
      assert.equal(delRes.status, 405);

      // Com SEFAZ offline, emissao avulsa salva como Contingencia_Pendente (HTTP 202)
      const avulsaRes = await fetch(`${baseUrl}/fiscal/avulsa`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-tenant-id': '1'
        },
        body: JSON.stringify({
          comandaId: 'cmd-off-01',
          numeroMesaOuComanda: 'Mesa 20',
          unidadeId: 1,
          formaPagamento: 'debito',
          valorTotalCentavos: 6400,
          documentoCliente: '52998224725',
          nomeCliente: 'Cliente Contingencia',
          itens: [
            {
              produtoId: 5,
              descricao: 'Prato do Dia',
              quantidade: 2,
              valorUnitarioCentavos: 3200,
              valorTotalCentavos: 6400
            }
          ]
        })
      });
      assert.equal(avulsaRes.status, 202);
      const avulsaData = (await avulsaRes.json()) as any;
      assert.equal(avulsaData.nota.status, 'Contingencia_Pendente');
      assert.equal(avulsaData.nota.tentativasEnvio, 1);

      // Isolamento Multi-Tenant: Tenant 2 nao enxerga contingencias do Tenant 1
      const tenant2Cont = await fetch(`${baseUrl}/fiscal/contingencia`, {
        headers: { 'x-tenant-id': '2' }
      });
      const tenant2Data = (await tenant2Cont.json()) as any;
      assert.equal(tenant2Data.contingenciasPendentes.length, 0);

      // Tenant 1 enxerga a nota em Contingencia_Pendente
      const tenant1Cont = await fetch(`${baseUrl}/fiscal/contingencia`, {
        headers: { 'x-tenant-id': '1' }
      });
      const tenant1Data = (await tenant1Cont.json()) as any;
      assert.equal(tenant1Data.contingenciasPendentes.length, 1);
      assert.equal(tenant1Data.contingenciasPendentes[0].status, 'Contingencia_Pendente');

      // SEFAZ volta online -> reenvio de contingencias autoriza a nota preservada
      partner.setSimulatedNetworkOutage(false);
      const retryRes = await fetch(`${baseUrl}/fiscal/contingencia/reenviar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-tenant-id': '1'
        },
        body: JSON.stringify({})
      });
      assert.equal(retryRes.status, 200);
      const retryData = (await retryRes.json()) as any;
      assert.equal(retryData.totalAvaliadas, 1);
      assert.equal(retryData.autorizadas.length, 1);
      assert.equal(retryData.autorizadas[0].status, 'Autorizada');
      assert.equal(retryData.autorizadas[0].tentativasEnvio, 2);
      assert.equal(retryData.autorizadas[0].chaveAcesso.length, 44);
      assert.equal(retryData.aindaEmContingencia.length, 0);

      // Validadores CPF/CNPJ e Anti-SSRF na allowlist de API parceira
      assert.equal(validarDocumentoFiscalCliente('529.982.247-25').tipo, 'CPF');
      assert.equal(validarDocumentoFiscalCliente('11.222.333/0001-81').tipo, 'CNPJ');
      assert.equal(validarDocumentoFiscalCliente('000.000.000-00').valido, false);
      assert.equal(validatePartnerBaseUrl('https://api.focusnfe.com.br'), 'https://api.focusnfe.com.br');
      assert.throws(() => validatePartnerBaseUrl('http://127.0.0.1:4008'));
      assert.throws(() => validatePartnerBaseUrl('https://169.254.169.254/latest/meta-data'));
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await service.stop();
      env.cleanup();
    }
  });
});
