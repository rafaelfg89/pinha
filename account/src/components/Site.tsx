/** O que a área da conta divide com o site: cabeçalho e colinas. */

export function SiteHeader({ signedIn }: { signedIn: boolean }) {
  return (
    <header>
      <div className="wrap">
        <a className="brand" href="/">
          <img src="/assets/img/symbol.png" width="40" height="40" alt="" />
          Pinha Book
        </a>
        <nav aria-label="Páginas">
          <a href="/baixar/">Baixar</a>
          <a href="/planos/">Planos</a>
          <a href="/suporte/">Ajuda</a>
          {signedIn && (
            <a href="/conta/">
              <strong>Minha conta</strong>
            </a>
          )}
        </nav>
      </div>
    </header>
  )
}

export function Hills() {
  return (
    <svg className="hills hills--to-forest account__hills" viewBox="0 0 1440 160" aria-hidden="true" focusable="false">
      <path className="hill-butter" d="M0 70C160 16 340 10 520 40C700 70 880 18 1060 24C1240 30 1360 64 1440 52V170H0Z" />
      <path className="hill-sage" d="M0 104C200 60 400 66 620 100C840 134 1020 70 1220 76C1340 80 1410 96 1440 102V170H0Z" />
      <path className="hill-forest" d="M0 134C240 112 480 116 720 132C960 148 1200 112 1440 124V170H0Z" />
    </svg>
  )
}
