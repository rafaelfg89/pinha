# Pinha Book — Leitor de PDF para Windows

> Nome definido: **Pinha Book** — o fruto da araucária guarda os pinhões; o app guarda onde você parou e as palavras que aprendeu. (Nomes anteriores: Folio, Pinha.) Logo: pinhões em leque com um livro aberto, vetorizada na página "06 · Marca" do Figma.
> Figma: https://www.figma.com/design/cOzOxkseCgwcLbmbeE0fJm (time Studio Araucaria)

## 1. Problema

1. **A leitura não continua de onde parou.** Leitores de PDF genéricos (navegador, Adobe, Edge) reabrem o arquivo na página 1. Quem lê livros longos perde tempo procurando a página — ou desiste.
2. **Entender uma palavra exige sair da leitura.** Pronúncia e significado ficam em outras plataformas (Google, tradutor, YouTube). Cada consulta quebra o foco, e a palavra se perde: não fica registrada em lugar nenhum.

## 2. Visão

Um leitor de PDF calmo e minimalista, inspirado no Books/Preview da Apple, em que **abrir um livro é sempre continuar** e **toda palavra desconhecida vira aprendizado** — pronúncia, significado e exemplos sem sair da página, salvos numa biblioteca pessoal de vocabulário.

## 3. Objetivos e métricas do MVP

| Objetivo | Métrica | Meta |
|---|---|---|
| Retomar a leitura sem esforço | % de aberturas que voltam à posição exata (página + rolagem + zoom) | 100% |
| Retomar rápido | Tempo entre clicar no livro e ver a página certa | < 2 s |
| Consultar sem sair | Consultas de palavra resolvidas dentro do app | > 90% |
| Consulta rápida | Tempo de seleção → popover com significado (offline) | < 300 ms |
| Criar hábito | Usuários com 3+ sessões por semana | > 40% |
| Vocabulário vivo | Palavras salvas revisitadas em 7 dias | > 30% |

## 4. Princípios de design

- **Abrir é continuar.** Nenhum clique extra para retomar; o "voltar ao início" é a exceção, não a regra.
- **O texto é o protagonista.** Interface some durante a leitura; ferramentas aparecem sob demanda.
- **Uma palavra, um gesto.** Selecionar (ou duplo clique) já abre a pronúncia e o significado.
- **Tudo tem contexto.** Toda palavra salva lembra a frase, o livro e a página onde apareceu.
- **Local primeiro.** Funciona offline, rápido, com os arquivos do usuário — nuvem é opcional e futura.
- **Calmo e acolhedor.** Fundo creme, cantos arredondados, tipografia serifada nos títulos (referência 2), estrutura de dashboard com barra lateral (referência 1).

## 5. Escopo (MoSCoW)

**Must (MVP)**
- Abrir PDF (arrastar, Ctrl+O, "Abrir com" do Windows) e adicioná-lo à biblioteca
- Retomar automaticamente na última posição (página, rolagem, zoom) + toast "Retomado na pág. X · Voltar ao início"
- Biblioteca com capas (miniatura da 1ª página), progresso e "Continuar lendo"
- Seleção de palavra → popover de dicionário: pronúncia (IPA + áudio), classe gramatical, definições, tradução PT, exemplos
- Salvar palavra (com frase, livro e página de origem) e salvar página (marcador)
- Tela Salvos: Palavras / Páginas / Trechos; clicar leva à página; palavra mostra o verbete
- Modo claro/escuro, zoom, sumário (outline do PDF), busca no documento

**Should**
- "Em outros contextos": exemplos da palavra nos **seus próprios livros** (busca full-text) + frases de referência
- Estatísticas: tempo de leitura por dia, páginas, sequência (streak), meta anual
- Destaques (highlight) de trechos: três cores, no leitor e em Salvos, sincronizados entre aparelhos
- Ouvir (TTS): ler a página em voz alta com as vozes do Windows — o "audiobook" do app

**Could**
- Revisão espaçada das palavras salvas (flashcards)
- Alertas: lembrete diário de leitura, meta da semana
- Pastas monitoradas (o app encontra PDFs novos sozinho)
- Exportar vocabulário (CSV/Anki)

**Won't (por enquanto)**
- Conta/login e sincronização entre dispositivos (fase 3)
- Edição de PDF, assinatura, formulários
- EPUB (fase posterior)

## 6. Jornada principal

1. Abre o Pinha Book → Home mostra "Continuar lendo: *Sapiens*, pág. 142 de 498 (28%)".
2. Clica em **Continuar** → o leitor abre exatamente onde parou; toast discreto confirma.
3. Encontra "*ubiquitous*" → duplo clique → popover com /juːˈbɪk.wɪ.təs/, botão ▶ (US/UK), significado, tradução "onipresente", 2 exemplos.
4. Clica em **Salvar palavra** → vai para Salvos › Palavras com a frase original e "Sapiens · pág. 142".
5. Dias depois, em Salvos, clica na palavra → vê o verbete e "Ir para a página 142".
6. Fecha o app no meio da página 150 → a posição é salva (a cada 2 s de inatividade e ao fechar).

## 7. Arquitetura

### 7.1 MVP (100% local)

```
┌──────────────────────────── Electron ─────────────────────────────┐
│ Renderer (React + TS + Vite)                                       │
│  ├─ UI: Home · Biblioteca · Leitor · Salvos · Estatísticas         │
│  ├─ Reader engine: pdf.js (canvas + text layer p/ seleção)         │
│  └─ Estado: Zustand + TanStack Query (cache das chamadas IPC)      │
│                     ▲  window.folio.* (API tipada)                 │
│ Preload (contextBridge, sem nodeIntegration)                       │
│                     ▼  IPC                                         │
│ Main process (Node)                                                │
│  ├─ LibraryService     – importa PDF, fingerprint, miniaturas      │
│  ├─ ProgressService    – posição de leitura (debounce + on-close)  │
│  ├─ DictionaryService  – cadeia de provedores + cache              │
│  ├─ VocabularyService  – palavras salvas + ocorrências             │
│  ├─ SearchIndexer      – extrai texto → SQLite FTS5 (worker)       │
│  ├─ StatsService       – sessões de leitura, metas                 │
│  └─ TTS / Notifications (APIs nativas do Windows)                  │
│                     ▼                                              │
│ SQLite (better-sqlite3) em %APPDATA%/Pinha/pinha.db                │
│ Dicionário offline: Open English WordNet + IPA (pacote SQLite)     │
└────────────────────────────────────────────────────────────────────┘
```

**Decisões-chave**
- **Identidade do documento = fingerprint** (hash do conteúdo / `pdf.fingerprints` do pdf.js), não o caminho. Renomear ou mover o arquivo não perde o progresso.
- **Posição salva com precisão:** `page`, `offsetRatio` (0–1 dentro da página), `zoom`, `updatedAt`. Grava com debounce de 2 s e no `before-quit`/`blur`.
- **Dicionário em cadeia (Strategy + Chain of Responsibility):**
  `Cache local → WordNet offline → API online (Free Dictionary API: áudio/fonética) → (futuro) IA para "significado neste contexto"`.
  Pronúncia em áudio: arquivo do provedor quando houver; senão `speechSynthesis` com vozes do Windows (offline).
- **"Em outros contextos":** busca FTS5 da palavra (pelo lema) em todos os PDFs da biblioteca → frases reais que o usuário já leu, com link para a página. Diferencial do produto.
- **Segurança Electron:** `contextIsolation: true`, `sandbox: true`, sem `nodeIntegration`, CSP restrita; o renderer só fala com o main pela API tipada.

### 7.2 Modelo de dados (SQLite)

| Tabela | Campos principais |
|---|---|
| `documents` | id (UUIDv7), fingerprint (único), title, author, file_path, page_count, cover_path, added_at, last_opened_at |
| `reading_positions` | document_id, page, offset_ratio, zoom, device_id, updated_at |
| `reading_sessions` | id, document_id, started_at, ended_at, pages_read, seconds_active |
| `bookmarks` | id, document_id, page, label, created_at |
| `highlights` | id, document_id, page, locator, text, color |
| `vocabulary` | id, term, lemma, lang, ipa, entry (JSON), status (new/learning/known), created_at |
| `vocabulary_occurrences` | id, vocabulary_id, document_id, page, sentence, created_at |
| `dictionary_cache` | term, lang, provider, payload (JSON), fetched_at |
| `doc_text` (FTS5) | document_id, page, text |
| `goals`, `settings` | metas de leitura, preferências |

Todas as tabelas de dados do usuário têm `id` UUIDv7, `updated_at`, `deleted_at` (soft delete) e `device_id` — **prontas para sincronizar** sem migração destrutiva.

### 7.3 Pensando em escala (fases futuras)

- **Monorepo** (pnpm + Turborepo):
  - `packages/core` — domínio puro em TS (entidades, regras, interfaces de repositório). Reutilizável em desktop, mobile e servidor.
  - `packages/dictionary` — provedores de dicionário e normalização de verbetes.
  - `packages/ui` — design system (tokens do Figma → CSS variables).
  - `apps/desktop` — Electron. Depois: `apps/mobile` (React Native/Expo) e `apps/web`.
  - `services/sync-api` — fase 3.
- **Repository pattern:** a UI e os serviços dependem de interfaces (`DocumentRepo`, `VocabularyRepo`…). MVP usa adaptador SQLite; a sincronização adiciona um adaptador remoto sem reescrever o domínio.
- **Sincronização (fase 3):** fila de mudanças local (outbox) → API (Node/Fastify + Postgres) → pull incremental por `updated_at`. Conflitos: *last-write-wins* por campo; para posição de leitura vale a **mais recente** (com opção "ir para a mais avançada").
- **Arquivos PDF:** continuam locais; na nuvem, opcionalmente, armazenamento de objetos (S3/R2) com upload criptografado.
- **Dicionário como serviço:** com muitos usuários, um `dictionary-api` próprio com cache compartilhado (Redis) reduz custo e latência das APIs externas.
- **Observabilidade:** logs locais + Sentry (opcional, com consentimento); telemetria anônima opt-in para as métricas da seção 3.

### 7.4 Stack (como foi implementada no MVP)

Electron 45 · electron-vite 6 · React 19 · TypeScript 7 · pdf.js 6 (PDFViewer + text layer + busca) · **`node:sqlite` embutido no Electron** (com FTS5 e stemming Porter — sem módulo nativo para compilar) · Lucide (ícones) · Fontsource (Fraunces, Inter, Literata offline) · Playwright (`npm run test:e2e`) · electron-builder (instalador NSIS + associação de arquivos .pdf).

Diferenças em relação ao plano original (decisões do MVP):
- **SQLite nativo do Electron** em vez de better-sqlite3 + Drizzle: zero dependências nativas no Windows. Migrações em `src/main/db.ts`.
- **Estado no renderer** com um cache simples de consultas com invalidação (`src/renderer/src/lib/store.ts`) em vez de Zustand/TanStack Query — suficiente para o MVP.
- **Posição de leitura** salva como destino XYZ do pdf.js (`page`, `top`, `left`, `scale`) — restauração exata, inclusive o zoom.
- **Dicionário**: cadeia `cache → Free Dictionary API` + tradução MyMemory, tudo em cache (funciona offline depois da 1ª consulta). Áudio sem arquivo cai para as vozes do Windows. **Pendente:** pacote WordNet offline para a 1ª consulta sem internet.
- **"Em outros contextos"** implementado com FTS5: o texto de cada PDF é indexado em segundo plano após a importação.

## 8. Roadmap

| Fase | Entrega |
|---|---|
| 0 · Design | Planejamento, personas, arquitetura, design system e telas (este arquivo + Figma) |
| 1 · MVP local | Biblioteca, leitor com retomada automática, dicionário offline + popover, Salvos |
| 2 · Vocabulário+ | Exemplos nos seus livros (FTS), estatísticas, metas, TTS, highlights |
| 3 · Nuvem | Conta, sincronização de progresso/vocabulário, backup |
| 4 · Multiplataforma | Mobile e web usando `packages/core` |

## 9. Personas

Ver página **02 · Personas** no Figma. Resumo:

| Persona | Contexto | Dor principal | O que o Pinha Book resolve |
|---|---|---|---|
| **Rafael**, 30 — Product Designer | Lê livros e materiais em inglês no PC | PDF reabre do início; sai do app para buscar pronúncia e significado | Retomada automática + popover de dicionário |
| **Camila**, 26 — Mestranda em Letras | 15+ artigos acadêmicos abertos ao mesmo tempo | Perde onde parou em cada artigo e precisa citar a página | Progresso por documento, marcadores com página |
| **Diego**, 32 — Dev backend | Docs e e-books técnicos em inglês p/ certificação | Termos técnicos sem saber pronunciar; esquece o que pesquisou | Pronúncia em áudio + vocabulário salvo + revisão |
| **Marta**, 61 — Professora aposentada | Lê romances clássicos em PDF | Letra pequena, cansaço visual, apps complicados | Interface simples, zoom lembrado, modo sépia/escuro |
| **Lucas**, 20 — Estudante de Medicina | Apostilas de 800 páginas | Termos técnicos; quer medir o estudo e cumprir metas | Estatísticas, metas, marcadores por capítulo |
| **Aline**, 36 — Tradutora freelancer | Livros e contratos EN↔PT | Precisa de nuances e exemplos reais de uso | "Em outros contextos" + glossário exportável |
| **Bruno**, 28 — Analista com TDAH | Lê no PC entre tarefas | Perde o foco; prefere ouvir | Leitura em voz alta (TTS), sessões curtas, lembretes |
