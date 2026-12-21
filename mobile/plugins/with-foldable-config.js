// Config plugin: o app não reinicia a tela ao dobrar/desdobrar, girar ou mudar
// de densidade (telas interna e externa dos dobráveis e tri-dobráveis podem ter
// densidades diferentes). Sem isso o Android recria a Activity e o React Native
// recarrega tudo — o leitor perderia a página aberta (Play "large screen" Tier 3).
// Referência: developer.android.com › Trifolds and landscape foldables.
const { withAndroidManifest } = require('expo/config-plugins')

const NEEDED = ['keyboard', 'keyboardHidden', 'orientation', 'screenSize', 'smallestScreenSize', 'screenLayout', 'uiMode', 'density']

module.exports = function withFoldableConfig(config) {
  return withAndroidManifest(config, cfg => {
    const app = cfg.modResults.manifest.application?.[0]
    for (const activity of app?.activity ?? []) {
      if (activity.$?.['android:name'] !== '.MainActivity') continue
      const current = (activity.$['android:configChanges'] ?? '').split('|').filter(Boolean)
      activity.$['android:configChanges'] = [...new Set([...current, ...NEEDED])].join('|')
      // Janela redimensionável (tela dividida, janelas livres no tablet e no ChromeOS).
      activity.$['android:resizeableActivity'] = 'true'
    }
    return cfg
  })
}
