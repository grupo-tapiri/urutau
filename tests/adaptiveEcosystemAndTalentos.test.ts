import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { GovernancaDatabase } from '../services/governanca-service/src/db/governancaDatabase.ts';
import { GovernancaDurableBrokerClient } from '../services/governanca-service/src/infra/brokerClient.ts';
import { GovernancaService } from '../services/governanca-service/src/governancaService.ts';

import { FiscalDatabase } from '../services/fiscal-service/src/db/fiscalDatabase.ts';
import { FiscalDurableBrokerClient } from '../services/fiscal-service/src/infra/brokerClient.ts';
import { FiscalService } from '../services/fiscal-service/src/fiscalService.ts';

import { AgendamentoDatabase } from '../services/agendamento-service/src/db/agendamentoDatabase.ts';
import { AgendamentoDurableBrokerClient } from '../services/agendamento-service/src/infra/brokerClient.ts';
import { AgendamentoService } from '../services/agendamento-service/src/agendamentoService.ts';

import { TalentosDatabase } from '../services/talentos-service/src/db/talentosDatabase.ts';
import { TalentosDurableBrokerClient } from '../services/talentos-service/src/infra/brokerClient.ts';
import { TalentosService } from '../services/talentos-service/src/talentosService.ts';

import { ParceirosDatabase } from '../services/parceiros-service/src/db/parceirosDatabase.ts';
import { ParceirosDurableBrokerClient } from '../services/parceiros-service/src/infra/brokerClient.ts';
import { ParceirosService } from '../services/parceiros-service/src/parceirosService.ts';

import { RhDatabase } from '../services/rh-service/src/db/rhDatabase.ts';
import { RhDurableBrokerClient } from '../services/rh-service/src/infra/brokerClient.ts';
import { RhService } from '../services/rh-service/src/rhService.ts';

import { EscalaDatabase } from '../services/escala-service/src/db/escalaDatabase.ts';
import { EscalaDurableBrokerClient } from '../services/escala-service/src/infra/brokerClient.ts';
import { EscalaService } from '../services/escala-service/src/escalaService.ts';

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test('Ecossistema Adaptativo, BYOK Fiscal, Talentos, Parceiros B2B e Reivindicacao Retroativa', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'urutau-adaptive-ecosystem-'));
  const brokerDir = path.join(tmpDir, 'broker');

  const govService = new GovernancaService(
    new GovernancaDatabase(path.join(tmpDir, 'gov.db.json')),
    new GovernancaDurableBrokerClient(brokerDir, 40)
  );
  const fiscalService = new FiscalService(
    new FiscalDatabase(path.join(tmpDir, 'fiscal.db.json')),
    new FiscalDurableBrokerClient(brokerDir, 40)
  );
  const agendamentoService = new AgendamentoService(
    new AgendamentoDatabase(path.join(tmpDir, 'agendamento.db.json')),
    new AgendamentoDurableBrokerClient(brokerDir, 40)
  );
  const talentosService = new TalentosService(
    new TalentosDatabase(path.join(tmpDir, 'talentos.db.json')),
    new TalentosDurableBrokerClient(brokerDir, 40)
  );
  const parceirosService = new ParceirosService(
    new ParceirosDatabase(path.join(tmpDir, 'parceiros.db.json')),
    new ParceirosDurableBrokerClient(brokerDir, 40)
  );
  const rhService = new RhService(
    new RhDatabase(path.join(tmpDir, 'rh.db.json')),
    new RhDurableBrokerClient(brokerDir, 40)
  );
  const escalaService = new EscalaService(
    new EscalaDatabase(path.join(tmpDir, 'escala.db.json')),
    new EscalaDurableBrokerClient(brokerDir, 40)
  );

  await Promise.all([
    govService.start(40),
    fiscalService.start(),
    agendamentoService.start(40),
    talentosService.start(40),
    parceirosService.start(40),
    rhService.start(40),
    escalaService.start(40)
  ]);

  try {
    // 1. ERP Multi-Segmento Adaptativo & Feature Flags Livres (governanca-service)
    const clinicaProfile = await govService.saveBusinessProfile({
      tenantId: 10,
      businessSegment: 'clinica',
      atualizadoPorUsuarioId: 1
    });
    assert.equal(clinicaProfile.businessSegment, 'clinica');
    assert.equal(clinicaProfile.enabledModules.pdv, false, 'Clinica oculta PDV por padrao');
    assert.equal(clinicaProfile.enabledModules.mesas, false, 'Clinica oculta Mesas por padrao');
    assert.equal(clinicaProfile.enabledModules.agendamento, true, 'Clinica ativa Agendamento por padrao');

    // Dono da clinica pode ativar PDV manualmente (Feature Flag Livre)
    const clinicaComPdv = await govService.toggleAdaptiveModule({
      tenantId: 10,
      moduleId: 'pdv',
      enabled: true,
      atualizadoPorUsuarioId: 1
    });
    assert.equal(clinicaComPdv.enabledModules.pdv, true, 'Dono da clinica ativou PDV manualmente');
    assert.equal(clinicaComPdv.enabledModules.agendamento, true);

    const autonomoProfile = await govService.saveBusinessProfile({
      tenantId: 11,
      businessSegment: 'autonomo',
      atualizadoPorUsuarioId: 2
    });
    assert.equal(autonomoProfile.enabledModules.agendamento, true);
    assert.equal(autonomoProfile.enabledModules.caixa, true);
    assert.equal(autonomoProfile.enabledModules.fiscal, true);
    assert.equal(autonomoProfile.enabledModules.mesas, false);
    assert.equal(autonomoProfile.enabledModules.estoque, false);
    assert.equal(autonomoProfile.enabledModules.escala, false);
    assert.equal(autonomoProfile.enabledModules.rh, false);

    // 2. Configuracao Fiscal BYOK criptografada em repouso + mascaramento no GET
    const { config: fiscalSaved } = await govService.saveFiscalConfig({
      tenantId: 10,
      provider: 'enotas',
      environment: 'homologacao',
      tipoNota: 'NFSE',
      apiKey: 'enotas-secret-key-99887766',
      atualizadoPorUsuarioId: 1
    });
    assert.equal(fiscalSaved.provider, 'enotas');
    assert.equal(fiscalSaved.hasApiKey, true);
    assert.ok(!fiscalSaved.apiKeyMasked.includes('secret-key'), 'Chave BYOK deve ser mascarada na leitura');

    // 3. Strategy Pattern no fiscal-service (Focus, PlugNotas, eNotas, None)
    const focusRes = await fiscalService.solicitarEmissaoAvulsa(1, {
      solicitacaoId: 'sol_focus_1',
      comandaId: 'cmd_focus_1',
      numeroMesaOuComanda: 'Mesa 05',
      unidadeId: 1,
      operadorId: 1,
      formaPagamento: 'pix',
      valorTotalCentavos: 9500,
      itens: [
        { produtoId: 1, descricao: 'Pizza Margherita', quantidade: 1, valorUnitarioCentavos: 9500, valorTotalCentavos: 9500 }
      ],
      providerConfig: {
        provider: 'focus',
        apiKey: 'focus-token-123456',
        environment: 'homologacao',
        tipoNota: 'NFCE'
      }
    });
    assert.equal(focusRes.status, 'Autorizada');
    assert.equal(focusRes.provedorEstrategia, 'focus');
    assert.equal(focusRes.tipoNota, 'NFCE');

    const enotasRes = await fiscalService.solicitarEmissaoAvulsa(10, {
      solicitacaoId: 'sol_enotas_1',
      comandaId: 'agd_consulta_1',
      numeroMesaOuComanda: 'Consulta #1',
      unidadeId: 1,
      operadorId: 1,
      formaPagamento: 'pix',
      valorTotalCentavos: 25000,
      documentoCliente: '12345678909',
      nomeCliente: 'Paciente Teste',
      itens: [
        { produtoId: 2, descricao: 'Consulta Clinica', quantidade: 1, valorUnitarioCentavos: 25000, valorTotalCentavos: 25000 }
      ],
      providerConfig: {
        provider: 'enotas',
        apiKey: 'enotas-token-123456',
        environment: 'homologacao',
        tipoNota: 'NFSE'
      }
    });
    assert.equal(enotasRes.status, 'Autorizada');
    assert.equal(enotasRes.provedorEstrategia, 'enotas');
    assert.equal(enotasRes.tipoNota, 'NFSE');

    const noneRes = await fiscalService.solicitarEmissaoAvulsa(11, {
      solicitacaoId: 'sol_none_1',
      comandaId: 'cmd_none_1',
      numeroMesaOuComanda: 'Atendimento #1',
      unidadeId: 1,
      operadorId: 1,
      formaPagamento: 'dinheiro',
      valorTotalCentavos: 12000,
      itens: [
        { produtoId: 3, descricao: 'Servico Autonomo', quantidade: 1, valorUnitarioCentavos: 12000, valorTotalCentavos: 12000 }
      ],
      providerConfig: {
        provider: 'none',
        apiKey: '',
        environment: 'homologacao',
        tipoNota: 'NFSE'
      }
    });
    assert.equal(noneRes.status, 'Dispensada');

    // 4. Novo servico isolado agendamento-service
    const agd = await agendamentoService.createAppointment({
      tenantId: 10,
      unidadeId: 1,
      clienteNome: 'Ana Paula',
      documentoCliente: '11122233344',
      profissionalNome: 'Dra. Carla',
      procedimento: 'Avaliacao Clinica',
      dataHoraInicio: '2026-12-10T10:00:00Z',
      duracaoMinutos: 45,
      valorCentavos: 22000
    });
    assert.equal(agd.agendamento.status, 'confirmado');
    const agdDone = await agendamentoService.completeAppointment(10, agd.agendamento.id);
    assert.equal(agdDone?.status, 'concluido');

    // 5. Identidade Global de Trabalhador (0 vinculos -> Portal Pessoal) + Multi-Vinculo + Coreografia RH <-> Talentos <-> Governanca
    const workerReg = await govService.registerGlobalWorkerAccount({
      nome: 'Lucas Mendes',
      email: 'lucas.mendes@exemplo.com',
      cpf: '321.654.987-00'
    });
    const ctxInicial = govService.getWorkerContexts(workerReg.workerId);
    assert.equal(ctxInicial.memberships.length, 0, 'Trabalhador independente inicia com 0 empresas');
    assert.equal(ctxInicial.defaultContext, 'personal', 'Sem vinculos abre direto no Portal Pessoal');

    // Curso concluido no talentos-service gera certificado automatico no curriculo
    const courseRes = talentosService.completeFullCourse(
      workerReg.workerId,
      'crs_atendimento_salao'
    );
    assert.equal(courseRes.progress.concluido, true);
    assert.ok(courseRes.certificadoEmitido, 'Certificado deve ser emitido ao concluir curso');
    const resumeAfterCourse = talentosService.getOrCreateResume(workerReg.workerId);
    assert.equal(resumeAfterCourse.certificadosConcluidos.length, 1);

    // RH publica vaga -> Talentos recebe -> Trabalhador se candidata -> RH aprova -> Governanca libera acesso + Talentos grava selo
    const vaga = await rhService.publishJobOrShift({
      tenantId: 20,
      companyName: 'Pizzaria Cumaru',
      titulo: 'Garcom Freelancer Fim de Semana',
      descricao: 'Turno sexta e sabado',
      area: 'Atendimento',
      regiao: 'Belem - PA',
      contractType: 'FREELANCER',
      cargo: 'Garcom',
      valorCentavos: 18000,
      periodoReferencia: 'Sex/Sab 18h-23h',
      allowedModulesSugeridos: ['escala', 'pdv']
    });

    await wait(220);
    const vagasNoMural = talentosService.listJobs({ regiao: 'Belem', area: 'Atendimento' });
    assert.ok(vagasNoMural.some((v) => v.vagaId === vaga.vagaId), 'Vaga publicada deve chegar no Mural do talentos-service');

    const cand = await talentosService.applyToJob({
      workerId: workerReg.workerId,
      workerNome: 'Lucas Mendes',
      vagaId: vaga.vagaId,
      mensagem: 'Disponivel!'
    });

    await wait(220);
    const candsNoRh = rhService.listCandidateApplications(20, vaga.vagaId);
    assert.equal(candsNoRh.length, 1, 'Candidatura deve chegar no rh-service via evento');

    await rhService.approveCandidate({
      tenantId: 20,
      companyName: 'Pizzaria Cumaru',
      candidaturaId: cand.application.candidaturaId,
      allowedModules: ['escala', 'pdv'],
      aprovadoPorUsuarioId: 1
    });

    await wait(260);
    const ctxAposAprovacao = govService.getWorkerContexts(workerReg.workerId);
    assert.equal(ctxAposAprovacao.memberships.length, 1, 'governanca-service deve liberar acesso na Empresa 20');
    assert.deepEqual(ctxAposAprovacao.memberships[0].allowedModules, ['escala', 'pdv']);

    // Multi-vinculo simultaneo na Empresa 21 apenas com Escala
    govService.upsertWorkerMembershipManual({
      workerId: workerReg.workerId,
      companyId: 21,
      companyName: 'Bistro Marajo',
      contractType: 'TEMPORARIO',
      cargo: 'Apoio de Salao',
      allowedModules: ['escala']
    });
    const ctxMulti = govService.getWorkerContexts(workerReg.workerId);
    assert.equal(ctxMulti.memberships.length, 2, 'Mesmo trabalhador vinculado a 2 empresas com permissoes independentes');

    const resumeComSelo = talentosService.getOrCreateResume(workerReg.workerId);
    assert.ok(
      resumeComSelo.selosExperienciaVerificados.some((s) => s.companyName === 'Pizzaria Cumaru'),
      'Selo de experiencia verificada deve aparecer no curriculo'
    );

    // 6. Shadow Profiles + Reivindicacao Retroativa (CPF em RH, Escala e Talentos; CNPJ em Parceiros B2B)
    const shadowCpf = '444.555.666-77';
    const shadowEmp = await rhService.registerShadowWorker({
      tenantId: 20,
      nome: 'Carla Freitas',
      cpf: shadowCpf,
      cargo: 'Freelancer Salao',
      chavePix: 'carla@pix.com'
    });
    assert.equal(shadowEmp.statusConta, 'SHADOW_NAO_REGISTRADO');
    rhService.rateEmployee(20, shadowEmp.id, 5, 'Excelente atendimento no pico');

    const shadowShift = await escalaService.scheduleShadowWorker({
      tenantId: 20,
      nome: 'Carla Freitas',
      cpf: shadowCpf,
      dataReferencia: '2026-11-22',
      motivo: 'Reforco salao sabado'
    });
    assert.equal(shadowShift.movement.statusConta, 'SHADOW_NAO_REGISTRADO');

    talentosService.recordShadowExperience({
      cpf: shadowCpf,
      companyId: 20,
      companyName: 'Pizzaria Cumaru',
      cargo: 'Freelancer Salao',
      descricao: 'Diaria sabado registrada antes do cadastro'
    });

    // Trabalhadora cria conta pessoal com o mesmo CPF -> governanca emite DocumentoReivindicadoNaRede
    const carlaAccount = await govService.registerGlobalWorkerAccount({
      nome: 'Carla Freitas',
      email: 'carla.freitas@exemplo.com',
      cpf: shadowCpf
    });

    await wait(350);

    const rhEmpAfter = rhService.listEmployees(20).find((e) => e.id === shadowEmp.id);
    assert.equal(rhEmpAfter?.statusConta, 'VINCULO_ATIVO', 'rh-service deve promover Shadow Worker para VINCULO_ATIVO');
    assert.equal(rhEmpAfter?.workerId, carlaAccount.workerId);

    const escalaMovAfter = escalaService
      .listMovements(20)
      .find((m) => m.id === shadowShift.movement.id);
    assert.equal(escalaMovAfter?.statusConta, 'VINCULO_ATIVO', 'escala-service deve promover turno shadow para VINCULO_ATIVO');
    assert.equal(escalaMovAfter?.workerId, carlaAccount.workerId);

    const carlaTimeline = talentosService.getVerifiedTimeline(carlaAccount.workerId);
    assert.ok(
      carlaTimeline.some((t) => t.retroativo),
      'Linha do Tempo Verificada da trabalhadora deve destacar registros recuperados retroativamente'
    );

    // 7. Rede B2B (parceiros-service) — Shadow CNPJ -> VINCULO_ATIVO + Visibilidade Mutua
    const partnerCnpj = '11.222.333/0001-81';
    const b2bShadow = parceirosService.createRelationship({
      contratanteCompanyId: 20,
      contratanteNomeFantasia: 'Pizzaria Cumaru',
      parceiroCnpj: partnerCnpj,
      parceiroNomeFantasia: 'MotoExpress Entregas',
      tipoRelacionamento: 'PARCEIRO_OPERACIONAL',
      categoriaServico: 'Entregas Rapidas'
    });
    assert.equal(b2bShadow.status, 'AGUARDANDO_CADASTRO');

    parceirosService.addInteraction({
      relationshipId: b2bShadow.id,
      actorCompanyId: 20,
      tipo: 'entrega',
      descricao: '35 entregas realizadas sem ocorrencias',
      valorCentavos: 49000,
      notaAvaliacao: 5
    });

    // Empresa parceira se cadastra no Urutau com o mesmo CNPJ -> DocumentoReivindicadoNaRede (CNPJ)
    await govService.registerCompanyWithCnpj({
      companyId: 99,
      nomeFantasia: 'MotoExpress Entregas Ltda',
      cnpj: partnerCnpj,
      businessSegment: 'autonomo'
    });

    await wait(300);

    const visaoContratante = parceirosService.listRelationships(20);
    const visaoParceiro = parceirosService.listRelationships(99);
    assert.equal(visaoContratante.comoContratante[0].status, 'VINCULO_ATIVO');
    assert.equal(visaoContratante.comoContratante[0].reivindicadoRetroativamente, true);
    assert.equal(visaoParceiro.comoParceiro.length, 1, 'Empresa parceira recem-cadastrada deve visualizar a parceria mutua automaticamente');
    assert.equal(visaoParceiro.comoParceiro[0].historico.length, 1, 'Historico previo de entregas deve ser visivel para ambas as empresas');

    const syncLogs = govService.listRetroactiveSyncLogs();
    assert.ok(
      syncLogs.some((s) => s.origemServico === 'parceiros-service' && s.tipo === 'CNPJ'),
      'parceiros-service deve emitir HistoricoRetroativoSincronizado para CNPJ'
    );
    assert.ok(
      syncLogs.some((s) => s.origemServico === 'rh-service' && s.tipo === 'CPF'),
      'rh-service deve emitir HistoricoRetroativoSincronizado para CPF'
    );
    assert.ok(
      syncLogs.some((s) => s.origemServico === 'escala-service' && s.tipo === 'CPF'),
      'escala-service deve emitir HistoricoRetroativoSincronizado para CPF'
    );
    assert.ok(
      syncLogs.some((s) => s.origemServico === 'talentos-service' && s.tipo === 'CPF'),
      'talentos-service deve emitir HistoricoRetroativoSincronizado para CPF'
    );

    console.log('✅ Todos os testes do Ecossistema Adaptativo, Talentos, Parceiros B2B e Reivindicacao Retroativa passaram!');
  } finally {
    await Promise.all([
      govService.stop(),
      fiscalService.stop(),
      agendamentoService.stop(),
      talentosService.stop(),
      parceirosService.stop(),
      rhService.stop(),
      escalaService.stop()
    ]);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
