import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { PdvDatabase } from '../services/pdv-service/src/db/pdvDatabase.ts';
import { PdvDurableBrokerClient } from '../services/pdv-service/src/infra/brokerClient.ts';
import { PdvService } from '../services/pdv-service/src/pdvService.ts';

import { EstoqueDatabase } from '../services/estoque-service/src/db/estoqueDatabase.ts';
import { EstoqueDurableBrokerClient } from '../services/estoque-service/src/infra/brokerClient.ts';
import { EstoqueService } from '../services/estoque-service/src/estoqueService.ts';

async function waitUntil(check: () => boolean, timeoutMs = 3000, stepMs = 40): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, stepMs));
  }
  throw new Error('Tempo limite excedido aguardando processamento assincrono.');
}

describe('Coreografia Event-Driven & Resiliencia (PDV x Estoque desacoplados)', () => {
  it('Modulo A (PDV) opera 100% normalmente com Modulo B (Estoque) offline; ao religar, Modulo B drena a fila com idempotencia e devolve alerta de ruptura', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'urutau-eda-'));
    const brokerDir = path.join(tmpRoot, 'broker');
    const pdvDbPath = path.join(tmpRoot, 'pdv.db.json');
    const estoqueDbPath = path.join(tmpRoot, 'estoque.db.json');

    try {
      // 1. Prepara Estoque inicial e topologia de fila duravel, depois DESLIGA o estoque-service
      const estoqueDbBoot = new EstoqueDatabase(estoqueDbPath);
      const estoqueBrokerBoot = new EstoqueDurableBrokerClient(brokerDir, 50);
      const estoqueBoot = new EstoqueService(estoqueDbBoot, estoqueBrokerBoot);
      await estoqueBoot.start();
      await estoqueBoot.replenishStock({
        tenantId: 1,
        produtoId: 101,
        nome: 'File Mignon 250g',
        quantidadeAdicionada: 5,
        custoUnitarioCentavos: 2200,
        fornecedor: 'Frigorifico Central'
      });
      // DESLIGA COMPLETAMENTE o Modulo B (simulando queda / deploy / travamento)
      await estoqueBoot.stop();

      // 2. Sobe apenas o Modulo A (pdv-service) enquanto o Modulo B esta 100% OFFLINE
      const pdvDb = new PdvDatabase(pdvDbPath);
      const pdvBroker = new PdvDurableBrokerClient(brokerDir, 50);
      const pdvService = new PdvService(pdvDb, pdvBroker);
      await pdvService.start(50);

      // Venda 1 (3 unidades -> dentro do saldo)
      const order1 = pdvService.openOrder({
        tenantId: 1,
        unidadeId: 1,
        numeroMesaOuComanda: 'Mesa 04',
        operadorId: 10,
        itens: [{ produtoId: 101, nome: 'File Mignon 250g', quantidade: 3, precoUnitarioCentavos: 6800 }]
      });
      const paid1 = await pdvService.payOrder({
        tenantId: 1,
        orderId: order1.id,
        formaPagamento: 'pix',
        gorjetaCentavos: 680
      });

      // Venda 2 (4 unidades -> vai gerar ruptura parcial quando o Estoque voltar, pois restarao apenas 2)
      const order2 = pdvService.openOrder({
        tenantId: 1,
        unidadeId: 1,
        numeroMesaOuComanda: 'Mesa 09',
        operadorId: 10,
        itens: [{ produtoId: 101, nome: 'File Mignon 250g', quantidade: 4, precoUnitarioCentavos: 6800 }]
      });
      const paid2 = await pdvService.payOrder({
        tenantId: 1,
        orderId: order2.id,
        formaPagamento: 'credito'
      });

      // Garante que o PDV concluiu ambas as vendas sem erro, mesmo com o Estoque fora do ar
      assert.equal(paid1.order.status, 'paga');
      assert.equal(paid2.order.status, 'paga');
      assert.equal(pdvService.listOrders(1).length, 2);

      // Confirma que os 2 eventos estao parados na fila duravel aguardando o Estoque voltar
      const estoqueQueueDir = path.join(brokerDir, 'queues', 'estoque-service.pdv-order-paid');
      const queuedWhileOffline = fs.readdirSync(estoqueQueueDir).filter((f) => f.endsWith('.json'));
      assert.equal(queuedWhileOffline.length, 2);

      // 3. Religa o Modulo B (estoque-service) em uma nova instancia isolada
      const estoqueDbRecovered = new EstoqueDatabase(estoqueDbPath);
      const estoqueBrokerRecovered = new EstoqueDurableBrokerClient(brokerDir, 50);
      const estoqueRecovered = new EstoqueService(estoqueDbRecovered, estoqueBrokerRecovered);
      await estoqueRecovered.start();

      // Aguarda drenar a fila duravel e emitir os eventos de retorno
      await waitUntil(() => estoqueRecovered.listMovements(1).length === 2);
      await waitUntil(() => pdvService.listStockAlerts(1).length === 1);

      // Saldo final no banco isolado do Estoque deve ser 0 (5 - 3 = 2; depois 2 - 2 = 0 + ruptura de 4 vs 2)
      const itemFinal = estoqueRecovered.listItems(1).find((i) => i.produtoId === 101);
      assert.equal(itemFinal?.saldo, 0);

      // Prova idempotencia: reprocessar o mesmo evento manualmente NAO duplica movimentacao
      await estoqueRecovered.handleOrderPaid(paid1.event);
      assert.equal(estoqueRecovered.listMovements(1).length, 2);

      // Prova coreografia reversa: PDV recebeu alerta assincrono de ruptura sem HTTP
      const alerts = pdvService.listStockAlerts(1);
      assert.equal(alerts.length, 1);
      assert.equal(alerts[0].origemComandaId, order2.id);
      assert.equal(alerts[0].solicitado, 4);
      assert.equal(alerts[0].disponivel, 2);

      await estoqueRecovered.stop();
      await pdvService.stop();
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
