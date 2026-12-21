<p align="center">
  <img src="docs/images/pinha-book-logo.svg" width="260" alt="Logo do Pinha Book: pinhões em leque ao redor de um livro aberto" />
</p>

<h1 align="center">Pinha Book</h1>

<p align="center">
  <strong>O leitor de PDF que lembra onde você parou — e explica as palavras que você não conhece.</strong>
</p>

<p align="center">
  <img alt="Windows" src="https://img.shields.io/badge/Windows-10%20%7C%2011-2F4A3A?logo=windows&logoColor=white" />
  <img alt="Electron" src="https://img.shields.io/badge/Electron-45-2F4A3A?logo=electron&logoColor=white" />
  <img alt="React" src="https://img.shields.io/badge/React-19-8A4B2A?logo=react&logoColor=white" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-7-8A4B2A?logo=typescript&logoColor=white" />
  <img alt="SQLite" src="https://img.shields.io/badge/SQLite-FTS5-5B3A29?logo=sqlite&logoColor=white" />
  <img alt="Status" src="https://img.shields.io/badge/status-MVP%20v0.1-F4B23E" />
</p>

<p align="center">
  <a href="https://github.com/rafaelfg89/pinha/releases/latest"><strong>⬇ Baixar para Windows</strong></a> ·
  <a href="#por-que-o-pinha-book-existe">Por que existe</a> ·
  <a href="#o-resultado">O resultado</a> ·
  <a href="#como-foi-feito">Como foi feito</a> ·
  <a href="#desenvolvimento">Desenvolvimento</a>
</p>

<p align="center">
  <img src="docs/screenshots/03-dicionario.png" alt="Duplo clique em uma palavra abre pronúncia, tradução, significado e a mesma palavra em outros livros" />
</p>

---

## Por que o Pinha Book existe

Leio muito no computador — livros e materiais de design, produto e tecnologia, quase sempre em inglês. Dois problemas me acompanhavam toda vez:

1. **A leitura não continuava de onde eu tinha parado.** Fechava o PDF e, ao abrir de novo, ele voltava para a página 1. Em um livro de 300 páginas, eu perdia minutos procurando onde estava — e às vezes simplesmente desistia.
2. **Entender uma palavra exigia sair da leitura.** Cada palavra desconhecida virava uma aba nova: o Google para o significado, um tradutor, um vídeo para ouvir a pronúncia. O foco ia embora e, pior, a palavra se perdia: eu pesquisava a mesma coisa semanas depois.

O Pinha Book nasceu para resolver essas duas dores com dois princípios simples: **abrir é continuar** e **uma palavra, um gesto**.

> **Por que "Pinha Book"?** A pinha é o fruto da araucária — ela guarda os pinhões. O app guarda onde você parou e as palavras que você aprendeu. Na logo, os pinhões se abrem em leque ao redor de um livro aberto.

## O resultado

### Abrir é continuar
O app salva a posição exata (página, rolagem e zoom) enquanto você lê. Ao reabrir — o livro, o app ou o computador — você volta exatamente ali, com um atalho para "Voltar ao início" se quiser.

<img src="docs/screenshots/02-retomada.png" alt="Livro reaberto na página 41 com o aviso 'Retomado na pág. 41 — Voltar ao início'" />

### Uma palavra, um gesto
Duplo clique em qualquer palavra e um popover mostra **pronúncia** (IPA e áudio americano, britânico e lento), **tradução para o português**, **significado** com exemplos, **sinônimos**, a **frase original** (que também pode ser traduzida) e a mesma palavra **em outros contextos — dentro dos seus próprios livros**.

### Tudo o que você salva lembra de onde veio
Palavras, páginas e trechos ficam em **Salvos**, sempre com o livro e a página de origem. Um clique em "Ir para a página" leva de volta ao trecho.

<img src="docs/screenshots/05-salvos.png" alt="Tela Salvos com a lista de palavras e o verbete de 'dreary', a frase onde foi encontrada e outras ocorrências" />

### E mais

| | |
|---|---|
| <img src="docs/screenshots/01-inicio.png" alt="Tela inicial com 'Continuar lendo', estante e palavras salvas" /> | <img src="docs/screenshots/04-biblioteca.png" alt="Biblioteca com capas, progresso e filtros" /> |
| **Início** — continuar lendo com um clique, próximos da estante, leitura da semana e palavras recentes. | **Biblioteca** — capas, título e autor extraídos do PDF, progresso, filtros e importação de pastas inteiras. |
| <img src="docs/screenshots/06-estatisticas.png" alt="Estatísticas de leitura" /> | <img src="docs/screenshots/07-leitor-escuro.png" alt="Leitor no tema escuro" /> |
| **Estatísticas** — tempo por dia comparado à meta, sequência de dias, meta anual e evolução do vocabulário. | **Tema escuro** — inclusive nas páginas do PDF. |

> As capturas usam edições de demonstração de livros em domínio público (Project Gutenberg).

## Funcionalidades

- **Retomada automática** da página, rolagem e zoom, por livro — mesmo se você mover ou renomear o arquivo (o livro é identificado pelo conteúdo, não pelo caminho).
- **Dicionário integrado:** pronúncia (IPA + áudio US/UK + velocidade lenta), tradução PT-BR, definições, exemplos e sinônimos. Sem arquivo de áudio, a pronúncia usa as vozes do Windows.
- **"Em outros contextos":** busca full-text em toda a biblioteca para mostrar a palavra em frases que você já leu.
- **Salvos:** palavras (com status *nova / aprendendo / dominada*), páginas marcadas e trechos; exportação para CSV.
- **Leitor completo:** sumário do PDF, marcadores, busca (`Ctrl F`), zoom, navegação por teclado, tema escuro e **leitura em voz alta** da página.
- **Biblioteca:** capas geradas a partir da 1ª página, importação por arquivo, pasta inteira ou arrastando para a janela; abre direto pelo "Abrir com" do Windows.
- **Estatísticas e metas** de leitura diária e anual.
- **Conta gratuita opcional**, com Google ou Apple.

## Instalação

1. Baixe o **`Pinha-Book-Setup-0.1.0.exe`** na página de [Releases](https://github.com/rafaelfg89/pinha/releases/latest).
2. Execute o instalador. Ele cria atalhos na Área de Trabalho e no Menu Iniciar e pode ser associado a arquivos `.pdf`.

> O instalador ainda não tem assinatura digital, então o Windows pode exibir "O Windows protegeu o computador". Clique em **Mais informações › Executar assim mesmo**. A assinatura e a publicação na Microsoft Store estão no roadmap.

**Requisitos:** Windows 10 ou 11 (64 bits). Internet só é necessária na primeira consulta de cada palavra; depois ela fica salva e funciona offline.

## Como foi feito

O projeto foi do problema ao app instalável seguindo um processo de produto completo. Todo o material de design está no Figma (time Studio Araucaria) e o planejamento em texto está em [`docs/PLANEJAMENTO.md`](docs/PLANEJAMENTO.md).

**1. Planejamento.** Problema, visão, princípios de design, escopo do MVP (MoSCoW), jornada principal, métricas de sucesso e roadmap.

**2. Personas.** Sete personas sintéticas — de uma mestranda que alterna entre 15 artigos a um leitor com TDAH que prefere ouvir — para validar que retomada e dicionário atendem a todos, e decidir o que fica para depois.

<img src="docs/images/figma-personas.png" alt="Quadro com as sete personas no Figma" />

**3. Arquitetura.** Local primeiro, pronto para escalar: domínio em TypeScript com repositórios por interface, banco SQLite com busca full-text e tabelas preparadas para sincronização futura.

<img src="docs/images/figma-arquitetura.png" alt="Diagrama de arquitetura no Figma" />

**4. Design system e telas.** Tokens de cor (claro e escuro), tipografia (Fraunces, Inter e Literata), componentes e seis telas em alta fidelidade — começando pela mais importante: o popover do dicionário.

<p align="center">
  <img src="docs/images/figma-dicionario.png" width="49%" alt="Tela do dicionário desenhada no Figma (nome de trabalho Folio)" />
  <img src="docs/screenshots/03-dicionario.png" width="49%" alt="A mesma tela no app" />
  <br /><em>Do Figma (com o nome de trabalho "Folio") ao app.</em>
</p>

**5. Desenvolvimento e testes.** MVP em Electron, testado de ponta a ponta com PDFs reais: importar, gerar capas e índice, ler, **fechar o app, reabrir e confirmar que voltou na mesma página**, consultar uma palavra e salvá-la.

**6. Marca.** Depois de explorar várias direções no Figma, o nome ficou **Pinha Book** e a logo — pinhões em leque com um livro aberto — foi desenhada pelo autor, limpa e vetorizada no Figma para virar o ícone do app.

## Arquitetura

```mermaid
flowchart LR
  subgraph Renderer["Renderer · React 19 + pdf.js"]
    UI["Telas: Início, Biblioteca,<br/>Leitor, Salvos, Estatísticas"]
  end
  subgraph Main["Main process · Node"]
    S["Serviços: biblioteca, progresso,<br/>dicionário, vocabulário, estatísticas"]
  end
  UI -- "IPC tipado<br/>(preload + contextIsolation)" --> S
  S --> DB[("pinha.db<br/>SQLite + FTS5")]
  S -. "1ª consulta de cada palavra" .-> API["Free Dictionary API<br/>MyMemory"]
```

Decisões principais:

- **SQLite nativo do Electron (`node:sqlite`)** com FTS5 e *stemming* — sem módulos nativos para compilar no Windows.
- **Identidade por conteúdo:** cada livro é reconhecido pelo hash do arquivo.
- **Posição salva como destino do pdf.js** (página + coordenadas + zoom): a restauração é exata.
- **Dicionário em cadeia:** cache local → API online; tudo que foi consultado funciona offline depois.
- **Segurança do Electron:** `contextIsolation`, `sandbox`, CSP restrita e renderer sem acesso direto ao disco.
- **Pronto para sincronizar:** IDs UUIDv7 e `updated_at` em todas as tabelas de dados do usuário.

## Desenvolvimento

```powershell
npm install
npm run dev
```

| Comando | O que faz |
|---|---|
| `npm run dev` | App em modo desenvolvimento, com hot reload |
| `npm run build` | Typecheck e build de produção em `out/` |
| `npm run dist` | Gera o instalador do Windows em `release/` |
| `npm run dist:store` | Gera o pacote AppX para a Microsoft Store |
| `npm run test:e2e` | Teste de ponta a ponta com PDFs reais (em perfil temporário) |
| `node scripts/import-pdfs.mjs <pasta> [filtro]` | Importa PDFs para a biblioteca sem abrir a interface |
| `node scripts/screenshots.mjs` | Regera as capturas do README (`DEMO_PDFS` = pasta com PDFs de demonstração) |

Teste de ponta a ponta (não mexe na sua biblioteca):

```powershell
$env:FOLIO_E2E_PDFS = "C:\caminho\com\pdfs"; npm run test:e2e
```

Atalhos no leitor: `Ctrl F` busca · `Ctrl +` / `Ctrl −` zoom · `Ctrl 0` zoom automático · `←` / `→` página · `Esc` fecha o popover.

```
src/main       processo principal: banco (node:sqlite), serviços e IPC
src/preload    ponte segura window.folio (contextIsolation + sandbox)
src/shared     tipos do contrato IPC
src/renderer   React: telas, componentes, pdf.js e estilos (tokens do Figma)
scripts        assets do pdf.js, teste e2e e importação
docs           planejamento, screenshots e imagens do processo
```

## Privacidade

Sem conta, o app não envia dados de leitura nem de uso. Com conta e termos aceitos, livros lidos, hábitos de leitura e uso do app são compartilhados com o servidor do Pinha Book, e cada grupo pode ser desligado em Ajustes › Privacidade. Palavras consultadas vão para o dicionário e o serviço de tradução. A busca de livros de papel, quando usada, envia o texto ou ISBN ao [Open Library](https://openlibrary.org), sem dados da conta. Detalhes em [PRIVACIDADE.md](PRIVACIDADE.md) e [TERMOS.md](TERMOS.md).

## Roadmap

- [x] Biblioteca, leitor com retomada automática, dicionário, Salvos e Estatísticas
- [x] Instalador para Windows
- [ ] Dicionário 100% offline (WordNet) para a primeira consulta sem internet
- [ ] Revisão das palavras salvas com repetição espaçada e exportação para Anki
- [ ] Destaques visuais no texto e notas
- [ ] Instalador assinado e publicação na Microsoft Store
- [ ] Conta e sincronização entre dispositivos; versões mobile e web

## Créditos

- Renderização de PDF: [pdf.js](https://github.com/mozilla/pdf.js) (Apache-2.0)
- Ícones: [Lucide](https://lucide.dev) (ISC)
- Fontes: [Fraunces](https://fonts.google.com/specimen/Fraunces), [Inter](https://rsms.me/inter/) e [Literata](https://fonts.google.com/specimen/Literata) (SIL Open Font License)
- Definições e áudio: [Free Dictionary API](https://dictionaryapi.dev) · Tradução: [MyMemory](https://mymemory.translated.net)
- Livros das capturas de tela: [Project Gutenberg](https://www.gutenberg.org) (domínio público)
- Planejamento, design no Figma e código desenvolvidos com o apoio do Claude (Anthropic)

---

<p align="center">
  Feito por <strong>Rafael Guimarães</strong> · <strong>Studio Araucaria</strong><br/>
  © 2026 Studio Araucaria. Todos os direitos reservados.
</p>
