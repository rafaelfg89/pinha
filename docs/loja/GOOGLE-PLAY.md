# Pinha Book no Google Play: textos e formulários

Tudo o que vai no Play Console, na ordem das telas e pronto para copiar. Medidas, contas e o que falta ficam em [PUBLICACAO.md](PUBLICACAO.md).

**Situação em 28/12/2026:** app **enviado para análise do Google**, direto para produção, com o versionCode 6 (0.1.0) e 133 países. O Google fala em até 7 dias, às vezes mais. A publicação gerenciada está desligada: se for aprovado, o app vai ao ar sozinho.

Falta, nesta ordem:

1. Acompanhar a análise em **Visão geral da publicação** e responder se o Google pedir algo.
2. Testar no celular: criar um clube e receber um aviso. O login do Google já foi testado e funciona.
3. Mandar a primeira atualização pelo ar e ver chegar. O pacote tem o canal `production` e procura atualização a cada abertura; ela só vale na abertura seguinte.

Não usar os pacotes 5 (tela de entrada antiga) nem 4 (artes quebradas).

**Lojas de terceiros nos EUA:** por ordem judicial, o Google mostra a página do app em outras lojas dos EUA, com o download ainda pelo Google Play. Dá para recusar em **Gerenciar conta › App stores de terceiros**. Nada foi escolhido, então vale o padrão, que é mostrar.

**Mudou desde 21/12:** o app agora tem clubes de leitura (conversa entre pessoas, denúncia e bloqueio) e avisos pelo Firebase. Isso muda a classificação do conteúdo, a segurança dos dados e o acesso dos revisores. A descrição ganhou um bloco sobre clubes, colado no Play Console em 28/12.

## 1. Criar o app

| Campo | Valor |
|---|---|
| Nome do app | Pinha Book: leitor de livros |
| Idioma padrão | Português (Brasil) |
| App ou jogo | App |
| Gratuito ou pago | Gratuito (não dá para trocar para pago depois) |
| Nome do pacote | `com.studioaraucaria.pinhabook` (definitivo depois do primeiro envio) |

## 2. Configurações da loja

| Campo | Valor |
|---|---|
| Categoria | Livros e referências |
| E-mail | `contato@studioaraucaria.com` (obrigatório e público) |
| Site | https://pinha.studioaraucaria.com |
| Telefone | opcional aqui; em conta de organização, o Google mostra também os contatos da conta |

## 3. Página da loja

### Português (Brasil)

**Nome** (30)

```text pt-BR:title
Pinha Book: leitor de livros
```

**Descrição curta** (80)

```text pt-BR:short
Leia PDF e EPUB, entenda cada palavra e volte sempre ao ponto em que parou.
```

**Descrição completa** (4.000)

```text pt-BR:full
O Pinha Book é um leitor de livros calmo, feito para quem quer ler mais e entender melhor o que lê.

VOLTE AO PONTO CERTO
Abra um livro e ele aparece na página e no trecho onde você parou, mesmo dias depois.

TOQUE NUMA PALAVRA
Lendo em inglês? Toque na palavra e veja o significado, ouça a pronúncia e leia a tradução, sem sair da página. Guarde as que quiser rever: cada uma fica ligada ao trecho em que apareceu.

SEUS LIVROS, DO SEU JEITO
Adicione arquivos PDF, EPUB, MOBI, AZW3, FB2, CBZ e TXT. Ajuste fonte, tamanho, espaçamento e tema até a leitura ficar confortável. Livros com proteção de cópia não abrem.

LEIA NO PAPEL TAMBÉM
Cadastre seus livros físicos, cronometre a leitura, use blocos com pausas e anote em que página parou.

VEJA SEU HÁBITO CRESCER
Escolha uma meta diária do seu tamanho e acompanhe dias seguidos, minutos e páginas. Dez minutos já contam.

LEIA EM CLUBE
Entre num clube de leitura, siga o cronograma de capítulos e converse sobre cada parte sem spoiler. Marque presença nos encontros e receba um aviso quando a sala abrir.

FEITO PARA TODO MUNDO LER
Tema claro e escuro, textos que acompanham o tamanho de letra do aparelho e telas pensadas para celular, tablet e dobráveis. Em português, inglês e espanhol.

Você pode ler sem criar conta e sem anúncios. Com a conta, sua leitura continua em todos os seus aparelhos.

Uma página de cada vez.
```

### English (United States)

```text en-US:title
Pinha Book: book reader
```

```text en-US:short
Read PDF and EPUB, understand every word and always pick up where you left off.
```

```text en-US:full
Pinha Book is a calm book reader for people who want to read more and understand more of what they read.

COME BACK TO THE RIGHT SPOT
Open a book and it shows the page and passage where you stopped, even days later.

TAP A WORD
Reading in English? Tap a word to see what it means, hear how it sounds and read a translation, without leaving the page. Save the ones you want to revisit: each stays linked to the passage where you found it.

YOUR BOOKS, YOUR WAY
Add PDF, EPUB, MOBI, AZW3, FB2, CBZ and TXT files. Adjust font, size, spacing and theme until reading feels comfortable. Copy-protected books do not open.

READ ON PAPER TOO
Add your physical books, time your reading, use blocks with breaks and note the page where you stopped.

WATCH YOUR HABIT GROW
Pick a daily goal that fits you and follow your streak, minutes and pages. Ten minutes already count.

READ WITH A CLUB
Join a reading club, follow the chapter schedule and talk about each part without spoilers. RSVP to meetings and get a notification when the room opens.

MADE FOR EVERYONE TO READ
Light and dark themes, text that follows your device's font size, and screens designed for phones, tablets and foldables. In English, Portuguese and Spanish.

You can read without an account and without ads. With an account, your reading follows you to all your devices.

One page at a time.
```

### Español (Latinoamérica)

```text es-419:title
Pinha Book: lector de libros
```

```text es-419:short
Lee PDF y EPUB, entiende cada palabra y vuelve siempre a donde lo dejaste.
```

```text es-419:full
Pinha Book es un lector de libros tranquilo, para quien quiere leer más y entender mejor lo que lee.

VUELVE AL PUNTO EXACTO
Abre un libro y aparece en la página y el pasaje donde lo dejaste, incluso días después.

TOCA UNA PALABRA
¿Lees en inglés? Toca la palabra para ver el significado, escuchar la pronunciación y leer la traducción, sin salir de la página. Guarda las que quieras repasar: cada una queda unida al pasaje donde apareció.

TUS LIBROS, A TU MANERA
Añade archivos PDF, EPUB, MOBI, AZW3, FB2, CBZ y TXT. Ajusta la fuente, el tamaño, el espaciado y el tema hasta que la lectura sea cómoda. Los libros con protección de copia no abren.

LEE TAMBIÉN EN PAPEL
Añade tus libros físicos, cronometra la lectura, usa bloques con pausas y anota en qué página te quedaste.

MIRA CRECER TU HÁBITO
Elige una meta diaria a tu medida y sigue tu racha, tus minutos y tus páginas. Diez minutos ya cuentan.

LEE EN CLUB
Únete a un club de lectura, sigue el cronograma de capítulos y conversa sobre cada parte sin spoilers. Confirma tu presencia en los encuentros y recibe un aviso cuando la sala abra.

HECHO PARA QUE TODOS LEAN
Tema claro y oscuro, textos que siguen el tamaño de letra del dispositivo y pantallas pensadas para móvil, tableta y plegables. En español, portugués e inglés.

Puedes leer sin crear una cuenta y sin anuncios. Con la cuenta, tu lectura te sigue en todos tus dispositivos.

Una página a la vez.
```

### Imagens

| Campo | Arquivo | Texto alternativo (até 140) |
|---|---|---|
| Ícone | `google-play/icon-512.png` | |
| Imagem de destaque | `google-play/feature-graphic-<idioma>.png` | Pilha de livros coloridos com uma planta e uma caneca, ao lado do nome Pinha Book |

`node scripts/gen-play-assets.mjs` gera as imagens de novo.

### Declaração de recursos de IA

**Salva em 28/12/2026** com as 34 imagens marcadas: ícone, imagem de destaque e capturas, todos com artes feitas com IA.

Aparece depois de **Avançar**, na etapa Avaliação. É uma autodeclaração, imagem por imagem, e o que for declarado ganha uma identificação de IA na loja ([regra do Google](https://support.google.com/googleplay/android-developer/answer/17262077?hl=pt-BR)). Trocou uma imagem, rever a marcação.

### Capturas de tela

**Salvas no Play Console em 28/12/2026**, nos três idiomas: 6 de celular, 4 de tablet de 7 polegadas e as mesmas 4 no de 10. Dobráveis, computador e Android XR ficaram vazios: não são obrigatórios e não há arte para eles.

Para trocar uma captura: abrir a página da loja, escolher o idioma e clicar em **Abrir a Biblioteca de Recursos** na área certa. O arquivo enviado entra direto nessa área, no fim da fila; enviar um por vez mantém a ordem. Um idioma sem imagens próprias mostra as do português. **Salvar como rascunho** guarda sem enviar.

**Celular (prontas em 23/12/2026)**

Seis por idioma, 1080×1920, PNG de 24 bits, em `google-play/capturas/<idioma>/`. Feitas no Figma (página "Loja · Google Play", seções "capturas artísticas") no estilo das capturas do Meu Cafofo: formas de papel no fundo, celular inclinado e cortado embaixo, cartões do app saltando da tela e uma persona do projeto em recorte de papel (gerada com a IA do Figma, seguindo a direção de arte v2). Telas do app v2 com a barra nova (Clubes) e barra de status do Android. As telas dentro do celular estão em português nos três idiomas; só legenda e cartões mudam.

| # | Legenda pt-BR | en | es | Persona |
|---|---|---|---|---|
| 1 | Volte ao ponto certo | Come back to the right spot | Vuelve al punto exacto | Bruno, 28 |
| 2 | Toque numa palavra | Tap a word | Toca una palabra | Diego, 32 |
| 3 | Seus livros juntos | Your books together | Tus libros juntos | Camila, 26 |
| 4 | Leia em clube | Read with a club | Lee en club | Marta, 61 |
| 5 | Leia no papel também | Read on paper too | Lee también en papel | Lucas, 20 |
| 6 | Guarde o que aprendeu | Keep what you learned | Guarda lo que aprendiste | Aline, 36 |

**Tablet (prontas em 23/12/2026, a segunda refeita em 28/12 com os botões inteiros):** quatro por idioma, 2560×1440 (16:9), PNG de 24 bits, em `google-play/capturas-tablet/<idioma>/`. Mesmo estilo e mesmas personas do celular (Bruno, Diego, Camila, Marta), com as telas de iPad TB1, TB3, TB2 e a nova **TB4 · Clubes** (lista e conversa lado a lado, desenhada em 23/12 na página "Tablet e desktop v2"). Servem para as duas áreas do Play Console, tablet de 7 e de 10 polegadas.

## 4. Conteúdo do app

As tarefas aparecem em **Monitorar e melhorar › Política e programas › Conteúdo do app**, na ordem abaixo. As respostas valem para a versão com login, clubes e avisos, que é a que vai para a loja.

### Política de privacidade

`https://pinha.studioaraucaria.com/privacidade/`

A página está no ar com o texto dos clubes e dos avisos. Se a política mudar, publicar o site antes de enviar o app: o Google compara a política com o formulário de segurança dos dados.

### Anúncios

**Não, meu app não contém anúncios.** O botão "Comprar na…" dos clubes não conta como anúncio: é o link que quem criou o clube colocou, sem pagamento ao Pinha Book.

### Acesso ao app (detalhes do login)

**Salvo em 23/12/2026, com as instruções corrigidas em 28/12**, com uma conta Google só para revisão (nome "Google account with reading clubs"), instruções em inglês (o formulário exige inglês), a caixa de **acesso total, incluindo conteúdo pago** marcada e "permitir testes do Google com esse login" ligado (padrão). O endereço e a senha ficam fora deste repositório, que é público. A conta já está nos usuários de teste do login no Google Cloud.

Como foi preenchido:

| Campo | Valor |
|---|---|
| Nome | Google account with reading clubs |
| Nome de usuário | o e-mail da conta Google de revisão |
| Senha | a senha dessa conta |
| Outras informações (até 500) | ver o texto abaixo |

O que está salvo (o texto do Play Console tem ainda um detalhe do login, que fica fora daqui):

```text
The app works without an account (reader, dictionary, paper books, goals). For the account and reading clubs: Settings > Account > Sign in > Continue with Google, using the Google account above. Accept the terms on first sign-in. The account has Pinha Cloud active and belongs to the club "Review club", where you can read and post messages, react, report (touch and hold a message) and block people. The app follows the device language (English, Portuguese or Spanish).
```

Em português, só para referência:

```text
O app funciona sem conta (leitor, dicionário, livros de papel e metas). Para a conta e os clubes de leitura: Ajustes > Conta > Entrar > Continuar com o Google, com a conta Google informada acima. Aceite os termos no primeiro login. A conta tem a Pinha Cloud ativa e participa do clube "Review club", onde dá para ler e escrever mensagens, reagir, denunciar (toque e segure uma mensagem) e bloquear pessoas. O app segue o idioma do aparelho (inglês, português ou espanhol).
```

Situação da conta de revisão:

1. ~~Criar a conta Google~~: feita em 23/12/2026.
2. ~~Pôr nos usuários de teste do login~~: feito em 23/12/2026. O login foi publicado em 28/12/2026 (Google Auth Platform › Público-alvo: "Em produção"), e qualquer conta Google entra. Os dados pedidos não exigem verificação; o nome do app só aparece na tela do Google depois de **Verificar marca**, em Branding.
3. ~~Pinha Cloud e "Review club"~~: feito em 23/12/2026. A conta tem a Pinha Cloud ativa e participa de um clube de exemplo por convite, com um livro em domínio público e mensagens de demonstração para o revisor poder denunciar e bloquear. Os termos são aceitos no primeiro login no app.
4. Depois da aprovação, apagar o clube e a pessoa de demonstração.

Se o Google pedir mais detalhes, a política deles aceita instruções e um vídeo curto; não é preciso dar acesso ao backoffice.

### Classificação do conteúdo

**Salvo em 23/12/2026:** Livre no Brasil (ClassInd), Livre (ESRB), PEGI 3, USK todas as idades, 3 anos no resto do mundo; todas com "Usuários interagem". Respostas além da tabela: conteúdo de usuários não é a fonte principal; bloquear, denunciar e moderação: sim; interação só com amigos convidados: não; conteúdo online em destaque: não.

Questionário da IARC, com o e-mail `contato@studioaraucaria.com`.

| Pergunta | Resposta |
|---|---|
| Categoria | Todos os outros tipos de app (não é jogo) |
| Violência, medo, sexo, linguagem imprópria, drogas, humor grosseiro | Não. Os livros são arquivos da própria pessoa: o app não traz nenhum |
| Jogos de azar, simulados ou com dinheiro | Não |
| Os usuários interagem ou trocam conteúdo | **Sim**: mensagens de texto nos clubes de leitura. Antes era "não" |
| Compartilha a localização atual com outras pessoas | Não |
| Permite comprar produtos digitais | Não. A assinatura é contratada no site, fora do app |
| Navegador ou busca sem restrição | Não. Links abrem fora do app |

A classificação sai na hora, por país. A interação entre usuários aparece como aviso na página da loja.

### Público-alvo e conteúdo

**Salvo em 23/12/2026: só "Maiores de 18 anos"**, com a opção **"Restringir usuários que o Google determinou serem menores de idade"** ligada (o Google Play esconde o app de quem ele considera menor).

- Primeiro foi decidido 13 anos ou mais. Ao marcar 13 a 15, o Google avisou que, em alguns países, essa faixa conta como criança e puxa a Política para famílias (conteúdo adequado, COPPA, GDPR). Com o compartilhamento de dados ligado por padrão e o ECA Digital pendente, o Rafael escolheu só 18+.
- Dá para abrir para menores depois da conversa com o advogado, revendo o compartilhamento por padrão e a idade nos clubes.

### Segurança dos dados

Ver a seção 5.

### Apps governamentais, recursos financeiros e saúde

| Declaração | Resposta |
|---|---|
| Apps governamentais | Não é um app do governo nem feito em nome de um |
| Recursos financeiros | **Meu app não oferece nenhum recurso financeiro**. A assinatura no site não é recurso financeiro para o Google |
| Saúde | **Meu app não tem recursos de saúde**. Metas e tempo de leitura não contam |

### Outras declarações (se aparecerem)

| Declaração | Resposta |
|---|---|
| ID de publicidade | Não usa. Conferir no manifesto do `.aab` que `com.google.android.gms.permission.AD_ID` não entrou com alguma biblioteca; se entrou, pôr em `blockedPermissions` |
| App de notícias | Não |
| Exclusão de conta | `https://pinha.studioaraucaria.com/excluir-conta/` |

### Permissões no pacote

Nenhuma exige formulário próprio depois do ajuste no `app.json` (microfone, áudio em segundo plano e sobreposição de tela saíram).

| Permissão | Para quê |
|---|---|
| Internet | dicionário, tradução, busca de livros, conta, clubes e Pinha Cloud |
| Notificações | andamento da sessão de leitura e avisos dos clubes |
| Câmera | ler o código de barras do livro de papel e fotografar a capa. A imagem não sai do aparelho |
| Vibração, reinício do aparelho | avisos da sessão e lembretes de encontro |

## 5. Segurança dos dados

Para o Google, dado que sai do aparelho conta como coletado, mesmo indo direto a outro serviço. Fornecedores que trabalham para nós (Firebase Cloud Messaging, Resend) não contam como compartilhamento. O que a pessoa publica para os outros participantes de um clube também não, porque parte de uma ação dela que ela espera ser vista.

**Perguntas iniciais**

| Pergunta | Resposta |
|---|---|
| O app coleta ou compartilha algum dos tipos de dados exigidos? | Sim |
| Todos os dados coletados são criptografados em trânsito? | Sim |
| Como as pessoas podem pedir a exclusão dos dados? | No app (Ajustes › Conta) e pelo link `https://pinha.studioaraucaria.com/excluir-conta/` |
| O app permite criar conta? | Sim, com login social (Google) |

**Tipos de dados**

Nenhum é compartilhado. Todos são opcionais, porque o app funciona sem conta.

| Tipo no formulário | O que é no Pinha | Finalidades |
|---|---|---|
| Informações pessoais › Endereço de e-mail | conta, avisos da conta e da assinatura, boas-vindas com oferta e descadastro | Gerenciamento da conta, Comunicações do desenvolvedor |
| Informações pessoais › Nome | nome que a pessoa escolhe no perfil dos clubes (a conta em si não guarda nome) | Funcionalidade do app |
| Informações pessoais › IDs do usuário | identificador da conta e do perfil público | Gerenciamento da conta, Funcionalidade do app, Análise |
| Mensagens › Outras mensagens no app | mensagens, respostas e reações nos clubes | Funcionalidade do app |
| Arquivos e documentos | os arquivos dos livros, só para quem assina a Pinha Cloud | Funcionalidade do app |
| Atividade no app › Interações com o app | telas e recursos usados; cliques em link de compra dos clubes | Análise, Funcionalidade do app |
| Atividade no app › Histórico de pesquisas no app | palavra consultada, frase traduzida e busca de livro de papel, enviadas direto a Free Dictionary, MyMemory e Open Library. Marcar **processado de forma efêmera** | Funcionalidade do app |
| Atividade no app › Outro conteúdo gerado pelo usuário | título, autor e andamento dos livros; palavras salvas, notas e página onde parou (sincronização); nome, descrição, livros, encontros e links de quem cria clube | Funcionalidade do app, Análise, Personalização, Publicidade ou marketing |
| Atividade no app › Outras ações | minutos, dias lidos e metas; presença em encontros; capítulo em que está no clube | Funcionalidade do app, Análise, Personalização, Publicidade ou marketing |
| IDs do dispositivo ou outros | identificador aleatório da instalação e o identificador de avisos do Firebase | Funcionalidade do app, Análise |

Não entram: localização, contatos, fotos (as capas ficam no aparelho e o avatar é um desenho escolhido), áudio, saúde, informações financeiras (o pagamento é no site, pelo Asaas), histórico de compras, registros de falha e diagnóstico (o app não tem ferramenta de falhas).

"Publicidade ou marketing" entra porque os termos dizem que os dados ajudam a decidir planos e ofertas, e o e-mail de boas-vindas pode trazer oferta da Pinha Cloud.

O enquadramento de título de livro, hábito de leitura e participação em clube é nossa leitura das categorias: o Google não cita esses exemplos.

## 6. Primeira versão

1. **Testes › Teste interno**: criar a versão e enviar o `.aab`. Só depois do primeiro envio o Play mostra a chave de assinatura do app (SHA-1), que o login do Google precisa.
2. **Testes › Teste fechado**: opcional aqui. A regra das 12 pessoas por 14 dias é descrita só para contas pessoais, e a nossa é de organização.
3. **Produção**: criar a versão e enviar para análise.

**Países (salvos em 28/12/2026):** 133, todos os da lista do Play menos a Europa, que fica para uma próxima etapa, depois da revisão jurídica dos termos.

- Ficaram de fora 44 países e territórios europeus, incluindo Portugal, Espanha, Reino Unido, Suíça, Noruega, Ucrânia e Rússia.
- "Resto do mundo" também ficou de fora, porque o Play não detalha ali quais lugares entram, e pode haver territórios europeus.
- Entraram Turquia, Geórgia, Armênia, Azerbaijão e Cazaquistão, que ficam entre a Europa e a Ásia.

**Novidades desta versão** (até 500):

```text pt-BR:notes
Primeira versão do Pinha Book. Traga seus livros e comece por uma página.
```

```text en-US:notes
First version of Pinha Book. Bring your books and start with one page.
```

```text es-419:notes
Primera versión de Pinha Book. Trae tus libros y empieza por una página.
```
