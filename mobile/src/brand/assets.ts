// Artes aprovadas (Figma › 09 · Ilustrações › "Marca e sistema"), recortadas com
// fundo transparente por scripts/recortar-artes.py. São provisórias: quando a
// vetorização ficar pronta, só os arquivos mudam; os nomes continuam os mesmos.

export const PAPER_ICONS = {
  inicio: require('../../assets/brand/icone-inicio.png'),
  biblioteca: require('../../assets/brand/icone-biblioteca.png'),
  leitor: require('../../assets/brand/icone-leitor.png'),
  salvos: require('../../assets/brand/icone-salvos.png'),
  estatisticas: require('../../assets/brand/icone-estatisticas.png'),
  ajustes: require('../../assets/brand/icone-ajustes.png'),
  dicionario: require('../../assets/brand/icone-dicionario.png'),
  ouvir: require('../../assets/brand/icone-ouvir.png'),
  buscar: require('../../assets/brand/icone-buscar.png'),
  sincronizar: require('../../assets/brand/icone-sincronizar.png'),
  destacar: require('../../assets/brand/icone-destacar.png'),
  pinhao: require('../../assets/brand/icone-pinhao.png'),
} as const
export type PaperIconName = keyof typeof PAPER_ICONS

/** Serelepe, o mascote oficial (arte 19). */
export const MASCOT = {
  acenando: require('../../assets/brand/serelepe-acenando.png'),
  lendo: require('../../assets/brand/serelepe-lendo.png'),
  pinhao: require('../../assets/brand/serelepe-pinhao.png'),
  dormindo: require('../../assets/brand/serelepe-dormindo.png'),
  lanterna: require('../../assets/brand/serelepe-lanterna.png'),
} as const
export type MascotPose = keyof typeof MASCOT

export const LOGO = require('../../assets/brand/logo-simbolo-papel.png')
