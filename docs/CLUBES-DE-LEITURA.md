# Clubes de leitura: planejamento e estudo de pagamento

_Escrito em 21/12/2026. Taxas e regras conferidas nesse dia nas páginas oficiais, salvo onde está dito o contrário (fontes no fim). Nada aqui foi construído ainda. **Decidido pelo Rafael em 21/12:** assinatura de R$ 59,90 por ano, mensalidades de R$ 29,90, R$ 59,90 e R$ 99,90 para os clubes, clube gratuito até 100 pessoas e Asaas como provedor. **Em 22/12, o Rafael aceitou as demais propostas** (seção 12), e as notificações foram decididas (seção 4)._

_Revisado no mesmo dia: **todo pagamento é na web, nada pelas lojas**. O site, a conta e a assinatura do app estão em [SITE-E-ASSINATURA.md](SITE-E-ASSINATURA.md)._

## 1. Resumo

| Tema | Proposta |
|---|---|
| **Assinatura do app** | Um plano só: **R$ 59,90 por ano** (R$ 4,99 por mês) ou R$ 7,90 no mensal. Chama-se **Pinha Cloud**: guarda os livros na nuvem e dá o direito de criar clubes. Contratada no site |
| **Quem cria clube** | Só assinante, até 3 clubes. **Participar é grátis**, com conta |
| **Clube gratuito** | Aberto ou fechado. Sem custo até 30 pessoas; acima disso, as mesmas mensalidades do clube pago |
| **Clube pago** | Fechado. O criador define o preço. **Sem comissão** do Pinha Book |
| **Mensalidade do clube pago** | Grátis até 50 pagantes; de 51 a 200, R$ 29,90; de 201 a 500, R$ 59,90; acima de 500, R$ 99,90 |
| **Repasse** | O dinheiro cai direto na conta do criador, por um provedor de pagamento. **Nunca passa pela conta do Studio Araucária** |
| **Onde se paga** | **Tudo na web**, na mesma conta: assinatura do app e clubes |
| **Primeiro passo** | Clubes gratuitos e um piloto com criadores que já cobram em outro lugar. Só depois construir o pagamento |

**Uma decisão de 20/12 muda.** O plano era não usar nenhum terceiro para cobrar. Vendendo na web, é preciso um provedor de pagamento: ele processa cartão e Pix e entrega ao criador a parte dele. O mesmo provedor serve para a assinatura do app e para os clubes.

## 2. Os três tipos de clube

| | Aberto | Fechado gratuito | Fechado pago |
|---|---|---|---|
| Quem entra | Qualquer pessoa com conta | Por convite ou com aprovação | Quem está com o pagamento em dia |
| Aparece em "Descobrir" | Sim, após revisão | Só se o criador quiser, sem mostrar as conversas | Igual ao fechado |
| Criador precisa assinar o app | Sim | Sim | Sim |
| Participante precisa assinar | Não | Não | Não: paga só o clube |
| Sem mensalidade até | 30 pessoas | 30 pessoas | 50 pagantes |
| Mensalidade do clube | A partir de 31 pessoas | A partir de 31 pessoas | A partir de 51 pagantes |

O limite de 30 nos gratuitos (decidido em 23/12/2026; antes eram 100) protege você: um clube de leitura conversa bem até umas 30 pessoas, e a moderação cresce com o tamanho. Cada assinante cria até 3 clubes (antes eram 10). Quem quer crescer escolhe uma faixa (seção 9). Dá para liberar mais, caso a caso, para bibliotecas e escolas.

**Papéis:** dono (um), moderadores (até cinco) e participantes.

**Se a assinatura do dono vencer:** 30 dias de aviso com tudo funcionando. Depois o clube fica só para leitura, até ele renovar ou passar o clube a outro assinante. Nenhuma conversa é apagada por isso. Num clube pago, as cobranças dos participantes param junto.

## 3. O que o clube tem

**Livro do mês, fila e estante**
- O criador cadastra o livro com a mesma busca dos livros de papel que já existe no celular: capa, autor e ISBN.
- **Fila dos próximos** (decidido em 23/12/2026): ao criar o clube e depois, em "Livros do clube", ele escolhe os próximos livros (até 10), na ordem. O cronograma de cada um é feito quando chega a vez: "Começar o próximo livro" pede capítulos e etapas, manda o atual para a estante (as conversas ficam) e recomeça o capítulo de cada pessoa.
- Cada participante liga o livro do clube ao **exemplar que já tem**: arquivo, papel ou outra edição.
- **O clube nunca distribui o arquivo do livro**, e a primeira versão não tem anexos. Isso evita pirataria e mantém a Nuvem como armário pessoal.

**Cronograma por capítulo, não por página.** A página muda de uma edição para outra. O criador divide o livro em etapas, como "Capítulos 1 a 4, até 10 de março".

**Conversa por etapa, com proteção de spoiler.** Cada etapa tem a sua conversa, que só abre quando a pessoa chega lá ou escolhe ver. Usa o que o Pinha Book já sabe fazer, que é saber onde a pessoa está no livro.

**Progresso do grupo.** Ao entrar, a pessoa escolhe se o clube vê o progresso dela. Ele aparece como apoio, nunca como ranking de atraso.

**Onde comprar.** Ver a seção 5.

**Criar clube em cinco passos** (Figma K20 a K24 no celular, WK3 no Windows): nome e sobre; livros (o atual e a fila); cronograma do atual; quem participa (aberto, por convite ou com aprovação) e se aparece na busca; onde comprar, opcional. Depois, quem criou muda tudo pelo menu do clube: Livros do clube, Onde comprar e Ajustes do clube.

**Descobrir clubes** (fase 4 adiantada em 23/12/2026; Figma K28 a K30, WK4 e BK3). A busca mostra só clubes aprovados na revisão, em dia: nome, sobre, livro atual, próximos, quantas pessoas e o nome de quem criou. Nunca a conversa nem quem participa. Aberto: entra na hora (ou na lista de espera, se cheio). Por convite ou com aprovação: a pessoa pede, e quem cuida aprova. Pedir para aparecer põe o clube na revisão do backoffice; mudar nome ou sobre de um clube na busca volta para a revisão. Aprovar ou recusar avisa o dono e fica no registro de auditoria. Quem foi tirado de um clube não o vê mais na busca.

## 4. Encontros

1. O criador marca o encontro: data, hora, etapa do livro e link da sala (Meet, Zoom, Teams ou YouTube).
2. Os participantes confirmam presença e podem pôr na agenda do celular, no fuso de cada um.
3. O app lembra um dia antes e 15 minutos antes.
4. Na hora, o criador toca em **Abrir sala**. Todos recebem o aviso: "A sala está aberta. Vamos conversar sobre os capítulos 4 a 6?"
5. O botão **Entrar** aparece só para participantes e só com a sala aberta. O link abre no aplicativo de vídeo.
6. O criador encerra, e o link some.

Não vale fazer vídeo próprio: custa caro, e os criadores já têm a ferramenta deles.

### Avisos (decidido em 22/12/2026)

Hoje os apps só mostram avisos locais (o cronômetro de leitura). O que muda:

| Aviso | Como chega |
|---|---|
| **Lembretes de encontro** (um dia antes e 15 minutos antes) | Agendados no próprio aparelho quando a pessoa confirma presença. Não passam pelo servidor |
| **Sala aberta, mensagens novas, convites** | Enviados pelo servidor. No Android, **direto pelo Firebase Cloud Messaging do Google**, sem intermediário (a Expo fica de fora) |
| **Windows** | Aviso do sistema com o app aberto ou na bandeja, como o cronômetro. Com o app fechado, fica para depois (exigiria o serviço da Microsoft e cadastro no Partner Center). O e-mail é a reserva do que for importante |

- Nos Ajustes, a pessoa escolhe os avisos por tipo: encontros, sala aberta, mensagens e convites.
- No Android, a permissão é pedida na primeira vez que um aviso for útil (ao confirmar presença ou entrar num clube), nunca ao abrir o app.
- **Antes de ligar:** a Privacidade cita o Google como entrega dos avisos; o formulário de segurança de dados do Google Play declara o identificador do aparelho; o projeto no Firebase e a chave do servidor são criados pelo Rafael.

## 5. Links de compra e afiliados

O criador põe até três links por livro, com loja, cupom opcional e o rótulo "Link de parceria" quando ganha comissão. **A comissão é toda dele.**

### Amazon: o link de afiliado do criador não pode ir direto no app

As regras do programa da Amazon:

- não permitem criar links com a sua etiqueta para divulgar em site que não seja o seu;
- não pagam por compra vinda de aplicativo que a Amazon não aprovou;
- não permitem abrir a Amazon dentro do app nem esconder de onde veio o clique.

Se o criador colar o link dele no Pinha Book, pode **ficar sem a comissão e perder a conta de afiliado**. O caminho:

- O botão leva à **página do próprio criador** (blog, perfil, página de links), e lá está o link dele.
- Ao reconhecer um link da Amazon com etiqueta, o painel avisa e sugere usar essa página.
- Vale perguntar à Amazon se uma página pública do clube, na web, conta como página do criador. Se contar, tudo fica mais simples.

Livros e e-books pagam **10%** de comissão na tabela da Amazon Brasil. Outras livrarias têm regra própria: conferir uma a uma.

### Livro impresso e e-book são diferentes para as lojas

- **Impresso:** é produto físico. Google e Apple permitem o link, e nem poderiam cobrar por ele.
- **E-book:** é conteúdo digital. Um botão que leva a comprar fora do sistema da loja pode reprovar o app. **Na primeira versão, só link de livro impresso** no celular.

**Qualquer página, com o criador responsável** (decidido em 23/12/2026). O link pode ir para uma livraria ou para a página do próprio criador, como a plataforma onde ele já vende. A parceria e o link são responsabilidade dele, e isso entra nos termos de uso.

- **O nome do botão vem do endereço, não do que o criador digita.** Link de livraria conhecida vira "Comprar na Amazon"; qualquer outro vira "Comprar com" e o nome de quem criou o clube. Assim ninguém chama de "Amazon" uma página qualquer. As livrarias reconhecidas estão em `api/src/modules/bookStores.ts`: Amazon (lojas de cada país), Bookshop.org, Hotmart, Estante Virtual, Travessa, Leitura, Bertrand, Wook, Fnac, Casa del Libro, Barnes & Noble, Books-A-Million, Powell's, Indigo, Waterstones, Blackwell's, Foyles, Buscalibre, Gandhi, Cúspide, Booktopia e Dymocks. Nome escrito e ícone neutro, sem logotipo: as lojas têm regras para o uso da marca.
- **O endereço aparece embaixo**, por exemplo `editora-exemplo.com.br`, para quem clica saber onde vai cair.
- **Sem encurtador** (bit.ly, amzn.to, hotm.art e parecidos): escondem o destino. O criador cola o endereço completo.
- **Dá para denunciar o link** ("Golpe ou página falsa", propaganda, impróprio, outro). Quem responde é o criador. Na moderação, o link pode sair do ar, com ou sem advertência, e o mesmo endereço não pode ser posto de novo no clube.
- Continua: só `https`, só o criador mexe nos links, nada de endereço numérico ou com letra disfarçada (punycode). Abre sempre no navegador. Os cliques são contados pelo app, sem link intermediário.

## 6. Assinatura do app

Decidido em 21/12/2026: **não haverá pagamento pelas lojas**. A assinatura é contratada e cancelada no site, junto com os clubes. Preço, contas, regras de cada loja, área da conta e etapas estão em [SITE-E-ASSINATURA.md](SITE-E-ASSINATURA.md).

Em resumo: com R$ 59,90 por ano na web, sobram cerca de R$ 47,53 por assinante, e 76 assinantes cobrem um custo fixo de R$ 300 por mês.

## 7. Clube pago: como cobrar na web

**Custo de cada pagamento para o criador:**

| Forma | R$ 14,90 | R$ 19,90 |
|---|---|---|
| **Cartão, mensal** | R$ 0,94 (6,3%) | R$ 1,09 (5,5%) |
| Pix, mensal | R$ 1,99 (13,4%) | R$ 1,99 (10,0%) |
| **Pix, trimestral** | R$ 1,99 em R$ 44,70 (4,5%) | R$ 1,99 em R$ 59,70 (3,3%) |
| Para comparar: loja de aplicativos | R$ 2,24 (15%) | R$ 2,99 (15%) |

_Pela tabela do Asaas: cartão a 2,99% + R$ 0,49 e Pix a R$ 1,99._

O Pix mensal pesa em valores baixos porque a taxa é fixa. Ofereça cartão no mensal e Pix no trimestral e no anual.

**Por que não pela loja:** além da taxa, ela pagaria a você, e o valor inteiro entraria no seu CNPJ antes do repasse.

### O que cada plataforma permite

| Plataforma | Como fica |
|---|---|
| **Web** | Página do clube, com preço e pagamento. É a porta de entrada |
| **Windows** | O app pode levar direto à página de pagamento |
| **Android** | Quem pagou na web entra com a conta e usa. No app, sem preço e sem link de compra |
| **iPhone** | A Apple exige que o clube também seja vendido pela compra dela. Fica para depois |

**Como a pessoa chega ao pagamento no Android?** Pelo link que o criador já divulga nas redes, no canal ou por e-mail. O público é dele, então a venda começa fora do app mesmo.

**Como não há nenhuma venda dentro do app, o Android deixa de ser a maior dúvida:** o Google permite usar no app o que foi pago fora.

## 8. Repasse aos criadores

| Modelo | Avaliação |
|---|---|
| Você recebe tudo e faz Pix para cada um | **Evitar.** Todo o valor vira receita sua, e atraso ou disputa cai em você |
| **Cobrança em nome do criador**, por provedor de pagamento | **Recomendado** |
| O criador cobra onde quiser (Apoia.se, Hotmart, Pix) e envia convites | **Ideal para o piloto:** não precisa construir pagamento |

### Como funciona

```mermaid
flowchart LR
  P[Participante] -- paga na página do clube --> PSP[Provedor de pagamento]
  PSP -- valor menos a taxa --> C[Conta do criador]
  PSP -- aviso: pago, atrasado, estornado --> API[Servidor do Pinha Book]
  API -- libera ou encerra o acesso --> APP[App]
  C -- mensalidade acima de 50 pagantes --> SA[Studio Araucária]
```

1. O criador ativa a cobrança no **painel web**: dados, documentos e conta. Quem verifica a identidade é o provedor.
2. Ele define o preço (mínimo sugerido de R$ 9,90) e os períodos.
3. O participante paga, e o dinheiro cai na conta do criador. O servidor só recebe o aviso e libera o acesso.
4. No painel, o criador vê pagantes, recebido, previsto, atrasos e cancelamentos.
5. A mensalidade da plataforma é cobrada à parte.

**Regras**

- **Pagamento falhou:** 7 dias de tolerância, com aviso gentil, e depois o acesso pausa.
- **Cancelou:** usa até o fim do período pago.
- **Arrependimento:** devolução integral em 7 dias, como manda o Código de Defesa do Consumidor. Sai da conta do criador.
- **Clube encerrado antes do fim:** devolução proporcional, prevista no contrato do criador.
- **Quando o dinheiro cai:** o Asaas fala em cerca de 32 dias no cartão. Deixe isso claro ao criador.

### Qual provedor

| | Asaas | Mercado Pago | Stripe |
|---|---|---|---|
| Cartão | 2,99% + R$ 0,49 | Não confirmado | 3,99% + R$ 0,39, mais 0,7% nas assinaturas |
| Pix | R$ 1,59 na página de hoje; R$ 1,99 em outras fontes | Não confirmado | 1,19%, liberado por convite segundo a imprensa |
| Conta do criador | Subconta criada pela sua empresa | **O criador liga a conta que já tem** | Conta conectada: R$ 6 por mês ativo, mais 0,25% + R$ 0,67 por repasse |
| Atenção | Começa com avaliação: 10 subcontas, R$ 2.000 cada, 60 dias. Há taxa de criação, sem valor público | Confirmar se a divisão funciona em assinatura | O custo fixo pesa em clube pequeno |

**Decidido: Asaas.** Sem mensalidade, adesão ou manutenção; os custos eventuais estão em [SITE-E-ASSINATURA.md](SITE-E-ASSINATURA.md). Exige CNPJ, que o Studio Araucária tem. Desligue os avisos pagos do Asaas (R$ 0,99 por cobrança) e envie os seus.

**Por que sem comissão?** Uma mensalidade fixa é fácil de explicar e atrai criador: a Hotmart cobra 9,9% + R$ 2,49 por venda. Também deixa sua nota fiscal simples, porque você fatura só a mensalidade, e não uma parte de cada pagamento.

## 9. As mensalidades dos clubes

Uma tabela só. O que muda é até onde vai o grátis:

| Mensalidade | Clube gratuito (pessoas) | Clube pago (pagantes) | Peso no clube pago, a R$ 14,90 por participante |
|---|---|---|---|
| **Grátis** | até 30 | até 50 | 0% |
| **R$ 29,90** | 31 a 200 | 51 a 200 | de 3,9% a 1,0% |
| **R$ 59,90** | 201 a 500 | 201 a 500 | de 2,0% a 0,8% |
| **R$ 99,90** | acima de 500 | acima de 500 | 1,3% ou menos |

**No clube gratuito:** ao chegar a 30, ninguém sai e nada é cobrado sozinho. Novas pessoas ficam numa lista de espera até o dono escolher a faixa seguinte. Como esse clube não tem receita, a decisão é sempre dele.

**No clube pago:**

- **Contam só os pagantes em dia.** Convidados e moderadores não contam.
- **Ninguém é bloqueado ao passar de 50.** A cobrança começa se o clube fechar **dois meses seguidos** acima do limite, com aviso antes.
- **O degrau é pequeno.** Com 51 pagantes no cartão, o criador recebe cerca de R$ 16 a menos do que com 50. Com 53, já está ganhando mais.
- **Para você:** um clube na primeira faixa rende por ano o mesmo que **6 a 7 assinantes** do app.

A mensalidade é paga no painel web, como todo o resto.

## 10. Obrigações que chegam com os clubes

Hoje o Pinha Book é um leitor individual. Com clubes, ele passa a ter **conteúdo de usuários**, e isso traz regras novas.

**Moderação, antes de abrir qualquer clube** (Google e Apple exigem)
- aceite de regras de convivência antes de publicar;
- denunciar mensagem e pessoa, bloquear pessoa, filtro de termos ofensivos (nos nomes, palavrão e ofensa; nas mensagens, só ofensa de ódio: o resto fica com a denúncia, para não barrar conversa sobre livros);
- contato visível e resposta em tempo razoável;
- fila de denúncias no backoffice. No começo quem atende é você: por isso, clubes fechados primeiro.

**Idade.** O ECA Digital está em vigor desde 17/03/2026. Contas de até 16 anos, em serviço que adolescentes possam usar, precisam estar ligadas às dos responsáveis. Proposta: **clubes só para maiores de 18 no lançamento**, usando os sinais de idade das lojas. O app de leitura também merece essa revisão. **Precisa de advogado.**

**Privacidade.** Hoje a conta não guarda nome, de propósito. O clube pede um **perfil público** (nome e foto escolhidos pela pessoa), criado só ao entrar no primeiro clube. A política e os termos mudam antes.

**Impostos.** Levar ao contador:
- o criador responde pelo imposto do que recebe, e o Studio Araucária emite nota só da mensalidade;
- na reforma tributária, a plataforma pode responder junto quando quem vende não emite nota. Perguntar se isso alcança este modelo e se clube pago exigirá CNPJ do criador.

**Contratos novos:** termos do criador (repasse, devolução, conduta, direitos autorais) e regras de convivência.

## 11. O que construir, em ordem

**Andamento (22/12/2026):** telas no Figma (página "Clubes de leitura") e **servidor das fases 1 e 2 pronto** em `api/` (branch `feature/reading-clubs`): perfil público, criar clube (só Pinha Cloud), convite, aprovação e lista de espera, cronograma por capítulos, conversa por etapa sem spoiler, reações, respostas, bloqueio, denúncia com prazo de 2 dias úteis, links de compra, encontros com sala aberta, avisos (caixa de entrada e Firebase) e moderação no backoffice. **App do celular pronto** (branch `feature/mobile-clubs`): aba Clubes no lugar de Estatísticas (que segue no cartão da semana), lista e página do clube, criar clube (só para quem assina, sem preço nem link de compra), convite por link `pinhabook://clubs/invite/CÓDIGO` ou código digitado, perfil e combinados, conversa por etapa com proteção de spoiler, opções da mensagem, denúncia, participantes, encontros com presença e sala, lembretes no próprio aparelho (um dia e 15 minutos antes) e a seção "Clubes e avisos" nos Ajustes. Projeto no Firebase criado (`pinha-book-e8c6c`): o `google-services.json` fica fora do Git, na pasta `mobile/` para builds na máquina e na variável de arquivo `GOOGLE_SERVICES_JSON` do EAS para builds na nuvem (o `mobile/app.config.js` escolhe); a conta de serviço `pinha-push` vai nas variáveis `FCM_*` da API. **App do Windows pronto** (branch `feature/windows-clubs`, Figma WK1 e WK2): Clubes no lugar de Estatísticas na barra lateral (que abrem pelo cartão da semana e pela nota de dias seguidos), lista ao lado da página do clube, etapas ao lado da conversa, as mesmas janelas do celular (perfil e combinados, convite, criar clube, participantes, encontro, marcar encontro, denúncia), links `pinhabook://` de convite abrindo o app, avisos do Windows lidos da caixa de entrada a cada minuto com o app aberto, lembretes de encontro guardados no computador e a seção "Clubes e avisos" nos Ajustes. Teste de ponta a ponta em `npm run test:e2e:clubs`. **Backoffice pronto** (branch `feature/backoffice-clubs`): Denúncias (BK1) com a decisão e Clubes (BK2) com a atividade e a suspensão, mais a tela Acessos, com toda tentativa de entrada registrada; a entrada só aceita os e-mails de `ADMIN_EMAILS`. Testado contra a API de verdade (Postgres local): suíte da API, sondas de segurança (`npm run probe:clubs`) e o app do Windows (`npm run test:e2e:clubs-api`). Auditoria de segurança de 22/12 (terceira rodada, `docs/security-audit/`): nenhum achado crítico ou alto; 15 dos 20 médios e baixos corrigidos na mesma entrega (entre eles: mensagem denunciada não se apaga, convites revogáveis, só o criador põe links, avisos param ao sair da conta no celular). Os abertos foram fechados em 23/12: revogar convite no celular (Clube › Convites que ainda valem), termos da marca e da equipe e palavrões fora dos nomes, ofensa de ódio fora de qualquer texto, filtro de links que pega `t.me` e ponto disfarçado, clique contado uma vez por pessoa e dia, sala de encontro sem página de desvio. A lista de livrarias aceitas virou decisão em 23/12: link para qualquer página, com nome da livraria ou do criador no botão, endereço à vista, sem encurtador e com denúncia de link. Os termos de uso e a política de privacidade ganharam a parte dos clubes em 23/12 (versão dos termos 2026-12-23: o app pede o aceite de novo): maioridade, regras de convivência, o que cada um escreve, denúncias e moderação, papel de quem cria, links de compra e parcerias como responsabilidade de quem criou, busca com revisão, encontros em serviços de fora; e, na privacidade, o que fica guardado, quem vê o quê e os avisos pelo Firebase. Falta a revisão de um advogado e o teste do celular num aparelho.

| Fase | Entrega | Para seguir adiante |
|---|---|---|
| **0. Base** | App publicado, site com conta e assinatura ([etapas](SITE-E-ASSINATURA.md)). Avisos (push). Perfil público. Consultas a advogado, contador, Google Play e Amazon | App no ar e respostas em mãos |
| **1. Clube fechado gratuito** | Criar, convidar, livro, cronograma, conversa por etapa, denúncia e bloqueio. Links de livro impresso | Pessoas voltando à conversa toda semana |
| **2. Encontros** | Agenda, presença, lembretes, abrir sala | Encontros acontecendo pelo app |
| **3. Piloto com criadores** | 5 a 10 criadores com assinatura de cortesia. Cobram onde já cobram e enviam convites individuais | Ao menos 3 mantêm o clube por 3 meses e pedem a cobrança integrada |
| **4. Clube aberto** | "Descobrir", com revisão antes de aparecer (feito em 23/12/2026, junto com a fila de livros) | Denúncias sob controle |
| **5. Clube pago** | Painel do criador e pagamento do clube no site, repasse, mensalidade por faixa | Pagamentos e devoluções testados com criadores reais |
| **6. iPhone** | Clubes gratuitos. O pago depende do que a Apple aceitar | Conta Apple e resposta da revisão |

**A fase 3 é a que mais economiza:** mostra se os criadores querem isso antes de construir a parte mais cara e mais regulada.

### Para o desenvolvimento

**Tabelas novas** em `api/src/db/schema.ts`:

| Grupo | Tabelas |
|---|---|
| Clube | `public_profile`, `club`, `club_member`, `club_invite` |
| Leitura | `club_book`, `club_book_link`, `club_stage`, `club_post` |
| Encontros | `club_meeting`, `club_meeting_rsvp`, `push_token` |
| Moderação | `content_report`, `account_block`, `moderation_action` |
| Pagamento (fase 5) | `creator_payout_account`, `club_price`, `club_subscription`, `payment_event`, `platform_fee` |

- **O servidor decide tudo:** criar clube exige `entitlement` ativo; entrar em clube pago exige `club_subscription` em dia. Nunca vale o que o app diz.
- **Avisos do provedor** têm assinatura conferida, não duplicam se repetidos e são comparados com o provedor uma vez por dia.
- **Chaves dos criadores** no provedor ficam cifradas, como já se faz com o e-mail.
- **Dados de cartão nunca passam pelo servidor:** a página de pagamento é do provedor.
- **Excluir a conta** precisa tratar o dono de clube: transferir ou encerrar antes, com devoluções.
- **Sem internet:** cronograma e agenda ficam no aparelho; a conversa precisa de conexão.

**Navegação (decidido em 22/12/2026):** na barra de baixo do celular e na barra lateral do Windows, **Clubes entra no lugar de Estatísticas** (Início, Biblioteca, Clubes, Salvos, Ajustes). As estatísticas passam a abrir pelo cartão de dias seguidos no Início.

**Telas no Figma** (página "Clubes de leitura", desenhadas em 22/12/2026; a lista original era: Clubes, página do clube, criar clube, convite, etapa com conversa, encontro, sala aberta, perfil, denunciar, regras de convivência. Na web: página pública, pagamento e painel do criador. No backoffice: denúncias e clubes.)

## 12. Decisões

**Aceitas pelo Rafael em 22/12/2026:**

1. **Plano mensal** de R$ 7,90, ao lado do anual de R$ 59,90.
2. **Clube gratuito acima do limite:** as mesmas mensalidades da seção 9, com lista de espera até o dono escolher a faixa. (O limite era 100; virou 30 em 23/12.)
3. **Preço do clube pago:** o criador escolhe, com mínimo de R$ 9,90. Mensal só no cartão; trimestral e anual também no Pix.
4. **Mensalidade do clube pago:** contam só os pagantes em dia, e a cobrança começa depois de dois meses seguidos acima de 50.
5. **Repasse:** subconta do Asaas para cada criador, só na fase do clube pago e depois de saber a taxa de criação.
6. **Piloto antes da cobrança:** 5 a 10 criadores com assinatura de cortesia, cobrando onde já cobram.
7. **Devoluções:** arrependimento em 7 dias sai da conta do criador; clube encerrado antes do fim devolve a parte proporcional. Entra nos termos do criador.
8. **Dono com a assinatura vencida:** 30 dias de aviso, depois só leitura, sem apagar nada; as cobranças dos participantes param.
9. **Idade:** clubes só para maiores de 18 no lançamento, com advogado antes.
10. **Denúncias:** quem atende no começo é o Rafael, com resposta em até 2 dias úteis. Clubes fechados primeiro.
11. **Perfil público:** nome escolhido e **avatar ilustrado**, sem foto na primeira versão (nada de imagem para moderar).
12. **Conversa:** só texto e reações. Sem anexos, imagens nem links clicáveis de participantes; só o criador põe links.
13. **Progresso no clube:** desligado por padrão; a pessoa liga se quiser.
14. **Links de compra:** no celular, só livro impresso. Links da Amazon passam pela página do criador.

**Aceitas pelo Rafael em 23/12/2026:**

15. **Moderação de texto:** nas mensagens, só ofensa de ódio é barrada; o resto fica com a denúncia. Nos nomes, também marca, equipe e palavrão.
16. **Links de compra para qualquer página**, com o criador responsável: botão com o nome da livraria reconhecida ou de quem criou o clube, endereço à vista, sem encurtador e com denúncia.
17. **Busca de clubes junto com o criar clube**: a fase 4 vem agora, com revisão no backoffice antes de aparecer.
18. **Fila de livros**: o clube tem o atual e a lista dos próximos, cada um com o cronograma feito quando chega a vez.
19. **Clube incluído na Pinha Cloud: até 30 pessoas e até 3 clubes por assinante** (antes 100 pessoas e 10 clubes). Os valores das faixas acima de 30 no clube gratuito serão revistos quando a cobrança dos clubes for construída; até lá, lista de espera e liberação caso a caso para bibliotecas e escolas.

**Ainda em aberto:** quais criadores convidar para o piloto, e as consultas ao advogado (idade, termos do criador, regras de convivência), ao contador (nota da mensalidade, reforma tributária) e à Amazon (página pública do clube como página do criador).

## 13. O que não consegui confirmar

- Se a página pública do clube serve como "site do criador" para a Amazon.
- Preço da subconta no Asaas e se o Pix Automático funciona para ela.
- Taxas do Mercado Pago e divisão de valores em assinaturas.
- Enquadramento no Simples e efeito da reforma tributária neste modelo.

## 14. Fontes

**Google Play:** [política de pagamentos](https://support.google.com/googleplay/android-developer/answer/9858738?hl=en) · [perguntas sobre pagamentos](https://support.google.com/googleplay/android-developer/answer/10281818?hl=en) · [taxas de serviço](https://support.google.com/googleplay/android-developer/answer/112622?hl=en) · [conteúdo de usuários](https://support.google.com/googleplay/android-developer/answer/9876937?hl=en)

**Apple:** [diretrizes de revisão, 1.2, 3.1.1 e 3.1.3](https://developer.apple.com/app-store/review/guidelines/) · [opções de pagamento no Brasil](https://developer.apple.com/support/payment-options-on-the-app-store-in-brazil/)

**Microsoft:** [políticas, 10.8](https://learn.microsoft.com/en-us/windows/apps/publish/store-policies)

**Provedores:** [preços do Asaas](https://www.asaas.com/precos-e-taxas) · [subcontas do Asaas](https://docs.asaas.com/docs/criacao-de-subcontas) · [divisão em assinaturas no Asaas](https://docs.asaas.com/docs/split-em-assinaturas) · [preços da Stripe](https://stripe.com/br/pricing) · [Stripe Connect](https://stripe.com/br/connect/pricing) · [divisão no Mercado Pago](https://www.mercadopago.com.br/developers/pt/docs/split-payments/landing) · [taxas da Hotmart](https://help.hotmart.com/pt-BR/article/quais-sao-as-tarifas-de-servico-cobradas-pela-hotmart-/208298448) (lida só pelo resumo da busca)

**Afiliados:** [políticas da Amazon Associados](https://associados.amazon.com.br/help/operating/policies) · [comissões](https://associados.amazon.com.br/welcome/compensation) (lida só pelo resumo da busca)

**Lei e impostos:** [ECA Digital, Lei 15.211/2025](https://www2.camara.leg.br/legin/fed/lei/2025/lei-15211-17-setembro-2025-797997-normaatualizada-pl.html) · [plataformas na reforma tributária, EY](https://www.ey.com/pt_br/insights/tax/ibs-e-cbs-responsabilidades-das-plataformas-digitais) (lida só pelo resumo da busca)
