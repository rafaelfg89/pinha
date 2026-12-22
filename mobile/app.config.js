// Lê o app.json e acrescenta o que não pode ficar no Git.
// O google-services.json (Firebase, avisos no Android) fica fora do repositório:
// no EAS ele vem da variável de arquivo GOOGLE_SERVICES_JSON; na máquina, do
// arquivo na pasta mobile/. Sem nenhum dos dois, o app compila sem avisos do servidor.
const fs = require('node:fs');
const path = require('node:path');

const localFile = path.join(__dirname, 'google-services.json');
const googleServicesFile =
  process.env.GOOGLE_SERVICES_JSON || (fs.existsSync(localFile) ? './google-services.json' : undefined);

module.exports = ({ config }) => ({
  ...config,
  android: {
    ...config.android,
    ...(googleServicesFile ? { googleServicesFile } : {}),
  },
});
