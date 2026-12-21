# Área da conta

O que fica em `pinha.studioaraucaria.com/conta/`: entrar, assinar a Pinha Cloud,
trocar de plano, cancelar, pedir devolução, ver recibos, aparelhos e dados.
React 19 e Vite, como o backoffice. Regras em
[`docs/SITE-E-ASSINATURA.md`](../docs/SITE-E-ASSINATURA.md); telas no Figma, página
"Site e assinatura" (W03 a W15).

- As cores, fontes, botões e colinas vêm de `site/assets`. Aqui só o que é da conta.
- Todo `fetch` mora em `src/lib/`.
- Só português por enquanto: a venda é só no Brasil.

## Ver tudo na sua máquina, sem conta em lugar nenhum

```powershell
# account/.env.preview.local: VITE_API_URL=http://127.0.0.1:3340 e VITE_DEV_LOGIN=true
# api/.env: WEB_DEV_LOGIN=true, ASAAS_API_URL=http://127.0.0.1:3350 e chaves de mentira
npm --prefix api run plans:set
npm --prefix api run fake:asaas     # um terminal
npm --prefix api run dev            # outro
npm --prefix account run build:preview
$env:SITE_PREVIEW = '1'; node site/build.mjs
node site/serve.mjs                 # http://127.0.0.1:4321
```

## Publicar

`npm run build` usa `.env.production`, sem a entrada de desenvolvimento. O
gerador do site copia `account/dist` para `site/dist/conta` quando
`ACCOUNT_OPEN` está ligado em `site/config.mjs`.
