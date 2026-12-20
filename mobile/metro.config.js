// Metro: as páginas de leitura (assets/reader/*.html) entram no app como arquivos.
const { getDefaultConfig } = require('expo/metro-config')

const config = getDefaultConfig(__dirname)
config.resolver.assetExts.push('html')

module.exports = config
