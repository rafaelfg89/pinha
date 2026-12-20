# Conta, assinatura e sincronização

_Revisado em 20/12/2026: sem ferramentas de terceiros (sem RevenueCat e sem Stripe). Telas no Figma, página **07 · Mobile**, telas M17 a M20._

## 1. O que queremos

- **Sem login, o app é completo** no Windows, no Android e no iOS.
- **Login é opcional** e serve para a assinatura.
- **Pinha Nuvem (pago):** guarda os livros e os dados de leitura no servidor do Pinha Book e sincroniza entre aparelhos. Uma assinatura vale em todas as plataformas.

## 2. Arquitetura (tudo no servidor do Pinha Book)

```mermaid
flowchart LR
  subgraph Apps
    W[Windows · Electron]
    A[Android · React Native]
    I[iOS · React Native]
  end
  subgraph Lojas["Cobrança (obrigatória pelas lojas)"]
    MS[Microsoft Store]
    GP[Google Play Billing]
    AS[App Store]
  end
  subgraph Servidor["Servidor do Pinha Book"]
    AU[Login próprio<br/>link por e-mail]
    API[API: sync, recibos, eventos]
    DB[(Postgres)]
    FS[(Arquivos<br/>dos livros)]
    BO[Backoffice]
  end
  W & A & I --> AU
  W --> MS
  A --> GP
  I --> AS
  MS & GP & AS -- recibo --> API
  W & A & I -- sync --> API
  API --> DB & FS
  BO --> DB
```

## 3. Login próprio

- **E-mail com link de uso único**, válido por 15 minutos. Sem senha para guardar e sem provedor de identidade externo.
- O e-mail sai de uma caixa do próprio domínio (SMTP do servidor ou da hospedagem).
- **Apple e Google (opcional):** a Apple só exige "Entrar com a Apple" se o app oferecer login social. Com só e-mail, nenhum dos dois é necessário. O Figma mostra os botões; podem sair se você quiser zero terceiros.
- **No Windows:** o link abre o app pelo protocolo `pinhabook://`. No celular, abre por _universal link_ ou _app link_ do domínio.
- **Exclusão de conta dentro do app:** obrigatória na Apple e exigida pela LGPD (tela M20).

## 4. Cobrança: cada loja cobra, o servidor valida

As lojas obrigam o uso da cobrança delas para assinaturas digitais no celular. No Windows, a própria Microsoft Store cobra. Assim não precisamos de Stripe.

| Plataforma | Cobrança | Como o servidor confirma |
|---|---|---|
| iOS | StoreKit 2 | App Store Server API + notificações do servidor (v2) |
| Android | Google Play Billing | Google Play Developer API + notificações em tempo real |
| Windows | Assinatura da Microsoft Store | Microsoft Store collections/purchase API |

- O servidor guarda tudo numa tabela `entitlements` (loja, plano, validade, status). É ela que libera upload e sync.
- Comprou no Windows e abriu no iPhone? Funciona, desde que o app do iPhone também ofereça a compra pela Apple (regra de serviços multiplataforma).

## 5. Sincronização

- **Identificação:** cada registro tem `id` (UUIDv7 do aparelho), `updated_at` e `deleted_at`. O servidor numera as mudanças com um `rev`.
- **Envio e recebimento:** o app envia o que mudou (push) e pede o que mudou desde o último `rev` (pull).
- **Conflitos:**
  - posição de leitura: vale a mais recente ("Continuar da pág. X, lida no PC");
  - marcadores, destaques e configurações: último a escrever vence;
  - palavras: únicas por (usuário, palavra), e as ocorrências somam;
  - estatísticas: um registro por aparelho, e os totais somam.
- **Livros:** ficam guardados pela impressão digital SHA-256. O mesmo arquivo nunca sobe duas vezes, e cada plano tem uma cota (por exemplo, 10 GB).
- **Offline:** tudo continua local. O sync alcança quando a internet volta.

## 6. Ciclo de vida

- **Assinou:** o recibo é validado e a nuvem é liberada na hora.
- **Cancelou ou expirou:** os dados locais ficam intactos. A nuvem fica **somente leitura por 90 dias**, com aviso e "Baixar todos os meus dados". Depois disso, é apagada.
- **Excluiu a conta:** apaga banco, arquivos e eventos. O app local continua funcionando.

## 7. Direitos autorais e termos

A nuvem é um **armário pessoal**: arquivos privados, sem compartilhamento nem link público. O usuário responde pelos arquivos que envia, e precisamos de um canal para pedidos de remoção.

## 8. Fases

| Fase | Entrega |
|---|---|
| **0** | Windows na Microsoft Store, só local (pacote pronto) |
| **1** | App mobile local (React Native): biblioteca, leitor PDF/EPUB/MOBI/AZW3/FB2/CBZ/TXT, dicionário, salvos, estatísticas |
| **2** | Servidor próprio: analytics + backoffice (ver [DADOS-E-RASTREAMENTO.md](DADOS-E-RASTREAMENTO.md)) |
| **3** | Login por e-mail + Pinha Nuvem (sync, arquivos, recibos das três lojas) |
| **4** | Publicação no Google Play e na App Store |

## 9. Decisões pendentes

- Onde o servidor roda: VPS própria ou Postgres gerenciado.
- Preço mensal e anual, e cota de armazenamento.
- Login: só e-mail, ou também Apple e Google.
- Contas de desenvolvedor:
  - Google Play Console: US$ 25, uma vez;
  - Apple Developer: US$ 99 por ano;
  - as duas pedem D-U-N-S para organização;
  - para publicar no iOS é preciso um Mac ou um serviço de build na nuvem.
