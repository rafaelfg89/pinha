# Pinha

Leitor de PDF para Windows que **retoma a leitura de onde você parou** e mostra **pronúncia, significado, tradução e exemplos** de qualquer palavra com um duplo clique.

- Design: [Figma — Studio Araucaria](https://www.figma.com/design/cOzOxkseCgwcLbmbeE0fJm)
- Planejamento, personas e arquitetura: [docs/PLANEJAMENTO.md](docs/PLANEJAMENTO.md)

## Rodar

```powershell
npm install
npm run dev
```

| Comando | O que faz |
|---|---|
| `npm run dev` | App em modo desenvolvimento (hot reload) |
| `npm run build` | Typecheck + build de produção em `out/` |
| `npm run dist` | Gera o instalador do Windows em `release/` |
| `npm run test:e2e` | Teste de ponta a ponta com PDFs reais (veja abaixo) |
| `node scripts/import-pdfs.mjs <pasta> [filtro]` | Importa PDFs para a biblioteca real, sem abrir a interface |

Teste e2e (usa um perfil temporário, não mexe na sua biblioteca):

```powershell
$env:FOLIO_E2E_PDFS = "C:\caminho\com\pdfs"; npm run test:e2e
```

## Como funciona

- **Abrir é continuar:** a posição (página, rolagem e zoom) é salva 1,2 s depois de você parar e ao fechar. Ao reabrir o livro, ele volta exatamente ali, com um aviso "Voltar ao início".
- **Identidade por conteúdo:** o livro é reconhecido pelo hash do arquivo. Se você mover ou renomear o PDF, use "Localizar arquivo" e o progresso continua.
- **Dicionário:** duplo clique numa palavra (ou selecione uma frase para traduzir ou salvar o trecho). As definições vêm da Free Dictionary API e a tradução do MyMemory, tudo guardado em cache local.
- **Seus dados** ficam em `%APPDATA%\Pinha\pinha.db` (SQLite). Nada sai do computador além das consultas ao dicionário e à tradução.

Atalhos no leitor: `Ctrl F` busca · `Ctrl +`/`Ctrl −` zoom · `Ctrl 0` zoom automático · `←`/`→` página · `Esc` fecha o popover.

## Estrutura

```
src/main       processo principal: banco (node:sqlite), serviços, IPC
src/preload    ponte segura window.folio (contextIsolation + sandbox)
src/shared     tipos do contrato IPC
src/renderer   React: telas, componentes, pdf.js, estilos (tokens do Figma)
scripts        assets do pdf.js, teste e2e, importação
```
