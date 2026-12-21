# Pinha Book na Microsoft Store — roteiro de envio

Tudo o que vai no Partner Center, pronto para copiar. Os campos seguem a ordem das telas de submissão.

## 0. Antes de enviar

1. Partner Center › **Apps e jogos › Novo produto › App MSIX ou PWA** › reservar **Pinha Book**.
2. **Idiomas:** o pacote declara pt-BR, en-US e es-ES, então a submissão pede página da loja nos três idiomas (seções 5, 6 e 6b).
3. **Gerenciamento do produto › Identidade do produto**: copiar os três valores para `package.json › build.appx`:

   | Partner Center | `package.json` |
   |---|---|
   | `Package/Identity/Name` | `identityName` |
   | `Package/Identity/Publisher` (`CN=…`) | `publisher` |
   | `Package/Properties/PublisherDisplayName` | `publisherDisplayName` |

4. Gerar o pacote: `npm run dist:store` → `release/Pinha-Book-<versão>-store.appx`.
   - A loja assina o pacote; não é preciso certificado.
   - A versão do pacote vem do `version` do `package.json` (0.1.0 → 0.1.0.0). Cada novo envio precisa de versão maior.

## 1. Preço e disponibilidade

- **Mercados:** todos.
- **Visibilidade:** pública.
- **Preço:** gratuito.
- **Avaliação gratuita (trial):** não.

## 2. Propriedades

- **Categoria:** Livros e referência.
- **Subcategoria:** (nenhuma; opcional).
- **Política de privacidade:** https://github.com/rafaelfg89/pinha/blob/main/PRIVACIDADE.md
- **Site:** https://github.com/rafaelfg89/pinha
- **Contato de suporte:** https://github.com/rafaelfg89/pinha/issues
- **Declarações do produto:**
  - "Este app foi testado para atender às diretrizes de acessibilidade": não marcar ainda.
  - "Os clientes podem instalar este app em unidades alternativas": marcar.
- **Requisitos de sistema:** teclado e mouse (recomendado). Memória mínima: 4 GB.

## 3. Classificação etária (questionário IARC)

| Pergunta | Resposta |
|---|---|
| Categoria do app | Referência, notícias ou educação (_Reference, News or Educational_) |
| Violência, medo, linguagem imprópria, conteúdo sexual, drogas, jogos de azar | Não |
| Usuários podem interagir ou trocar conteúdo entre si | Não |
| O app compartilha a localização do usuário | Não |
| O app permite compras digitais | Não (por enquanto) |
| O app acessa a internet | Sim — dicionário, tradução, busca de livros de papel (Open Library) e conta |
| Coleta ou compartilha dados pessoais | Sim, com conta: e-mail, livros lidos, hábitos de leitura e uso do app (ver PRIVACIDADE.md) |

Resultado esperado: **Livre (L) / 3+ / Everyone**. O conteúdo dos PDFs é do próprio usuário e não entra na classificação.

## 4. Pacote

- Enviar `release/Pinha-Book-<versão>-store.appx`.
- **Famílias de dispositivos:** apenas Windows 10/11 Desktop.

## 5. Página da loja — Português (Brasil)

**Nome:** Pinha Book

**Descrição curta** (até 1000 caracteres; aparece no topo):

> Um leitor de PDF que lembra onde você parou e ensina as palavras que você ainda não conhece.

**Descrição:**

> O Pinha Book é um leitor de PDF calmo, feito para quem lê livros inteiros no computador.
>
> Abra um livro e ele volta exatamente na página e no trecho onde você parou, mesmo depois de fechar o app ou reiniciar o computador.
>
> Encontrou uma palavra que não conhece? Selecione-a e veja, sem sair da página, a pronúncia com áudio, o significado em inglês, a tradução para o português e outros trechos dos seus livros onde ela aparece. Salve a palavra com um clique e ela vai para a sua coleção, ligada à página onde você a encontrou.
>
> Comece sem conta ou entre com Google ou Apple para ter a sua, gratuita.

**Recursos** (um por linha, até 20, cada um com até 200 caracteres):

1. Retoma a leitura na página e na posição exatas onde você parou.
2. Dicionário ao selecionar uma palavra: pronúncia com áudio, significado e exemplos.
3. Tradução de palavras e frases para o português.
4. "Em outros contextos": veja a palavra em outros trechos dos seus livros.
5. Palavras e frases salvas, com atalho de volta para a página de origem.
6. Marcadores e destaques.
7. Biblioteca com capas, autores e progresso de cada livro.
8. Estatísticas de leitura: dias seguidos, minutos e páginas.
9. Tema claro e escuro.
10. Abre PDFs direto pelo Explorador de Arquivos.
11. Conta gratuita com Google ou Apple.

**Palavras-chave** (até 7): `leitor de pdf`, `pdf`, `livros`, `dicionário`, `inglês`, `vocabulário`, `leitura`

**Novidades desta versão:**

> Primeira versão na Microsoft Store.

**Capturas de tela** (1440×900, em `docs/screenshots/`), na ordem:

| Arquivo | Legenda |
|---|---|
| `02-retomada.png` | Volte exatamente para onde parou |
| `03-dicionario.png` | Pronúncia, significado e tradução sem sair da página |
| `01-inicio.png` | Seu ponto de partida: continue lendo com um clique |
| `04-biblioteca.png` | Todos os seus livros, com capa e progresso |
| `05-salvos.png` | Palavras salvas, ligadas à página de origem |
| `06-estatisticas.png` | Acompanhe seu hábito de leitura |
| `07-leitor-escuro.png` | Tema escuro para ler à noite |

**Logos da loja** (em `docs/loja/imagens/`, gerados por `npm run store:assets`):

- Box art 1:1 — `box-art-2160.png` (2160×2160)
- Poster art 2:3 — `poster-art-1440x2160.png` (1440×2160)
- Ícone do tile 300×300 — `app-tile-300.png`

## 6. Store listing — English (United States)

**Name:** Pinha Book

**Short description:**

> A PDF reader that remembers where you stopped and teaches you the words you don't know yet.

**Description:**

> Pinha Book is a calm PDF reader for people who read whole books on their computer.
>
> Open a book and it returns to the exact page and passage where you left off, even after closing the app or restarting your PC.
>
> Found a word you don't know? Select it to see, without leaving the page, its pronunciation with audio, the English definition, a Portuguese translation and other passages in your books where it appears. Save it with one click and it joins your collection, linked to the page where you found it.
>
> Start without an account, or sign in with Google or Apple to get your free one.

**Features:**

1. Resumes reading at the exact page and position where you stopped.
2. Dictionary on selection: pronunciation with audio, definitions and examples.
3. Word and phrase translation to Portuguese.
4. "In other contexts": see the word in other passages of your books.
5. Saved words and phrases that link back to their page.
6. Bookmarks and highlights.
7. Library with covers, authors and progress for every book.
8. Reading statistics: streaks, minutes and pages.
9. Light and dark themes.
10. Opens PDFs straight from File Explorer.
11. Free account with Google or Apple.

**Keywords:** `pdf reader`, `pdf`, `books`, `dictionary`, `vocabulary`, `english`, `reading`

**What's new:** First release on the Microsoft Store.

Screenshot captions: _Pick up exactly where you left off_ · _Pronunciation, meaning and translation without leaving the page_ · _Continue reading in one click_ · _All your books, with covers and progress_ · _Saved words linked to their page_ · _Track your reading habit_ · _Dark theme for night reading_.

## 6b. Página de la tienda — Español (España y Latinoamérica)

**Nombre:** Pinha Book

**Descripción breve:**

> Un lector de PDF que recuerda dónde te quedaste y te enseña las palabras que todavía no conoces.

**Descripción:**

> Pinha Book es un lector de PDF tranquilo, pensado para quien lee libros completos en el ordenador.
>
> Abre un libro y vuelve exactamente a la página y al pasaje donde lo dejaste, incluso después de cerrar la app o reiniciar el equipo.
>
> ¿Una palabra que no conoces? Selecciónala y, sin salir de la página, verás la pronunciación con audio, la definición en inglés, la traducción al español y otros pasajes de tus libros donde aparece. Guárdala con un clic y pasará a tu colección, enlazada a la página donde la encontraste.
>
> La app está en español, inglés y portugués. Empieza sin cuenta o entra con Google o Apple para tener la tuya, gratuita.

**Funciones:**

1. Retoma la lectura en la página y la posición exactas donde la dejaste.
2. Diccionario al seleccionar una palabra: pronunciación con audio, definición y ejemplos.
3. Traducción de palabras y frases al español o al portugués.
4. «En otros contextos»: mira la palabra en otros pasajes de tus libros.
5. Palabras y frases guardadas, con acceso directo a la página de origen.
6. Marcadores y fragmentos destacados.
7. Biblioteca con portadas, autores y progreso de cada libro.
8. Estadísticas de lectura: rachas, minutos y páginas.
9. Tema claro y oscuro.
10. Abre PDF directamente desde el Explorador de archivos.
11. Cuenta gratuita con Google o Apple.

**Palabras clave:** `lector de pdf`, `pdf`, `libros`, `diccionario`, `inglés`, `vocabulario`, `lectura`

**Novedades:** Primera versión en Microsoft Store.

Leyendas de las capturas: _Vuelve justo donde lo dejaste_ · _Pronunciación, definición y traducción sin salir de la página_ · _Sigue leyendo con un clic_ · _Todos tus libros, con portada y progreso_ · _Palabras guardadas enlazadas a su página_ · _Sigue tu hábito de lectura_ · _Tema oscuro para leer de noche_.

> Las capturas actuales están en portugués. Para la página en español, regenerarlas con la app en español: `node scripts/screenshots.mjs` tras elegir «Español» en Ajustes.

## 7. Depois do envio

- Certificação: até 3 dias úteis. O Partner Center mostra o relatório se algo for recusado.
- Atualizações: subir a `version` no `package.json`, rodar `npm run dist:store` e criar uma nova submissão com o novo `.appx`.
- **Com a versão que tem conta e dados compartilhados:** a política de privacidade e as respostas acima já consideram a coleta. Confira também a declaração de dados pessoais em Propriedades antes de enviar.
- **Quando a assinatura existir:** atualizar a política de privacidade, a classificação etária ("permite compras digitais": sim) e marcar em Propriedades o uso de sistema de pagamento de terceiros, se o pagamento no Windows não for pela Microsoft.
