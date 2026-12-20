# Analytics próprio — sem terceiros

_Decisão de 20/12/2026: nada de PostHog, Segment, RevenueCat ou SDKs de analytics. Tudo roda no servidor do Pinha Book, com um backoffice próprio. Telas no Figma, página **08 · Backoffice**. Implementado em [`api/`](../api/README.md) e [`backoffice/`](../backoffice/README.md)._

## 1. Princípio

O app envia **eventos de uma lista fechada** para o **servidor do Pinha Book**. O servidor guarda num Postgres, e o **backoffice** lê desse banco. Não existe SDK de terceiro no app nem cópia dos dados em outra empresa.

```mermaid
flowchart LR
  A[App Windows / Android / iOS] -- lote de eventos<br/>só com consentimento --> API[API do Pinha Book<br/>POST /v1/events]
  API -- valida contra a lista fechada<br/>descarta campos extras --> DB[(Postgres<br/>events + agregados diários)]
  DB --> BO[Backoffice web<br/>só administradores]
  BO -- exportar / excluir --> DB
```

## 2. O que nunca sai do aparelho

Título, autor, nome de arquivo, texto do livro, palavras consultadas ou salvas, trechos, destaques e notas. O servidor **descarta** qualquer propriedade que não esteja na lista, então nem um bug no app consegue gravar isso.

## 3. Consentimento

- **Opt-in** na primeira abertura (tela M02 no Figma), com "Permitir" e "Agora não" com o mesmo peso.
- Pode ser mudado em Ajustes › Privacidade. Desligar apaga a fila local e envia um último evento `analytics_consent_set{granted:false}`, sem identificador.
- Sem consentimento: nenhum evento é enviado. Erros graves também não.
- **Apagar meus dados de uso:** quem não tem conta pede pelo app (`POST /v1/events/forget` com o próprio `anon_id`); quem tem conta, pela exclusão ou exportação da conta.
- **Eventos do servidor** (`sync_completed`) só saem se a conta tiver registrado consentimento (`POST /v1/me/analytics-consent`). Sem registro, a resposta é não.

## 4. Lista fechada de eventos

Arquivo único: [`api/src/analytics/events.ts`](../api/src/analytics/events.ts), dado puro (sem biblioteca) para os apps copiarem e validarem antes de enfileirar. Mudou a lista, sobe `EVENT_SCHEMA_VERSION` e este documento muda junto.

**Não existe campo de texto livre em evento nenhum.** Todo valor é uma lista fechada, um número com faixa ou sim/não. O servidor descarta propriedade fora da lista e recusa valor fora do formato; o recusado vira só uma contagem por motivo (`analytics_rejection`), nunca o conteúdo.

| Evento | Propriedades permitidas |
|---|---|
| `app_opened` | `theme` |
| `analytics_consent_set` | `granted` |
| `book_imported` | `format`, `method`, `pages_bucket`, `size_bucket`, `has_text_layer` |
| `book_opened` | `format`, `source`, `resumed`, `progress_bucket` |
| `resume_back_to_start` | — |
| `reading_session_ended` | `format`, `minutes`, `pages_read` |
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
| `analytics_consent` | o histórico de consentimento de quem tem conta |
| `analytics_rejection` | `(day, reason, event_name) → count`: eventos recusados, sem o conteúdo |
| `admin_audit` | `at`, administrador, `action`, alvo (pseudônimo), IP, detalhe sem dado pessoal |
| `privacy_request` | pedidos de exportação e exclusão atendidos (app, backoffice ou retenção), pelo pseudônimo |

- **Retenção:** eventos brutos por **12 meses**. O laço de hora em hora recalcula `daily_metrics` dos últimos três dias (evento chega atrasado da fila offline) e apaga a partição do mês inteiro depois de 12 meses — antes, garante o agregado dela.
- **Relógio:** evento mais de 10 minutos no futuro ou mais de 8 dias no passado é recusado (a fila do app guarda 7 dias).
- **Exclusão:** apaga `events` (da conta e das instalações ligadas), `identities` e a conta. Fica registrada em `privacy_request`; se foi pelo backoffice, também em `admin_audit`, com o motivo.

## 6. Envio no app

- **Fila local:** no SQLite que o app já usa (`node:sqlite` no desktop, `expo-sqlite` no celular).
- **Envio em lote:** a cada 60 s, ao ir para segundo plano ou ao fechar. Máximo de 200 eventos por lote. Com falha, tenta de novo com espera crescente.
- **Offline:** a fila guarda até 7 dias ou 5.000 eventos e descarta os mais antigos.

## 7. Backoffice

Seis telas, já no Figma, na página **08 · Backoffice**:

| Tela | O que mostra |
|---|---|
| **Visão geral** | leitores ativos, retomadas certas, palavras por leitor, assinantes, funil de ativação, formatos abertos, recursos mais usados |
| **Retenção e funis** | coortes semanais, funil da assinatura, retenção de quem usa o dicionário |
| **Usuários** | lista por pseudônimo (`L-XXXXXX`), linha do tempo de eventos, exportar e excluir. Sem e-mail e sem conteúdo de leitura. Abrir, exportar e excluir: só administrador, e sempre auditado |
| **Saúde do app** | falhas ao abrir livro, erros de sync, versões em uso |
| **Assinaturas** | assinantes por loja, receita recorrente, motivos de cancelamento |
| **Privacidade e dados** | lista fechada, pedidos LGPD, registro de auditoria |

**Como ficou (as mesmas ferramentas do Bardofolk):**
- React 19 + Vite, site estático próprio (`backoffice/`), lendo só `/v1/admin/*` da API (Fastify).
- Consultas SQL diretas (`api/src/modules/metrics.ts`).
- Login de administrador **com Google e lista fechada** (`admin_account`), sessão de 8 horas sem renovação. Papéis: `admin` (abre, exporta, exclui) e `analista` (só números agregados). A passkey ficou para depois: cabe no mesmo ponto sem mexer nas telas.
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
- **Fichas de privacidade:** na Apple, "Dados de uso" e "Diagnóstico", não vinculados a publicidade, sem rastreamento (ATT não é necessário). No Google Play, o formulário de Segurança dos dados declara o mesmo.
- **Página da Microsoft Store:** trocar "sem rastreamento" por "sem anúncios; estatísticas anônimas só com sua permissão".
