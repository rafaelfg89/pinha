# Política de Privacidade — Pinha Book

_Última atualização: 20 de dezembro de 2026_

O Pinha Book é um leitor de livros (PDF, EPUB e outros formatos) para Windows, Android e iOS, feito pelo Studio Araucaria. Esta política explica quais dados o app usa, onde eles ficam e com quem são compartilhados.

## Resumo

- **Sem conta, tudo fica no seu aparelho:** livros, posição de leitura, marcadores, destaques, palavras salvas e estatísticas.
- **Não há anúncios nem rastreamento**, e nenhum SDK de analytics de terceiros.
- **Conta é opcional** e só existe para o **Pinha Nuvem** (pago): entrar com Google ou Apple, guardar seus livros e sincronizar entre aparelhos.
- **Estatísticas de uso são opcionais** (você escolhe na primeira abertura) e nunca incluem o que você lê.
- Quando você consulta uma palavra, **só essa palavra ou frase** é enviada aos serviços de dicionário e tradução descritos abaixo.

Conta, Pinha Nuvem e estatísticas valem a partir da versão que os oferecer. Enquanto o app não mostrar essas opções, nada disso é coletado.

## Dados guardados no seu computador

O app guarda num banco de dados local:

- a lista de PDFs que você importou (caminho do arquivo, título, autor, capa e uma impressão digital SHA-256 do arquivo);
- a página e a posição onde você parou em cada livro;
- marcadores, destaques e palavras ou frases salvas, com a página de origem;
- o texto dos PDFs, indexado para a busca "Em outros contextos";
- dias e minutos de leitura, para as estatísticas;
- suas preferências (tema, nome de exibição).

Sem conta, esses dados nunca saem do aparelho. Você pode apagá-los removendo os livros no app ou desinstalando o Pinha Book.

## Conta e Pinha Nuvem (opcional, pago)

- **Entrada só com Google ou Apple.** Recebemos do provedor um identificador da sua conta e, se ele fornecer, seu e-mail. **Não guardamos seu nome.** O e-mail fica cifrado e serve para você ver com qual conta entrou e para juntar Google e Apple do mesmo e-mail verificado.
- **No servidor do Pinha Book ficam:** os arquivos dos livros que você enviar, a biblioteca (título, autor e formato que o app mostra), posições de leitura, marcadores, destaques, palavras salvas e estatísticas de leitura, para sincronizar seus aparelhos. Também guardamos os aparelhos conectados (plataforma e versão do app) e o estado da sua assinatura informado pela loja.
- **Seus livros são privados:** ninguém mais acessa os arquivos; não há compartilhamento nem link público. Você responde pelos arquivos que envia. Arquivos com DRM não são aceitos.
- **Pagamento:** quem cobra é a loja (App Store, Google Play ou Microsoft Store). Não recebemos dados de cartão; recebemos da loja só a confirmação da assinatura.
- **Assinatura encerrada:** a nuvem fica só para leitura e download por **90 dias** e depois é apagada. O que está no aparelho continua.
- **Exportar e excluir:** em Ajustes › Conta você baixa tudo o que o servidor tem sobre você (arquivo JSON) e pode **excluir a conta**. A exclusão apaga a conta, a biblioteca, os livros e as estatísticas de uso, e revoga o acesso do Pinha à sua Apple ID. Guardamos só o registro de que houve uma cobrança (sem nada que identifique você), pelo prazo legal, e o registro de que o pedido foi atendido. A assinatura na loja precisa ser cancelada na própria loja.

## Estatísticas de uso (opcional)

- Só com a sua permissão, pedida na primeira abertura e alterável em Ajustes › Privacidade. "Permitir" e "Agora não" têm o mesmo peso.
- **O que coletamos:** eventos de uma lista fechada — por exemplo, "abriu um livro (formato EPUB, retomado)", "consultou uma palavra (encontrada)", "sessão de 12 minutos" — com um identificador aleatório da instalação, a plataforma e a versão do app.
- **O que nunca coletamos:** título, autor, nome de arquivo, texto do livro, palavras consultadas ou salvas, trechos, destaques ou notas. O servidor recusa qualquer campo fora da lista.
- **Retenção:** os eventos são guardados por **12 meses**; depois, ficam só totais por dia, sem identificar ninguém.
- **Onde:** no servidor do próprio Pinha Book. Nenhuma empresa de analytics recebe esses dados.
- Desligar apaga a fila no aparelho. Você também pode pedir para apagar o que já foi enviado.

## Dados enviados a serviços externos

Para mostrar significado, pronúncia e tradução, o app envia a palavra ou frase selecionada para:

| Serviço | O que recebe | Para quê |
|---|---|---|
| [Free Dictionary API](https://dictionaryapi.dev) (`api.dictionaryapi.dev`) | a palavra consultada | definição, fonética e áudio da pronúncia |
| [MyMemory](https://mymemory.translated.net) (`api.mymemory.translated.net`) | a palavra ou frase consultada | tradução para o idioma escolhido em Ajustes (português ou espanhol) |

Nenhum dado pessoal, nome de arquivo ou conteúdo do livro além do trecho selecionado é enviado. Como em qualquer acesso à internet, esses serviços recebem o endereço IP do seu computador e seguem as próprias políticas de privacidade. As respostas ficam em cache local para não repetir consultas.

A pronúncia alternativa usa as vozes instaladas no aparelho, sem enviar nada.

## Crianças

O Pinha Book não é dirigido a crianças. Sem conta e sem estatísticas, o app não coleta dados pessoais de ninguém. A conta do Pinha Nuvem segue a idade mínima das contas Google e Apple.

## Contato

Dúvidas ou pedidos sobre privacidade: abra uma issue em <https://github.com/rafaelfg89/pinha/issues>.

---

# Privacy Policy — Pinha Book (English)

_Last updated: December 20, 2026_

Pinha Book is a book reader (PDF, EPUB and more) for Windows, Android and iOS made by Studio Araucaria.

- Without an account, your books, reading position, bookmarks, highlights, saved words and reading statistics stay **only on your device**. No ads, no tracking, no third-party analytics SDK.
- **Accounts are optional** and exist only for **Pinha Cloud** (paid): sign in with Google or Apple only. We do not store your name; your email (if the provider shares it) is stored encrypted. The server keeps the books you upload and your library data to sync your devices. Files are private; DRM files are not accepted. Payment is handled by the app store. After a subscription ends, the cloud is read-only for 90 days and then deleted. You can export everything and **delete your account in the app**, which also revokes Pinha's access to your Apple ID.
- **Usage statistics are opt-in.** A closed list of events (never titles, file names, book text or looked-up words), kept for 12 months on Pinha Book's own server, then only daily totals.
- These features apply from the app version that offers them.
- When you look up a word, **only that word or phrase** is sent to [Free Dictionary API](https://dictionaryapi.dev) (definition, phonetics, pronunciation audio) and [MyMemory](https://mymemory.translated.net) (translation). These services also see your IP address, as with any internet request, and follow their own privacy policies. Responses are cached locally.
- The fallback pronunciation uses voices installed in Windows and sends nothing.
- You can delete all data by removing books in the app or uninstalling it.

Contact: <https://github.com/rafaelfg89/pinha/issues>

---

# Política de privacidad — Pinha Book (Español)

_Última actualización: 20 de diciembre de 2026_

Pinha Book es un lector de libros (PDF, EPUB y más) para Windows, Android e iOS creado por Studio Araucaria.

- Sin cuenta, tus libros, la posición de lectura, los marcadores, los destacados, las palabras guardadas y las estadísticas quedan **solo en tu dispositivo**. Sin anuncios, sin rastreo y sin SDK de analítica de terceros.
- **La cuenta es opcional** y existe solo para **Pinha Nube** (de pago): se entra solo con Google o Apple. No guardamos tu nombre; tu correo (si el proveedor lo comparte) se guarda cifrado. El servidor guarda los libros que subas y los datos de tu biblioteca para sincronizar tus dispositivos. Los archivos son privados; no se aceptan archivos con DRM. El pago lo gestiona la tienda. Al terminar la suscripción, la nube queda en solo lectura 90 días y luego se borra. Puedes exportar todo y **eliminar tu cuenta en la app**, lo que también revoca el acceso de Pinha a tu Apple ID.
- **Las estadísticas de uso son opcionales.** Una lista cerrada de eventos (nunca títulos, nombres de archivo, texto del libro ni palabras consultadas), guardada 12 meses en el servidor propio de Pinha Book y después solo totales diarios.
- Estas funciones valen desde la versión de la app que las ofrezca.
- Cuando consultas una palabra, **solo esa palabra o frase** se envía a [Free Dictionary API](https://dictionaryapi.dev) (definición, fonética y audio de pronunciación) y a [MyMemory](https://mymemory.translated.net) (traducción al idioma que elijas). Estos servicios también ven tu dirección IP, como cualquier petición a internet, y siguen sus propias políticas de privacidad. Las respuestas quedan en caché local.
- La pronunciación alternativa usa las voces instaladas en Windows y no envía nada.
- Puedes borrar todos los datos quitando los libros en la app o desinstalándola.

Contacto: <https://github.com/rafaelfg89/pinha/issues>
