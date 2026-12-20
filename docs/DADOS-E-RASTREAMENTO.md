# Analytics próprio — sem terceiros

_Decisão de 20/12/2026: nada de PostHog, Segment, RevenueCat ou SDKs de analytics. Tudo roda no servidor do Pinha Book, com um backoffice próprio. Telas no Figma, página **08 · Backoffice**._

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

## 4. Lista fechada de eventos

Arquivo único compartilhado entre app e servidor (`shared/analytics-events.ts`). Mudou a lista, muda a versão do esquema.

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
| `sync_completed` | `changes`, `conflicts`, `duration_ms` (servidor) |
| `*_failed` | `error_code` |

**Campos de todo evento:**
- `event_id` (UUIDv7)
- `anon_id`: UUID aleatório por instalação
- `user_id`: só com login
- `platform`, `app_version`, `ts`

## 5. Modelo de dados (Postgres)

```sql
create table events (
  event_id     uuid primary key,          -- gerado no app (idempotente: reenvio não duplica)
  ts           timestamptz not null,      -- hora no aparelho
  received_at  timestamptz not null default now(),
  anon_id      uuid not null,
  user_id      uuid,                       -- preenchido após login
  platform     text not null,              -- windows | android | ios
  app_version  text not null,
  name         text not null,
  props        jsonb not null default '{}'
) partition by range (ts);                   -- uma partição por mês

create table daily_metrics (                 -- agregados que ficam depois da retenção
  day date, platform text, metric text, value numeric,
  primary key (day, platform, metric)
);

create table identities (anon_id uuid primary key, user_id uuid not null, linked_at timestamptz not null);
create table admin_audit (id uuid primary key, at timestamptz not null, admin text not null, action text not null, target text);
```

- **Retenção:** eventos brutos por **12 meses**. Um job diário calcula `daily_metrics` e apaga as partições antigas.
- **Exclusão:** apaga `events`, `identities` e a conta do usuário. Fica registrada em `admin_audit`.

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
| **Usuários** | lista por pseudônimo, linha do tempo de eventos, exportar e excluir. Sem e-mail e sem conteúdo de leitura |
| **Saúde do app** | falhas ao abrir livro, erros de sync, versões em uso |
| **Assinaturas** | assinantes por loja, receita recorrente, motivos de cancelamento |
| **Privacidade e dados** | lista fechada, pedidos LGPD, registro de auditoria |

**Stack sugerida (simples, a mesma do desktop):**
- React + Vite para a interface, servida pela própria API (Node + Fastify).
- Consultas SQL diretas nas views.
- Login de administrador com e-mail e chave de acesso (passkey).
- Toda ação sensível (abrir o detalhe de um usuário, exportar, excluir) vai para `admin_audit`.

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
