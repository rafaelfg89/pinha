# Certificados de teste

Uma cadeia de mentira no formato da App Store (raiz → intermediário com o OID
`1.2.840.113635.100.6.2.1` → folha com `1.2.840.113635.100.6.11.1`), gerada
com `openssl` só para os testes de `stores/appleJws.ts`.

- **Nada aqui é segredo nem vale fora dos testes.** As chaves da raiz e do
  intermediário foram apagadas depois de emitir; ficaram só as das folhas, que
  os testes usam para assinar JWS.
- O servidor só confia nesta raiz quando `src/test/setup.ts` troca
  `APPLE_ROOT_FINGERPRINTS` — em qualquer outro processo vale a Apple Root CA - G3.
  Em produção o `env.ts` recusa subir com qualquer outra raiz, e `NODE_ENV=test`
  só sobe com API e banco locais: estas chaves não assinam compra de verdade.
- `rogue.pem` é uma folha da mesma cadeia **sem** o OID da App Store: prova
  que a checagem do OID existe.
