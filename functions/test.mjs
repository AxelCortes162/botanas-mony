// Pruebas contra los emuladores: npm run test:sellos (desde la raíz)
process.env.TZ = 'America/Mexico_City'

import assert from 'node:assert/strict'
import { createVerify, generateKeyPairSync } from 'node:crypto'
import { initializeApp } from 'firebase-admin/app'
import { getDatabase } from 'firebase-admin/database'
import { dateKey } from './shared/schedule.js'
import { saveUrl, updatePass } from './wallet.js'

const PROJECT = 'demo-botanas'
const NS = PROJECT
const FN = `http://127.0.0.1:5001/${PROJECT}/us-central1`
const DB_REST = 'http://127.0.0.1:9000'

initializeApp({ projectId: PROJECT, databaseURL: `http://127.0.0.1:9000?ns=${NS}` })
const db = getDatabase()
const today = dateKey(new Date())

const call = async (name, data, token) => {
  const res = await fetch(`${FN}/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify({ data }),
  })
  const json = await res.json()
  if (json.error) throw Object.assign(new Error(json.error.message), { status: json.error.status })
  return json.result
}

const rejects = async (promise, status) => {
  await assert.rejects(promise, (error) => error.status === status)
}

const setOpen = (isOpen) => db.ref('store/status').set({ date: today, isOpen, lastUpdated: 'test' })
const card = async (id) => (await db.ref(`loyalty/cards/${id}`).get()).val()
const pub = async (id) => (await db.ref(`loyaltyPublic/${id}`).get()).val()
const logOf = async (id) =>
  Object.entries((await db.ref(`loyalty/log/${today}`).get()).val() ?? {}).filter(([, e]) => e?.cardId === id)

const signup = await fetch(
  'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake',
  { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'mony@test.com', password: 'secreto123', returnSecureToken: true }) },
).then((r) => r.json())
const admin = signup.idToken

await db.ref().set({ store: { loyalty: { meta: 3, premio: 'Botana chica gratis' } } })

const step = async (name, fn) => {
  await fn()
  console.log(`✓ ${name}`)
}

let ana, beto

await step('crear tarjeta', async () => {
  const res = await call('crearTarjeta', { nombre: ' Ana  López ', telefono: '55 1234 5678' })
  assert.equal(res.nueva, true)
  assert.match(res.cardId, /^[A-Za-z0-9_-]{22}$/)
  ana = res.cardId
  assert.equal((await card(ana)).nombre, 'Ana López')
  assert.equal((await db.ref('loyalty/byPhone/5512345678').get()).val(), ana)
})

await step('teléfono repetido regresa la misma tarjeta', async () => {
  const res = await call('crearTarjeta', { nombre: 'Otra', telefono: '+52 55-1234-5678' })
  assert.deepEqual(res, { cardId: ana, nueva: false })
  assert.equal(Object.keys((await db.ref('loyalty/cards').get()).val()).length, 1)
})

await step('datos inválidos rechazados', async () => {
  await rejects(call('crearTarjeta', { nombre: 'Ana', telefono: '123' }), 'INVALID_ARGUMENT')
  await rejects(call('crearTarjeta', { nombre: '', telefono: '5512345678' }), 'INVALID_ARGUMENT')
  await rejects(call('agregarSello', { cardId: 'x' }), 'INVALID_ARGUMENT')
})

await step('primer sello', async () => {
  await setOpen(true)
  const res = await call('agregarSello', { cardId: ana })
  assert.equal(res.agregado, true)
  assert.equal(res.sellos, 1)
  assert.equal(res.meta, 3)
  assert.equal((await card(ana)).ultimoSello, today)
  assert.deepEqual(await pub(ana), { sellos: 1, meta: 3, premioListo: false })
  assert.equal((await logOf(ana)).length, 1)
})

await step('segundo sello el mismo día rechazado', async () => {
  const res = await call('agregarSello', { cardId: ana })
  assert.equal(res.agregado, false)
  assert.equal(res.motivo, 'hoy')
  assert.equal((await card(ana)).sellos, 1)
  assert.equal((await logOf(ana)).length, 1)
})

await step('sello fuera de horario rechazado', async () => {
  beto = (await call('crearTarjeta', { nombre: 'Beto', telefono: '5598765432' })).cardId
  await setOpen(false)
  await rejects(call('agregarSello', { cardId: beto }), 'FAILED_PRECONDITION')
  assert.equal((await card(beto)).sellos, 0)
})

await step('tarjeta inexistente', async () => {
  await setOpen(true)
  await rejects(call('agregarSello', { cardId: 'A'.repeat(22) }), 'NOT_FOUND')
})

await step('premio listo y canje', async () => {
  await db.ref(`loyalty/cards/${ana}`).update({ sellos: 2, ultimoSello: '2000-01-01' })
  const res = await call('agregarSello', { cardId: ana })
  assert.equal(res.premioListo, true)
  assert.equal(res.premio, 'Botana chica gratis')

  await db.ref(`loyalty/cards/${ana}/ultimoSello`).set('2000-01-01')
  const full = await call('agregarSello', { cardId: ana })
  assert.equal(full.agregado, false)
  assert.equal(full.motivo, 'lleno')
  assert.equal((await card(ana)).sellos, 3)

  await rejects(call('ajustarTarjeta', { cardId: ana, accion: 'canjear' }), 'UNAUTHENTICATED')
  const after = await call('ajustarTarjeta', { cardId: ana, accion: 'canjear' }, admin)
  assert.deepEqual(after, { sellos: 0, meta: 3, premioListo: false })
  assert.equal((await card(ana)).canjes, 1)
  assert.deepEqual(await pub(ana), after)
  await rejects(call('ajustarTarjeta', { cardId: ana, accion: 'canjear' }, admin), 'FAILED_PRECONDITION')
})

await step('borrar un sello desde el panel', async () => {
  await call('agregarSello', { cardId: beto })
  const [[logId]] = await logOf(beto)
  await rejects(call('ajustarTarjeta', { cardId: ana, accion: 'borrarSello', fecha: today, logId }, admin), 'NOT_FOUND')
  const res = await call('ajustarTarjeta', { cardId: beto, accion: 'borrarSello', fecha: today, logId }, admin)
  assert.equal(res.sellos, 0)
  assert.equal((await logOf(beto)).length, 0)
})

await step('ajuste manual +1 / -1', async () => {
  assert.equal((await call('ajustarTarjeta', { cardId: beto, accion: 'restar' }, admin)).sellos, 0)
  assert.equal((await call('ajustarTarjeta', { cardId: beto, accion: 'sumar' }, admin)).sellos, 1)
  assert.equal((await pub(beto)).sellos, 1)
})

await step('reglas de la base', async () => {
  // Las reglas solo se cargan en la base por defecto; para los permisos no hacen falta datos
  const status = async (path, init, auth = '') =>
    (await fetch(`${DB_REST}/${path}.json?ns=${PROJECT}-default-rtdb${auth && `&auth=${auth}`}`, init)).status
  const put = { method: 'PUT', body: '{"sellos":99}' }
  assert.equal(await status('loyalty/cards'), 401)
  assert.equal(await status('loyaltyPublic'), 401)
  assert.equal(await status(`loyaltyPublic/${ana}`), 200)
  assert.equal(await status('store/loyalty'), 200)
  assert.equal(await status(`loyaltyPublic/${ana}`, put), 401)
  assert.equal(await status(`loyaltyPublic/${ana}`, put, admin), 401)
  assert.equal(await status('loyalty/cards', undefined, admin), 200)
})

await step('Google Wallet sin configurar', async () => {
  await rejects(call('walletGoogle', { cardId: ana }), 'FAILED_PRECONDITION')
  assert.equal((await card(ana)).wallet, undefined)
})

await step('Google Wallet: link firmado y actualización', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const key = { client_email: 'wallet@test.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }
  const pass = { key, issuerId: '338800', cardId: ana, card: { nombre: 'Ana', sellos: 3 }, meta: 3, premio: 'Botana chica gratis' }

  const token = saveUrl(pass).replace('https://pay.google.com/gp/v/save/', '')
  const [header, body, signature] = token.split('.')
  assert.ok(createVerify('RSA-SHA256').update(`${header}.${body}`).verify(publicKey, signature, 'base64url'))
  const claims = JSON.parse(Buffer.from(body, 'base64url'))
  assert.equal(claims.typ, 'savetowallet')
  assert.equal(claims.payload.loyaltyClasses[0].id, '338800.sellos')
  const object = claims.payload.loyaltyObjects[0]
  assert.equal(object.id, `338800.${ana}`)
  assert.equal(object.loyaltyPoints.balance.string, '3/3')
  assert.equal(object.textModulesData[0].header, '¡Premio listo!')
  assert.ok(object.linksModuleData.uris[0].uri.endsWith(`/tarjeta?c=${ana}`))

  const realFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async (url, init) => {
    requests.push({ url, init })
    if (url.includes('oauth2')) return Response.json({ access_token: 'tok', expires_in: 3600 })
    return new Response('', { status: requests.length > 2 ? 404 : 200 })
  }
  try {
    await updatePass({ ...pass, card: { nombre: 'Ana', sellos: 1 } })
    await updatePass(pass) // 404: el cliente no guardó el pase, no es error
  } finally {
    globalThis.fetch = realFetch
  }
  assert.equal(requests.filter((r) => r.url.includes('oauth2')).length, 1)
  const patch = requests[1]
  assert.equal(patch.init.method, 'PATCH')
  assert.equal(patch.url, `https://walletobjects.googleapis.com/walletobjects/v1/loyaltyObject/338800.${ana}`)
  assert.equal(patch.init.headers.Authorization, 'Bearer tok')
  assert.equal(JSON.parse(patch.init.body).loyaltyPoints.balance.string, '1/3')
})

console.log('\nTodo bien ✅')
process.exit(0)
