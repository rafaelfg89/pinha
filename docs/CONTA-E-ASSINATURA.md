# Conta, assinatura e sincronização

_Revisado em 20/12/2026: sem ferramentas de terceiros (sem RevenueCat e sem Stripe) e **login só social (Google ou Apple)**. O servidor está em [`api/`](../api/README.md), com o contrato das rotas. Telas no Figma, página **07 · Mobile**, telas M17 a M20._

## 1. O que queremos

- **Sem login, o app é completo** no Windows, no Android e no iOS.
- **Login é opcional.** A conta é gratuita, e a Pinha Cloud é a parte paga. Logo depois da primeira entrada vem o aceite dos termos, com o compartilhamento de dados de leitura (ver [DADOS-E-RASTREAMENTO.md](DADOS-E-RASTREAMENTO.md)). **Só login social: Google ou Apple.** Não existe cadastro por e-mail nem senha.
- **Sincronizar os dados de leitura é grátis** para quem tem conta (decisão de 21/12/2026): progresso, palavras, marcadores, trechos, notas, livros de papel, metas e tempo de leitura.
- **Pinha Cloud (pago):** guarda os arquivos dos livros no servidor do Pinha Book e os leva para os outros aparelhos. Uma assinatura vale em todas as plataformas.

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
    AU[Login social<br/>Google · Apple]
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

## 3. Login social (Google ou Apple)

- **Só Google e Apple.** A primeira entrada cria a conta; não há cadastro por e-mail, senha nem link mágico. Com Google, a App Store exige "Entrar com a Apple" (diretriz 4.8) — por isso os dois.
- **O servidor confere o token** do provedor (assinatura, emissor, audiência, nonce) e emite a sessão própria: acesso de 15 minutos e renovação rotativa de 60 dias.
- **Google e Apple com o mesmo e-mail verificado** caem na mesma conta. Se a Apple esconder o e-mail, viram duas contas — não há como provar que são a mesma pessoa.
- **Guardamos o mínimo:** nenhum nome; o e-mail só cifrado (para a pessoa ver em "Conta") e como chave de ligação. O backoffice só vê um pseudônimo.

| Plataforma | Google | Apple |
|---|---|---|
| iOS | SDK nativo → `id_token` | Sign in with Apple nativo |
| Android | SDK nativo → `id_token` | fluxo web da Apple, volta por `pinhabook://` |
| Windows | navegador do sistema + loopback `127.0.0.1` + PKCE (webview embutida o Google bloqueia) | fluxo web da Apple, volta ao loopback |
| Web | Google Identity Services | fluxo web da Apple |

- **Apple pela web:** a Apple só devolve em HTTPS num domínio registrado (localhost é recusado). Ela volta para a API, que devolve ao app um código de uso único de 2 minutos, trocado por sessão só com o segredo PKCE que o app gerou — um link `pinhabook://` interceptado não serve para nada.
- **Exclusão de conta dentro do app** (App Store 5.1.1(v) e LGPD, tela M20): apaga a conta e revoga o acesso à Apple ID na própria Apple. Antes de confirmar, o app avisa que a assinatura continua na loja e mostra como cancelar.
- **Sair de todos os aparelhos:** derruba todas as sessões na hora.

> **Mudou em 21/12/2026:** a assinatura é vendida **só no site**, pelo Asaas. Vale o que está em [SITE-E-ASSINATURA.md](SITE-E-ASSINATURA.md); a seção 4 abaixo fica como registro.

## 4. Cobrança: cada loja cobra, o servidor valida

As lojas obrigam o uso da cobrança delas para assinaturas digitais no celular. No Windows, a própria Microsoft Store cobra. Assim não precisamos de Stripe.

| Plataforma | Cobrança | Como o servidor confirma |
|---|---|---|
| iOS | StoreKit 2 | App Store Server API + notificações do servidor (v2) |
| Android | Google Play Billing | Google Play Developer API + notificações em tempo real |
| Windows | Assinatura da Microsoft Store | Microsoft Store collections/purchase API |

- O servidor guarda tudo numa tabela `entitlement` (loja, plano, validade, status). É ela que libera upload e sync — nunca o que o app diz.
- **Uma assinatura, uma conta:** na compra, o app grava o identificador opaco da conta (`appAccountToken`, `obfuscatedAccountId`, `publisherUserId`). O mesmo recibo em outra conta é recusado.
- A Microsoft não avisa renovação: o app do Windows revalida ao abrir.
- Comprou no Windows e abriu no iPhone? Funciona, desde que o app do iPhone também ofereça a compra pela Apple (regra de serviços multiplataforma).

## 5. Sincronização

> **Pronta nos apps do Windows e do celular em 21/12/2026** (`src/shared/syncEngine.ts`, igual em `mobile/src/data`; cada app em `services/sync.ts` e `data/sync.ts`). Os arquivos dos livros vão com a Pinha Cloud (seção 5.1).

- **Quando vale:** conta, termos aceitos (versão 2026-12-22 em diante) e a opção "Sincronizar minha leitura" ligada em Ajustes › Conta. Vem ligada.
- **Ritmo:** ao abrir, ao voltar para o app, ao sair e enquanto está aberto (até 15 segundos depois de uma mudança; busca novidades a cada minuto).
- **Livro que só existe em outro aparelho** fica guardado sem arquivo e não aparece na estante, a menos que esteja na Pinha Cloud (seção 5.1). Importar o mesmo arquivo continua de onde a leitura estava.
- **Tirar um livro digital da biblioteca** vale só para aquele aparelho. Livro de papel, palavra e nota apagados somem em todos.
- **Livro aberto dos dois lados:** o leitor avisa onde a leitura parou no outro aparelho e oferece ir para lá; nunca muda a página sozinho.
- **Não sincronizam:** foto da capa, verbete completo da palavra, tema, idioma e nome.

- **Identificação:** cada registro tem `id` (UUIDv7 do aparelho), `updated_at` e `deleted_at`. O servidor numera as mudanças com um `rev`.
- **Envio e recebimento:** o app envia o que mudou (push) e pede o que mudou desde o último `rev` (pull).
- **Conflitos:**
  - posição de leitura: vale a mais recente ("Continuar da pág. X, lida no PC");
  - marcadores, destaques e configurações: último a escrever vence;
  - palavras: únicas por (usuário, palavra), e as ocorrências somam;
  - estatísticas: um registro por aparelho, e os totais somam.
- **Coleções:** livros, posições, marcadores, destaques, palavras, ocorrências, estatísticas por dia, metas, livros de papel, sessões e notas. A palavra é única por idioma e termo; dois aparelhos que salvam a mesma palavra offline são juntados pelo servidor.
- **Chave já ocupada:** mover um marcador para uma página que já tem marcador, ou corrigir uma palavra para um termo que já existe, não derruba a sincronização. Só aquela mudança é recusada (`NATURAL_KEY_TAKEN`) e o resto segue; o registro do servidor fica como estava. Se o outro registro já foi apagado, a mudança entra.
- **Tetos da conta gratuita** (`rejected`, uma mudança por vez): 16 KB por registro, medido depois da fusão; 50 mil registros; 20 MB de dados de leitura por conta. Apagar e encolher passam sempre. Na palavra, a contagem de consultas guarda até 20 aparelhos, os que mais consultaram.
- **Livros:** identificados pelo MD5 que o app calcula (o Windows passa a calcular o MD5 também). Na mesma conta, o mesmo arquivo nunca sobe duas vezes. Entre contas, cada uma envia o arquivo inteiro — saber o hash não dá o livro a ninguém — e o servidor guarda uma cópia só, pelo SHA-256 que ele mesmo calcula.
- **Envio pelo celular:** em partes de até 8 MB, retomável de onde parou. O servidor confere o MD5, o formato pelos bytes e recusa DRM (Adobe, LCP, FairPlay, Kindle/Mobipocket). O que sobe pelo celular aparece no Windows e na web pelo próprio sync.
- **Cota:** 2 GB por assinante, contada pelo tamanho de cada livro (decisão do Rafael; o disco da Hostinger tem uns 50 GB). Se o disco do servidor estiver quase cheio (menos de 5 GB livres depois do envio), o envio novo é recusado com uma mensagem acolhedora e o app tenta de novo mais tarde; o livro continua no aparelho. `CLOUD_QUOTA_BYTES` na API.
- **Arquivos privados:** nada é público; o download é por link assinado que vale 5 minutos, para um arquivo e uma conta.
- **Offline:** tudo continua local. O sync alcança quando a internet volta.

### 5.1 Pinha Cloud nos apps

> **Pronta no celular e no Windows em 22/12/2026** (`src/shared/cloudEngine.ts`, igual em `mobile/src/data`; cada app em `services/cloud.ts` e `data/cloud.ts`). Telas no Figma, página "Pinha Cloud nos apps". Decisões do Rafael no mesmo dia.

- **Envio automático.** Com a assinatura, todo livro sobe sozinho, um por vez, os menores primeiro. Os que já estavam na estante sobem ao assinar.
- **No celular, só no Wi-Fi.** Ajustes › Pinha Cloud tem "Usar dados móveis", desligado por padrão. No Windows não há essa opção.
- **No outro aparelho, baixa ao abrir.** O livro aparece na estante com a nuvem na capa e baixa quando a pessoa toca nele (fora do Wi-Fi, pergunta antes). Ajustes tem "Baixar todos os livros". O Windows só abre PDF: os outros formatos ficam fora da estante dele.
- **Tirar da nuvem** fica no menu do livro. O arquivo continua nos aparelhos onde já foi baixado, e nenhum deles manda de novo: a marca `keepOffCloud` vai pela sincronização. "Guardar na nuvem" devolve.
- **Recusas.** Livro com proteção contra cópia, grande demais ou que não confere fica fora da nuvem e não é tentado de novo; o de proteção avisa uma vez. Nuvem cheia para a fila e avisa uma vez, até abrir espaço.
- **Assinatura encerrada:** nada sobe; os livros ficam para baixar até o fim dos 90 dias, com a data em Ajustes.
- **Sem assinatura:** Ajustes › Pinha Cloud explica em uma frase. No Android diz só que dá para assinar no site, sem link nem preço; no Windows, o botão abre os planos no navegador.
- **Segundo plano no celular.** Com a assinatura, o sistema chama de vez em quando uma tarefa (`mobile/src/data/cloudBackground.ts`, pedida a cada hora no mínimo) que faz a mesma volta de envio, com as mesmas regras: conta, termos aceitos, assinatura com envio e Wi-Fi, a menos que "Usar dados móveis" esteja ligado. Ela para entre uma parte e outra quando o tempo do sistema acaba, e a próxima continua de onde parou. Sem assinatura, a tarefa sai.
  - **Android:** WorkManager, só com internet; até 8 minutos por vez (o sistema corta em 10). Roda também com o app fechado, quando o sistema quiser (economia de bateria pode adiar por horas).
  - **iPhone:** BGTaskScheduler (`UIBackgroundModes: processing`); o sistema escolhe a hora, muitas vezes de madrugada, e avisa antes de cortar (até 3 minutos por vez). Só envia com o aparelho desbloqueado: a sessão fica no cofre com `WHEN_UNLOCKED_THIS_DEVICE_ONLY`, e o token de renovação é de uso único.
  - **Downloads** continuam pedidos pela pessoa (ao abrir o livro ou em "Baixar todos os livros"). O que está baixando segue se ela sair do app: no Android enquanto o sistema mantiver o app vivo; no iPhone o sistema termina o arquivo sozinho (sessão de segundo plano). Em "Baixar todos", o livro seguinte começa quando o app volta a rodar.
  - O Windows continua só com o app aberto.

## 6. Ciclo de vida

- **Assinou:** o recibo é validado e a nuvem é liberada na hora.
- **Cancelou ou expirou:** os dados locais ficam intactos. A nuvem fica **somente leitura por 90 dias**, com aviso e "Baixar todos os meus dados". Depois disso, os arquivos são apagados. Os dados de leitura continuam sincronizando, porque são da conta gratuita.
- **Excluiu a conta:** apaga banco, arquivos e eventos e revoga o acesso à Apple ID. Fica só o registro da cobrança, sem dono, e a prova de que o pedido foi atendido. O app local continua funcionando.

## 7. Direitos autorais e termos

A nuvem é um **armário pessoal**: arquivos privados, sem compartilhamento nem link público. O usuário responde pelos arquivos que envia, e precisamos de um canal para pedidos de remoção.

## 8. Fases

| Fase | Entrega |
|---|---|
| **0** | Windows na Microsoft Store, só local (pacote pronto) |
| **1** | App mobile local (React Native): biblioteca, leitor PDF/EPUB/MOBI/AZW3/FB2/CBZ/TXT, dicionário, salvos, estatísticas |
| **2** | Servidor próprio: analytics + backoffice (ver [DADOS-E-RASTREAMENTO.md](DADOS-E-RASTREAMENTO.md)) |
| **3** | Login social (Google e Apple) + Pinha Cloud (sync, arquivos, recibos das três lojas). **Servidor pronto em `api/`**; falta ligar nos apps e criar as contas |
| **4** | Publicação no Google Play e na App Store |

## 9. Decisões pendentes

- Onde o servidor roda: VPS própria ou Postgres gerenciado (a API é a mesma; os livros precisam de disco persistente com backup).
- ~~Preço mensal e anual, e cota de armazenamento~~ → **decidido:** R$ 7,90 por mês ou R$ 59,90 por ano, e 2 GB por assinante (22/12/2026).
- Domínio da API (HTTPS obrigatório para o retorno da Apple).
- ~~Login: só e-mail, ou também Apple e Google~~ → **decidido: só Google e Apple** (20/12/2026).
- Contas de desenvolvedor:
  - Google Play Console: US$ 25, uma vez;
  - Apple Developer: US$ 99 por ano;
  - as duas pedem D-U-N-S para organização;
  - para publicar no iOS é preciso um Mac ou um serviço de build na nuvem.
