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
 * - hostAtOpenDoor: entrar na conta (Arte 10), em tela cheia sobre o verde dela (ART_WALL);
 * - readerUnderAraucaria: biblioteca vazia;
 * - readerFirstShelf: início sem livros (Arte 09);
 * - personOpeningBook: aceite dos termos (fundo transparente, vale nos dois temas).
 */
export const ART = {
  readerAmongBooks: require('../../assets/art/reader-among-books.jpg'),
  forestPanelBooks: require('../../assets/art/forest-panel-books.jpg'),
  hostAtOpenDoor: require('../../assets/art/host-at-open-door.webp'),
  readerUnderAraucaria: require('../../assets/art/reader-under-araucaria.jpg'),
  readerFirstShelf: require('../../assets/art/reader-first-shelf.webp'),
  personOpeningBook: require('../../assets/art/person-opening-book.webp'),
  // Clubes de leitura (Figma "Direção de arte v2", Artes 05 a 08)
  readersOnBench: require('../../assets/art/readers-on-bench.webp'),
  readerOpensInvite: require('../../assets/art/reader-opens-invite.webp'),
  readerAndBell: require('../../assets/art/reader-and-bell.webp'),
  readerWavesMeeting: require('../../assets/art/reader-waves-meeting.webp'),
} as const
/** Proporção (largura / altura) de cada ilustração, para reservar o espaço certo. */
export const ART_RATIO: Record<keyof typeof ART, number> = {
  readerAmongBooks: 1,
  forestPanelBooks: 1,
  hostAtOpenDoor: 928 / 1152,
  readerUnderAraucaria: 1,
  readerFirstShelf: 1,
  personOpeningBook: 1,
  readersOnBench: 1,
  readerOpensInvite: 1,
  readerAndBell: 1,
  readerWavesMeeting: 1,
}

/** O verde do papel da Arte 10: continua a parede onde a arte não chega. */
export const ART_WALL = '#2B4C39'

/** Avatares ilustrados do perfil dos clubes, recortados da Arte 03 (mesmo recorte do componente v2/Avatar no Figma). */
export const AVATARS = [
  require('../../assets/art/avatars/avatar-1.webp'),
  require('../../assets/art/avatars/avatar-2.webp'),
  require('../../assets/art/avatars/avatar-3.webp'),
  require('../../assets/art/avatars/avatar-4.webp'),
  require('../../assets/art/avatars/avatar-5.webp'),
  require('../../assets/art/avatars/avatar-6.webp'),
] as const

export const LOGO = require('../../assets/brand/logo-paper-symbol.png')
/** Ícone do app (arte 17). */
export const LOGO_ICON = require('../../assets/brand/icon-app.png')
