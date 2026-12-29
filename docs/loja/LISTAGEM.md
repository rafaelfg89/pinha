# Pinha Book na Microsoft Store — roteiro de envio

Tudo o que vai no Partner Center, pronto para copiar. Os campos seguem a ordem das telas de submissão.

## 0. Antes de enviar

1. Partner Center › **Apps e jogos › Novo produto › App MSIX ou PWA** › reservar **Pinha Book**. Feito em 28/12/2026 (Store ID `9PP31MJ5RVR5`). O primeiro envio precisa sair em até três meses, ou o nome é liberado.
2. **Idiomas:** o pacote declara pt-BR, en-US e es-ES, então a submissão pede página da loja nos três idiomas (seções 5, 6 e 6b).
3. **Gerenciamento do produto › Identidade do produto**: os três valores já estão em `package.json › build.appx`:

   | Partner Center | `package.json` | Valor |
   |---|---|---|
   | `Package/Identity/Name` | `identityName` | `StudioAraucaria.PinhaBook` |
   | `Package/Identity/Publisher` | `publisher` | `CN=5439916F-B5D4-4DCE-8299-E5DCFCF00BBF` |
   | `Package/Properties/PublisherDisplayName` | `publisherDisplayName` | `Studio Araucaria` |

4. Gerar o pacote: `npm run dist:store` → `release/Pinha-Book-<versão>-store.appx`.
   - A loja assina o pacote; não é preciso certificado.
   - A versão do pacote vem do `version` do `package.json` (1.0.0 → 1.0.0.0). A loja não aceita versão que começa com 0. Cada novo envio precisa de versão maior.

## 1. Preço e disponibilidade

- **Mercados:** todos.
- **Visibilidade:** pública.
- **Preço:** gratuito.
- **Avaliação gratuita (trial):** não.

## 2. Propriedades

- **Categoria:** Livros e referência.
- **Subcategoria:** (nenhuma; opcional).
- **Política de privacidade:** https://pinha.studioaraucaria.com/privacidade/
- **Site:** https://pinha.studioaraucaria.com
- **Contato público do app:** contato@studioaraucaria.com, com o site, o endereço e o telefone da empresa (opção _Use different details for this app_).
- **Declarações do produto:**
  - "Este app foi testado para atender às diretrizes de acessibilidade": não marcar ainda.
  - "Os clientes podem instalar este app em unidades alternativas": marcar.
- **Requisitos de sistema:** teclado e mouse (recomendado). Memória mínima: 4 GB.

## 3. Classificação etária (questionário IARC)

| Pergunta | Resposta |
|---|---|
| Categoria do app | Referência, notícias ou educação (_Reference, News or Educational_) |
| Violência, medo, linguagem imprópria, conteúdo sexual, drogas, jogos de azar | Não |
| Usuários podem interagir ou trocar conteúdo entre si | Sim — mensagens de texto e reações nos clubes de leitura, com denúncia e bloqueio |
| O app compartilha a localização do usuário | Não |
| O app permite compras digitais | Não (por enquanto) |
| O app acessa a internet | Sim — dicionário, tradução, busca de livros de papel (Open Library) e conta |
| Coleta ou compartilha dados pessoais | Sim, com conta: e-mail, livros lidos, hábitos de leitura e uso do app; e, para a sincronização, a página onde parou, palavras salvas, trechos e notas (ver PRIVACIDADE.md) |

Resultado esperado: **Livre (L) / 3+ / Everyone**, com o aviso "usuários interagem". O conteúdo dos PDFs é do próprio usuário e não entra na classificação.

## 4. Pacote

- Enviar `release/Pinha-Book-<versão>-store.appx`.
- **Famílias de dispositivos:** apenas Windows 10/11 Desktop.
- **Se pedirem a justificativa de `runFullTrust`:** "Pinha Book is a desktop (Win32/Electron) app packaged as MSIX. It needs full trust to run its desktop process and to open the PDF files the user chooses."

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
> Lê também no papel? Cadastre o livro, marque o tempo com o cronômetro ou o pomodoro e acompanhe tudo junto nas estatísticas.
>
> Comece sem conta ou entre com o Google para ter a sua, gratuita. Com ela, a página onde você parou, as palavras salvas e as notas acompanham você no celular.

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
11. Livros de papel, com cronômetro, pomodoro e notas.
12. Conta gratuita com o Google: sua leitura continua no celular.
13. Em português, inglês e espanhol.

**Palavras-chave** (até 7): `leitor de pdf`, `pdf`, `livros`, `dicionário`, `inglês`, `vocabulário`, `leitura`

**Novidades desta versão:**

> Primeira versão na Microsoft Store.

**Capturas de tela** (prontas em 28/12/2026): cinco por idioma, 2560×1440, em `docs/loja/microsoft/capturas/<idioma>/`. Feitas no Figma (página "Loja · Microsoft Store"), com a mesma identidade das capturas do Google Play e as telas de Windows DK1 a DK4 e WK2, traduzidas em cada idioma. Legendas, na ordem:

| # | pt-BR | en-US | es-ES |
|---|---|---|---|
| 1 | Volte ao ponto certo | Come back to the right spot | Vuelve al punto exacto |
| 2 | Selecione uma palavra | Select a word | Selecciona una palabra |
| 3 | Seus livros juntos | Your books together | Tus libros juntos |
| 4 | Leia em clube | Read with a club | Lee en club |
| 5 | Guarde o que aprendeu | Keep what you learned | Guarda lo que aprendiste |

As telas puras do app (1440×900, em `docs/loja/microsoft/telas-do-app/`) são só apoio e saem de `npx electron-vite build` e `node scripts/store-screenshots.mjs`.

**Logos da loja** (em `docs/loja/imagens/`, gerados por `python scripts/gen-app-icon.py` e `npm run store:assets`):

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
> Reading on paper too? Add the book, time yourself with the stopwatch or pomodoro and see it all together in your statistics.
>
> Start without an account, or sign in with Google to get your free one. With it, the page where you stopped, your saved words and your notes follow you to your phone.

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
11. Paper books, with a stopwatch, pomodoro and notes.
12. Free account with Google: your reading continues on your phone.
13. In Portuguese, English and Spanish.

**Keywords:** `pdf reader`, `pdf`, `books`, `dictionary`, `vocabulary`, `english`, `reading`

**What's new:** First release on the Microsoft Store.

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
> ¿También lees en papel? Agrega el libro, mide el tiempo con el cronómetro o el pomodoro y míralo todo junto en las estadísticas.
>
> La app está en español, inglés y portugués. Empieza sin cuenta o entra con Google para tener la tuya, gratuita. Con ella, la página donde te quedaste, las palabras guardadas y las notas te acompañan en el móvil.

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
11. Libros en papel, con cronómetro, pomodoro y notas.
12. Cuenta gratuita con Google: tu lectura sigue en el móvil.

**Palabras clave:** `lector de pdf`, `pdf`, `libros`, `diccionario`, `inglés`, `vocabulario`, `lectura`

**Novedades:** Primera versión en Microsoft Store.

## 7. Depois do envio

- Certificação: até 3 dias úteis. O Partner Center mostra o relatório se algo for recusado.
- Atualizações: subir a `version` no `package.json`, rodar `npm run dist:store` e criar uma nova submissão com o novo `.appx`.
- **Com a versão que tem conta e dados compartilhados:** a política de privacidade e as respostas acima já consideram a coleta. Confira também a declaração de dados pessoais em Propriedades antes de enviar.
- **Quando a assinatura existir:** o pagamento é no site, não pela Microsoft. Atualizar a classificação etária ("permite compras digitais": sim) e marcar em Propriedades o uso de sistema de pagamento de terceiros.
- **Entrada com a Apple:** fica escondida até a conta da Apple existir. Para ligar, `MAIN_VITE_APPLE_SIGN_IN=on` no `.env` e as chaves da Apple na API; aí voltar a citar a Apple nos textos acima.
