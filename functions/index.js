// El día y el horario se cuentan en la hora de Mony, no en la del servidor (UTC)
process.env.TZ = 'America/Mexico_City'

import { randomBytes } from 'node:crypto'
import { logger } from 'firebase-functions'
import { defineSecret, defineString } from 'firebase-functions/params'
import { setGlobalOptions } from 'firebase-functions/v2'
import { HttpsError, onCall } from 'firebase-functions/v2/https'
import { initializeApp } from 'firebase-admin/app'
import { getDatabase } from 'firebase-admin/database'
import { dateKey, resolveStoreState } from './shared/schedule.js'
import { saveUrl, updatePass } from './wallet.js'

initializeApp()
setGlobalOptions({ maxInstances: 5 })

const db = () => getDatabase()

// Google Wallet: la llave JSON de la cuenta de servicio y el Issuer ID (ver README)
const WALLET_KEY = defineSecret('WALLET_SA_KEY')
const WALLET_ISSUER = defineString('WALLET_ISSUER_ID', { default: '' })
const withWallet = { secrets: [WALLET_KEY] }

const walletConfig = () => {
  let key = null
  try {
    key = JSON.parse(WALLET_KEY.value() || 'null')
  } catch {
    key = null
  }
  const issuerId = WALLET_ISSUER.value()
  return issuerId && key?.private_key && key?.client_email ? { issuerId, key } : null
}

/** Si el cliente tiene el pase, se actualiza. Un error de Google no tumba el sello. */
const syncWallet = async (cardId, card, meta, premio) => {
  const wallet = card.wallet ? walletConfig() : null
  if (!wallet) return
  await updatePass({ ...wallet, cardId, card, meta, premio }).catch((error) => logger.error(error))
}
const DEFAULT_META = 10
const CARD_ID = /^[A-Za-z0-9_-]{22}$/

const normalizePhone = (value) => {
  const digits = String(value ?? '').replace(/\D/g, '')
  const local = digits.length > 10 && digits.startsWith('52') ? digits.slice(-10) : digits
  return local.length === 10 ? local : ''
}

const readConfig = async () => {
  const snap = await db().ref('store').get()
  const store = snap.val() ?? {}
  return {
    delivery: store.delivery ?? {},
    status: store.status ?? null,
    meta: Math.max(1, Number(store.loyalty?.meta) || DEFAULT_META),
    premio: store.loyalty?.premio ?? '',
  }
}

const publicCard = (card, meta) => ({
  sellos: card.sellos,
  meta,
  premioListo: card.sellos >= meta,
})

const checkCardId = (cardId) => {
  if (typeof cardId !== 'string' || !CARD_ID.test(cardId)) {
    throw new HttpsError('invalid-argument', 'Tarjeta no válida.')
  }
}

/**
 * Transacción sobre la tarjeta. `change` regresa la tarjeta nueva o un texto
 * con el motivo para no tocarla. La primera pasada puede llegar en null sin
 * que la tarjeta falte (caché vacía): se devuelve null y el servidor reintenta.
 */
const updateCard = async (cardId, change) => {
  let reason = null
  const result = await db()
    .ref(`loyalty/cards/${cardId}`)
    .transaction((card) => {
      reason = null
      if (card === null) return null
      const next = change({ sellos: 0, canjes: 0, ...card })
      if (typeof next === 'string') {
        reason = next
        return undefined
      }
      return next
    })
  const card = result.snapshot.val()
  if (!card) throw new HttpsError('not-found', 'Esa tarjeta ya no existe.')
  return { card, reason, committed: result.committed }
}

export const crearTarjeta = onCall(async ({ data }) => {
  const nombre = String(data?.nombre ?? '').trim().replace(/\s+/g, ' ')
  const telefono = normalizePhone(data?.telefono)
  if (!nombre || nombre.length > 40) {
    throw new HttpsError('invalid-argument', 'Escribe tu nombre (máximo 40 letras).')
  }
  if (!telefono) throw new HttpsError('invalid-argument', 'Escribe tu celular a 10 dígitos.')

  const existing = (await db().ref(`loyalty/byPhone/${telefono}`).get()).val()
  if (existing) return { cardId: existing, nueva: false }

  const { meta } = await readConfig()
  const cardId = randomBytes(16).toString('base64url')
  const card = { nombre, telefono, sellos: 0, canjes: 0, ultimoSello: '', creado: new Date().toISOString() }

  // La tarjeta se escribe antes de apartar el teléfono: así nunca hay un
  // teléfono apuntando a una tarjeta que todavía no existe.
  await db().ref().update({
    [`loyalty/cards/${cardId}`]: card,
    [`loyaltyPublic/${cardId}`]: publicCard(card, meta),
  })

  const claim = await db()
    .ref(`loyalty/byPhone/${telefono}`)
    .transaction((current) => current ?? cardId)
  const owner = claim.snapshot.val()

  if (owner !== cardId) {
    // Dos registros con el mismo teléfono al mismo tiempo: gana el primero
    await db().ref().update({ [`loyalty/cards/${cardId}`]: null, [`loyaltyPublic/${cardId}`]: null })
    return { cardId: owner, nueva: false }
  }
  return { cardId, nueva: true }
})

export const agregarSello = onCall(withWallet, async ({ data }) => {
  const cardId = data?.cardId
  checkCardId(cardId)

  const { delivery, status, meta, premio } = await readConfig()
  const now = new Date()
  if (!resolveStoreState(delivery, status, now).isOpen) {
    throw new HttpsError('failed-precondition', 'La tienda está cerrada. Los sellos se dan en horario.')
  }

  const today = dateKey(now)
  const { card, reason } = await updateCard(cardId, (card) => {
    if (card.ultimoSello === today) return 'hoy'
    if (card.sellos >= meta) return 'lleno'
    return { ...card, sellos: card.sellos + 1, ultimoSello: today }
  })

  const result = { ...publicCard(card, meta), premio, nombre: card.nombre }
  if (reason) return { ...result, agregado: false, motivo: reason }

  await Promise.all([
    db().ref(`loyalty/log/${today}`).push({ cardId, nombre: card.nombre, hora: now.toTimeString().slice(0, 5) }),
    db().ref(`loyaltyPublic/${cardId}`).set(publicCard(card, meta)),
    syncWallet(cardId, card, meta, premio),
  ])
  return { ...result, agregado: true }
})

const ACCIONES = {
  sumar: (meta) => (card) => ({ ...card, sellos: Math.min(meta, card.sellos + 1) }),
  restar: () => (card) => ({ ...card, sellos: Math.max(0, card.sellos - 1) }),
  canjear: (meta) => (card) =>
    card.sellos < meta ? 'incompleta' : { ...card, sellos: 0, canjes: card.canjes + 1 },
}

export const ajustarTarjeta = onCall(withWallet, async ({ data, auth }) => {
  if (!auth) throw new HttpsError('unauthenticated', 'Inicia sesión en el panel.')

  const { cardId, accion, fecha, logId } = data ?? {}
  checkCardId(cardId)
  const { meta, premio } = await readConfig()

  let change = ACCIONES[accion]?.(meta)
  let logRef = null

  if (accion === 'borrarSello') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha ?? '') || !/^[A-Za-z0-9_-]+$/.test(logId ?? '')) {
      throw new HttpsError('invalid-argument', 'Sello no válido.')
    }
    logRef = db().ref(`loyalty/log/${fecha}/${logId}`)
    const entry = (await logRef.get()).val()
    if (entry?.cardId !== cardId) throw new HttpsError('not-found', 'Ese sello ya no existe.')
    change = ACCIONES.restar()
  }
  if (!change) throw new HttpsError('invalid-argument', 'Acción no válida.')

  const { card, reason } = await updateCard(cardId, change)
  if (reason === 'incompleta') {
    throw new HttpsError('failed-precondition', `Le faltan sellos: lleva ${card.sellos} de ${meta}.`)
  }

  await Promise.all([
    logRef?.remove(),
    db().ref(`loyaltyPublic/${cardId}`).set(publicCard(card, meta)),
    syncWallet(cardId, card, meta, premio),
  ])
  return publicCard(card, meta)
})

export const walletGoogle = onCall(withWallet, async ({ data }) => {
  const cardId = data?.cardId
  checkCardId(cardId)
  const wallet = walletConfig()
  if (!wallet) throw new HttpsError('failed-precondition', 'Google Wallet todavía no está listo.')

  const card = (await db().ref(`loyalty/cards/${cardId}`).get()).val()
  if (!card) throw new HttpsError('not-found', 'Esa tarjeta ya no existe.')

  const { meta, premio } = await readConfig()
  await db().ref(`loyalty/cards/${cardId}/wallet`).set(true)
  return { url: saveUrl({ ...wallet, cardId, card, meta, premio }) }
})
