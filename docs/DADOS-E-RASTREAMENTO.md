# Analytics próprio — sem terceiros

_Decisão de 20/12/2026: nada de PostHog, Segment, RevenueCat ou SDKs de analytics. Tudo roda no servidor do Pinha Book, com um backoffice próprio. Telas no Figma, página **08 · Backoffice**. Implementado em [`api/`](../api/README.md) e [`backoffice/`](../backoffice/README.md)._

> **Mudou em 21/12/2026 (decisão do dono do produto).** O app é freemium, e as contas gratuitas geram dados para a plataforma. Passamos a receber os livros que a pessoa lê, o tempo médio e a quantidade de livros. O compartilhamento vem **ligado** quando a pessoa aceita os termos, logo depois do primeiro login, e pode ser desligado em Ajustes › Privacidade. Antes era opt-in, sem título nem autor.

## 1. Princípio

O app envia **eventos de uma lista fechada** para o **servidor do Pinha Book**. O servidor guarda num Postgres, e o **backoffice** lê desse banco. Não existe SDK de terceiro no app nem cópia dos dados em outra empresa.

```mermaid
flowchart LR
  A[App Windows / Android / iOS] -- lote de eventos<br/>só depois do aceite --> API[API do Pinha Book<br/>POST /v1/events]
  API -- valida contra a lista fechada<br/>descarta campos extras --> DB[(Postgres<br/>events + agregados diários)]
  DB --> BO[Backoffice web<br/>só administradores]
  BO -- exportar / excluir --> DB
```

## 2. O que nunca entra nos eventos

> A sincronização da conta é outra coisa: ela guarda palavras, trechos e notas só para mostrar à própria pessoa nos outros aparelhos dela (ver [CONTA-E-ASSINATURA.md](CONTA-E-ASSINATURA.md), seção 5). Esses dados ficam em `sync_item` e **não alimentam estatística nenhuma**; o backoffice vê só a quantidade de registros.

Nome de arquivo, texto do livro, palavras consultadas ou salvas, trechos, destaques e notas. Título e autor só vão no evento `book_reading_updated`, com conta e consentimento, e um PDF só conta como livro se tiver autor e pelo menos 49 páginas (contrato e exame também são PDF). O servidor **descarta** qualquer propriedade que não esteja na lista, então nem um bug no app consegue gravar isso.

## 3. Consentimento

- **No aceite dos termos**, logo depois do primeiro login social. A tela diz o que é compartilhado e que já vem ligado. Antes do aceite, nada é enviado. Quem não aceita sai da conta.
- **Três grupos** em Ajustes › Privacidade, ligados de fábrica e desligáveis um a um: **livros** (`book_reading_updated`), **hábitos** (`reading_profile_updated`, `reading_session_ended`) e **uso do app** (os demais).
- Desligar um grupo apaga a fila local dele. Com os três desligados, o app registra `POST /v1/me/analytics-consent {granted:false}`, e a conta sai dos números de leitura do backoffice na hora.
- **O servidor confere de novo:** livros e hábitos só entram com sessão válida e consentimento registrado da conta. Sessão válida é a mesma das outras rotas: a conta existe e o token é posterior ao "sair de todos os aparelhos". Sem isso, o evento de uso entra sem dono e o de livro ou hábito é recusado. O aceite fica em `terms_acceptance` (versão e data), e outro aparelho não pergunta de novo.
- Privacidade só é mencionada nos termos e na área de Privacidade; nada em onboarding ou login.
- **Apagar meus dados de uso:** pelo app (`POST /v1/events/forget` com o próprio `anon_id`), o que apaga tudo que aquela instalação enviou. Excluir a conta apaga os dados de todos os aparelhos.
- **Eventos do servidor** (`sync_completed`) só saem se a conta tiver registrado consentimento (`POST /v1/me/analytics-consent`). Sem registro, a resposta é não.

## 4. Lista fechada de eventos

Arquivo único: [`api/src/analytics/events.ts`](../api/src/analytics/events.ts), dado puro (sem biblioteca) para os apps copiarem e validarem antes de enfileirar. Mudou a lista, sobe `EVENT_SCHEMA_VERSION` e este documento muda junto.

**O único texto é o título (até 200 caracteres) e o autor (até 120)**, limpos e cortados. Todo outro valor é uma lista fechada, um número com faixa ou sim/não. A lista está na versão 2; lotes da versão 1 continuam aceitos. O servidor descarta propriedade fora da lista e recusa valor fora do formato; o recusado vira só uma contagem por motivo (`analytics_rejection`), nunca o conteúdo.

| Evento | Propriedades permitidas |
|---|---|
| `app_opened` | `theme` |
| `analytics_consent_set` | `granted` |
| `book_imported` | `format`, `method`, `pages_bucket`, `size_bucket`, `has_text_layer` |
| `book_opened` | `format`, `source`, `resumed`, `progress_bucket` |
| `resume_back_to_start` | — |
| `book_reading_updated` (só com conta) | `title`, `author`, `medium` (digital/papel), `status`, `pages`, `progress`, `minutes`. Uma vez por dia, só os livros que mudaram |
| `reading_profile_updated` (só com conta) | `books_total`, `books_reading`, `books_finished`, `books_finished_year`, `active_days_30`, `minutes_30`, `avg_minutes_active_day`, `streak`, `daily_goal_minutes`. Uma vez por dia |
| `reading_session_ended` | `format` (inclui `paper`), `minutes`, `pages_read` |
| `word_looked_up` | `kind` (palavra/frase), `result`, `from_cache` |
| `word_saved` / `word_removed` | `kind` |
| `phrase_translated` | — |
| `reader_settings_changed` | `setting` (fonte, tamanho, tema, espaçamento) |
| `screen_viewed` | `screen` |
| `signup_completed` / `login_completed` / `logout` | `method` |
| `paywall_viewed` | `trigger` |
| `checkout_started` | `period`, `store` |
| `sync_completed` | `changes`, `conflicts`, `duration_ms` (só o servidor emite) |
| `book_open_failed`, `import_failed`, `sync_failed`, `upload_failed`, `login_failed`, `purchase_failed`, `lookup_failed` | `error_code` (lista fechada: `drm_protected`, `unsupported_format`, `corrupt_file`, `too_large`, `network`, `timeout`, `server_error`, `quota_exceeded`, `not_found`, `permission_denied`, `auth_cancelled`, `auth_failed`, `payment_cancelled`, `payment_failed`, `conflict`, `unknown`) |

As faixas (`pages_bucket`, `size_bucket`, `progress_bucket`), as telas de `screen_viewed` e os valores de cada propriedade estão no arquivo, e aparecem na tela B06.

**Campos de todo evento:**
- `event_id` (UUIDv7)
- `anon_id`: UUID aleatório por instalação
- `user_id`: só com login — preenchido pelo servidor a partir da sessão, nunca pelo corpo do lote
- `platform`, `app_version`, `ts`

## 5. Modelo de dados (Postgres)

O schema completo está em [`api/src/db/schema.ts`](../api/src/db/schema.ts). Para o analytics:

| Tabela | O que guarda |
|---|---|
| `events` | `event_id` (gerado no app; reenvio não duplica), `ts` (hora do aparelho), `received_at`, `anon_id`, `user_id`, `platform`, `app_version`, `name`, `props`, `schema_version`. **Particionada por mês**; chave `(event_id, ts)` |
| `daily_metrics` | `(day, platform, metric) → value`: o que fica depois da retenção, sem ninguém dentro |
| `identities` | `anon_id → user_id`, ligada no login, só com consentimento |
| `analytics_consent` | o histórico de consentimento de quem tem conta: uma linha por mudança de escolha (repetir a mesma resposta não grava de novo) |
| `terms_acceptance` | que versão dos termos cada conta aceitou, e quando |
| `analytics_rejection` | `(day, reason, event_name) → count`: eventos recusados, sem o conteúdo |
| `admin_audit` | `at`, administrador, `action`, alvo (pseudônimo), IP, detalhe sem dado pessoal |
| `admin_access_log` | todo pedido ao backoffice, aceito ou recusado: quando, desfecho, rota, status, código do erro, administrador, IP, navegador e, só na entrada recusada, o e-mail que tentou (cifrado). 12 meses |
| `privacy_request` | pedidos de exportação e exclusão atendidos (app, backoffice ou retenção), pelo pseudônimo |

- **Retenção:** eventos brutos por **12 meses**. O laço de hora em hora recalcula `daily_metrics` dos últimos três dias (evento chega atrasado da fila offline) e apaga a partição do mês inteiro depois de 12 meses — antes, garante o agregado dela.
- **Relógio:** evento mais de 10 minutos no futuro ou mais de 8 dias no passado é recusado (a fila do app guarda 7 dias).
- **Exclusão:** apaga `events` (da conta e das instalações ligadas), `identities` e a conta. Fica registrada em `privacy_request`; se foi pelo backoffice, também em `admin_audit`, com o motivo.

### Clubes de leitura (fases 1 e 2, ainda sem app)

Não é analytics: é conteúdo e participação, e segue a regra da conta.

| Tabela | O que guarda | Na exclusão da conta |
|---|---|---|
| `public_profile` | nome escolhido para os clubes, avatar ilustrado (1 a 6), quando confirmou maioridade e aceitou as regras | sai (`CASCADE`) |
| `club_member`, `club_post`, `club_post_reaction`, `club_meeting_rsvp`, `account_block` | participação, capítulo em que está (para não dar spoiler), mensagens, reações, presença, bloqueios | sai |
| `push_token`, `notification_preference`, `notification` | token do Firebase com a língua do app, preferências, caixa de entrada (90 dias). O aviso leva ids, nunca o texto de uma mensagem | sai |
| `club`, `club_book`, `club_stage`, `club_meeting`, `club_invite` | o clube e o que o dono configurou, inclusive a fila dos próximos livros (`upcoming_position`) e o pedido para aparecer na busca (`listing`, com as datas do pedido e da revisão). Na busca aparecem só nome, sobre, livros, quantas pessoas e o nome público de quem criou. Convite guarda só o hash do código | o clube do dono **se encerra** antes de a conta sumir |
| `content_report` | denúncia de mensagem ou de link de compra: motivo, prazo de 2 dias úteis, decisão. Sem cópia da mensagem; do link, o endereço (público no clube), para achar e barrar o mesmo link | fica, **sem dono** (`SET NULL`): é registro de moderação |
| `club_link_click` | quem já clicou hoje em cada link de compra, só para contar um clique por pessoa, link e dia na métrica da parceria. Apagado depois de dois dias | sai |

- A exportação de dados (`/v1/me/export`) inclui o perfil, as participações e as mensagens.
- O backoffice vê os clubes e as denúncias pelo pseudônimo, nunca pelo nome escolhido. Ler a mensagem denunciada fica em `admin_audit`.
- **Antes de abrir os clubes:** a Privacidade e os Termos precisam falar do perfil público, das mensagens, do Google como entrega dos avisos e das regras de convivência, com revisão do advogado. Ainda não mudaram, porque nenhum app usa os clubes.

## 6. Envio no app

- **Fila local:** no SQLite que o app já usa (`node:sqlite` no desktop, `expo-sqlite` no celular).
- **Envio em lote:** a cada 60 s, ao ir para segundo plano ou ao fechar. Máximo de 200 eventos por lote. Com falha, tenta de novo com espera crescente.
- **Offline:** a fila guarda até 7 dias ou 5.000 eventos e descarta os mais antigos.

## 7. Backoffice

Dez telas. As seis primeiras estão no Figma, na página **08 · Backoffice**; Denúncias e Clubes estão na página **Clubes de leitura** (BK1, BK2); Leitura e Acessos ainda não:

| Tela | O que mostra |
|---|---|
| **Visão geral** | leitores ativos, retomadas certas, palavras por leitor, assinantes, funil de ativação, formatos abertos, recursos mais usados |
| **Retenção e funis** | coortes semanais, funil da assinatura, retenção de quem usa o dicionário |
| **Usuários** | lista por pseudônimo (`L-XXXXXX`), linha do tempo de eventos, exportar e excluir. Sem e-mail e sem conteúdo de leitura. Abrir, exportar e excluir: só administrador, e sempre auditado |
| **Saúde do app** | falhas ao abrir livro, erros de sync, versões em uso |
| **Assinaturas** | assinantes por loja, receita recorrente, motivos de cancelamento |
| **Leitura** (B07) | tempo médio por dia lido, dias lidos, livros por conta, concluídos no ano e livros mais lidos. Médias só a partir de 5 contas, título só com 5 leitores ou mais, e nunca ligado a uma conta |
| **Privacidade e dados** | lista fechada, pedidos LGPD, registro de auditoria |
| **Denúncias** (BK1) | fila por prazo de 2 dias úteis, sem texto; ao abrir, a mensagem e as três anteriores da etapa, por pseudônimo, e a decisão (ocultar, advertir, remover do clube, suspender o clube, arquivar). Só administrador, sempre auditado |
| **Clubes** (BK2) | clubes por nome, tipo, dono (pseudônimo), tamanho, mensagens em 30 dias e denúncias abertas; ao abrir, livro, etapa e atividade (encontros, denúncias, entradas), nunca mensagem; suspender e reativar com motivo. Só administrador, sempre auditado |
| **Acessos** (B08) | quem entrou e quem tentou: entradas, entradas recusadas (com o e-mail que tentou), tokens inválidos, pedidos sem permissão, caminhos inexistentes, com IP e navegador, e o total de recusas nas últimas 24 horas. Só administrador |

**Como ficou (as mesmas ferramentas do Bardofolk):**
- React 19 + Vite, site estático próprio (`backoffice/`), lendo só `/v1/admin/*` da API (Fastify).
- Consultas SQL diretas (`api/src/modules/metrics.ts`).
- Login de administrador **com Google e duas listas fechadas**: `admin_account` e a variável `ADMIN_EMAILS` do servidor (por enquanto, só o e-mail do dono do produto), com e-mail verificado pelo Google; sessão de 8 horas sem renovação. Todo pedido, inclusive o recusado, fica em `admin_access_log`. Papéis: `admin` (abre, exporta, exclui) e `analista` (só números agregados). No registro de auditoria, o analista vê data, nome de quem agiu, ação e alvo (pseudônimo); IP, e-mail da equipe e o detalhe (como o motivo de uma exclusão) saem só para `admin`, também na API. A passkey ficou para depois: cabe no mesmo ponto sem mexer nas telas.
- Toda ação sensível (entrar, abrir o detalhe de um usuário, exportar, excluir, mudar a equipe) vai para `admin_audit`.

## 8. Onde roda (decisão pendente)

Tudo pode morar num **único servidor seu**: Postgres + API Node + backoffice. As opções:

| Opção | Prós | Contras |
|---|---|---|
| **VPS própria** (por exemplo, a Hostinger que já está conectada aqui) | controle total, custo fixo | você cuida de backup e atualizações |
| **Postgres gerenciado** (Neon) + API num servidor seu | backup e escala prontos | o banco fica num provedor de infraestrutura |

As duas opções são infraestrutura, não ferramenta de analytics: nenhum terceiro lê ou processa os dados.

## 9. Lojas e privacidade

- **Política de privacidade:** ganha uma seção "Estatísticas de uso", com o que coleta, o que nunca coleta, a retenção de 12 meses e como desligar.
- **Fichas de privacidade:** na Apple, "Dados de uso", "Diagnóstico" e, com conta, "Outro conteúdo do usuário" (livros lidos) e e-mail, **vinculados à pessoa**, sem publicidade nem rastreamento entre apps (ATT não é necessário). No Google Play, o formulário de Segurança dos dados declara o mesmo.
- **Página da Microsoft Store:** não prometer "sem rastreamento" nem "tudo fica no seu computador", e responder **sim** para coleta de dados pessoais.
