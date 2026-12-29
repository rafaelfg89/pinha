# Pinha Book · API

Backend próprio do Pinha Book. Node 22.6+ · Fastify 5 · Postgres 17 · Drizzle ·
Zod · jose. As mesmas ferramentas e convenções da API do Bardofolk.

O app é **offline-first e continua completo sem conta**. Esta API existe para
três coisas, e nenhuma delas é necessária para ler:

1. **Sincronização (grátis) e Pinha Cloud (pago):** os dados de leitura iguais
   em todos os aparelhos da conta e, na assinatura, os arquivos dos livros.
2. **Assinatura:** vendida **só no site** desde 21/12/2026, cobrada pelo Asaas
   (`src/billing/`, `src/modules/billing.ts`). A validação de recibos das lojas
   (`src/stores/`) continua no código, sem uso.
3. **Analytics próprio:** eventos de uma lista fechada, só com consentimento,
   lidos pelo backoffice (`../backoffice`).

Produto e regras: [`docs/CONTA-E-ASSINATURA.md`](../docs/CONTA-E-ASSINATURA.md)
e [`docs/DADOS-E-RASTREAMENTO.md`](../docs/DADOS-E-RASTREAMENTO.md). Mudou uma
regra ou o schema, muda o documento na mesma entrega.

## Subir localmente

```powershell
cd api
npm install
npm run env:local        # cria o .env com quatro chaves aleatórias (não sobrescreve)
npm run db:up            # Postgres 17 no Docker, porta 5434
npm run db:migrate
npm run db:seed -- --demo   # planos, admin local e dados de exemplo para o backoffice
npm run dev              # http://localhost:3340
```

```powershell
npm run typecheck
npm test                 # testes contra o Postgres real, em série
npm run test:sync-apps   # os apps do Windows e do celular sincronizando por esta API
npm run test:cloud-engine # o motor da Pinha Cloud dos apps (src/shared/cloudEngine.ts) contra esta API
npm run test:cloud-phone # a Pinha Cloud do celular de ponta a ponta: envio, Wi-Fi, download, tirar da nuvem
npm run smoke            # 37 passos por HTTP de verdade (ver "Testes")
```

Sem as variáveis obrigatórias o processo **não sobe** — de propósito, como no
Bardofolk. `NODE_ENV` é uma delas e não tem padrão: no servidor é
**`NODE_ENV=production`**, e é ela que liga as travas de produção. Em produção,
o `env.ts` exige ainda CORS fechado, HTTPS, Google e as quatro chaves diferentes
entre si, e, com o Asaas ligado, o Asaas de produção (`ASAAS_ENVIRONMENT=production`
e chave `$aact_prod_`): o Sandbox se testa só na própria máquina. O banco não
pode ser o do exemplo: `DATABASE_URL` em localhost, sem senha, com a senha
igual ao usuário ou de fábrica (`pinha`, `postgres`…) ou sem `sslmode=require`
não sobe. `APPLE_ROOT_FINGERPRINTS` fica vazia: em produção só vale a raiz da
Apple, e as chaves de teste de `src/stores/fixtures/` não assinam nada.
`NODE_ENV=test`, que abre as portas dos testes, só sobe com `PUBLIC_API_URL` e
banco locais.

O IP de cada pedido, que os tetos usam, vem do proxy da hospedagem: a API confia
nos `TRUST_PROXY_HOPS` saltos mais próximos (padrão 1, o proxy da Hostinger), e
o que vem antes no `X-Forwarded-For` foi escrito pelo cliente e é ignorado. Os
tetos nunca contam por cabeçalho que o cliente escolhe; as consultas da cobrança,
que falam com o Asaas, têm teto próprio por conta. Depois de publicar, confira:
mais de 20 pedidos seguidos a `POST /v1/auth/refresh`, com `X-Forwarded-For`
diferente em cada um, precisam levar 429. A Apple é opcional: sem nenhuma variável dela, a entrada com a Apple
responde `APPLE_NOT_CONFIGURED`; com alguma, a chave de revogação é obrigatória.

O backoffice local entra sem Google com `ADMIN_DEV_LOGIN=true` (o
`env:local` já liga) e o e-mail `admin@pinha.local` do seed (que precisa estar
em `ADMIN_EMAILS`, se ela estiver preenchida). Essa porta só é
registrada com a variável e `NODE_ENV` development ou test, só atende quem chama
do próprio computador, e o processo recusa subir com ela em produção ou com
`PUBLIC_API_URL` fora de localhost. Nunca monte o `.env` do servidor a partir
do `.env` local.

## Estrutura

```
src/
  main.ts            entrada de produção (síncrona no topo: regra da Hostinger)
  server.ts          Fastify, helmet, CORS, rate limit, log sem token
  env.ts             configuração validada na partida
  auth/              Google, Apple, sessão, fluxo web da Apple, backoffice
  modules/           regras de negócio (uma por domínio), com teste
  stores/            verificação de recibo: Apple (JWS), Google Play, Microsoft
  storage/           arquivos no disco e URLs assinadas
  analytics/         lista fechada, ingestão, retenção
  routes/            HTTP só: valida, autoriza, chama o módulo
  jobs/              o laço de manutenção (de hora em hora) e o envio dos avisos (na hora)
  db/                schema, migrações, seed
```

## As rotas (contrato para os apps)

Envelope igual ao do Bardofolk: sucesso `{ "data": … }`; erro
`{ "error": { "code", "message", "userMessage" }, "meta"? }`. **O app liga a
mensagem ao `code`**, nas três línguas do app; `userMessage` (em português) é
só o texto de reserva. 429 traz `Retry-After`.

Todo pedido autenticado manda `Authorization: Bearer <accessToken>`. O app
pode mandar `X-Device-ID` (o mesmo `deviceId` do login) e `X-Request-ID`.

`device` = `{ deviceId: string (8–100, [A-Za-z0-9._:-]), platform: "ios"|"android"|"windows"|"web", appVersion? }`.

### Entrar (só Google e Apple — não existe cadastro por e-mail)

| Rota | Corpo | Quem usa |
|---|---|---|
| `POST /v1/auth/google` | `{ idToken, nonce?, device, anonId? }` | iOS, Android, web (SDK do Google entrega o `id_token`) |
| `POST /v1/auth/google/desktop` | `{ code, codeVerifier, redirectUri, device, anonId? }` | Windows: navegador do sistema + loopback `http://127.0.0.1:<porta>/…` + PKCE |
| `POST /v1/auth/apple` | `{ idToken, nonce, authorizationCode?, device, anonId? }` | iOS nativo. Mande o `nonce` cru; o SHA-256 dele vai para a Apple |
| `GET /v1/auth/apple/start` | `?return=loopback&port=N` ou `?return=deeplink` ou `?return=web`, `&challenge=<S256>&state=<do app>` | Windows, Android, web: abre no navegador |
| `POST /v1/auth/apple/callback` | (form da Apple) | a Apple chama; responde 303 para o app |
| `POST /v1/auth/handoff` | `{ code, codeVerifier, device, anonId? }` | o app troca o código que voltou por sessão |
| `POST /v1/auth/refresh` | `{ refreshToken, device? }` | todos |
| `POST /v1/auth/logout` | `{ refreshToken }` | 204 |
| `POST /v1/auth/logout-all` | — (Bearer) | "Sair de todos os aparelhos": 204 |

Resposta de entrada: `{ accessToken, refreshToken, expiresIn, newAccount, account }`,
com `account = { id, email, providers, storeAccountToken, cloud, createdAt }`.

**Sessão.** Access token JWT de 15 minutos, em memória. Refresh opaco de 60
dias no armazenamento seguro do aparelho (Keychain, Keystore,
`safeStorage` do Electron), **rotativo**: cada `refresh` devolve um novo e
invalida o anterior; reapresentar o antigo derruba o aparelho inteiro
(`REFRESH_TOKEN_REUSED`). A renovação nunca muda o aparelho da sessão: o
`device.deviceId` do pedido é ignorado, para que quem roubou o token não escape
da revogação dizendo ser outro aparelho. Só o hash do refresh vai para o banco.

**Apple pelo navegador (Windows, Android, web).** O app gera um
`codeVerifier` (43–128 caracteres), abre
`/v1/auth/apple/start?return=…&challenge=base64url(sha256(verifier))`, a Apple
volta para `/v1/auth/apple/callback` (HTTPS, aqui) e o navegador é mandado
para `http://127.0.0.1:<porta>/callback?code=…&state=…` ou
`pinhabook://auth/callback?code=…`. O app chama `/v1/auth/handoff` com o
`code` e o `codeVerifier`. O código vale dois minutos e uma vez; sem o
verifier não vale nada — um link `pinhabook://` interceptado é inútil.
Cancelado na Apple, volta `?error=cancelled`.

**Google no Windows.** Navegador do sistema (o Google bloqueia webview
embutida), redirect para `http://127.0.0.1:<porta livre>/` e PKCE. O app manda
o `code`, o `codeVerifier` e o `redirectUri` exato; a troca com o Google é
feita aqui, para o instalador não carregar segredo nenhum.

### A conta

| Rota | |
|---|---|
| `GET /v1/me` | conta, `cloud` (`mode: full | read_only | none`), `termsVersion` (ou null) e `usage` (bytes, livros, cota) |
| `GET /v1/me/export` | JSON com tudo que o servidor tem sobre a pessoa (LGPD) |
| `DELETE /v1/me` | corpo `{ "confirm": "DELETE_MY_ACCOUNT" }`. Exclui e revoga a Apple |
| `POST /v1/me/terms` | `{ version: "2026-12-22" }` — aceite dos termos (`TERMS_VERSION` do app). Repetir não muda a data do primeiro aceite |
| `POST /v1/me/analytics-consent` | `{ granted }` — sem isto o servidor recusa livros e hábitos, e não emite `sync_completed` |

**Primeira entrada.** Toda resposta de login traz `account.termsVersion`. Se
for null ou mais velha que a do app, o app mostra os termos antes de qualquer
outra tela; no aceite, manda `/v1/me/terms` e depois `/v1/me/analytics-consent`.
Use este campo, e não `newAccount`: pelo navegador da Apple ele vem sempre falso.

Antes de excluir, o app **avisa que a assinatura continua na loja** e mostra
como cancelar (exigência da App Store).

### Sincronização

| Rota | |
|---|---|
| `POST /v1/sync/push` | `{ deviceId, platform, appVersion?, changes: [{ collection, id, updatedAt, deletedAt?, data }] }` (≤ 500) |
| `GET /v1/sync/pull` | `?since=<rev>&limit=<≤1000>` → `{ changes, rev, hasMore }` |

Resposta do push: `{ rev, applied, remapped: [{collection, from, to}], stale, rejected }`.
**Aplique `remapped` antes do próximo push** (troque o id local). `stale` são
mudanças mais velhas que as do servidor: o próximo pull traz a vencedora.
`410 SYNC_RESET_REQUIRED` = o aparelho ficou mais de 180 dias parado: baixe
tudo de novo com `since=0`.

Coleções e campos (`updatedAt`/`deletedAt` em milissegundos):

| `collection` | `data` | chave natural | conflito |
|---|---|---|---|
| `book` | `md5, title, author?, format, sizeBytes, pageCount?, addedAt, lastOpenedAt?, keepOffCloud?` | md5 | último vence; apagar tira o arquivo da nuvem; `keepOffCloud`: a pessoa tirou da nuvem, nenhum aparelho manda de novo |
| `position` | `bookId, page?, locator?, progress (0–1), platform?` | livro | a mais recente vence |
| `bookmark` | `bookId, page?, locator?, label?` | livro + página/local | último vence |
| `highlight` | `bookId, page?, locator?, text, note?, color?` | — | último vence |
| `word` | `term, lang, ipa?, translation?, status, lookupCount` | idioma + termo | campos: último vence; `lookupCount` é **deste aparelho** e o servidor soma |
| `word_occurrence` | `wordId, bookId?, page?, sentence?` | — | união |
| `reading_day` | `day (AAAA-MM-DD), bookId, seconds, pages` | aparelho + dia + livro | um por aparelho, só cresce; o app soma |
| `setting` | `key, value` | chave | último vence |
| `paper_book` | `title, author?, pageCount?, currentPage?, status, coverColor, genre?, isbn?, rating?, addedAt, startedAt?, finishedAt?` | — | último vence |
| `paper_note` | `bookId, page?, text, createdAt` | — | último vence |
| `reading_session` | `bookId, mode, startedAt, endedAt, readSeconds, restSeconds, blocksDone, startPage?, endPage?` | — | união |

`bookmark`, `highlight`, `word` e `word_occurrence` aceitam ainda `createdAt`.

**Sincronizar é da conta gratuita.** Basta ter aceitado os termos a partir de
2026-12-22, que explicam esta guarda; antes disso a resposta é
`403 TERMS_REQUIRED`. O que a assinatura libera são os arquivos (abaixo), e o fim
dela apaga só os arquivos.

Tetos da conta gratuita, para que ninguém use a sincronização como depósito.
Cada mudança que passa volta sozinha em `rejected`; o resto do lote segue:

| `code` | quando |
|---|---|
| `INVALID_DATA` | `data` fora do formato da coleção |
| `RECORD_TOO_LARGE` | o registro guardado, **depois da fusão**, passaria de 16 KB |
| `TOO_MANY_RECORDS` | a conta já tem 50 mil registros |
| `TOO_MUCH_DATA` | os dados da conta passariam de 20 MB |
| `NATURAL_KEY_TAKEN` | a mudança leva um registro para a chave natural de **outro** registro vivo (o marcador movido para uma página que já tem marcador, a palavra corrigida para um termo que já existe). O registro do servidor fica como estava |

Apagar e encolher passam sempre, mesmo com a conta no teto. A chave de uma
lápide fica livre para quem chegar. Na palavra, o servidor guarda a contagem de
até 20 aparelhos (os que mais consultaram); cada um vai até 1 milhão.

`POST /v1/me/analytics-consent` só grava quando a escolha muda: repetir a mesma
resposta não cria outra linha no histórico.

### Livros na nuvem

| Rota | |
|---|---|
| `POST /v1/uploads` | `{ md5, sizeBytes, format }` → `{ status: "exists", file }` ou `{ status: "upload", upload }` |
| `GET /v1/uploads/:id` | `{ receivedBytes, sizeBytes, chunkMaxBytes, expiresAt }` — para retomar |
| `PUT /v1/uploads/:id?offset=N` | corpo `application/octet-stream`, ≤ `chunkMaxBytes` (8 MB) |
| `POST /v1/uploads/:id/complete` | confere MD5, formato e DRM; devolve o arquivo |
| `DELETE /v1/uploads/:id` | desiste |
| `GET /v1/files` | os livros da nuvem (sem título: o título vem do sync, `book.md5`) |
| `POST /v1/files/:md5/url` | `{ url, expiresAt, sizeBytes, format }`: URL assinada de 5 minutos |
| `DELETE /v1/files/:md5` | tira da nuvem e devolve a cota |
| `GET /v1/files/download?t=…` | o download; aceita `Range: bytes=N-` |

Como **o que sobe pelo celular aparece no desktop e na web**: o celular manda o
arquivo (`/v1/uploads`) e o registro `book` com o mesmo `md5` (`/v1/sync/push`).
Os outros aparelhos recebem o `book` no `pull`, veem pelo `GET /v1/files` que o
`md5` está na nuvem e baixam pela URL assinada quando a pessoa abrir.

O Windows calcula o MD5 além do SHA-256 que já usa: é a chave da nuvem nos
dois apps. As regras de envio (um livro por vez, retomar, o que fazer com cada
recusa) estão em `src/shared/cloudEngine.ts`, o mesmo arquivo nos dois apps.

Erros que o app trata: `CLOUD_REQUIRED` / `CLOUD_READ_ONLY` (402),
`CLOUD_QUOTA_EXCEEDED` / `BOOK_TOO_LARGE` (413), `CLOUD_STORAGE_FULL` (507: o
disco do servidor está quase cheio; tente de novo depois), `UPLOAD_OFFSET_MISMATCH` (409,
com `meta.receivedBytes`), `UPLOAD_CHECKSUM_MISMATCH`, `BOOK_DRM_PROTECTED`,
`BOOK_FORMAT_MISMATCH` (422).

### Assinatura no site

| Rota | |
|---|---|
| `GET /v1/billing/plans` | (público) os planos e se a venda está aberta |
| `GET /v1/billing` | assinatura e pagamentos da conta |
| `POST /v1/billing/checkout` | `{ productId }` → `{ subscriptionId, url }`: cartão, na página de pagamento do Asaas |
| `POST /v1/billing/pix` | `{ productId, name, cpf }` → `{ subscriptionId }`: Pix, pago na nossa tela. O CPF vai direto ao Asaas, sem log nem banco |
| `GET /v1/billing/pix/:id` | o QR Code (PNG em base64) e o código copia e cola, pedidos ao Asaas na hora; ou `{ status: paid }` |
| `GET /v1/billing/checkout/:id` | `{ status: paid \| waiting }`, perguntado ao Asaas na hora |
| `POST /v1/billing/change-plan` | `{ productId }`, vale na próxima cobrança |
| `POST /v1/billing/card-change` | → `{ subscriptionId, url }`: o cartão novo, numa página do Asaas. Clicar de novo devolve a mesma página enquanto ela vale |
| `POST /v1/billing/cancel` · `refund` | para de renovar · devolve em até 7 dias |
| `POST /v1/webhooks/asaas` | avisos do Asaas, com o segredo em `asaas-access-token` |

**O número do cartão nunca passa por aqui.** Nome e CPF do Pix passam, sem ficar. E um aviso nunca libera nada
sozinho: ele só diz onde olhar, e `syncSubscription` pergunta ao Asaas e
recalcula tudo. É o mesmo caminho da volta do pagamento e do laço de hora em hora.

**Trocar o cartão.** O Asaas só troca o cartão de uma recorrência recebendo o
número, ou um token feito com ele, pelo nosso servidor. Então a troca é uma
contratação nova (`web_subscription.replaces_id`), na página do Asaas, do mesmo
plano, cuja primeira cobrança é o fim do período pago (`starts_after`). Com a
renovação já recusada, a primeira cobrança é hoje e o período emenda no
anterior. Quando o Asaas confirma a nova, `finishCardChange` encerra a
recorrência antiga, tira do ar a cobrança atrasada dela e marca `replaced_by_id`,
numa transação com a linha travada: uma recorrência por vez. Se uma segunda troca
for confirmada depois, ela é desfeita e o que cobrou volta. A renovação antiga paga
com atraso depois da troca também volta (`escaped`). O prazo de 7 dias para desistir
conta do primeiro pagamento da assinatura, em qualquer cartão.

No Asaas, o cliente do Pix leva em `externalReference` o pseudônimo da conta
(`L-XXXXXX`, o mesmo do backoffice), nunca o id interno. Nada lê esse campo de
volta: a cobrança acha a conta pelo `externalReference` da própria cobrança, que é
o id da contratação.

A sessão do site é um cookie `HttpOnly` lido só em `/v1/web/*` (`src/auth/web.ts`).

### E-mails

Os de serviço da assinatura saem de `modules/billing.ts` (marcados em
`billing_notice`); os da conta, de `modules/accountMail.ts` (marcados em
`account_notice`): boas-vindas no primeiro aceite dos termos, e o aviso de que
os livros vão sair da nuvem, 7 dias antes. A marca vem antes do envio e sai se
ele falhar; o laço de hora em hora manda de novo. Sem `RESEND_API_KEY`, nada sai.

| Rota | |
|---|---|
| `GET /v1/mail/unsubscribe?t=` | (público) a página com o botão de descadastro. Abrir não descadastra |
| `POST /v1/mail/unsubscribe?t=` | (público) sai das ofertas (`account.offers_opted_out_at`). É também o "um clique" do `List-Unsubscribe` |

O `t` é o id da conta com uma assinatura dele (`purposeMac`), sem e-mail.
Só tira das ofertas: os avisos de serviço continuam.
As outras rotas seguem com `Authorization`.

**Entrar no site exige `nonce`** (`src/auth/webNonce.ts`). A página pede
`POST /v1/web/sign-in/nonce` → `{ nonce }`, que também vai num cookie `HttpOnly`
(`__Host-pinha_nonce`, 10 minutos), e o entrega ao botão do Google, que o põe
dentro do `id_token`. Em `POST /v1/web/sign-in`, o `nonce` do cookie precisa
existir em `web_sign_in_nonce` (só o hash), dentro do prazo, e é gasto ali mesmo,
deu certo ou não; o `id_token` precisa trazer o mesmo valor. Um `id_token` vazado
não abre sessão de novo, nem com um cookie inventado.

**Testar sem conta no Asaas:** `npm run fake:asaas` abre um provedor de mentira
com página de pagamento (instruções no próprio script). O Pix gerado na nossa tela
é pago em `http://127.0.0.1:3350`, o "app do banco" de mentira.

**Testar no Sandbox:** crie a conta em <https://sandbox.asaas.com>, gere a chave e
ponha no `.env`, entre aspas simples, com `ASAAS_API_URL` vazio. Para o Pix,
cadastre também uma chave Pix no painel do Sandbox (pode ser aleatória). Depois:

```powershell
npm run plans:set        # grava os preços
npm run asaas:check      # confere a chave e abre uma página de exemplo
```

Na sua máquina não é preciso cadastrar os avisos: a volta do pagamento já
confere na hora. No servidor, `npm run asaas:check -- --webhook` cadastra.

### Recibos das lojas (sem uso desde 21/12/2026)

| Rota | Corpo |
|---|---|
| `GET /v1/store/products` | (público) os planos à venda |
| `POST /v1/store/apple` | `{ signedTransaction, signedRenewalInfo? }` (StoreKit 2 `jwsRepresentation`) |
| `POST /v1/store/google` | `{ purchaseToken, packageName? }` |
| `GET /v1/store/microsoft/ticket` | → `{ serviceTicket, publisherUserId }` |
| `POST /v1/store/microsoft` | `{ storeIdKey, productId }` |
| `POST /v1/webhooks/apple` | App Store Server Notifications v2 |
| `POST /v1/webhooks/google` | push do Pub/Sub (RTDN), com OIDC |

Todas devolvem `{ cloud }` atualizado. **Na compra, grave o
`account.storeAccountToken`** como `appAccountToken` (StoreKit),
`obfuscatedAccountId` (Play Billing) e `publisherUserId` (Microsoft): é o que
prende a assinatura à conta. O Windows revalida ao abrir (a Microsoft não
avisa renovação).

### Clubes de leitura

Fases 1, 2 e 4 de [`../docs/CLUBES-DE-LEITURA.md`](../docs/CLUBES-DE-LEITURA.md):
clube gratuito (aberto, por convite ou com aprovação), conversa por etapa,
moderação, encontros, avisos, fila de livros e a busca de clubes. A
lista completa de rotas está no topo de [`src/routes/clubs.ts`](src/routes/clubs.ts).

| Rota | |
|---|---|
| `PUT /v1/clubs/profile` | `{ displayName, avatar (1–6), adultConfirmed, rulesAccepted }`: o perfil que os clubes veem, pedido antes de entrar no primeiro |
| `POST /v1/clubs` | criar: só com Pinha Cloud viva (`CLUB_CREATE_REQUIRES_CLOUD`, 402). Livro, capítulos e etapas contínuas, `upcoming` (fila, até 10), `links` (até 3), `joinPolicy` (`invite`, `approval`, `open`) e `listed` (pede a busca). Tudo numa transação: link ruim não cria nada |
| `GET /v1/clubs` · `GET /v1/clubs/:id` | meus clubes · o clube, o livro, o cronograma, `upcoming`, `shelf`, `owner` e `listing` |
| `PATCH /v1/clubs/:id` | ajustes do dono. Mudar nome ou sobre de um clube na busca volta para a revisão (`listing: pending`) |
| `PUT /v1/clubs/:id/books/upcoming` · `POST /v1/clubs/:id/books/next` | a fila dos próximos · começar o primeiro da fila com o cronograma dele (o atual vai para a estante, o capítulo de cada um recomeça) |
| `GET /v1/clubs/discover` · `GET /v1/clubs/:id/public` · `POST /v1/clubs/:id/join` | a busca (só `listing: listed` e clube ativo, por nome ou livro) · o cartão do clube · entrar (aberto) ou pedir (os outros) |
| `GET /v1/admin/clubs?listing=pending` · `POST /v1/admin/clubs/:id/listing` | a fila da revisão · `{ approve, note? }`, com rastro e aviso ao dono |
| `POST /v1/clubs/:id/invites` · `POST /v1/clubs/invites/:code/accept` | convite (código aparece uma vez) · entrar: na hora, com aprovação ou na lista de espera |
| `GET /v1/clubs/:id/invites` · `DELETE /v1/clubs/:id/invites/:inviteId` | convites que ainda valem (sem o código) · revogar; só quem cuida |
| `GET\|POST /v1/clubs/:id/stages/:stageId/posts` | a conversa da etapa. À frente do capítulo da pessoa volta `locked: true`, até `?reveal=true` |
| `POST /v1/clubs/:id/meetings/:meetingId/open` | `{ roomUrl }` (Meet, Zoom, Teams ou YouTube) e avisa o clube |
| `GET /v1/notifications` · `PUT /v1/notifications/preferences` · `POST /v1/push-tokens` | caixa de entrada (o Windows lê daqui) · avisos por tipo · token do Firebase com a língua do app |

**O que o servidor garante:** para quem não participa, o clube responde "não
encontrado", igual a um id inventado; a exceção é o cartão público de um clube
aprovado na busca, que nunca traz a conversa nem quem participa. Ninguém vê o id da conta de outra
pessoa, só o `publicId` do perfil. Participante não manda link. O link da sala
só aparece com a sala aberta. Até 30 pessoas sem custo e até 3 clubes por assinante; depois, lista de
espera. Dono sem assinatura: 30 dias de aviso, depois só leitura.

**Regras de texto** ([`src/modules/textRules.ts`](src/modules/textRules.ts)).
Nomes (perfil, clube, rótulo de loja) não parecem link, não usam a marca nem
termos da equipe (`NAME_RESERVED`) e não têm palavrão nem ofensa
(`TEXT_NOT_ALLOWED`), mesmo disfarçados (`P1nh4`, `p o r r a`). Mensagens,
descrição e recado de encontro barram só ofensa de ódio, inclusive do dono;
xingamento e citação ficam com a denúncia. O detector de link pega domínio
sem `https` (`t.me/grupo`, `discord.gg`) e ponto disfarçado (`t[.]me`), sem
barrar abreviação (`cap.5`, `p.ex.`) nem ponto sem espaço (`muito.Me`). A sala
de encontro recusa página de desvio do serviço e parâmetro com outro endereço.
O clique em link de compra conta uma vez por pessoa, link e dia.

**Links de compra** ([`src/modules/bookStores.ts`](src/modules/bookStores.ts)).
Qualquer página `https`, sem encurtador (`BOOK_LINK_SHORT`). O clube devolve,
por link, `store` (a livraria reconhecida pelo domínio, ou `null`) e `host`; o
app escreve "Comprar na {store}" ou "Comprar com" e o nome do dono (`owner`),
nunca o rótulo digitado. Quem participa denuncia o link
(`POST /v1/clubs/:id/book/links/:linkId/report`); na moderação, `remove_link`
ou `warn` tiram o link, e o mesmo endereço não volta (`BOOK_LINK_REMOVED`).

**Avisos:** lembretes de encontro são agendados pelo app no próprio aparelho.
Daqui sai só o que acontece agora (sala aberta, resposta, pedido para entrar,
denúncia respondida), gravado em `notification` e enviado depois pelo
Firebase Cloud Messaging, direto, sem intermediário. Sem as variáveis `FCM_*`,
os avisos ficam só na caixa de entrada.

### Analytics

| Rota | |
|---|---|
| `POST /v1/events` | `{ anonId, platform, appVersion, schemaVersion, events: [{ eventId, name, ts, props }] }` (≤ 200) |
| `POST /v1/events/forget` | `{ anonId }` — apaga o que uma instalação já enviou, com ou sem conta |

A lista fechada é [`src/analytics/events.ts`](src/analytics/events.ts): dado
puro, para os apps copiarem e validarem antes de enfileirar. Só envie depois do
aceite dos termos e com o grupo ligado em Ajustes › Privacidade. Eventos com
`requiresAccount` (`book_reading_updated`, `reading_profile_updated`) só entram
com `Authorization` e consentimento registrado; sem isso são recusados um a um
(`no_consent`), sem derrubar o lote. O `Authorization` passa pela mesma
conferência das rotas da conta (conta existente, token posterior ao "sair de
todos"); se não passar, o lote entra sem dono, nunca recusado. Lotes na versão 1 continuam aceitos. Lote
malformado é **422**. Ao revogar, mande um lote sem `anonId` com um único
`analytics_consent_set { granted: false }`.

### Backoffice

`/v1/admin/*`, com token próprio (`aud: backoffice`). Ver
[`../backoffice/README.md`](../backoffice/README.md). Em `GET /v1/admin/audit`,
o analista recebe só `id, at, action, targetType, target, adminName`; `ip`,
`adminEmail` e `detail` vêm só para o papel `admin`.
 A moderação dos clubes
(`/v1/admin/reports`, `/v1/admin/clubs`, `/v1/admin/clubs/:id`) é só do papel
`admin`: a fila não mostra texto, e abrir a mensagem denunciada, abrir um clube
ou decidir deixa rastro.

**Quem entra.** Duas chaves: o e-mail precisa estar ativo em `admin_account`
**e** em `ADMIN_EMAILS` (obrigatória em produção), e o Google precisa ter
verificado o e-mail. As duas são conferidas a cada pedido: tirar o e-mail da
variável corta quem já está dentro. Quem está na variável e ainda não tem
linha entra como administrador na primeira vez; convidar alguém fora dela é
recusado (`ADMIN_EMAIL_NOT_ALLOWED`).

**Registro de acesso (`admin_access_log`).** Todo pedido a `/v1/admin/*` vira
uma linha, aceito ou não: entrada, entrada recusada (com o e-mail que o Google
confirmou, cifrado como o das contas), token ausente, inválido ou vencido, sem
papel, caminho inexistente, teto de pedidos. Guarda o caminho da rota (sem ids
nem consulta), o status, o código do erro, o IP e o navegador, por 12 meses.
`GET /v1/admin/access` (só `admin`) alimenta a tela Acessos.

**Testes contra a API de verdade.** `scripts/dev-session.ts` emite conta e
sessão de app pelo próprio servidor (só em development e com a API em
localhost). `npm run probe:clubs` usa essas contas para tentar o que não pode
nos clubes, nos avisos e no backoffice, e passa quando a API barra; o app do
Windows tem `npm run test:e2e:clubs-api` na raiz.

## Decisões

**Só login social, e login é o cadastro.** Não existe senha nem link por
e-mail. Google e Apple com o mesmo e-mail **verificado** caem na mesma conta;
sem e-mail verificado (ou com o relay da Apple) viram contas separadas — não
temos como provar que são a mesma pessoa.

**Nenhum nome é guardado.** O e-mail é guardado cifrado (AES-256-GCM, para a
pessoa ver em "Conta") e como HMAC (para ligar Google e Apple). O backoffice
não vê nenhum dos dois: só o pseudônimo `L-XXXXXX`, derivado do id com HMAC.

**A conta é conferida a cada requisição.** Uma leitura por chave primária, e
excluir a conta ou "sair de todos" corta na hora, sem esperar o access token
vencer.

**Excluir é apagar, não anonimizar.** Ao contrário do Bardofolk (onde o pedido
de resgate é registro financeiro do balcão), aqui o único registro financeiro
é a assinatura, e ela já mora na loja. Sai tudo; fica a linha da
`entitlement` **sem dono** (prova de cobrança, para estorno e contabilidade) e
a linha de `privacy_request` com o pseudônimo. A revogação na Apple tem fila
cifrada (`apple_revocation`): se a Apple estiver fora do ar, a conta sai mesmo
assim e o laço tenta de novo.

**Uma assinatura, uma conta.** O mesmo recibo em outra conta é recusado
(`PURCHASE_BELONGS_TO_OTHER_ACCOUNT`), e o token de conta gravado na compra
precisa bater (`PURCHASE_ACCOUNT_MISMATCH`). A exceção é a conta dona ter sido
excluída: quem volta pode reclamar a assinatura.

**Recibo da Apple sem chamar a Apple.** O JWS do StoreKit 2 é verificado aqui:
raiz fixada (Apple Root CA - G3), cadeia, OIDs da App Store e assinatura ES256.
O Google não assina o recibo, então a API pergunta à Play Developer API — também
quando chega a notificação, cujo corpo nunca é usado como verdade.

**Desduplicação nunca pula o envio entre contas.** Na mesma conta, o MD5 basta.
Entre contas, a resposta "já temos, não precisa enviar" entregaria o livro a
quem só sabe o hash (e MD5 tem colisão fabricável). Cada conta envia os bytes;
o servidor calcula o SHA-256 do que recebeu e só então guarda uma cópia. A cota
conta o tamanho de cada livro da conta, mesmo compartilhado em disco.

**Cota de 2 GB por assinante, e um piso no disco do servidor.** A cota
(`CLOUD_QUOTA_BYTES`, padrão 2 GiB) é decisão do dono do produto: o disco da
Hostinger tem uns 50 GB, para todos. Como a soma das cotas pode passar do disco,
um envio novo só abre se, depois dele e do que os envios abertos de todas as
contas ainda vão gravar, sobrarem `STORAGE_MIN_FREE_BYTES` (padrão 5 GiB) livres
no disco de `STORAGE_DIR`. Senão a resposta é `507 CLOUD_STORAGE_FULL`, com
`Retry-After` de uma hora, e nada é gravado. É o sinal para aumentar o disco.

**Arquivos no disco do servidor, privados.** Sem bucket, sem mais um terceiro
com os livros. O caminho é só hash e UUID (sem nome de usuário, sem travessia),
fora de pasta pública. O download é por URL assinada de 5 minutos com chave
própria (`FILE_URL_SECRET`), presa à conta e ao arquivo. Trocar por um
armazenamento S3 mexe só em `storage/blobStore.ts`.

**DRM e formato pelos bytes.** PDF com manipulador de segurança que não seja
`/Standard` (Adobe ADEPT, FileOpen…), EPUB com `rights.xml`, LCP, FairPlay ou
`encryption.xml` cifrando conteúdo, MOBI/AZW3 com criptografia Mobipocket e ZIP
com entrada cifrada são recusados. O embaralhamento de fontes do EPUB não é DRM
e passa. O formato declarado tem de bater com a assinatura do arquivo.

**`rev` por conta, com a linha travada.** Uma sequência global pularia mudanças
quando duas transações confirmam fora de ordem. Por conta e com `FOR UPDATE`,
as escritas de uma conta ficam em fila e o `pull` nunca perde nada.

**Analytics ligado no aceite dos termos, lista fechada, 12 meses.** O app é
freemium, e as contas gratuitas geram dados de leitura (decisão do dono do
produto, 21/12/2026). O único texto é o título e o autor do livro, limpos e
cortados, só com conta e consentimento; o resto é enum, número com faixa ou
booleano. No backoffice, título só somado e com 5 leitores ou mais, e quem
desliga o compartilhamento sai dos números na hora. O recusado vira contagem por motivo, nunca conteúdo. `events` é particionada por mês; o laço
agrega `daily_metrics` e apaga a partição inteira depois de 12 meses.

**Log sem segredo.** Sem corpo de requisição, sem `Authorization`, sem query
(onde mora o token do download), sem IP.

**Monorrepositório.** `api/` e `backoffice/` moram aqui, ao lado dos apps, em
vez de repositórios separados como no Bardofolk: o contrato das rotas muda junto
com os apps, e um PR só mostra os dois lados. Separar depois é mover a pasta.

## O laço de manutenção

`src/jobs/index.ts`, de hora em hora, dentro do processo (como no Bardofolk):
partições do mês, agregado diário, retenção de 12 meses, fila de revogação da
Apple, envios vencidos e órfãos, conteúdo sem dono, nuvens vencidas há mais de
90 dias, lápides de 180 dias, sessões mortas e fluxos de login vencidos, e nos
clubes: dono sem assinatura, salas esquecidas abertas, avisos pendentes e a
caixa de entrada de mais de 90 dias. Todo
passo é repetível; com várias instâncias, rodar duas vezes dá o mesmo resultado.

Os avisos dos clubes não esperam o laço: `src/jobs/pushLoop.ts` manda cerca de
um segundo depois de o aviso ser gravado. Se o Google falhar, tenta de novo em
1 min, 5 min, 30 min e 2 h, contados de quando o aviso nasceu. Ele acorda com o
aviso, sem consultar a fila de tempos em tempos, para não manter o banco de
produção acordado. O passo do laço de hora em hora é só a rede de segurança.

## O que ainda depende de contas (com o dono do produto)

Nada disto foi criado. Cada item é uma conta, chave ou cobrança, e fica com o
dono do produto:

| Item | Onde | Variáveis |
|---|---|---|
| Domínio e HTTPS da API (a Apple exige) | hospedagem | `PUBLIC_API_URL`, `CORS_ORIGINS` |
| Hospedagem Node + Postgres 17 | Hostinger (VPS) ou Postgres gerenciado | **`NODE_ENV=production`**, `DATABASE_URL`, `STORAGE_DIR` em disco persistente com backup, `TRUST_PROXY_HOPS` se houver mais de um proxy na frente |
| Clientes OAuth do Google (iOS, Android, web, desktop, backoffice) | Google Cloud Console | `GOOGLE_CLIENT_IDS`, `GOOGLE_DESKTOP_CLIENT_*`, `GOOGLE_BACKOFFICE_CLIENT_IDS` |
| Apple Developer (US$ 99/ano): App ID com Sign in with Apple, Services ID com o retorno `https://<api>/v1/auth/apple/callback`, chave .p8 | Apple Developer | `APPLE_BUNDLE_ID`, `APPLE_SERVICES_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` |
| Assinaturas na App Store + URL das notificações v2 (`/v1/webhooks/apple`) | App Store Connect | `APPLE_APP_ID` |
| Google Play Console (US$ 25), assinatura, conta de serviço com acesso à API, tópico Pub/Sub com push autenticado para `/v1/webhooks/google` | Play Console + Google Cloud | `GOOGLE_PLAY_*`, `GOOGLE_PUBSUB_*` |
| Add-on de assinatura na Microsoft Store + app no Entra ID ligado ao Partner Center | Partner Center + Azure | `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET` |
| Preço e cota do plano | `npm run plans:set` (R$ 59,90 por ano, R$ 7,90 por mês); cota de 2 GB por assinante | `store_product`, `CLOUD_QUOTA_BYTES` (padrão 2 GiB), `STORAGE_MIN_FREE_BYTES` (padrão 5 GiB) |
| Cobrança do site | conta no Asaas (Sandbox na máquina local; no servidor, só a de produção) e chave | `ASAAS_API_KEY`, `ASAAS_ENVIRONMENT=production`, `ASAAS_WEBHOOK_TOKEN`, `ACCOUNT_URL` |
| E-mails da assinatura | chave só de envio no Resend | `RESEND_API_KEY` |
| Avisos no Android (clubes) | projeto no Firebase e conta de serviço com permissão de enviar mensagens | `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY` |
| Deploy | `.hostinger/site.example.json` → `site.json` com o domínio real | — |

O caminho de cada loja está implementado conforme a documentação delas, e o da
Apple é testado com uma cadeia de certificados de teste. **Google Play e
Microsoft Store só podem ser provados de ponta a ponta com as contas reais.**

## Testes

Módulos contra o Postgres real, em série (`--test-concurrency=1`, o mesmo
motivo do Bardofolk: um banco só), e as rotas pelo servidor montado com
`inject` (sem socket). `src/test/setup.ts` marca o processo como de teste,
troca a raiz da Apple pela de `src/stores/fixtures/` e liga chaves locais de
Google e Apple. Cada guarda de segurança foi quebrada de propósito uma vez para
confirmar que o teste dela falha.

`npm run smoke` ([`scripts/smoke-test.ts`](scripts/smoke-test.ts)) é o teste
de fumaça: sobe a API numa porta real e percorre por `fetch` os fluxos de um
cliente — entrada, rotação e reuso do refresh, assinatura, sync com conflito,
envio em partes com retomada, MD5, DRM, cota, download assinado e o vencimento
dele, analytics com campo fora da lista, backoffice com e sem administrador, e
exclusão de conta. Roda com `NODE_ENV=test`, porque não existe porta de
entrada de teste para contas do app: só nesse modo a API aceita ID tokens de
chaves locais e recibos da cadeia de teste. Imprime uma tabela com pedido,
esperado e resultado, e sai com 1 se algum passo falhar.
