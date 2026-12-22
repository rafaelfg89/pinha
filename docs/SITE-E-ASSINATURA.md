# Site, conta e assinatura na web

_Escrito em 21/12/2026. Decisão do Rafael nesse dia: **nenhum pagamento pelas lojas**. Assinatura do app e clubes pagos são contratados, geridos e cancelados no site, num lugar só. Este documento substitui a seção 4 de [CONTA-E-ASSINATURA.md](CONTA-E-ASSINATURA.md) (cobrança pelas lojas). **Situação em 22/12/2026:** cobrança testada no Sandbox do Asaas. Em produção estão no ar a API com o Asaas, os preços, os e-mails pelo Resend e a área da conta em `/conta/`. **Quem chega a `/conta/` já consegue assinar.** O site ainda não anuncia a venda (`SALES_OPEN` desligado). Antes de anunciar faltam a chave Pix, o saldo para devoluções e a nuvem nos aplicativos (seção 12)._

## 1. O modelo

**O site vende e cuida da conta. O app usa.** É como o Spotify: a pessoa entra no app com a conta dela, e o que ela assinou aparece liberado.

| | Site | App |
|---|---|---|
| Conhecer e baixar | Sim | |
| Criar conta e entrar | Sim | Sim |
| Assinar, trocar de plano, pagar, cancelar | **Só aqui** | Nunca |
| Ler, sincronizar, participar de clube | | Sim |
| Painel do criador de clube | Sim | |

## 2. O que as lojas permitem

| Plataforma | Resultado | O que o app pode mostrar |
|---|---|---|
| **Android** | **Permitido.** O Google aceita app que só usa o que foi pago fora, desde que nada seja vendido dentro | Texto como "Você pode assinar no nosso site", **sem link** e sem botão |
| **Windows** | **Permitido, sem taxa.** A Microsoft aceita cobrança própria em apps que não são jogos. Avisar no envio | Botão que abre a página de planos |
| **iPhone** | **Pode não passar** (ver abaixo) | Nada sobre preço ou compra |

Vender tudo na web também **resolve a maior dúvida do plano dos clubes**: o Google só descreve essa permissão para app que não vende nada dentro, e agora é o caso.

### Cuidados no Android

- **Nenhum link do app pode chegar à página de pagamento**, nem passando por outra. Se o app abre Suporte ou Privacidade e o menu do site tem "Planos", isso já conta. As páginas abertas pelo app precisam de uma versão sem o menu.
- **A tela de Conta** mostra o plano e a validade, mas não leva à área da conta do site, porque lá se compra. A exclusão da conta continua dentro do app.
- **A página do app no Google Play** não pode convidar a assinar no site.
- **O e-mail pode.** Fora do app a comunicação é livre, e ele passa a ser o principal caminho para vender.

### iPhone

A regra geral da Apple é: o que foi comprado no site só pode ser usado no app se também for vendido pela compra da Apple. Há exceção para leitores de livros e para aplicativos de armazenamento em nuvem, mas criar e participar de clubes provavelmente fica fora dela. O Spotify usa a exceção de música.

Não precisa resolver agora, porque ainda não há conta Apple. Quando chegar a hora:

1. pedir a exceção, com o app sem nenhuma menção a compra;
2. se negarem, lançar só com a parte gratuita;
3. ou aceitar a compra da Apple apenas no iPhone.

## 3. O que se ganha e o que se perde

| | Loja | Web |
|---|---|---|
| Taxa em R$ 59,90 por ano | R$ 8,99 (15%) | R$ 2,28 no cartão (3,8%) ou R$ 1,99 no Pix (3,3%) |
| Sobra por assinante no ano | R$ 41,32 | **R$ 47,53** |
| Assinantes para custo fixo de R$ 150, R$ 300 ou R$ 600 por mês | 44, 88 ou 175 | **38, 76 ou 152** |
| Quem emite nota, devolve e atende | Quase tudo a loja | **Você** |
| Passos para assinar | Um toque | Sair do app, abrir o site, entrar e pagar |

_Conta com cartão, nota fiscal de R$ 0,49, 6% de imposto e R$ 6 de armazenamento. Imposto, armazenamento e custo fixo são premissas minhas._

**O ganho em dinheiro é pequeno:** cerca de R$ 6 por assinante no ano. Se o caminho mais longo fizer perder mais de 13% das assinaturas, empata. O motivo forte é outro: uma conta só, uma regra só e o repasse aos criadores no mesmo sistema. Por isso o caminho até o site precisa ser muito simples.

## 4. O plano

| | Conta gratuita | Assinatura |
|---|---|---|
| Ler, dicionário, metas, livros de papel | Sim | Sim |
| Participar de clubes | Sim | Sim |
| Guardar livros na nuvem e sincronizar aparelhos | | Sim, até 2 GB |
| Criar clubes | | Sim |
| Preço | R$ 0 | **R$ 59,90 por ano** ou R$ 7,90 por mês |

- **Anual em destaque.** "R$ 4,99 por mês, pago uma vez por ano." No mensal, taxa e nota levam 15% do valor.
- **Cartão** no anual e no mensal, com renovação automática.
- **Pix** só no anual, como pagamento único que vale 12 meses. No mensal, a taxa do Pix levaria 25%. O app avisa antes de vencer, e a pessoa paga de novo.
- **Onde se paga (decisão de 21/12/2026):** o cartão é digitado na página do Asaas, para o número nunca passar pelo nosso servidor (pagar na nossa tela exigiria a certificação PCI mais pesada, a SAQ D). O Pix é todo na nossa tela: a pessoa digita nome e CPF, que vão direto ao Asaas sem ficar gravados, e vê o QR Code e o código copia e cola aqui. Gerar outro Pix tira do ar o anterior não pago. Telas W04b, W04c, C04b e C04c no Figma.
- **Nome: Pinha Cloud**, decidido em 21/12/2026. Substitui "Pinha Nuvem" nos três idiomas, já trocado no app, nos termos, no servidor e no backoffice.
- **Período de teste:** deixar para depois. A conta gratuita já é o teste, e teste com cartão traz mais regra e reclamação.

## 5. Mapa do site

O site atual já está no ar em `pinha.studioaraucaria.com`, em três idiomas, com início, privacidade, termos, exclusão e suporte. Entram:

| Página | Para quê | Quem vê |
|---|---|---|
| `/` | **Landing page nova** | Todos |
| `/planos` | Gratuito e assinatura lado a lado, com perguntas | Todos |
| `/baixar` | Reconhece o aparelho e leva à loja certa | Todos |
| `/clubes` | Convite aos criadores de conteúdo | Todos |
| `/clube/nome` | Página de um clube: livro, próximo encontro, entrar | Todos |
| `/entrar` | Login com Google | Todos |
| `/conta` | **Área da pessoa** (seção 7) | Quem entrou |
| `/criador` | Painel do dono de clube | Donos |
| `/ajuda` | Pagamento, cancelamento, "assinei e não liberou" | Todos |

## 6. A landing page

**Desenhada no Figma** em 21/12/2026, na [página Site e assinatura](https://www.figma.com/design/cOzOxkseCgwcLbmbeE0fJm?node-id=119-719), com planos, entrada, pagamento e conta. A composição segue o studioaraucaria.com, com as cores e artes do Pinha Book. A ordem final dos blocos é a do Figma.

Uma ideia por bloco, com telas reais do app e as artes de papel da marca.

| Ordem | Bloco | Texto de partida |
|---|---|---|
| 1 | Abertura, com botão **Baixar grátis** e link **Ver planos** | "Quem lê vive muitas vidas." |
| 2 | Volta ao ponto certo | "Abra o livro e continue de onde parou." |
| 3 | Dicionário | "Toque na palavra. Ela explica." |
| 4 | Papel e hábito | "Seus livros de papel também contam." |
| 5 | Clubes, quando existirem | "Ler junto é mais gostoso." |
| 6 | Em todos os aparelhos | "Comece no celular, termine no computador." |
| 7 | Planos, resumidos | "Leia de graça. Assine quando fizer sentido." |
| 8 | Perguntas frequentes | Preciso de conta? Que arquivos abrem? Como cancelo? |
| 9 | Fechamento | "Uma página de cada vez." |

- **Botão principal sempre "Baixar grátis".** Quem gosta do app assina depois; quem chega ao site ainda não conhece.
- **Só anunciar o que já funciona.** Clubes entram na página quando entrarem no app.
- **Para achar no Google:** título e descrição por página, imagem de compartilhamento e páginas públicas dos clubes abertos.
- **Acessível e leve:** as mesmas regras do app, inclusive contraste e texto ampliado.

## 7. A área da conta

| Tela | O que tem |
|---|---|
| **Visão geral** | Plano atual, próxima cobrança com data e valor, clubes pagos |
| **Assinatura** | Assinar, passar do mensal ao anual, cancelar, voltar a assinar |
| **Pagamento** | Trocar o cartão, pagar o Pix da renovação |
| **Recibos** | Pagamentos e notas fiscais para baixar |
| **Clubes que pago** | Cada clube, com preço, renovação e cancelamento |
| **Aparelhos** | Onde a conta está aberta, sair de um ou de todos |
| **Dados e privacidade** | Baixar meus dados, excluir a conta |

**Tudo num lugar, mas não numa cobrança só.** A assinatura é paga ao Studio Araucária, e o clube, ao criador. A pessoa vê e cancela as duas na mesma tela, mas a fatura do cartão traz dois lançamentos. Avise isso no pagamento.

### Cancelar

Telas W09 a W11 e C07 a C09 no Figma.

1. **Cancelar assinatura**, visível na tela de Assinatura.
2. Uma tela diz até quando tudo continua valendo e o que acontece depois.
3. **Confirmar.** Pronto, com comprovante por e-mail.

Sem telefone, sem pergunta obrigatória e sem oferta no meio. A regra brasileira já pede o cancelamento pelo mesmo canal da contratação.

### 7.1 Trocar o cartão

Em Assinatura, na linha "Pagamento", para quem renova no cartão (em dia ou com a renovação recusada). **O número do cartão continua sem passar pelo servidor.**

- **Por que uma contratação nova.** O Asaas troca o cartão de uma recorrência só recebendo o número, ou um token feito com ele, pela nossa API ([referência](https://docs.asaas.com/reference/atualizar-cartao-de-credito-assinatura)), e a tokenização deles é só pelo servidor ([PCI](https://docs.asaas.com/docs/pci-dss-1)). Isso nos colocaria na certificação SAQ D. Então a troca abre outra página de pagamento recorrente do Asaas, do mesmo plano, que **só cobra quando o período pago acabar**. Se a renovação já falhou, cobra hoje, e o período emenda no anterior sem perder dias.
- **Uma recorrência por vez.** A antiga continua valendo até o Asaas confirmar a nova. Na confirmação, a antiga para de renovar e a cobrança atrasada dela sai do ar. Clicar de novo devolve a mesma página enquanto ela vale (uma hora). Se, mesmo assim, duas trocas forem confirmadas, a segunda é desfeita e o que ela cobrou volta.
- **Nada cobrado duas vezes.** Se a pessoa pagar a fatura atrasada do cartão antigo depois de o novo ter pago o mesmo período, esse valor volta sozinho.
- **O resto não muda:** a troca de plano marcada segue, os 7 dias para desistir contam do primeiro pagamento, e o recibo de cada cobrança aparece em Pagamentos.

## 8. A vida da assinatura

| Situação | O que acontece |
|---|---|
| **Assinou no cartão** | Libera em segundos, com e-mail de boas-vindas |
| **Assinou no Pix** | Libera quando o pagamento é confirmado |
| **Cartão recusado na renovação** | 7 dias com tudo funcionando, novas tentativas e aviso. Na conta, **Trocar o cartão**: o novo paga a renovação na hora, e o período emenda no anterior |
| **Trocou o cartão** | Nada é cobrado na hora. A próxima cobrança vai para o cartão novo, e o antigo deixa de ser cobrado quando o novo é confirmado. E-mail "Cartão trocado" |
| **Cancelou** | Para de cobrar na hora. Usa até o fim do período pago |
| **Desistiu em até 7 dias** | Devolução integral, pedida na própria tela |
| **Venceu** | Nuvem só para baixar por 90 dias, como já está definido. Clubes: 30 dias de aviso, depois só leitura |
| **Do mensal para o anual** | Vale no fim do mês já pago, sem cálculo de diferença |
| **Contestou no cartão** | Acesso pausado e caso na fila do backoffice |
| **Excluiu a conta** | **A assinatura é cancelada junto.** Pelas lojas isso não era possível |

**Aviso antes de renovar o anual:** 30 dias e 7 dias antes. Um projeto de lei aprovado na Câmara em 08/12/2026 exige os 30 dias em contratos de 12 meses ou mais. Ainda depende do Senado, mas vale nascer pronto.

## 9. Do app ao site

O maior risco é a pessoa **assinar com uma conta do Google e usar o app com outra**.

- A página de pagamento mostra com qual e-mail a assinatura vai ficar, com opção de trocar.
- Ao voltar ao app, o plano é conferido sozinho. Há também um botão "Atualizar" em Conta.
- Em `/ajuda`, "Assinei e não liberou" é a primeira pergunta.

**No Windows:** o botão abre `/planos` no navegador, já com a conta reconhecida.

**No Android:** o recurso pago explica o que faz e diz "Você pode assinar no nosso site". O e-mail de boas-vindas, enviado depois do primeiro login, traz o link.

## 10. E-mails

**Ligados em produção em 22/12/2026.** O servidor envia pelo Resend, de `Pinha Book <pinhabook@mail.studioaraucaria.com>`, e as respostas vão para `contato@studioaraucaria.com`. A chave do servidor só envia e só por esse domínio. O plano gratuito do Resend permite **100 por dia e 3.000 por mês**. Os textos estão em `api/src/billing/mail.ts`, só em português, porque a venda é só no Brasil.

| E-mail | Tipo | Situação |
|---|---|---|
| Boas-vindas à conta, com o que é gratuito e o que a assinatura traz | Oferta, com descadastro | Pronto. Sai no primeiro aceite dos termos (a conta pronta no app). A parte da Pinha Cloud só vai se houver plano anual à venda e a pessoa não tiver saído das ofertas |
| Assinatura ativa, com recibo | Serviço | Pronto. A nota fiscal fica para quando o contador responder |
| Renovação em 30 e em 7 dias | Serviço | Pronto |
| Pagamento recusado | Serviço | Pronto |
| Cancelamento e devolução confirmados | Serviço | Pronto |
| Livros perto de sair da nuvem | Serviço | Pronto. Sai uma vez, nos últimos 7 dias dos 90 de leitura. Não tem botão de baixar: os livros se baixam pelo app, e o botão leva de volta à assinatura |

Nenhum e-mail real tinha saído até 22/12. O primeiro confirma a chave: ela passa a mostrar a data em "Last used", na lista de chaves do Resend.

**Visual (22/12/2026):** o desenho está no Figma, na [seção E-mails](https://www.figma.com/design/cOzOxkseCgwcLbmbeE0fJm?node-id=136-3927) da página "Site e assinatura", com os componentes `v2/E-mail/*`. Cada e-mail é um cartão sobre papel colorido: sálvia quando está tudo certo, manteiga para lembrete e rosa para atenção. Tem selo de situação, resumo em linhas e colinas no rodapé. O HTML é feito de tabelas com estilo em linha. Fraunces e Shantell Sans vêm do site, e onde não carregam (no Gmail) ficam Georgia e Arial. **O logo e as colinas são imagens em `site/assets/email/`, publicadas junto com o site.** Se o site sair do ar ou mudar de endereço, os e-mails ficam sem elas.

**Descadastro (22/12/2026):** todo e-mail com oferta leva o link no rodapé e o cabeçalho `List-Unsubscribe` de um clique, que o Gmail mostra como botão. O link leva o id da conta com uma assinatura, sem e-mail. Abrir o link só mostra a página com o botão, porque antivírus e prévias abrem links sozinhos; quem descadastra é o botão. Ao sair das ofertas, os e-mails de serviço continuam, e a política de privacidade diz isso.

## 11. Como construir

**Reaproveita bastante.** O servidor já tem conta, login com Google, sessão, exportação e exclusão. A regra de acesso (ativa, só leitura, sem nuvem) continua: muda quem confirma o pagamento.

| Parte | Como |
|---|---|
| **Landing e páginas públicas** | O gerador atual em `site/`: páginas prontas, rápidas e boas para busca |
| **Área da conta e painel do criador** | App web novo, com React e Vite, como o backoffice |
| **Login no site** | O mesmo do app. Precisa autorizar o endereço no Google Cloud. Cada entrada leva um `nonce` sorteado pela API, que vale uma vez só |
| **Sessão no site** | Cookie que o código da página não consegue ler. Site e API dividem o domínio, então funciona |
| **Pagamento** | Página hospedada pelo provedor. **O número do cartão nunca passa pelo servidor** |
| **Provedor** | Um só para assinatura e clubes. **Asaas, decidido em 21/12**: cobra cartão recorrente, emite nota automática e aceita cancelar pela API |

**No servidor:**
- `store` ganhou o valor `web`; o pagamento confirmado entra pela mesma função `applyPurchase`.
- Tabelas novas: `web_subscription`, `web_payment`, `billing_notice`.
- Rotas novas em `/v1/billing`: planos, criar pagamento, trocar cartão (`card-change`), cancelar, devolver, recibos e avisos do provedor.
- **O retorno da página de pagamento não libera nada.** Quem libera é a resposta do Asaas, perguntada pelo servidor na volta, a cada aviso e uma vez por dia.
- O CPF pedido no pagamento fica no provedor. Aqui, só o código do cliente.
- `account.ts`: excluir a conta passa a cancelar a cobrança.
- O código de recibos das lojas fica desligado, sem apagar. O da Apple ainda pode servir.

**No backoffice:** receita, renovações, recusas, devoluções, contestações e assinatura de cortesia.

### Custos do Asaas

| Custo | Valor |
|---|---|
| Mensalidade, adesão e manutenção | **Nenhum** |
| Por pagamento recebido | Cartão: 2,99% + R$ 0,49. Pix: R$ 1,59 na página deles, R$ 1,99 em outras fontes (o nosso Pix, na nossa tela, paga R$ 1,99) |
| Nota fiscal | R$ 0,49 cada |
| Avisos por e-mail e SMS do Asaas | R$ 0,99 por cobrança. **Desligar** e usar os nossos |
| Conta parada por 180 dias | Taxa de inatividade, só se houver saldo. O valor aparece dentro da plataforma |
| Conta de cada criador (clubes pagos) | Taxa única de criação. O valor depende do contrato |
| Conta Escrow, que segura o repasse | R$ 99,90 por mês, mais R$ 9,90 por criador. **Opcional: não vamos ativar** |

A taxa de inatividade alcança também o criador que parar com saldo na conta. Ele deve saber disso ao ativar a cobrança.

### Textos que hoje dizem o contrário

**Corrigir antes de enviar o app ao Google Play.** Estão na `main`, nos três idiomas:

| Arquivo | O que diz hoje |
|---|---|
| `TERMOS.md` e `mobile/src/legal/documents.ts` | Recursos pagos "cobrados pela loja do seu aparelho" |
| `mobile/src/i18n/accountMessages.ts` e `src/shared/i18n/messages/account.ts` | "Cancele também na loja", ao excluir a conta |
| `site/content.mjs` | "Cancele também na loja onde você assinou" |

A política de privacidade também precisa citar o provedor de pagamento e o CPF antes da primeira venda.

## 12. Ordem

| Etapa | Entrega | Depende de |
|---|---|---|
| **1** | Corrigir os textos acima. App gratuito no Google Play | |
| **2** | Desenho no Figma: landing, planos, pagamento, conta, cancelamento | Preço e nome do plano |
| **3** | Landing nova no ar, com "Baixar" | Etapa 2 |
| **4** | Login no site e área da conta, sem pagamento | Etapa 2 |
| **5** | Pagamento em ambiente de teste, e-mails, nota fiscal | Conta no provedor e contador |
| **6** | Venda aberta. App mostra o plano | Etapa 5 testada até devolver e cancelar |
| **7** | Clubes ([CLUBES-DE-LEITURA.md](CLUBES-DE-LEITURA.md)) | |

As etapas 3 e 4 podem andar enquanto você resolve o provedor e o contador.

### O que falta para abrir a venda

1. Terminar o teste no Sandbox do Asaas ([passo a passo](../api/README.md)). **Feito em 21/12/2026, no cartão:** pagar, trocar para mensal e desfazer, cancelar e devolver, todos conferidos no Sandbox. O filtro `checkoutSession` da documentação voltou vazio lá; a API agora procura a primeira cobrança pela data e confere o checkout de cada uma. **Pix na nossa tela, também feito:** gerar, ver o QR Code e o código, pagar (pelo comando de teste do Sandbox) e ativar. O Sandbox só entrega o código com chave Pix cadastrada; sem ela, agora o Pix nem começa e a pessoa fica na tela de assinar. **A devolução no Pix foi recusada por "Saldo insuficiente":** o Asaas devolve do saldo da conta, que recebeu o valor menos a taxa. Em produção, manter no Asaas saldo para cobrir as devoluções dos últimos 7 dias. **Falta:** devolução no Pix com saldo, cartão recusado e renovação.
2. ~~Autorizar `https://pinha.studioaraucaria.com` na credencial web do Google Cloud, para o login no site.~~ **Feito em 22/12/2026**, junto com a área da conta no ar em `/conta/` (`ACCOUNT_OPEN`); a venda segue fechada (`SALES_OPEN`).
3. Conta de produção no Asaas, chave de API, **chave Pix cadastrada** (sem ela o Asaas recusa o Pix), **saldo reservado para devoluções** (no Pix, a devolução sai do saldo), avisos cadastrados e chave de envio do Resend, nas variáveis do servidor. **Em 22/12/2026:** chave de produção, ambiente, segredo e endereço da conta no servidor, e aviso cadastrado no Asaas com os 11 eventos. Também em 22/12, **preços gravados** no banco de produção, anual de R$ 59,90 e mensal de R$ 7,90, os dois ligados, e **chave de envio do Resend** no servidor. **Falta:** a chave Pix e o saldo.
4. Nota fiscal automática: falta o contador dizer o código do serviço e o imposto.
5. Ligar a nuvem nos aplicativos. **Sem ela, quem assina não recebe o que comprou.** **Feito em 22/12/2026** no celular e no Windows ([CONTA-E-ASSINATURA.md](CONTA-E-ASSINATURA.md), seção 5.1). Falta publicar: a API com a marca `keepOffCloud`, um build novo do Android e o instalador do Windows.
6. Virar `SALES_OPEN` em `site/config.mjs` e publicar. `ACCOUNT_OPEN` já está ligado.

**Atenção:** com os preços gravados, a API já responde que a venda está aberta. Quem entra em `/conta/` vê a opção de assinar e consegue pagar, mesmo antes dos itens 3 e 5. O site só não divulga. Para fechar de novo, desligue os planos no banco.

**Trocar o cartão pela área da conta: feito em 22/12/2026, falta testar no Sandbox.** Ver a seção 7.1. A renovação recusada mostra "Trocar o cartão" e, como segunda opção, "Tentar no mesmo cartão" (a fatura do Asaas).

## 13. Decisões para você

1. ~~**Plano mensal:** oferecer também, a R$ 7,90?~~ **Decidido em 22/12/2026:** sim. Os dois planos foram gravados ligados.
2. **Venda só no Brasil no começo?** Recomendo que sim. O site em inglês e espanhol continua, sem preço.
3. **iPhone:** deixar para depois, sabendo que ali o pagamento só na web pode não passar?

## 14. O que falta confirmar

- Quanto o Asaas cobra para criar a conta de cada criador e pela conta parada.
- Se o Asaas aceita cliente sem CPF, para vender fora do Brasil.
- Se o Asaas cobra Pix automático pela página de pagamento. Os exemplos de recorrência que li usam só cartão.
- Se a Apple aceita o Pinha Book na exceção de leitores ou de nuvem.
- Como o Google Play vê link de livro impresso num app que não vende nada dentro. A política exclui produto físico, mas vale perguntar.
- Imposto e tipo de serviço na nota fiscal, com o contador.

## 15. Fontes

**Google Play:** [política de pagamentos](https://support.google.com/googleplay/android-developer/answer/9858738?hl=en) · [perguntas sobre pagamentos](https://support.google.com/googleplay/android-developer/answer/10281818?hl=en)

**Apple:** [diretrizes de revisão, 3.1.1 e 3.1.3](https://developer.apple.com/app-store/review/guidelines/)

**Microsoft:** [políticas, 10.8](https://learn.microsoft.com/en-us/windows/apps/publish/store-policies) · [cobrança própria sem taxa](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/why-distribute-through-store)

**Asaas:** [preços](https://www.asaas.com/precos-e-taxas) · [termos, itens 21.4 e 21.5](https://central.ajuda.asaas.com/hc/pt-br/articles/32096847160859-Termos-e-Condi%C3%A7%C3%B5es-de-Uso) · [Conta Escrow](https://docs.asaas.com/docs/conta-escrow-1) (lida só pelo resumo da busca) · [página de pagamento recorrente](https://docs.asaas.com/docs/checkout-with-subscription-recurring) · [nota fiscal automática](https://docs.asaas.com/docs/emitir-notas-fiscais-automaticamente-para-assinaturas) · [Pix Automático](https://docs.asaas.com/docs/pix-automatico) · [cancelar assinatura](https://docs.asaas.com/reference/remover-assinatura) (lida só pelo resumo da busca)

**Cancelamento e renovação** (lidas só pelo resumo da busca)**:** [regra em vigor](https://oantagonista.com.br/ladooa/entretenimento/assinante-tenta-cancelar-um-servico-de-streaming-e-um-curso-online-renovados-sem-aviso-e-descobre-que-a-regra-do-sac-garante-cancelamento-pelo-mesmo-canal-da-contratacao/) · [projeto aprovado na Câmara](https://soubrasilia.com/pl-4734-teste-gratis-aviso-3-dias-cancelamento-imediato-assinatura/)
