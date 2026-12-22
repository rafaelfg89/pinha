# Pinha Book no Google Play: textos e formulários

Tudo o que vai no Play Console, na ordem das telas e pronto para copiar. Medidas, contas e o que falta ficam em [PUBLICACAO.md](PUBLICACAO.md).

**Situação em 21/12/2026:** app criado na conta Studio Araucária, ainda em rascunho. Seções 1 e 2 preenchidas; na seção 3, textos, ícone e imagem de destaque salvos nos três idiomas. Faltam as capturas de tela e as seções 4 a 6.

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

FEITO PARA TODO MUNDO LER
Tema claro e escuro, textos que acompanham o tamanho de letra do aparelho e telas pensadas para celular, tablet e dobráveis. Em português, inglês e espanhol.

Você pode ler sem criar conta e sem anúncios.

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

MADE FOR EVERYONE TO READ
Light and dark themes, text that follows your device's font size, and screens designed for phones, tablets and foldables. In English, Portuguese and Spanish.

You can read without an account and without ads.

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

HECHO PARA QUE TODOS LEAN
Tema claro y oscuro, textos que siguen el tamaño de letra del dispositivo y pantallas pensadas para móvil, tableta y plegables. En español, portugués e inglés.

Puedes leer sin crear una cuenta y sin anuncios.

Una página a la vez.
```

### Imagens

| Campo | Arquivo | Texto alternativo (até 140) |
|---|---|---|
| Ícone | `google-play/icon-512.png` | |
| Imagem de destaque | `google-play/feature-graphic-<idioma>.png` | Pilha de livros coloridos com uma planta e uma caneca, ao lado do nome Pinha Book |

`node scripts/gen-play-assets.mjs` gera as imagens de novo.

### Capturas de tela (a fazer, com a versão final do app)

Oito por idioma no celular, e as quatro primeiras repetidas em tablet de 7 e de 10 polegadas. Só livros em domínio público.

| # | Tela | Legenda pt-BR | en | es |
|---|---|---|---|---|
| 1 | Leitor aberto num trecho | Volte ao ponto certo | Come back to the right spot | Vuelve al punto exacto |
| 2 | Folha do dicionário | Toque numa palavra | Tap a word | Toca una palabra |
| 3 | Início | Seu dia de leitura | Your reading day | Tu día de lectura |
| 4 | Biblioteca | Seus livros juntos | Your books together | Tus libros juntos |
| 5 | Sessão de livro de papel | Leia no papel também | Read on paper too | Lee también en papel |
| 6 | Estatísticas | Veja seu hábito crescer | Watch your habit grow | Mira crecer tu hábito |
| 7 | Palavras salvas | Guarde o que aprendeu | Keep what you learned | Guarda lo que aprendiste |
| 8 | Leitor no tema escuro | Leia à noite | Read at night | Lee de noche |

## 4. Conteúdo do app

| Declaração | Resposta |
|---|---|
| Política de privacidade | `https://pinha.studioaraucaria.com/privacidade/` |
| Anúncios | Não contém anúncios |
| Acesso ao app | Tudo funciona sem conta. Se o login já estiver aberto, informar uma conta de teste para a área logada |
| Classificação do conteúdo | Categoria: todos os outros tipos de app. Violência, sexo, linguagem, drogas, jogos de azar: não. Interação entre usuários: não. Localização compartilhada: não. Compras digitais: não, até a assinatura existir |
| Público-alvo | 13 a 15, 16 a 17 e 18 ou mais. Incluir menores de 13 traz as regras do programa Famílias |
| App de notícias, governo, saúde, finanças | Não |
| Identificador de publicidade | Não usa |
| Exclusão de conta | `https://pinha.studioaraucaria.com/excluir-conta/` (obrigatório quando o app cria contas) |

### Permissões no pacote

Nenhuma exige formulário próprio depois do ajuste no `app.json` (microfone, áudio em segundo plano e sobreposição de tela saíram).

| Permissão | Para quê |
|---|---|
| Internet | dicionário, tradução, busca de livros, conta e Pinha Cloud |
| Notificações | andamento da sessão de leitura |
| Câmera | ler o código de barras do livro de papel e fotografar a capa. A imagem não sai do aparelho |
| Vibração, reinício do aparelho | avisos da sessão |

## 5. Segurança dos dados

O formulário descreve a versão enviada. **As respostas mudam quando o login abrir.** Conferir com a política antes de enviar: as duas precisam dizer a mesma coisa.

**Versão sem login** (sem endereço da API no pacote). O servidor do Pinha não recebe nada. Saem do aparelho só a palavra consultada, a frase traduzida e a busca de livros de papel, para os serviços citados na política. Para o Google, dado que sai do aparelho conta como coletado, mesmo indo direto a outro serviço:

| Tipo | Coletado | Compartilhado | Opcional | Finalidade |
|---|---|---|---|---|
| Histórico de pesquisas no app | Sim | Não, porque parte de uma ação da própria pessoa (conferir a exceção no formulário) | Sim | Funcionalidade do app |

**Versão com login.** Acrescentar:

| Tipo | O que é no Pinha | Opcional | Finalidade |
|---|---|---|---|
| Endereço de e-mail | conta, avisos da conta e da assinatura e a boas-vindas (com oferta e descadastro) | Sim (conta opcional) | Gerenciamento da conta, comunicações do desenvolvedor |
| IDs do usuário | identificador da conta | Sim | Gerenciamento da conta, funcionalidade |
| Outro conteúdo gerado pelo usuário | título, autor e andamento dos livros | Sim (Ajustes › Privacidade) | Análise, personalização, publicidade ou marketing |
| Outro conteúdo gerado pelo usuário (sincronização) | palavras salvas com a frase, notas, livros de papel, página onde parou | Sim (Ajustes › Conta) | Funcionalidade do app |
| Outras ações | minutos, dias lidos, metas | Sim | Análise, personalização, publicidade ou marketing |
| Interações com o app | telas e recursos usados | Sim | Análise |
| IDs do dispositivo ou outros | identificador aleatório da instalação | Sim | Análise, funcionalidade |
| Arquivos e documentos | os arquivos dos livros, com a Pinha Cloud (envio automático, tirar da nuvem quando quiser) | Sim (só com a assinatura) | Funcionalidade do app |

O formulário tem uma linha só por tipo: em **Outro conteúdo gerado pelo usuário**, marcar as finalidades das duas linhas.

"Publicidade ou marketing" entra porque os termos dizem que os dados ajudam a decidir planos e ofertas.

- Dados criptografados em trânsito: **sim**.
- A pessoa pode pedir a exclusão: **sim**, com o link de exclusão de conta.
- **Pinha Cloud (22/12/2026):** os arquivos dos livros entram como **Arquivos e documentos**, só de quem assina, para funcionalidade e sem compartilhamento. **Histórico de compras** não entra: a compra é no site, e o app só recebe se a assinatura está ativa, o que já está em IDs e conta. Conferir no formulário se o Google pede o contrário.
- Os e-mails da conta usam o endereço para **comunicações do desenvolvedor** (boas-vindas com oferta, sempre com descadastro); os avisos de serviço contam como gerenciamento da conta.

O enquadramento de título de livro e hábito de leitura é nossa leitura das categorias: o Google não cita esses exemplos.

## 6. Primeira versão

1. **Testes › Teste interno**: criar a versão e enviar o `.aab`. Só depois do primeiro envio o Play mostra a chave de assinatura do app (SHA-1), que o login do Google precisa.
2. **Testes › Teste fechado**: opcional aqui. A regra das 12 pessoas por 14 dias é descrita só para contas pessoais, e a nossa é de organização.
3. **Produção**: criar a versão e enviar para análise.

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
