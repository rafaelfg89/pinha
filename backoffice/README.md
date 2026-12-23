# Pinha Book · Backoffice

O painel interno do Pinha Book: as telas do
[`docs/DADOS-E-RASTREAMENTO.md`](../docs/DADOS-E-RASTREAMENTO.md), lendo só a
API própria (`../api`). React 19 · Vite 8 · oxlint, como o backoffice do
Bardofolk.

| Rota | Tela | Quem |
|---|---|---|
| `/` | B01 · Visão geral — leitores ativos, retomadas certas, palavras por leitor, assinantes, funil de ativação, formatos, recursos | analista |
| `/retention` | B02 · Retenção e funis — coortes semanais, funil da assinatura, retenção × dicionário | analista |
| `/users` | B03 · Usuários — lista por pseudônimo; detalhe, exportar e excluir | analista vê a lista; **só admin abre** |
| `/health` | B04 · Saúde do app — falhas por código, sync, versões em uso, eventos recusados | analista |
| `/subscriptions` | B05 · Assinaturas — por loja e plano, receita estimada, cancelamentos | analista |
| `/reading` | B07 · Leitura — tempo médio, livros por conta, livros mais lidos (mínimo de 5 leitores) | analista |
| `/privacy` | B06 · Privacidade e dados — lista fechada, retenção, pedidos LGPD, auditoria | analista |
| `/reports` | BK1 · Denúncias — fila por prazo, mensagem e contexto, decisão | **só admin** (abrir e decidir ficam na auditoria) |
| `/clubs` | BK2 · Clubes — lista sem conteúdo, livro, atividade, suspender e reativar | **só admin** (abrir e suspender ficam na auditoria) |
| `/access` | B08 · Acessos — quem entrou e quem tentou, com IP e navegador | **só admin** |

Só entram os e-mails da variável `ADMIN_EMAILS` da API que também estão ativos
na lista do backoffice, com e-mail verificado pelo Google. Toda tentativa,
aceita ou não, fica no registro de acesso.

## Subir

```powershell
cd backoffice
npm install
copy .env.example .env    # VITE_DEV_LOGIN=true para a entrada local
npm run dev               # http://localhost:5174
```

Com a API rodando (`../api`, `npm run dev`) e o seed de exemplo
(`npm run db:seed -- --demo`), entre com `admin@pinha.local` (administrador)
ou `analista@pinha.local` (analista).

## Entrada

- **Produção:** Google, com o client ID **web do backoffice** (outro aplicativo
  no Google, para outra audience) e a lista fechada `admin_account` na API.
  Sessão de 8 horas, sem renovação, no `sessionStorage` (fecha a aba, acaba).
- **Desenvolvimento:** `VITE_DEV_LOGIN=true` aqui e `ADMIN_DEV_LOGIN=true` na
  API. A API recusa subir com isso em produção.

O documento de dados sugeria passkey; ficou Google, como no Bardofolk (ver o
README da API).

## Privacidade

Nenhuma tela mostra e-mail, nome ou palavra consultada. Título de livro só em
B07, somado e com pelo menos 5 leitores, nunca ligado a uma conta. Abrir
uma conta, exportar e excluir deixam rastro em `admin_audit`, visível em B06.

## Deploy

Site estático (`npm run build` → `dist/`). `.hostinger/site.example.json` vira
`site.json` com o domínio real — decisão do dono do produto. O domínio entra em
`CORS_ORIGINS` da API.

O build gera `dist/.htaccess` (`vite.config.ts`) com a volta ao `index.html` e
os cabeçalhos de segurança, e a mesma CSP numa `<meta>`. A CSP vem do
`VITE_API_URL` do build e libera só os próprios arquivos, a API e o botão do
Google (`accounts.google.com/gsi/`): a segunda barreira para o token no
`sessionStorage`.
