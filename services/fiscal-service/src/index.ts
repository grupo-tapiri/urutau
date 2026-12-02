import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';
import type {
  EmissaoFiscalLoteItemPayload,
  FiscalCloudProvider,
  FiscalDocumentKind,
  FiscalEnvironment,
  FiscalItemNotaContract,
  FiscalNotaStatusInterno,
  FiscalProviderConfig,
  FiscalProviderType
} from '../../../packages/shared-events/src/index.ts';
import { FiscalDatabase } from './db/fiscalDatabase.ts';
import { FiscalDurableBrokerClient } from './infra/brokerClient.ts';
import { FiscalService } from './fiscalService.ts';
import { applyHttpSecurityHardening } from '../../../packages/shared-events/src/httpHardening.ts';

const PORT = Number(process.env.FISCAL_PORT || 4008);
const DB_PATH =
  process.env.FISCAL_DB_PATH || path.resolve(process.cwd(), 'data/fiscal-service.db.json');
const BROKER_DIR =
  process.env.EVENT_BROKER_DIR || path.resolve(process.cwd(), 'data/event-broker');

const VALID_PAYMENT_METHODS = new Set(['pix', 'credito', 'debito', 'dinheiro', 'misto']);
const VALID_PROVIDERS = new Set(['focus_nfe', 'plugnotas']);
const VALID_STRATEGY_PROVIDERS = new Set(['focus', 'plugnotas', 'enotas', 'none']);
const VALID_ENVIRONMENTS = new Set(['homologacao', 'producao']);
const VALID_DOC_KINDS = new Set(['NFCE', 'NFE', 'NFSE']);
const VALID_STATUSES = new Set([
  'Pendente',
  'Autorizada',
  'Contingencia_Pendente',
  'Rejeitada',
  'Cancelada',
  'Dispensada'
]);

function parsePositiveTenantId(value: unknown): number {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : 0;
}

function parseFiscalItems(rawItems: unknown): FiscalItemNotaContract[] {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new Error('Lista de itens fiscais obrigatoria e nao pode ser vazia.');
  }
  return rawItems.map((item: any, idx: number) => {
    const produtoId = Number(item?.produtoId ?? item?.produto_id ?? idx + 1);
    const descricao = String(item?.descricao || item?.nome || '').trim();
    const quantidade = Number(item?.quantidade);
    const valorUnitarioCentavos = Number(
      item?.valorUnitarioCentavos ?? item?.valor_unitario_centavos
    );
    const valorTotalCentavos = Number(
      item?.valorTotalCentavos ??
        item?.valor_total_centavos ??
        Math.round(quantidade * valorUnitarioCentavos)
    );

    if (!descricao) {
      throw new Error(`Item fiscal #${idx + 1} exige descricao.`);
    }
    if (!Number.isFinite(quantidade) || quantidade <= 0) {
      throw new Error(`Item fiscal #${idx + 1} exige quantidade positiva.`);
    }
    if (!Number.isInteger(valorUnitarioCentavos) || valorUnitarioCentavos <= 0) {
      throw new Error(`Item fiscal #${idx + 1} exige valorUnitarioCentavos inteiro positivo.`);
    }
    if (!Number.isInteger(valorTotalCentavos) || valorTotalCentavos <= 0) {
      throw new Error(`Item fiscal #${idx + 1} exige valorTotalCentavos inteiro positivo.`);
    }

    return {
      produtoId: Number.isInteger(produtoId) && produtoId > 0 ? produtoId : idx + 1,
      sku: item?.sku ? String(item.sku).trim().slice(0, 64) : undefined,
      descricao: descricao.slice(0, 120),
      ncm: item?.ncm ? String(item.ncm).replace(/\D/g, '').slice(0, 8) : undefined,
      cfop: item?.cfop ? String(item.cfop).replace(/\D/g, '').slice(0, 4) : undefined,
      codigoServicoMunicipal: item?.codigoServicoMunicipal
        ? String(item.codigoServicoMunicipal).trim().slice(0, 24)
        : undefined,
      quantidade,
      valorUnitarioCentavos,
      valorTotalCentavos
    };
  });
}

function parseFormaPagamento(raw: unknown): 'pix' | 'credito' | 'debito' | 'dinheiro' | 'misto' {
  const clean = String(raw || 'pix').toLowerCase();
  if (!VALID_PAYMENT_METHODS.has(clean)) {
    throw new Error('formaPagamento invalida.');
  }
  return clean as 'pix' | 'credito' | 'debito' | 'dinheiro' | 'misto';
}

function parseProvedor(raw: unknown): FiscalCloudProvider | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const clean = String(raw).toLowerCase();
  if (!VALID_PROVIDERS.has(clean)) {
    throw new Error('provedorPreferencial deve ser focus_nfe ou plugnotas.');
  }
  return clean as FiscalCloudProvider;
}

function parseProviderConfig(raw: unknown): FiscalProviderConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const provider = String(obj.provider || '').toLowerCase();
  if (!VALID_STRATEGY_PROVIDERS.has(provider)) {
    throw new Error('providerConfig.provider deve ser focus, plugnotas, enotas ou none.');
  }
  const environment = String(obj.environment || 'homologacao').toLowerCase();
  if (!VALID_ENVIRONMENTS.has(environment)) {
    throw new Error('providerConfig.environment deve ser homologacao ou producao.');
  }
  const tipoNota = String(
    obj.tipoNota || (provider === 'enotas' ? 'NFSE' : 'NFCE')
  ).toUpperCase();
  if (!VALID_DOC_KINDS.has(tipoNota)) {
    throw new Error('providerConfig.tipoNota deve ser NFCE, NFE ou NFSE.');
  }
  return {
    provider: provider as FiscalProviderType,
    apiKey: String(obj.apiKey || '').trim().slice(0, 256),
    environment: environment as FiscalEnvironment,
    tipoNota: tipoNota as FiscalDocumentKind
  };
}

export function createFiscalApp(service: FiscalService) {
  const app = express();
  applyHttpSecurityHardening(app);
  app.use(express.json({ limit: '2mb' }));

  // Regra Inegociavel (Art. 1o): Bloqueio absoluto de DELETE fisico
  app.use((req, res, next) => {
    if (req.method.toUpperCase() === 'DELETE') {
      return res.status(405).json({
        ok: false,
        codigo: 'DELETE_FISICO_PROIBIDO',
        erro: 'Exclusao fisica bloqueada (Art. 1o). Notas fiscais sao preservadas com rastreabilidade legal.'
      });
    }
    return next();
  });

  app.get('/health', (_req, res) => {
    res.json({
      service: 'fiscal-service',
      status: 'ok',
      emissaoAutomaticaNoFechamento: false,
      timestamp: new Date().toISOString()
    });
  });

  app.get('/fiscal/status', (req, res) => {
    const tenantId = parsePositiveTenantId(
      req.headers['x-tenant-id'] || req.query.empresa_id || req.query.tenantId
    );
    if (!tenantId) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    const unidadeId = req.query.unidade_id ? Number(req.query.unidade_id) : undefined;
    return res.json(service.getSnapshot(tenantId, unidadeId));
  });

  app.get('/fiscal/notas', (req, res) => {
    const tenantId = parsePositiveTenantId(
      req.headers['x-tenant-id'] || req.query.empresa_id || req.query.tenantId
    );
    if (!tenantId) return res.status(400).json({ erro: 'tenantId obrigatorio.' });

    const rawStatus = req.query.status ? String(req.query.status) : undefined;
    if (rawStatus && !VALID_STATUSES.has(rawStatus)) {
      return res.status(400).json({ erro: 'status fiscal invalido.' });
    }

    const notas = service.listNotasFiscais(tenantId, {
      unidadeId: req.query.unidade_id ? Number(req.query.unidade_id) : undefined,
      status: rawStatus as FiscalNotaStatusInterno | undefined,
      loteId: req.query.lote_id ? String(req.query.lote_id) : undefined
    });
    return res.json({ ok: true, notas });
  });

  app.get('/fiscal/contingencia', (req, res) => {
    const tenantId = parsePositiveTenantId(
      req.headers['x-tenant-id'] || req.query.empresa_id || req.query.tenantId
    );
    if (!tenantId) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    const unidadeId = req.query.unidade_id ? Number(req.query.unidade_id) : undefined;
    return res.json({
      ok: true,
      contingenciasPendentes: service.listContingenciasPendentes(tenantId, unidadeId)
    });
  });

  app.get('/fiscal/lotes', (req, res) => {
    const tenantId = parsePositiveTenantId(
      req.headers['x-tenant-id'] || req.query.empresa_id || req.query.tenantId
    );
    if (!tenantId) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    const unidadeId = req.query.unidade_id ? Number(req.query.unidade_id) : undefined;
    return res.json({ ok: true, lotes: service.listLotesFiscais(tenantId, unidadeId) });
  });

  app.get('/fiscal/lotes/:loteId', (req, res) => {
    const tenantId = parsePositiveTenantId(
      req.headers['x-tenant-id'] || req.query.empresa_id || req.query.tenantId
    );
    if (!tenantId) return res.status(400).json({ erro: 'tenantId obrigatorio.' });
    const lote = service.getLoteById(tenantId, String(req.params.loteId || ''));
    if (!lote) return res.status(404).json({ erro: 'Lote fiscal nao encontrado.' });
    return res.json({ ok: true, lote });
  });

  /**
   * Emissao avulsa sob demanda (quando o caixa solicita a NFC-e de uma mesa especifica).
   */
  app.post('/fiscal/avulsa', async (req, res) => {
    try {
      const tenantId = parsePositiveTenantId(
        req.headers['x-tenant-id'] || req.body?.tenantId || req.body?.empresa_id
      );
      if (!tenantId) return res.status(400).json({ erro: 'tenantId obrigatorio.' });

      const body = req.body || {};
      const comandaId = String(body.comandaId || body.comanda_id || '').trim();
      const numeroMesaOuComanda = String(
        body.numeroMesaOuComanda || body.numero_mesa || body.mesa || ''
      ).trim();
      if (!comandaId || !numeroMesaOuComanda) {
        return res.status(400).json({ erro: 'comandaId e numeroMesaOuComanda sao obrigatorios.' });
      }

      const itens = parseFiscalItems(body.itens);
      const valorTotalCentavos = Number(
        body.valorTotalCentavos ??
          body.valor_total_centavos ??
          itens.reduce((acc, item) => acc + item.valorTotalCentavos, 0)
      );
      if (!Number.isInteger(valorTotalCentavos) || valorTotalCentavos <= 0) {
        return res.status(400).json({ erro: 'valorTotalCentavos deve ser inteiro positivo.' });
      }

      const solicitacaoId = String(body.solicitacaoId || crypto.randomUUID());
      const opUuid =
        body.opUuid ||
        body.op_uuid ||
        (req.headers['idempotency-key'] ? String(req.headers['idempotency-key']) : undefined);

      const nota = await service.solicitarEmissaoAvulsa(
        tenantId,
        {
          solicitacaoId,
          opUuid,
          comandaId,
          numeroMesaOuComanda,
          unidadeId: Number(body.unidadeId || body.unidade_id || 1),
          operadorId: Number(req.headers['x-user-id'] || body.operadorId || body.operador_id || 1),
          formaPagamento: parseFormaPagamento(body.formaPagamento || body.forma_pagamento),
          valorTotalCentavos,
          itens,
          documentoCliente: body.documentoCliente ?? body.documento_cliente,
          nomeCliente: body.nomeCliente ?? body.nome_cliente,
          provedorPreferencial: parseProvedor(
            body.provedorPreferencial || body.provedor_preferencial
          ),
          providerConfig: parseProviderConfig(body.providerConfig || body.provider_config)
        },
        req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      );

      const httpCode =
        nota.status === 'Autorizada'
          ? 201
          : nota.status === 'Contingencia_Pendente'
            ? 202
            : 422;

      return res.status(httpCode).json({ ok: nota.status !== 'Rejeitada', nota });
    } catch (err: unknown) {
      return res.status(400).json({
        erro: err instanceof Error ? err.message : 'Erro ao solicitar emissao avulsa de NFC-e.'
      });
    }
  });

  /**
   * Emissao em lote sob demanda (gerente seleciona varias mesas no fim da noite).
   * Retorna 202 Accepted imediatamente enquanto o lote e processado em background.
   */
  app.post('/fiscal/lote', async (req, res) => {
    try {
      const tenantId = parsePositiveTenantId(
        req.headers['x-tenant-id'] || req.body?.tenantId || req.body?.empresa_id
      );
      if (!tenantId) return res.status(400).json({ erro: 'tenantId obrigatorio.' });

      const body = req.body || {};
      if (!Array.isArray(body.notas) || body.notas.length === 0) {
        return res.status(400).json({ erro: 'Informe ao menos uma mesa/nota em notas[].' });
      }
      if (body.notas.length > 500) {
        return res.status(400).json({ erro: 'Limite maximo de 500 notas por lote.' });
      }

      const unidadeIdPadrao = Number(body.unidadeId || body.unidade_id || 1);
      const notasNormalizadas: EmissaoFiscalLoteItemPayload[] = body.notas.map(
        (raw: any, idx: number) => {
          const comandaId = String(raw?.comandaId || raw?.comanda_id || '').trim();
          const numeroMesaOuComanda = String(
            raw?.numeroMesaOuComanda || raw?.numero_mesa || raw?.mesa || ''
          ).trim();
          if (!comandaId || !numeroMesaOuComanda) {
            throw new Error(`Nota #${idx + 1} exige comandaId e numeroMesaOuComanda.`);
          }
          const itens = parseFiscalItems(raw?.itens);
          const valorTotalCentavos = Number(
            raw?.valorTotalCentavos ??
              raw?.valor_total_centavos ??
              itens.reduce((acc, item) => acc + item.valorTotalCentavos, 0)
          );
          if (!Number.isInteger(valorTotalCentavos) || valorTotalCentavos <= 0) {
            throw new Error(`Nota #${idx + 1} exige valorTotalCentavos inteiro positivo.`);
          }
          return {
            comandaId,
            numeroMesaOuComanda,
            unidadeId: Number(raw?.unidadeId || raw?.unidade_id || unidadeIdPadrao),
            formaPagamento: parseFormaPagamento(raw?.formaPagamento || raw?.forma_pagamento),
            valorTotalCentavos,
            itens,
            documentoCliente: raw?.documentoCliente ?? raw?.documento_cliente,
            nomeCliente: raw?.nomeCliente ?? raw?.nome_cliente
          };
        }
      );

      const loteId = String(body.loteId || body.lote_id || `lote-${crypto.randomUUID()}`);
      const opUuid =
        body.opUuid ||
        body.op_uuid ||
        (req.headers['idempotency-key'] ? String(req.headers['idempotency-key']) : undefined);

      const lote = await service.solicitarEmissaoEmLote(
        tenantId,
        {
          loteId,
          opUuid,
          unidadeId: unidadeIdPadrao,
          gerenteId: Number(req.headers['x-user-id'] || body.gerenteId || body.gerente_id || 1),
          provedorPreferencial: parseProvedor(
            body.provedorPreferencial || body.provedor_preferencial
          ),
          providerConfig: parseProviderConfig(body.providerConfig || body.provider_config),
          notas: notasNormalizadas
        },
        req.headers['x-correlation-id'] ? String(req.headers['x-correlation-id']) : undefined
      );

      return res.status(202).json({
        ok: true,
        mensagem: 'Lote fiscal aceito para processamento assincrono em background.',
        lote
      });
    } catch (err: unknown) {
      return res.status(400).json({
        erro: err instanceof Error ? err.message : 'Erro ao solicitar emissao fiscal em lote.'
      });
    }
  });

  /**
   * Reenvio sob demanda de notas pendentes em Contingencia_Pendente.
   */
  app.post('/fiscal/contingencia/reenviar', async (req, res) => {
    try {
      const tenantId = parsePositiveTenantId(
        req.headers['x-tenant-id'] || req.body?.tenantId || req.body?.empresa_id
      );
      if (!tenantId) return res.status(400).json({ erro: 'tenantId obrigatorio.' });

      const unidadeId = req.body?.unidadeId ? Number(req.body.unidadeId) : undefined;
      const resumo = await service.reenviarContingenciasPendentes(tenantId, unidadeId);
      return res.json({ ok: true, ...resumo });
    } catch (err: unknown) {
      return res.status(500).json({
        erro: err instanceof Error ? err.message : 'Erro ao reenviar contingencias fiscais.'
      });
    }
  });

  return app;
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isMain) {
  const db = new FiscalDatabase(DB_PATH);
  const broker = new FiscalDurableBrokerClient(BROKER_DIR);
  const service = new FiscalService(db, broker);
  const app = createFiscalApp(service);

  await service.start();
  const server = app.listen(PORT, () => {
    console.log(
      `[fiscal-service] Motor NFC-e sob demanda ativo de forma independente na porta ${PORT}`
    );
  });

  const shutdown = async () => {
    await service.stop();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}
