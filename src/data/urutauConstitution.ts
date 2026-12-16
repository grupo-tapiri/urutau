export interface ConstitutionArticle {
  numero: number;
  titulo: string;
  regra: string;
  aplicacaoNoSistema: string;
}

export interface ConstitutionTitle {
  id: string;
  romano: string;
  nome: string;
  artigos: ConstitutionArticle[];
}

export const URUTAU_CONSTITUTION_VERSION = '1.0';
export const URUTAU_CONSTITUTION_UPDATED_AT = '2026-11-30';

export const URUTAU_CONSTITUTION: ConstitutionTitle[] = [
  {
    id: 'principios-guarda-legal',
    romano: 'TÍTULO I',
    nome: 'Princípios Fundamentais e Guarda Legal',
    artigos: [
      {
        numero: 1,
        titulo: 'Proibição Absoluta de Exclusão Física (Soft-Delete Legal)',
        regra:
          'É terminantemente proibido executar exclusões físicas (HTTP DELETE ou SQL DELETE/DROP/TRUNCATE) sobre registros operacionais, financeiros, cadastrais ou de auditoria. Toda desativação ocorre exclusivamente via arquivamento lógico (arquivado_legal = true), preservando integridade histórica e rastreabilidade jurídica.',
        aplicacaoNoSistema: 'Middleware global bloqueia HTTP DELETE (405) e comandos SQL destrutivos (422).'
      },
      {
        numero: 2,
        titulo: 'Imutabilidade de Auditoria e Rastro Obrigatório',
        regra:
          'Toda operação crítica — financeira, cadastral, de permissão, de acesso, de backup ou de governança — gera registro imutável na trilha de auditoria contendo operador, empresa, ação, IP de origem e timestamp UTC ISO-8601.',
        aplicacaoNoSistema: 'Trilha erp_audit_logs com gravação obrigatória em mutações sensíveis.'
      },
      {
        numero: 3,
        titulo: 'Princípio do Menor Privilégio no Banco de Dados',
        regra:
          'O usuário de runtime da aplicação (urutau_app_runtime) jamais possui privilégios de SUPERUSER, CREATEDB, CREATEROLE ou DDL em produção. Alterações estruturais ocorrem apenas via migrations SQL versionadas executadas por papel dedicado (urutau_migrator).',
        aplicacaoNoSistema: 'scripts/postgres-least-privilege.sql e schema_migrations versionadas.'
      },
      {
        numero: 4,
        titulo: 'Soberania da Conta Admin Master',
        regra:
          'A conta principal Admin Master (ID #1) não pode ser arquivada, rebaixada nem alterada por gestores comuns ou por ações acidentais. Nenhum usuário pode arquivar a própria conta ativa.',
        aplicacaoNoSistema: 'Travas de servidor em /api/acessos/salvar-completo e rotas de arquivamento.'
      }
    ]
  },
  {
    id: 'integridade-financeira-estoque',
    romano: 'TÍTULO II',
    nome: 'Integridade Financeira, Estoque e Idempotência',
    artigos: [
      {
        numero: 5,
        titulo: 'Aritmética Monetária em Centavos Inteiros (Zero Float)',
        regra:
          'Todos os valores financeiros são calculados e persistidos em inteiros exatos (centavos) e quantidades de estoque em milésimos inteiros (saldo_mili), eliminando erros de ponto flutuante IEEE-754.',
        aplicacaoNoSistema: 'reaisToCentavos(), centavosToReais() e constraints SQL CHECK (>= 0).'
      },
      {
        numero: 6,
        titulo: 'Autoridade Financeira Exclusiva do Servidor (Zero-Trust)',
        regra:
          'O back-end jamais confia em preços unitários, subtotais, taxas de entrega, gorjetas ou totais enviados pelo navegador ou aplicativo. Todos os cálculos são refeitos no servidor a partir do catálogo oficial da empresa.',
        aplicacaoNoSistema: 'ZeroTrustCommerceService e reconciliação de PDV offline.'
      },
      {
        numero: 7,
        titulo: 'Controle Gerencial de Descontos Manuais',
        regra:
          'Descontos manuais em comandas ou vendas só podem ser aplicados por perfis autenticados com autoridade gerencial (Gerente, Diretor, Proprietário ou Super Admin). Tentativas de perfis operacionais são barradas com HTTP 403.',
        aplicacaoNoSistema: 'canAuthorizeManualDiscount() no servidor em vendas online e offline.'
      },
      {
        numero: 8,
        titulo: 'Atomicidade ACID e Prevenção de Saldo Negativo sob Concorrência',
        regra:
          'Baixas de estoque vinculadas a vendas ocorrem dentro de transações atômicas com trava condicional (saldo_mili >= solicitado), garantindo que requisições simultâneas nunca negativem o estoque.',
        aplicacaoNoSistema: 'decrementStockAtomically() + erro HTTP 409 ESTOQUE_INSUFICIENTE_CONCORRENCIA.'
      },
      {
        numero: 9,
        titulo: 'Idempotência Estrita por Identificador Único (op_uuid / Idempotency-Key)',
        regra:
          'Pagamentos, lançamentos de caixa, webhooks financeiros, cobranças de gateway e sincronizações LAN carregam chave idempotente única. Reenvios ou falhas de rede jamais duplicam cobranças ou créditos.',
        aplicacaoNoSistema: 'Verificação atômica de op_uuid, event_id e Idempotency-Key.'
      },
      {
        numero: 10,
        titulo: 'Autenticidade Criptográfica de Webhooks Financeiros',
        regra:
          'Todo webhook de liquidação financeira exige assinatura HMAC-SHA256 válida verificada em tempo constante (timingSafeEqual) antes de qualquer efeito contábil.',
        aplicacaoNoSistema: 'WebhookAndHardLimitService em /api/webhooks/pagamentos.'
      }
    ]
  },
  {
    id: 'autenticacao-sessoes',
    romano: 'TÍTULO III',
    nome: 'Autenticação, Sessões e Proteção contra Força Bruta',
    artigos: [
      {
        numero: 11,
        titulo: 'Criptografia Forte de Credenciais com Pepper de Instância',
        regra:
          'Senhas nunca são armazenadas em texto plano. Utiliza-se derivação forte (Argon2id/scrypt) combinada a segredo de instância (PEPPER_SECRET) gerido exclusivamente no servidor.',
        aplicacaoNoSistema: 'gerarHashArgon2id() e verificarHashArgon2id() em server.ts.'
      },
      {
        numero: 12,
        titulo: 'Cookies de Sessão Blindados e Tokens Assinados (HMAC-SHA256)',
        regra:
          'Sessões utilizam assinatura HMAC-SHA256 verificada em tempo constante, emitidas em cookie HttpOnly com atributo Secure obrigatório em conexões HTTPS/produção e expiração controlada.',
        aplicacaoNoSistema: 'emitirSessaoAssinada() e verificarTokenSessaoAssinado().'
      },
      {
        numero: 13,
        titulo: 'Invalidação Imediata de Sessão (Revogação Instantânea)',
        regra:
          'Ao arquivar um colaborador, rejeitar acesso, redefinir senha ou revogar permissões/cargo, a versão de sessão (session_version) do usuário é incrementada imediatamente, derrubando todas as sessões ativas sem aguardar expiração.',
        aplicacaoNoSistema: 'revogarSessoesUsuario() validado em tempo real a cada requisição autenticada.'
      },
      {
        numero: 14,
        titulo: 'Rate Limiting Progressivo e Disjuntores de Consumo',
        regra:
          'Rotas de login, recuperação de senha, validação OTP, perímetro GPS e APIs operacionais possuem limitação progressiva de taxa por IP e conta, além de hard limits contra abuso de recursos.',
        aplicacaoNoSistema: 'verificarRateLimitAutenticacao() e enforceEndpointRateHardLimit().'
      },
      {
        numero: 15,
        titulo: 'Quarentena Obrigatória para Auto-Cadastro',
        regra:
          'Novos usuários registrados externamente ingressam em estado de quarentena (pending_approval) sem token operacional até aprovação explícita do Administrador ou Proprietário autorizado.',
        aplicacaoNoSistema: 'accessApprovalService.ts e bloqueio HTTP 403 PENDING_APPROVAL.'
      }
    ]
  },
  {
    id: 'autorizacao-multitenant',
    romano: 'TÍTULO IV',
    nome: 'Isolamento Multi-Tenant e Governança de Acessos',
    artigos: [
      {
        numero: 16,
        titulo: 'Isolamento Estrito Multi-Tenant no Back-End (Anti-BOLA/IDOR)',
        regra:
          'Toda leitura, escrita, exportação, restauração e download de arquivos valida no servidor se o empresa_id alvo pertence ao escopo autenticado do operador. Tentativas cruzadas entre empresas são bloqueadas com HTTP 403.',
        aplicacaoNoSistema: 'Middleware global Zero-Trust em /api e verificação de escopo em cada rota.'
      },
      {
        numero: 17,
        titulo: 'Controle Granular de Permissões por Aba e Subfuncionalidade',
        regra:
          'O acesso a cada módulo segue matriz explícita de Visualizar e Editar. Cada tela exibe ícone discreto de governança para inspeção e ajuste imediato por gestores autorizados, mantendo sincronia com o menu central de Acessos.',
        aplicacaoNoSistema: 'ModuleAccessQuickModal integrado a CleanModuleShell e PermissoesTab.'
      },
      {
        numero: 18,
        titulo: 'Restrição de Delegação Hierárquica',
        regra:
          'Um gestor de empresa jamais pode elevar a própria conta ou terceiros para Super Admin, nem atribuir acesso a empresas fora de sua titularidade.',
        aplicacaoNoSistema: 'Sanitização autoritativa de tipo, empresas_ids e permissoes.total no servidor.'
      },
      {
        numero: 19,
        titulo: 'Proteção de Módulos de Governança e Licenciamento',
        regra:
          'Alterações de nível de licença da empresa, scripts de infraestrutura VPS e operações globais de sistema são restritas ao Super Administrador autenticado.',
        aplicacaoNoSistema: 'SUPER_ADMIN_ONLY_PREFIXES e validação de sessao.super.'
      }
    ]
  },
  {
    id: 'perimetro-gps-pdv-offline',
    romano: 'TÍTULO V',
    nome: 'Perímetro GPS (Geofencing) e Operação PDV Offline/LAN',
    artigos: [
      {
        numero: 20,
        titulo: 'Controle de Perímetro Nativo via Fórmula de Haversine',
        regra:
          'Unidades e setores podem definir latitude, longitude e raio autorizado (5m a 50.000m) para operação segura de PDV e registro de turno, sem dependência de APIs pagas de terceiros.',
        aplicacaoNoSistema: 'evaluatePerimeterAccess() em geofencingUtils.ts.'
      },
      {
        numero: 21,
        titulo: 'Detecção Server-Side contra GPS Spoofing e Impossible Travel',
        regra:
          'O servidor nunca confia cegamente nas coordenadas informadas: valida deslocamentos fisicamente impossíveis (> 250 km/h entre pontos consecutivos), sinaliza precisão artificialmente zerada (Fake GPS) e suporta faixa opcional de IP fixo por unidade com modo contingência 4G auditado.',
        aplicacaoNoSistema: 'evaluateServerSidePerimeterSecurity() em POST /api/zero-trust/validar-perimetro.'
      },
      {
        numero: 22,
        titulo: 'Reconciliação Zero-Trust de Filas Offline e Hub LAN',
        regra:
          'Pedidos e movimentações sincronizados após queda de internet são tratados como rascunhos não confiáveis até recálculo integral de preços, taxas e autorizações de desconto no servidor. Qualquer divergência gera alerta formal na trilha de auditoria.',
        aplicacaoNoSistema: 'reconcileOfflineComandaZeroTrust() em /api/lan/reconciliar-lote.'
      }
    ]
  },
  {
    id: 'auditoria-imutavel-rede-api',
    romano: 'TÍTULO VI',
    nome: 'Cadeia Criptográfica de Auditoria e Blindagem de Rede/API',
    artigos: [
      {
        numero: 23,
        titulo: 'Auditoria com Hash Encadeado SHA-256 e Sem Permissão de UPDATE',
        regra:
          'Cada novo registro de auditoria grava o hash SHA-256 de seu conteúdo encadeado ao hash do registro anterior (prev_hash -> entry_hash). No PostgreSQL, o papel de runtime possui permissão exclusiva de INSERT e SELECT na tabela de auditoria — nunca UPDATE ou DELETE.',
        aplicacaoNoSistema: 'stampAuditEntryWithChain(), verifyAuditLogChain() e postgres-least-privilege.sql.'
      },
      {
        numero: 24,
        titulo: 'Blindagem Anti-SSRF e Isolamento de Portais Externos',
        regra:
          'Rotas que acessam ou embutem URLs externas validam protocolo HTTP/HTTPS, restringem domínios à lista branca cadastrada pelo administrador, bloqueiam IPs privados/loopback/metadados após resolução DNS (anti-DNS rebinding) e aplicam sandbox e CSP estritos em iframes.',
        aplicacaoNoSistema: 'validateSafeExternalUrl() em /api/proxy-portal e /api/lan/reconciliar-lote.'
      },
      {
        numero: 25,
        titulo: 'Validação Estrita de Esquema contra Mass Assignment',
        regra:
          'Rotas sensíveis validam o corpo da requisição com esquemas estritos (.strict()), rejeitando imediatamente (HTTP 400) quaisquer campos não declarados ou tentativas de injeção de privilégios.',
        aplicacaoNoSistema: 'parseStrictBodyOrReject() com Zod .strict() nas rotas críticas.'
      },
      {
        numero: 26,
        titulo: 'CORS Confiável e Zero Segredos Expostos no Front-End',
        regra:
          'Origens CORS são restritas a domínios confiáveis (sem wildcard autenticado) e nenhuma chave privada, senha de banco ou segredo de assinatura é enviado ao navegador ou gravado no código-fonte.',
        aplicacaoNoSistema: 'isTrustedCorsOrigin() e segregação estrita de variáveis em process.env.'
      }
    ]
  },
  {
    id: 'confirmacao-humana-lgpd',
    romano: 'TÍTULO VII',
    nome: 'Segurança Operacional Humana e Conformidade LGPD',
    artigos: [
      {
        numero: 27,
        titulo: 'Confirmação Obrigatória Antes → Depois em Ações Sensíveis',
        regra:
          'Nenhuma alteração ou arquivamento sensível (permissões, licenças, caixa, estoque, CMV, cargos, equipe, cadastros, preços PDV, perímetro GPS, backups) pode ser persistida sem janela explícita exibindo o estado Anterior e o Novo estado.',
        aplicacaoNoSistema: 'SensitiveChangeConfirmHost + requestSensitiveChangeConfirm() em toda a interface.'
      },
      {
        numero: 28,
        titulo: 'Frase de Confirmação Digitada em Operações Irreversíveis',
        regra:
          'Ações de impacto sistêmico elevado — como restauração completa de backup ou anonimização LGPD — exigem digitação explícita de palavra-chave de segurança (RESTAURAR ou ANONIMIZAR) antes da execução.',
        aplicacaoNoSistema: 'Propriedade requirePhrase em SensitiveChangeConfirm.'
      },
      {
        numero: 29,
        titulo: 'Proibição de Diálogos Nativos do Navegador',
        regra:
          'É proibido o uso de window.alert, window.confirm ou window.prompt em qualquer fluxo do ERP, garantindo consistência visual, acessibilidade e funcionamento íntegro em PWA e iframes.',
        aplicacaoNoSistema: 'Modais React dedicados e feedback inline em todos os componentes.'
      },
      {
        numero: 30,
        titulo: 'Portabilidade, Consentimento e Anonimização LGPD',
        regra:
          'O aceite expresso dos termos é registrado com IP e timestamp UTC; titulares/proprietários podem exportar seus dados isolados em pacote .zip (Art. 18, V) e anonimizar dados pessoais preservando o rastro fiscal.',
        aplicacaoNoSistema: '/api/access/invite-member, /api/export-tenant-data/:id e anonimização LGPD.'
      }
    ]
  },
  {
    id: 'infraestrutura-backups-supplychain',
    romano: 'TÍTULO VIII',
    nome: 'Infraestrutura, Continuidade, Backups e Cadeia de Suprimentos',
    artigos: [
      {
        numero: 31,
        titulo: 'Backup Criptografado com Teste Real de Restauração Isolada',
        regra:
          'Backups são criptografados com AES-256-GCM e validados com restauração isolada em ambiente temporário verificando integridade estrutural, chaves estrangeiras e hash SHA-256, além de retenção inteligente (48h horárias + diários).',
        aplicacaoNoSistema: 'verifyBackupAndIsolatedRestore() e postgres-gdrive-backup.ts.'
      },
      {
        numero: 32,
        titulo: 'Isolamento de Storage Híbrido (Hot Local vs. Cold Storage)',
        regra:
          'Mídias públicas de cardápio são convertidas em WebP no armazenamento local rápido; documentos sensíveis de RH e fiscais são segregados em Cold Storage com download autenticado e URLs assinadas de curta duração.',
        aplicacaoNoSistema: 'HybridStorageService com isolamento por company_id.'
      },
      {
        numero: 33,
        titulo: 'Higiene de Repositório, Container Endurecido e Cadeia de Suprimentos',
        regra:
          'Arquivos temporários, artefatos de ambiente local e mídias não utilizadas jamais sobem para produção ou Git. O container roda com usuário não-root (node), sem escalonamento de privilégios, filesystem somente leitura (read_only) com volumes explícitos e builds determinísticos.',
        aplicacaoNoSistema: '.gitignore, .dockerignore, Dockerfile e docker-compose.prod.yml endurecidos.'
      }
    ]
  }
];
