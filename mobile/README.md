# Pinha Book — app mobile (Android e iOS)

React Native com [Expo](https://docs.expo.dev) SDK 58 e Expo Router. Segue o app desktop (Electron) e as telas do Figma, página **07 · Mobile**.

> **Estado atual:** as cinco abas, a importação de livros e o leitor funcionam (PDF, EPUB, MOBI, AZW3, FB2, CBZ e TXT), com posição salva, tempo de leitura, dicionário e palavras salvas. A conta entra com o Google no Android, pelo módulo próprio `modules/google-sign-in` (Credential Manager), quando o pacote tem o endereço da API e a credencial do Google (`.env.example`). No iOS faltam os dois provedores (`signIn` em `src/data/account.ts`). Nuvem ainda não.

## Rodar

```powershell
cd mobile
npm install
npm start
```

Abra no **Expo Go** (Android/iOS) lendo o QR code, ou use `npm run android` com um emulador.

As abas usam `expo-router/native-tabs`. Se alguma parte nativa não estiver no Expo Go, gere um _development build_ com `npx expo run:android`.

## Verificar

```powershell
npm run typecheck
npm run lint
npm run test:timer
npm run test:account                 # conta, termos e dados compartilhados
npm run test:reader                  # origem, navegação, links e CSP do leitor
# sincronização com o Windows: cd ../api; npm run test:sync-apps
npx expo-doctor
npx expo export --platform android   # confere que o pacote JavaScript compila
```

Depois de mexer em `reader-web/`, gere de novo as páginas de leitura:

```powershell
npm run build:reader
```

Depois de mudar `TERMOS.md` ou `PRIVACIDADE.md` (na raiz), leve os textos para o app. Mudou o texto dos termos? Suba também `TERMS_VERSION` em `src/data/telemetryEvents.ts`, para o app pedir o aceite de novo.

```powershell
npm run build:legal
```

## Builds e atualizações pelo ar

As builds saem pelo EAS, com três perfis em `eas.json`: `development`, `preview` (APK para instalar direto no celular) e `production` (AAB para a Google Play, com número de versão novo a cada build). Cada perfil tem o seu canal de atualização, com o mesmo nome.

```powershell
npx eas-cli build --platform android --profile preview
npx eas-cli build --platform android --profile production
```

Mudança só em JavaScript, textos ou imagens chega pelo ar (EAS Update), sem build nova nem loja. A atualização vai para o canal escolhido e só é aceita por builds com o mesmo código nativo: a versão nativa sai do `fingerprint` (`runtimeVersion` em `app.json`). Instalou ou mudou um pacote nativo, um plugin ou o `app.json`? Aí precisa de build nova.

```powershell
node scripts/publish-update.mjs preview "o que mudou"
node scripts/publish-update.mjs production "o que mudou"
```

Use sempre esse comando, e não o `eas update` direto: os endereços da API e do login ficam no `env` do `eas.json`, que só vale para builds, e o app atualizado sairia sem conta. O script gera o pacote com eles e confere antes de enviar (`node scripts/publish-update.mjs preview --check` só confere).

O app procura a atualização ao abrir e a aplica na abertura seguinte. Mande primeiro para `preview`, teste no celular, e só depois para `production`.

## Estrutura

```
src/
  app/            rotas (Expo Router): (tabs) index/library/saved/stats/settings, settings/[section], welcome, goal, sign-in, terms, legal/[document], add, reader/[id], word/[term]
  components/     Button, IconButton, Screen, StateView, ui — espelham os componentes "Mobile/*" do Figma
  data/           SQLite local: biblioteca e posição, estatísticas, dicionário (com cache), palavras salvas; conta (account), servidor (api) e dados compartilhados (telemetry)
  settings/       categorias dos Ajustes e o cartão de perfil
  legal/          termos e política dentro do app (gerado de TERMOS.md e PRIVACIDADE.md)
  reader/         leitor: ReaderWeb (WebView), folhas de dicionário, aparência e sumário, tempo de leitura
  theme/          tokens.ts (cores claro/escuro, espaçamento, raios, tipografia) e useTheme
  lib/formats.ts  formatos aceitos e detecção por extensão ou pelos primeiros bytes
reader-web/       código das páginas de leitura (roda dentro da WebView)
scripts/build-reader.mjs  gera assets/reader/pdf.html e book.html (um arquivo cada, sem dependências externas)
```

### Como o leitor funciona

O livro é desenhado numa WebView com uma página própria: pdf.js para PDF e foliate-js para os e-books. O app manda o arquivo em pedaços (base64) e a página responde com eventos: posição, palavra tocada, sumário. A página não tem acesso à rede (Content-Security-Policy): nem um script dentro de um EPUB consegue enviar dados para fora. O dicionário roda no app, não na página.

## Formatos de livro

| Formato | Motor | Layout |
|---|---|---|
| PDF | pdf.js 6 (o mesmo do desktop) | página fixa, com zoom |
| EPUB, MOBI, AZW3, FB2 | foliate-js 1.0.1 em WebView | texto ajustável, paginado |
| CBZ | foliate-js | uma página por vez |
| TXT | página própria (reader-web/book.js) | texto ajustável, rolagem |

Livros com DRM (Kindle, Kobo, Google Play Livros) não abrem. O app avisa em vez de falhar em silêncio.

Licenças: pdf.js é Apache-2.0 e foliate-js é MIT. Os avisos de licença vão no fim de cada página gerada.

## Regras de acessibilidade (valem para todo componente)

- Alvo de toque de no mínimo **48×48** (`minTouch`).
- `IconButton` **exige** `accessibilityLabel`: o TypeScript não compila sem ele.
- Títulos de tela usam `accessibilityRole="header"`.
- Texto respeita o tamanho do sistema até 200%. Não desligue `allowFontScaling`; o layout troca de linha para coluna quando faltar espaço.
- Cor nunca é a única pista: seleção também muda forma ou peso.
- `textTertiary` e `borderDefault` são decorativos (contraste < 3:1). Texto secundário e bordas de controles usam `textSecondary`.
- Sobre âmbar (`accentPrimary`), sempre `textOnAccent`, nos dois modos.
- Trechos em inglês levam `accessibilityLanguage="en"`.
- Respeitar "Reduzir movimento" (`AccessibilityInfo.isReduceMotionEnabled`).

O quadro "Acessibilidade — critérios e contraste" no Figma tem a tabela de contraste de cada par de cores.

## Idiomas

O app está em português (Brasil), inglês e espanhol, com um módulo próprio, sem biblioteca externa:

- **Arquivos:** `src/i18n/messages.ts` tem os textos. O pt-BR é a fonte; se faltar uma chave em `en` ou `es`, o TypeScript acusa.
- **Uso:** `useI18n().t('chave', { var })`. Plural com as chaves `_one` e `_other` e a variável `count`.
- **Idioma padrão:** o do aparelho (`expo-localization`). A escolha em Ajustes fica salva no SQLite local (`expo-sqlite/kv-store`).
- **Origem:** `src/i18n/core.ts` é cópia de `../src/shared/i18n/core.ts` (desktop). Mantenha os dois iguais.
- **Acessibilidade:** cada idioma aparece escrito no próprio idioma no seletor, com `accessibilityLanguage`.

## Privacidade

- O app não usa nenhum SDK de analytics ou de terceiros. Sem conta, nada é enviado.
- Com conta e termos aceitos, três grupos vêm ligados: livros, hábitos e uso do app. Cada um se desliga em Ajustes › Privacidade. A lista fechada do que pode sair está em `src/data/telemetryEvents.ts`.
- PDF, texto e CBZ só contam como livro com autor e pelo menos 49 páginas, para deixar documentos de fora.
- Quem respondeu "Agora não" na antiga tela de estatísticas continua com tudo desligado.
- Texto sobre privacidade só aparece nos termos e em Ajustes › Privacidade. O `test:account` confere isso nos três idiomas.

## Regra de nomes

Identificadores de código (variáveis, funções, tipos, componentes, arquivos e rotas) sempre em inglês. O português fica nos comentários e nos catálogos de texto (src/i18n). Dados já gravados no aparelho que mantêm nome antigo: a pasta de livros `livros/` (dentro dos documentos do app) e o banco `pinha.db`.
