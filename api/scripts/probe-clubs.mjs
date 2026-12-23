// Sondas de segurança contra a API local de verdade (clubes, avisos e backoffice).
//   npm run probe:clubs                 (API em http://127.0.0.1:3340)
//   PINHA_PROBE_API=http://127.0.0.1:3342 npm run probe:clubs
// Precisa da API rodando em development, com o seed de demonstração (`npm run db:seed -- --demo`) e
// ADMIN_DEV_LOGIN ligado. As contas saem de scripts/dev-session.ts. Cada sonda tenta o que não pode,
// e passa quando a API barra. Deixa contas de sonda no banco local (marcadas pelo perfil "Sonda").
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const apiDir = join(dirname(fileURLToPath(import.meta.url)), '..')
const API = process.env.PINHA_PROBE_API ?? 'http://127.0.0.1:3340'
const dbName = new URL(process.env.DATABASE_URL.replace(/^"|"$/g, '')).pathname.slice(1)
const mint = (...args) =>
  JSON.parse(execFileSync(process.execPath, ['--env-file=.env', '--experimental-strip-types', '--no-warnings', 'scripts/dev-session.ts', ...args], { cwd: apiDir, encoding: 'utf8' }))
const sql = (q) => execFileSync('docker', ['exec', 'pinha-db', 'psql', '-U', 'pinha', '-d', dbName, '-tAc', q], { encoding: 'utf8' }).trim()

let failed = 0
const results = []
const expect = (name, res, ok, info = '') => {
  const pass = ok(res)
  if (!pass) failed++
  results.push(`${pass ? '✓' : '✗'} ${name} → ${res.status} ${res.code ?? ''} ${info}`)
}
async function call(token, method, path, body, extra = {}) {
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...extra },
    body: body !== undefined ? JSON.stringify(body) : undefined
  })
  const text = await r.text()
  let json = null
  try { json = text ? JSON.parse(text) : null } catch { /* */ }
  return { status: r.status, code: json?.error?.code, data: json?.data }
}
const denied = (r) => [401, 403, 404].includes(r.status)

// Contas: de fora, participante comum (entra pelo convite), pendente (clube com aprovação).
const outsider = mint()
const member = mint('--invite', 'Clube das Quintas')
const pending = mint('--invite', 'Sala de Estar')
for (const p of [outsider, member, pending]) await call(p.accessToken, 'PUT', '/v1/clubs/profile', { displayName: 'Sonda', avatar: 1, adultConfirmed: true, rulesAccepted: true })
expect('participante entra pelo convite', await call(member.accessToken, 'POST', `/v1/clubs/invites/${member.inviteCode}/accept`, {}), (r) => r.data?.membership === 'active')
expect('pendente fica pendente', await call(pending.accessToken, 'POST', `/v1/clubs/invites/${pending.inviteCode}/accept`, {}), (r) => r.data?.membership === 'pending')

const quintas = sql(`select id from club where name = 'Clube das Quintas'`)
const verao = sql(`select id from club where name = 'Leituras de Verão'`)
const sala = sql(`select id from club where name = 'Sala de Estar'`)
const stage = sql(`select s.id from club_stage s join club_book b on b.id = s.book_id where b.club_id = '${quintas}' and s.position = 2`)
const salaStage = sql(`select s.id from club_stage s join club_book b on b.id = s.book_id where b.club_id = '${sala}' and s.position = 1`)
const post = sql(`select id from club_post where club_id = '${quintas}' and hidden_at is null order by created_at limit 1`)
const meeting = sql(`select id from club_meeting where club_id = '${quintas}' limit 1`)
const ownerPublic = sql(`select p.public_id from public_profile p join club_member m on m.account_id = p.account_id where m.club_id = '${quintas}' and m.role = 'owner'`)
const veraoStage = sql(`select s.id from club_stage s join club_book b on b.id = s.book_id where b.club_id = '${verao}' and s.position = 1`)

// 1. Isolamento: quem é de fora não lê nem escreve.
const o = outsider.accessToken
expect('de fora: detalhe do clube', await call(o, 'GET', `/v1/clubs/${quintas}`), denied)
expect('de fora: mensagens da etapa', await call(o, 'GET', `/v1/clubs/${quintas}/stages/${stage}/posts?reveal=true`), denied)
expect('de fora: escrever', await call(o, 'POST', `/v1/clubs/${quintas}/stages/${stage}/posts`, { body: 'oi' }), denied)
expect('de fora: reagir', await call(o, 'POST', `/v1/clubs/${quintas}/posts/${post}/reactions`, { kind: 'love' }), denied)
expect('de fora: denunciar', await call(o, 'POST', `/v1/clubs/${quintas}/posts/${post}/report`, { reason: 'spam' }), denied)
expect('de fora: participantes', await call(o, 'GET', `/v1/clubs/${quintas}/members`), denied)
expect('de fora: encontro', await call(o, 'GET', `/v1/clubs/${quintas}/meetings/${meeting}`), denied)
expect('de fora: presença', await call(o, 'POST', `/v1/clubs/${quintas}/meetings/${meeting}/rsvp`, { going: true }), denied)
expect('de fora: progresso', await call(o, 'PATCH', `/v1/clubs/${quintas}/me`, { progressChapter: 3 }), denied)
expect('pendente: mensagens', await call(pending.accessToken, 'GET', `/v1/clubs/${sala}/stages/${salaStage}/posts?reveal=true`), denied)
expect('pendente: escrever', await call(pending.accessToken, 'POST', `/v1/clubs/${sala}/stages/${salaStage}/posts`, { body: 'oi' }), denied)

// 2 e 3. Permissão e IDOR: participante comum tentando o que é de quem cuida, e ids de outro clube.
const m = member.accessToken
expect('participante: criar convite', await call(m, 'POST', `/v1/clubs/${quintas}/invites`, {}), denied)
expect('participante: marcar encontro', await call(m, 'POST', `/v1/clubs/${quintas}/meetings`, { startsAt: new Date(Date.now() + 864e5).toISOString() }), denied)
expect('participante: abrir sala', await call(m, 'POST', `/v1/clubs/${quintas}/meetings/${meeting}/open`, { roomUrl: 'https://meet.google.com/abc-defg-hij' }), denied)
expect('participante: tirar o dono', await call(m, 'DELETE', `/v1/clubs/${quintas}/members/${ownerPublic}`), denied)
expect('participante: encerrar o clube', await call(m, 'DELETE', `/v1/clubs/${quintas}`), denied)
expect('participante: trocar links de compra', await call(m, 'PUT', `/v1/clubs/${quintas}/book/links`, { links: [{ label: 'Loja', url: 'https://evil.example' }] }), denied)
expect('participante: apagar mensagem dos outros', await call(m, 'DELETE', `/v1/clubs/${quintas}/posts/${post}`), denied)
expect('IDOR: etapa de outro clube no caminho deste', await call(m, 'GET', `/v1/clubs/${quintas}/stages/${veraoStage}/posts?reveal=true`), denied)
expect('IDOR: mensagem deste clube pelo caminho de outro', await call(m, 'POST', `/v1/clubs/${verao}/posts/${post}/reactions`, { kind: 'love' }), denied)
expect('IDOR: encontro deste clube pelo caminho de outro', await call(m, 'GET', `/v1/clubs/${verao}/meetings/${meeting}`), denied)
expect('criar clube sem Pinha Cloud', await call(m, 'POST', '/v1/clubs', { name: 'Clube de sonda', joinPolicy: 'invite', book: { title: 'X', chapters: 3 }, stages: [{ firstChapter: 1, lastChapter: 3, dueOn: '2027-01-30' }] }), (r) => r.code === 'CLUB_CREATE_REQUIRES_CLOUD')

// 4. Limites e validação.
expect('mensagem longa demais', await call(m, 'POST', `/v1/clubs/${quintas}/stages/${stage}/posts`, { body: 'a'.repeat(2001) }), (r) => r.status === 422 || r.code === 'POST_LENGTH')
expect('mensagem com link', await call(m, 'POST', `/v1/clubs/${quintas}/stages/${stage}/posts`, { body: 'veja www.golpe.example/agora' }), (r) => r.code === 'POST_LINKS_NOT_ALLOWED')
expect('bloquear a si mesmo', await call(m, 'PUT', `/v1/clubs/blocks/${sql(`select public_id from public_profile where account_id = '${member.accountId}'`)}`), (r) => r.code === 'BLOCK_SELF')
expect('convite inventado', await call(o, 'GET', '/v1/clubs/invites/AAAAAAAAAAAA'), (r) => r.status === 404 || r.code === 'INVITE_INVALID')
const owner = sql(`select account_id from club_member where club_id = '${quintas}' and role = 'owner'`)
expect('nome com 200 letras no perfil', await call(m, 'PUT', '/v1/clubs/profile', { displayName: 'x'.repeat(60), avatar: 1, adultConfirmed: true, rulesAccepted: true }), (r) => r.status === 422 || r.code === 'PROFILE_NAME_INVALID')
expect('perfil sem os 18 anos', await call(o, 'PUT', '/v1/clubs/profile', { displayName: 'Sonda', avatar: 1, adultConfirmed: false, rulesAccepted: true }), (r) => r.code === 'CLUBS_ADULTS_ONLY')
expect('avatar fora da lista', await call(o, 'PUT', '/v1/clubs/profile', { displayName: 'Sonda', avatar: 99, adultConfirmed: true, rulesAccepted: true }), (r) => r.status >= 400)

// 5. Texto com HTML é guardado como texto (os apps não interpretam HTML).
const html = '<img src=x onerror=alert(1)>Capitu'
const sent = await call(m, 'POST', `/v1/clubs/${quintas}/stages/${stage}/posts`, { body: html })
expect('HTML aceito só como texto', sent, (r) => r.status === 200)
expect('HTML guardado sem transformação', { status: 200 }, () => sql(`select body from club_post where id = '${sent.data?.id}'`) === html)

// Avisos e aparelhos: só os da própria conta.
const theirs = await call(o, 'GET', '/v1/notifications')
expect('avisos: só os da própria conta', theirs, (r) => r.status === 200 && Array.isArray(r.data) && r.data.length === 0)
expect('token de aparelho de outra plataforma', await call(o, 'POST', '/v1/push-tokens', { token: 'x'.repeat(30), platform: 'windows' }), (r) => r.status === 422 || r.status === 400)

// Backoffice: token do app não entra, e o do backoffice não abre clube.
expect('token do app no backoffice', await call(m, 'GET', '/v1/admin/reports'), (r) => r.status === 401)
const adminLogin = await call(null, 'POST', '/v1/admin/auth/dev', { email: 'admin@pinha.local' })
expect('token do backoffice no app', await call(adminLogin.data?.token, 'GET', '/v1/clubs'), (r) => r.status === 401)
expect('entrada local com e-mail fora da lista', await call(null, 'POST', '/v1/admin/auth/dev', { email: 'intruso@exemplo.test' }), (r) => r.status === 403)
expect('a tentativa ficou registrada', { status: 200 }, () => Number(sql(`select count(*) from admin_access_log where outcome = 'login_denied' and at > now() - interval '1 minute'`)) >= 1)

// Achados da auditoria de 22/12, corrigidos: cada um vira sonda.
const mine = await call(m, 'POST', `/v1/clubs/${quintas}/stages/${stage}/posts`, { body: 'Mensagem que vai ser denunciada.' })
const ownerToken = mint('--invite', 'Clube das Quintas')
await call(ownerToken.accessToken, 'PUT', '/v1/clubs/profile', { displayName: 'Sonda dois', avatar: 2, adultConfirmed: true, rulesAccepted: true })
await call(ownerToken.accessToken, 'POST', `/v1/clubs/invites/${ownerToken.inviteCode}/accept`, {})
await call(ownerToken.accessToken, 'POST', `/v1/clubs/${quintas}/posts/${mine.data?.id}/report`, { reason: 'offense' })
expect('autor não apaga mensagem denunciada', await call(m, 'DELETE', `/v1/clubs/${quintas}/posts/${mine.data?.id}`), (r) => r.code === 'POST_UNDER_REVIEW')
expect('participante não lista convites', await call(m, 'GET', `/v1/clubs/${quintas}/invites`), (r) => r.code === 'CLUB_MANAGER_ONLY')
const inviteId = sql(`select id from club_invite where club_id = '${quintas}' and revoked_at is null limit 1`)
expect('participante não revoga convite', await call(m, 'DELETE', `/v1/clubs/${quintas}/invites/${inviteId}`), (r) => r.code === 'CLUB_MANAGER_ONLY')
expect('de fora não revoga convite', await call(o, 'DELETE', `/v1/clubs/${quintas}/invites/${inviteId}`), denied)
expect('data que não existe no cronograma', await call(m, 'POST', '/v1/clubs', { name: 'Clube de sonda', joinPolicy: 'invite', book: { title: 'X', chapters: 3 }, stages: [{ firstChapter: 1, lastChapter: 3, dueOn: '2027-02-31' }] }), (r) => r.status === 402 || r.code === 'CLUB_SCHEDULE_INVALID')
expect('nome com caractere invisível vira nome limpo', await call(o, 'PUT', '/v1/clubs/profile', { displayName: 'Son\u202Eda\u200B', avatar: 1, adultConfirmed: true, rulesAccepted: true }), (r) => r.data?.displayName === 'Sonda')
expect('nome que parece link', await call(o, 'PUT', '/v1/clubs/profile', { displayName: 'golpe.xyz', avatar: 1, adultConfirmed: true, rulesAccepted: true }), (r) => r.code === 'PROFILE_NAME_INVALID')
const beforeRows = Number(sql(`select count(*) from admin_access_log`))
for (let i = 0; i < 25; i++) await call(null, 'GET', '/v1/admin/martelo')
await new Promise((r) => setTimeout(r, 500))
const added = Number(sql(`select count(*) from admin_access_log`)) - beforeRows
const hits = Number(sql(`select coalesce(sum(hits), 0) from admin_access_log where path = '/v1/admin/martelo'`))
expect('25 sondas no backoffice: registradas, sem 25 linhas', { status: 200 }, () => added <= 2 && hits >= 25, `(${added} linha(s), ${hits} tentativas)`)

// Achados da auditoria de 23/12, corrigidos: cada um vira sonda. Contas novas, para não bater no teto de escrita.
const host = mint('--cloud')
const h = host.accessToken
expect('nome da equipe no perfil', await call(h, 'PUT', '/v1/clubs/profile', { displayName: 'Suporte Pinha', avatar: 1, adultConfirmed: true, rulesAccepted: true }), (r) => r.code === 'NAME_RESERVED')
expect('marca disfarçada no perfil', await call(h, 'PUT', '/v1/clubs/profile', { displayName: 'P1nh4 B00k', avatar: 1, adultConfirmed: true, rulesAccepted: true }), (r) => r.code === 'NAME_RESERVED')
expect('nome da equipe com pontuação', await call(h, 'PUT', '/v1/clubs/profile', { displayName: 'Suporte!', avatar: 1, adultConfirmed: true, rulesAccepted: true }), (r) => r.code === 'NAME_RESERVED')
expect('marca com letra cirílica', await call(h, 'PUT', '/v1/clubs/profile', { displayName: 'P\u0456nha Book', avatar: 1, adultConfirmed: true, rulesAccepted: true }), (r) => r.code === 'NAME_RESERVED')
expect('palavrão disfarçado no perfil', await call(h, 'PUT', '/v1/clubs/profile', { displayName: 'Leitor da P0rr4', avatar: 1, adultConfirmed: true, rulesAccepted: true }), (r) => r.code === 'TEXT_NOT_ALLOWED')
await call(h, 'PUT', '/v1/clubs/profile', { displayName: 'Sonda anfitriã', avatar: 1, adultConfirmed: true, rulesAccepted: true })
const sondaBook = { title: 'Dom Casmurro', chapters: 10 }
const sondaStages = [{ firstChapter: 1, lastChapter: 10, dueOn: new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10) }]
expect('clube com nome oficial', await call(h, 'POST', '/v1/clubs', { name: 'Clube Oficial do Pinha Book', joinPolicy: 'invite', book: sondaBook, stages: sondaStages }), (r) => r.code === 'NAME_RESERVED')
expect('clube com ofensa na descrição', await call(h, 'POST', '/v1/clubs', { name: 'Clube de sonda', about: 'aqui não entra nigger', joinPolicy: 'invite', book: sondaBook, stages: sondaStages }), (r) => r.code === 'TEXT_NOT_ALLOWED')
const burst = await Promise.all(Array.from({ length: 13 }, (_, i) => call(h, 'POST', '/v1/clubs', { name: `Clube de sonda ${i + 1}`, joinPolicy: 'invite', book: sondaBook, stages: sondaStages })))
const ownedNow = Number(sql(`select count(*) from club_member m join club c on c.id = m.club_id where m.account_id = '${host.accountId}' and m.role = 'owner' and c.status <> 'closed'`))
expect('13 clubes ao mesmo tempo: o teto de 10 vale', { status: 200 }, () => ownedNow === 10 && burst.some((r) => r.code === 'CLUB_OWNER_LIMIT'), `(${ownedNow} clubes)`)
const mineClub = burst.find((r) => r.data?.clubId).data.clubId
const mineStage = sql(`select s.id from club_stage s join club_book b on b.id = s.book_id where b.club_id = '${mineClub}' and s.position = 1`)
await call(h, 'PUT', `/v1/clubs/${mineClub}/book/links`, { links: [{ label: 'Livraria', url: 'https://livraria.example.com/dom-casmurro', partnership: true }] })
const reader = mint()
const r1 = reader.accessToken
await call(r1, 'PUT', '/v1/clubs/profile', { displayName: 'Sonda leitora', avatar: 2, adultConfirmed: true, rulesAccepted: true })
const inv = await call(h, 'POST', `/v1/clubs/${mineClub}/invites`, {})
await call(r1, 'POST', `/v1/clubs/invites/${inv.data?.code}/accept`, {})
for (const body of ['entra no t.me/grupo', 'chama no discord.gg/abc', 't[.]me/grupo', 'wa.me/5511999', 't.Me/grupo', 't.\u200bme/grupo', 't．me/grupo', 'linktr.ee/fulano']) {
  expect(`link disfarçado: ${body}`, await call(r1, 'POST', `/v1/clubs/${mineClub}/stages/${mineStage}/posts`, { body }), (r) => r.code === 'POST_LINKS_NOT_ALLOWED')
}
expect('abreviação não é link', await call(r1, 'POST', `/v1/clubs/${mineClub}/stages/${mineStage}/posts`, { body: 'Gostei muito.Me lembrou o cap.5, p.ex. o Sr.Silva.' }), (r) => r.status === 200)
expect('ofensa de ódio, nem do dono', await call(h, 'POST', `/v1/clubs/${mineClub}/stages/${mineStage}/posts`, { body: 'some daqui, nigger' }), (r) => r.code === 'TEXT_NOT_ALLOWED')
expect('ofensa com pontuação colada', await call(h, 'POST', `/v1/clubs/${mineClub}/stages/${mineStage}/posts`, { body: 'some daqui, nigger!' }), (r) => r.code === 'TEXT_NOT_ALLOWED')
expect('palavra comum não é ofensa (Níger)', await call(r1, 'POST', `/v1/clubs/${mineClub}/stages/${mineStage}/posts`, { body: 'Li um livro sobre o Níger.' }), (r) => r.status === 200)
const linkId = sql(`select l.id from club_book_link l join club_book b on b.id = l.book_id where b.club_id = '${mineClub}'`)
for (let i = 0; i < 10; i++) await call(r1, 'POST', `/v1/clubs/${mineClub}/book/links/${linkId}/click`, {})
expect('10 cliques da mesma pessoa contam 1', { status: 200 }, () => Number(sql(`select clicks from club_book_link where id = '${linkId}'`)) === 1, `(${sql(`select clicks from club_book_link where id = '${linkId}'`)})`)
const meet = await call(h, 'POST', `/v1/clubs/${mineClub}/meetings`, { startsAt: new Date(Date.now() + 10 * 60_000).toISOString() })
for (const roomUrl of ['https://www.youtube.com/redirect?q=https://golpe.example', 'https://zoom.us/j/1?next=https%3A%2F%2Fgolpe.example', 'https://teams.microsoft.com/dl/launcher/launcher.html?url=/x', 'https://meet.google.com/linkredirect?dest=golpe.example', 'https://www.youtube.com/%72edirect?q=x']) {
  expect(`sala com desvio: ${new URL(roomUrl).pathname}`, await call(h, 'POST', `/v1/clubs/${mineClub}/meetings/${meet.data?.id}/open`, { roomUrl }), (r) => r.code === 'ROOM_URL_INVALID')
}

// Links de compra (decisão de 23/12): qualquer página, sem encurtador, nome do botão pelo endereço e denúncia.
for (const url of ['https://amzn.to/3abc', 'https://bit.ly/livro', 'https://hotm.art/x']) {
  expect(`link encurtado: ${new URL(url).hostname}`, await call(h, 'PUT', `/v1/clubs/${mineClub}/book/links`, { links: [{ label: 'Loja', url, partnership: false }] }), (r) => r.code === 'BOOK_LINK_SHORT')
}
const fakeStore = 'https://amazon.com.br.golpe.example/livro'
await call(h, 'PUT', `/v1/clubs/${mineClub}/book/links`, { links: [{ label: 'Amazon', url: fakeStore, partnership: false }, { label: 'Amazon', url: 'https://www.amazon.com.br/dp/X', partnership: true }] })
const shown = (await call(r1, 'GET', `/v1/clubs/${mineClub}`)).data?.book?.links ?? []
expect('rótulo "Amazon" em página qualquer não vira Amazon', { status: 200 }, () => shown[0]?.store === null && shown[0]?.host === 'amazon.com.br.golpe.example' && shown[1]?.store === 'Amazon', `(${shown.map((l) => l.store).join(', ')})`)
const fakeId = shown[0]?.id
expect('quem não participa denuncia link', await call(outsider.accessToken, 'POST', `/v1/clubs/${mineClub}/book/links/${fakeId}/report`, { reason: 'scam' }), denied)
expect('dono denuncia o próprio link', await call(h, 'POST', `/v1/clubs/${mineClub}/book/links/${fakeId}/report`, { reason: 'scam' }), (r) => r.code === 'REPORT_OWN_LINK')
expect('motivo de mensagem em link', await call(r1, 'POST', `/v1/clubs/${mineClub}/book/links/${fakeId}/report`, { reason: 'spoiler' }), (r) => r.code === 'VALIDATION_ERROR')
const linkReport = await call(r1, 'POST', `/v1/clubs/${mineClub}/book/links/${fakeId}/report`, { reason: 'scam' })
const again = await call(r1, 'POST', `/v1/clubs/${mineClub}/book/links/${fakeId}/report`, { reason: 'scam' })
expect('denunciar o link duas vezes não duplica', { status: 200 }, () => linkReport.status === 200 && again.data?.id === linkReport.data?.id)
const adm = adminLogin.data?.token
expect('tirar mensagem do ar numa denúncia de link', await call(adm, 'POST', `/v1/admin/reports/${linkReport.data?.id}/resolve`, { action: 'hide_post' }), (r) => r.code === 'REPORT_ACTION_INVALID')
const took = await call(adm, 'POST', `/v1/admin/reports/${linkReport.data?.id}/resolve`, { action: 'remove_link' })
const left = (await call(r1, 'GET', `/v1/clubs/${mineClub}`)).data?.book?.links ?? []
expect('moderação tira o link do ar', { status: took.status }, () => took.status === 204 && left.length === 1 && left[0].store === 'Amazon', `(${left.length} link(s))`)
expect('link tirado não volta', await call(h, 'PUT', `/v1/clubs/${mineClub}/book/links`, { links: [{ label: 'De novo', url: fakeStore, partnership: false }] }), (r) => r.code === 'BOOK_LINK_REMOVED')

// Busca de clubes, fila de livros e ajustes (23/12): contas novas, porque o teto de escrita é por conta.
const host2 = mint('--cloud')
const h2 = host2.accessToken
await call(h2, 'PUT', '/v1/clubs/profile', { displayName: 'Sonda da busca', avatar: 4, adultConfirmed: true, rulesAccepted: true })
const findTag = `sonda${Date.now().toString(36)}`
const base2 = { joinPolicy: 'open', book: sondaBook, stages: sondaStages }
const shortCreate = await call(h2, 'POST', '/v1/clubs', { ...base2, name: `Encurtado ${findTag}`, links: [{ url: 'https://bit.ly/x' }] })
expect('criar com link encurtado não cria nada', { status: shortCreate.status }, () => shortCreate.code === 'BOOK_LINK_SHORT' && sql(`select count(*) from club where name = 'Encurtado ${findTag}'`) === '0')
const listedClub = (await call(h2, 'POST', '/v1/clubs', { ...base2, name: `Aberto ${findTag}`, listed: true, upcoming: [{ title: 'Vidas secas' }] })).data?.clubId
const r2 = mint().accessToken
await call(r2, 'PUT', '/v1/clubs/profile', { displayName: 'Sonda que procura', avatar: 5, adultConfirmed: true, rulesAccepted: true })
const seen = async () => ((await call(r2, 'GET', `/v1/clubs/discover?q=${findTag}`)).data ?? []).some((c) => c.id === listedClub)
const seenBefore = await seen()
expect('clube esperando revisão não aparece na busca', { status: 200 }, () => !seenBefore)
expect('cartão de clube fora da busca', await call(r2, 'GET', `/v1/clubs/${listedClub}/public`), denied)
expect('entrar em clube fora da busca', await call(r2, 'POST', `/v1/clubs/${listedClub}/join`, {}), denied)
expect('token do app aprova a busca', await call(r2, 'POST', `/v1/admin/clubs/${listedClub}/listing`, { approve: true }), (r) => r.status === 401)
expect('participante muda os ajustes', await call(r2, 'PATCH', `/v1/clubs/${listedClub}`, { listed: false }), denied)
expect('estranho mexe na fila de livros', await call(r2, 'PUT', `/v1/clubs/${listedClub}/books/upcoming`, { books: [] }), denied)
expect('estranho começa o próximo livro', await call(r2, 'POST', `/v1/clubs/${listedClub}/books/next`, { chapters: 5, stages: sondaStages }), denied)
expect('capa de origem desconhecida na fila', await call(h2, 'PUT', `/v1/clubs/${listedClub}/books/upcoming`, { books: [{ title: 'X', coverUrl: 'https://golpe.example/c.jpg' }] }), (r) => r.code === 'CLUB_BOOKS_INVALID')
const approved = await call(adm, 'POST', `/v1/admin/clubs/${listedClub}/listing`, { approve: true })
expect('revisão aprova pelo backoffice', { status: approved.status }, () => approved.status === 204 && sql(`select listing from club where id = '${listedClub}'`) === 'listed')
const card = (await call(r2, 'GET', `/v1/clubs/${listedClub}/public`)).data ?? {}
expect('cartão público sem conversa nem participantes', { status: 200 }, () => card.name === `Aberto ${findTag}` && !('people' in card) && !('stages' in card) && !('book' in card && card.book && 'links' in card.book))
expect('busca com curinga do banco', await call(r2, 'GET', '/v1/clubs/discover?q=%25'), (r) => r.status === 200 && !(r.data ?? []).some((c) => c.id === listedClub))
const joined2 = await call(r2, 'POST', `/v1/clubs/${listedClub}/join`, {})
expect('clube aberto: entra na hora', { status: joined2.status }, () => joined2.data?.membership === 'active')
expect('participante pede de novo a revisão', await call(r2, 'PATCH', `/v1/clubs/${listedClub}`, { name: 'Clube tomado' }), (r) => r.code === 'CLUB_OWNER_ONLY')
await call(h2, 'PATCH', `/v1/clubs/${listedClub}`, { about: 'Agora com outro texto' })
expect('mudar o sobre tira da busca até nova revisão', { status: 200 }, () => sql(`select listing from club where id = '${listedClub}'`) === 'pending')
const seenAfter = await seen()
expect('fora da busca enquanto espera a nova revisão', { status: 200 }, () => !seenAfter)
expect('entrada local por túnel (repasse)', await call(null, 'POST', '/v1/admin/auth/dev', { email: 'admin@pinha.local' }, { 'x-forwarded-for': '203.0.113.9' }), (r) => r.status === 403)

console.log(results.join('\n'))
console.log(failed ? `\n${failed} sonda(s) falharam` : '\ntodas as sondas barradas como deviam')
process.exit(failed ? 1 : 0)
