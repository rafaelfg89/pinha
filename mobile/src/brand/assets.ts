// Artes do app. Nomes de código em inglês; as descrições ficam em português.

/**
 * Ícones de papel (Figma › Ilustrações › "Marca e sistema"), recortados com fundo
 * transparente por scripts/recortar-artes.py. Na UI v2 a navegação usa os ícones
 * Lucide; os de papel ficam para listas e estados (Adicionar, Privacidade, Ajustes).
 */
export const PAPER_ICONS = {
  home: require('../../assets/brand/icon-home.png'),
  library: require('../../assets/brand/icon-library.png'),
  reader: require('../../assets/brand/icon-reader.png'),
  saved: require('../../assets/brand/icon-saved.png'),
  stats: require('../../assets/brand/icon-stats.png'),
  settings: require('../../assets/brand/icon-settings.png'),
  dictionary: require('../../assets/brand/icon-dictionary.png'),
  listen: require('../../assets/brand/icon-listen.png'),
  search: require('../../assets/brand/icon-search.png'),
  sync: require('../../assets/brand/icon-sync.png'),
  highlight: require('../../assets/brand/icon-highlight.png'),
  pineNut: require('../../assets/brand/icon-pine-nut.png'),
} as const
export type PaperIconName = keyof typeof PAPER_ICONS

/** Serelepe, o mascote oficial (arte 19): estados de carregando, vazio e erro. */
export const MASCOT = {
  waving: require('../../assets/brand/mascot-waving.png'),
  reading: require('../../assets/brand/mascot-reading.png'),
  pineNut: require('../../assets/brand/mascot-pine-nut.png'),
  sleeping: require('../../assets/brand/mascot-sleeping.png'),
  lantern: require('../../assets/brand/mascot-lantern.png'),
} as const
export type MascotPose = keyof typeof MASCOT

/**
 * Ilustrações editoriais da UI v2 (brand/ilustracoes/v4-editorial), em recorte de papel.
 * - readerAmongBooks: boas-vindas;
 * - forestPanelBooks: meta diária (painel verde-floresta);
 * - readerAvatars: entrar na conta;
 * - readerUnderAraucaria: biblioteca vazia;
 * - personOpeningBook: aceite dos termos (fundo transparente, vale nos dois temas).
 */
export const ART = {
  readerAmongBooks: require('../../assets/art/reader-among-books.jpg'),
  forestPanelBooks: require('../../assets/art/forest-panel-books.jpg'),
  readerAvatars: require('../../assets/art/reader-avatars.jpg'),
  readerUnderAraucaria: require('../../assets/art/reader-under-araucaria.jpg'),
  personOpeningBook: require('../../assets/art/person-opening-book.webp'),
} as const
/** Proporção (largura / altura) de cada ilustração, para reservar o espaço certo. */
export const ART_RATIO: Record<keyof typeof ART, number> = {
  readerAmongBooks: 1,
  forestPanelBooks: 1,
  readerAvatars: 1080 / 458,
  readerUnderAraucaria: 1,
  personOpeningBook: 1,
}

export const LOGO = require('../../assets/brand/logo-paper-symbol.png')
/** Ícone do app (arte 17). */
export const LOGO_ICON = require('../../assets/brand/icon-app.png')
