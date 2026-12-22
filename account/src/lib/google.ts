/**
 * O botão do Google, na web.
 *
 * O app nativo pega o `id_token` pelo SDK do sistema; aqui quem faz isso é o
 * Google Identity Services, carregado da página. O que ele devolve é o mesmo
 * `id_token`, que vai inteiro para a API — **o navegador não decide nada**.
 * Quem confere assinatura, emissor, audience e lista é o servidor.
 *
 * O `nonce` vem da API (`signInNonce`) e vai dentro do `id_token`: um token
 * vazado não abre sessão, porque cada `nonce` vale uma entrada só.
 *
 * O client id é o **da web** do app, aceito pela API em `GOOGLE_CLIENT_IDS`. O do
 * backoffice é outro, e nenhum dos dois abre a porta do outro.
 */

const SOURCE = 'https://accounts.google.com/gsi/client'

export const CLIENT_ID: string = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? ''

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize(o: {
            client_id: string
            nonce?: string
            callback: (r: { credential?: string }) => void
            auto_select?: boolean
            cancel_on_tap_outside?: boolean
          }): void
          renderButton(el: HTMLElement, o: Record<string, unknown>): void
          disableAutoSelect(): void
        }
      }
    }
  }
}

let loading: Promise<void> | null = null
/** O `nonce` com que o Google foi inicializado. Outro `nonce`, outra inicialização. */
let startedWith: string | null = null

/*
  O `initialize` do Google é por página, não por componente — chamá-lo de
  novo faz ele avisar que "só a última instância vale". Então inicializa uma
  vez por `nonce` (cada um vale uma entrada) e guarda aqui para onde o token
  deve ir; a tela troca este ponteiro ao montar, e o Google fala com um só.
*/
let deliverToken: ((idToken: string) => void) | null = null
let warnFailure: ((error: Error) => void) | null = null

/** Carrega o script uma vez por página, ainda que a tela remonte. */
function loadScript(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve()
  if (loading) return loading

  loading = new Promise((resolve, reject) => {
    const tag = document.createElement('script')
    tag.src = SOURCE
    tag.async = true
    tag.defer = true
    tag.onload = () => resolve()
    tag.onerror = () => {
      /*
        Falhar aqui é o caso real de quem está atrás de uma rede que bloqueia
        o Google. A tela precisa dizer isso, e não ficar girando para sempre
        — por isso o erro sobe em vez de ser engolido.
      */
      loading = null
      reject(new Error('não foi possível carregar o Google'))
    }
    document.head.appendChild(tag)
  })

  return loading
}

/**
 * Desenha o botão oficial dentro de `alvo` e chama `aoEntrar` com o token.
 *
 * O botão é o do Google de propósito: um botão desenhado por nós teria de
 * imitar a marca deles para ser reconhecido, e imitar marca dos outros é o
 * tipo de coisa que quebra na revisão e na confiança de quem clica.
 */
export async function drawButton(
  target: HTMLElement,
  nonce: string,
  onSignIn: (idToken: string) => void,
  onFail: (error: Error) => void,
): Promise<void> {
  try {
    await loadScript()
  } catch (e) {
    onFail(e as Error)
    return
  }

  const id = window.google?.accounts.id
  if (!id) {
    onFail(new Error('Google indisponível'))
    return
  }

  deliverToken = onSignIn
  warnFailure = onFail

  if (startedWith !== nonce) {
    id.initialize({
      client_id: CLIENT_ID,
      nonce,
      callback: (r) => {
        if (r.credential) deliverToken?.(r.credential)
        else warnFailure?.(new Error('o Google não devolveu credencial'))
      },
      /*
        Nada de entrar sozinho: aqui se paga e se cancela. Entrar
        automático na conta de quem usou o computador antes é deixar alguém
        mexer na assinatura de outra pessoa.
      */
      auto_select: false,
      cancel_on_tap_outside: true,
    })
    startedWith = nonce
  }

  // O Google desenha o botão com largura fixa (de 200 a 400 px): mede o espaço do cartão, ou ele vaza no celular.
  const width = Math.round(Math.min(400, Math.max(200, target.clientWidth || 400)))
  id.renderButton(target, {
    type: 'standard',
    theme: 'outline',
    size: 'large',
    text: 'continue_with',
    shape: 'rectangular',
    locale: 'pt-BR',
    width,
  })
}

/** Esquece a escolha, para a próxima entrada voltar a perguntar quem é. */
export function forgetAccount() {
  window.google?.accounts.id.disableAutoSelect()
}
