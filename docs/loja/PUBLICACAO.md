# Publicação do Pinha Book: o que cada loja pede e o que falta

_Medidas e limites conferidos nas páginas oficiais em 21/12/2026 (links no fim)._

**Decidido em 21/12/2026**

- Endereço: `pinha.studioaraucaria.com` para as páginas. API em `api-pinha.studioaraucaria.com`, na Hostinger, com o banco no Neon (projeto "Pinha Book", São Paulo, Postgres 17).
- Primeira loja: Google Play, com a conta de organização que já existe.
- A primeira versão sai **com login do Google, sem o da Apple**. Não há conta Apple Developer, e o Google Play não exige esse botão. Ele precisa ficar escondido no Android até lá.
- App Store fica para depois. As medidas e os textos dela já estão aqui.

---

- Textos e formulários do Google Play: [GOOGLE-PLAY.md](GOOGLE-PLAY.md)
- Envio da Microsoft Store: [LISTAGEM.md](LISTAGEM.md)

## 1. Artes

### Google Play

| Arte | Medida | Quantas | Obrigatória | Situação |
|---|---|---|---|---|
| Ícone | 512×512, PNG de 32 bits, até 1 MB, sem cantos arredondados | 1 | Sim | **Pronto**: `google-play/icon-512.png` |
| Imagem de destaque | 1024×500, JPEG ou PNG sem transparência | 1 por idioma | Sim | **Pronta** em pt-BR, en e es |
| Capturas de celular | 9:16 ou 16:9, lados de 320 a 3.840 px, até 8 MB. Usar **1080×1920** | 2 a 8 por idioma | Sim, ao menos 2 no total | **Prontas**: 6 por idioma, em `google-play/capturas/` |
| Capturas de tablet | 9:16 ou 16:9, lados de 1.080 a 7.680 px. Usar **2560×1440** | 4 a 8 por idioma | O Google não deixa claro; fazer, porque o app é pensado para tablet | **Prontas**: 4 por idioma, em `google-play/capturas-tablet/` |

Regras do Google para as imagens: mostrar o app de verdade; legenda em até 20% da imagem; sem "grátis", "novo", "nº 1", "baixe agora", sem selos de loja e sem pessoas segurando o aparelho.

### App Store

| Arte | Medida | Quantas | Obrigatória | Situação |
|---|---|---|---|---|
| Ícone | 1024×1024, vai dentro do pacote | 1 | Sim | **Pronto**: `mobile/assets/icon.png` |
| Capturas de iPhone | 1206×2622 ou 1179×2556, sem transparência | 1 a 10 por idioma | Sim | Falta |
| Capturas de iPad 13" | 2064×2752 ou 2048×2732 | 1 a 10 por idioma | Sim, porque o app aceita iPad | Falta |
| Capturas de iPhone Duo | 1398×2034 e 2007×2853 | | A partir de abril de 2027, em pacotes com SDK iOS 27.1 ou mais novo | Mais tarde |

### Microsoft Store

| Arte | Medida | Quantas | Obrigatória | Situação |
|---|---|---|---|---|
| Capturas | 1366×768 ou maior, PNG, até 50 MB | 1 a 10 por idioma | Sim, ao menos 1 (sugerem 4) | Há 7 em pt-BR, da **interface antiga**: refazer |
| Ícone 1:1 | 300×300 | 1 | Muito recomendada | **Pronto** |
| Super hero 16:9 | 1920×1080 ou 3840×2160, sem texto | 1 | Recomendada | Falta |
| Pôster 2:3 e box art 1:1 | 1440×2160 e 2160×2160 | | Só para Xbox | Já existem, sem necessidade |

## 2. Textos

| Campo | Google Play | App Store | Microsoft Store |
|---|---|---|---|
| Nome | 30 | 30 | o nome reservado |
| Subtítulo | | 30 | |
| Descrição curta | 80 | | 1.000 (melhor até 270) |
| Texto promocional | | 170 | |
| Descrição | 4.000 | 4.000 | 10.000 |
| Recursos | | | 20 de até 200 |
| Palavras-chave | não tem campo | 100 bytes no total | até 7 |
| Novidades | 500 | 4.000 (não vale para a primeira versão) | 1.500 |

- **Google Play:** prontos nos três idiomas e dentro dos limites (`node scripts/check-store-text.mjs`).
- **App Store:** a descrição do Google Play serve. O que muda:

| Campo | pt-BR | en-US | es-MX |
|---|---|---|---|
| Nome | Pinha Book: leitor de livros | Pinha Book: book reader | Pinha Book: lector de libros |
| Subtítulo | Uma página de cada vez | One page at a time | Una página a la vez |
| Texto promocional | Traga seus livros em PDF ou EPUB, toque nas palavras novas e volte sempre ao ponto em que parou. | Bring your PDF or EPUB books, tap new words and always come back to where you left off. | Trae tus libros en PDF o EPUB, toca las palabras nuevas y vuelve siempre a donde lo dejaste. |
| Palavras-chave | pdf,epub,ebook,mobi,dicionário,inglês,leitura,hábito,meta,estante | pdf,epub,ebook,mobi,dictionary,vocabulary,habit,goal,tracker,library | pdf,epub,ebook,mobi,diccionario,inglés,lectura,hábito,meta,biblioteca |

- **Microsoft Store:** em LISTAGEM.md, revisados em 21/12/2026 para a conta, a sincronização com o celular e os livros de papel, sem citar a Apple.

## 3. Páginas web

Prontas em `site/`, em pt-BR, en e es. `node site/build.mjs` gera tudo em `site/dist`. A política e os termos vêm de `PRIVACIDADE.md` e `TERMOS.md`: mudou um deles, gere e publique de novo.

A landing page, os planos e `/baixar/` saem do mesmo gerador. O que ainda não abriu (lojas, assinatura, conta, clubes) fica escondido por [`site/config.mjs`](../../site/config.mjs). As páginas de texto não levam aos planos, porque o Google Play não aceita que o app chegue a uma página de compra.

| Página | Quem pede |
|---|---|
| `/` início | Google (tela de login): precisa explicar o app e levar à política |
| `/privacidade/` | As três lojas e o login do Google. Pública, sem PDF |
| `/termos/` | Login do Google em produção |
| `/excluir-conta/` | Google Play: pedir a exclusão sem precisar do app |
| `/suporte/` | App Store: com um contato de verdade |

**No ar** em <https://pinha.studioaraucaria.com> desde 21/12/2026, na Hostinger, com HTTPS. A política publicada é a da branch do celular: ao juntar os PRs, gerar e publicar de novo.

## 4. Login social

**Android:** ligado em 21/12/2026, com um módulo próprio (`mobile/modules/google-sign-in`). Testado no emulador contra o servidor de verdade: entrada, conta criada e termos aceitos. **Windows:** ligado em 21/12/2026 e testado contra o servidor de verdade. **iOS:** falta.

### Google Cloud

Projeto `pinha-book`, configurado em 21/12/2026 com nome, e-mail de suporte, links das páginas, domínio `studioaraucaria.com` e acesso só a `openid` e `email`. O app está **em teste**: só entra quem estiver na lista de testadores.

| Credencial | Identificador | Vai para |
|---|---|---|
| Web, "Pinha Book servidor" | `172176408721-vvttqcm3iroc5h10dvmrr75a9fj7lfm6.apps.googleusercontent.com` | `GOOGLE_CLIENT_IDS` na API e `webClientId` no app |
| Android, "desenvolvimento" | `172176408721-9qja…` (pacote `com.studioaraucaria.pinhabook`, SHA-1 `5E:8F:…:F6:25`) | só no Google Cloud |
| Android, "envio (EAS)" | SHA-1 `38:D1:…:1B:B7`, da chave guardada no Expo | só no Google Cloud |
| Android, "Play (atual)", "(anterior)" e "(pos-quantica)" | SHA-1 `D4:E6:…`, `BC:B2:…` e `10:E5:…`. O Play assina com uma ou outra conforme o aparelho, então as três são necessárias | só no Google Cloud |
| Desktop, "Pinha Book Windows" | `172176408721-q4gdv…mmrdf`, criada em 21/12/2026. A chave secreta está só na Hostinger (`GOOGLE_DESKTOP_CLIENT_SECRET`); o identificador vai no `.env` do app | Hostinger e `.env` da raiz |

O identificador é público. O segredo da credencial web não é usado: o servidor só confere a assinatura do token.

Falta criar, na ordem:

1. **Web, "Backoffice"**, com a origem do backoffice → `GOOGLE_BACKOFFICE_CLIENT_IDS` e `VITE_GOOGLE_CLIENT_ID`.
2. **iOS**, junto com a conta da Apple.

Antes do lançamento:

- Enviar o logo (`google-play/oauth-logo-120.png`) em Branding. Isso obriga a pedir a verificação da marca, com o domínio confirmado no Search Console.
- Publicar em produção, em Público-alvo.

### Apple (depois)

Pede a conta Apple Developer (US$ 99 por ano), mesmo só para o botão da Apple no Android e no Windows.

1. **Identifiers › App ID** `com.studioaraucaria.pinhabook`, com Sign in with Apple → `APPLE_BUNDLE_ID`.
2. **Services ID** (por exemplo `com.studioaraucaria.pinhabook.web`), com o retorno `https://<api>/v1/auth/apple/callback` → `APPLE_SERVICES_ID`.
3. **Keys**: chave com Sign in with Apple → `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`. O arquivo .p8 só baixa uma vez.
4. Team ID → `APPLE_TEAM_ID`.

## 5. E-mail (Resend)

| Item | Situação |
|---|---|
| Domínio de envio `mail.studioaraucaria.com` | Verificado, em São Paulo |
| Remetente | `Pinha Book <pinhabook@mail.studioaraucaria.com>`, com resposta para `contato@studioaraucaria.com` |
| Limite do plano | 100 por dia e 3.000 por mês. Os 3 domínios do plano já estão em uso |
| Código | **A API ainda não envia e-mail nenhum** |

Como o login é só social, não há e-mail de senha nem de confirmação. Os que fazem sentido: conta excluída, e aviso de que a Pinha Cloud vai ser apagada (a política promete 90 dias). A chave deve ser só de envio, presa a esse domínio, e criada quando o servidor existir, para ir direto às variáveis dele.

## 6. Pacote Android

| Item | Situação |
|---|---|
| Nível de API 36, exigido desde 31/08/2026 | Já atende (padrão do Expo SDK 58) |
| Permissões que o app não usa | Retiradas no `app.json`: microfone, áudio em segundo plano, sobreposição de tela |
| Perfis de build e envio | `mobile/eas.json`: `production` gera o `.aab` e envia ao teste interno como rascunho |
| Projeto no Expo | [`@studioaraucaria/pinha-book`](https://expo.dev/accounts/studioaraucaria/projects/pinha-book), já ligado ao `app.json` |
| Assinatura | Hoje o build local de produção usa a chave de desenvolvimento, que o Play recusa. O EAS cria e guarda a chave certa no primeiro build |

```powershell
cd mobile
npx eas-cli@latest build --platform android --profile production
```

## 7. Antes de enviar

1. **Gerar o pacote a partir da `main`**, depois de juntar os PRs do login e da API.
2. **Login do Google no ar.** O botão da Apple já não aparece no Android, e a API já sobe em produção sem as chaves da Apple. Falta abrir para todos no Google Cloud, que hoje está em modo de teste.
3. **Compartilhamento ligado por padrão.** A política diz que a base é o aceite da pessoa, e a LGPD pede consentimento livre e específico. Aceite único com tudo já ligado, incluindo ofertas, é um ponto para um advogado olhar antes do lançamento.
4. **Prazo de resposta** nas páginas de exclusão: decidido em 21/12/2026 prometer menos que os 15 dias da LGPD, 7 dias. Já está nos textos do site.
5. **Servidor no ar desde 21/12/2026**, em `api-pinha.studioaraucaria.com`, com as tabelas criadas e o endereço já no `eas.json`. As chaves estão em `api/.env.production.local` (fora do Git) e nas variáveis da Hostinger. Antes da Pinha Cloud: backup da pasta dos livros.
6. **Apple fora dos textos** desde 21/12/2026: termos, exclusão e site falam só do Google; a política cita a Apple só como possibilidade futura. Quando o botão da Apple voltar, os textos voltam junto.

## 8. Contas

| Conta | Custo | Observação |
|---|---|---|
| Google Play Console | já paga | Conta de organização. A regra das 12 pessoas por 14 dias é descrita só para contas pessoais |
| Google Cloud | Gratuito para o login | |
| Apple Developer | US$ 99 por ano | Organização também pede D-U-N-S |
| Expo (EAS) | Tem plano gratuito | Cria e guarda a chave de assinatura; no iOS, dispensa ter um Mac |
| Microsoft Partner Center | | Conta de organização aberta em 20/12/2026, em aprovação |

## Fontes

- Google Play: [criar o app](https://support.google.com/googleplay/android-developer/answer/9859152), [imagens](https://support.google.com/googleplay/android-developer/answer/9866151), [teste fechado](https://support.google.com/googleplay/android-developer/answer/14151465), [conteúdo do app](https://support.google.com/googleplay/android-developer/answer/9859455), [segurança dos dados](https://support.google.com/googleplay/android-developer/answer/10787469), [exclusão de conta](https://support.google.com/googleplay/android-developer/answer/13327111), [nível de API](https://support.google.com/googleplay/android-developer/answer/11926878), [contas](https://support.google.com/googleplay/android-developer/answer/13628312)
- Google Cloud: [marca](https://support.google.com/cloud/answer/15549049), [verificação](https://support.google.com/cloud/answer/13464321)
- Apple: [capturas](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/), [textos da versão](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information), [nome e subtítulo](https://developer.apple.com/help/app-store-connect/reference/app-information/app-information/)
- Microsoft: [textos](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/add-and-edit-store-listing-info), [imagens](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/screenshots-and-images)
