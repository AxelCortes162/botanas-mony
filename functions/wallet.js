// Pase de lealtad de Google Wallet. Sin dependencias: el JWT se firma con node:crypto.
import { createSign } from 'node:crypto'

const SITE = 'https://botanasmony.vercel.app'
const API = 'https://walletobjects.googleapis.com/walletobjects/v1/loyaltyObject'
const SCOPE = 'https://www.googleapis.com/auth/wallet_object.issuer'

const base64url = (value) =>
  Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url')

export const signJwt = (claims, key) => {
  const unsigned = `${base64url({ alg: 'RS256', typ: 'JWT' })}.${base64url(claims)}`
  const signature = createSign('RSA-SHA256').update(unsigned).sign(key.private_key, 'base64url')
  return `${unsigned}.${signature}`
}

const passClass = (issuerId) => ({
  id: `${issuerId}.sellos`,
  issuerName: 'Botanas Mony',
  programName: 'Tarjeta de sellos',
  programLogo: { sourceUri: { uri: `${SITE}/icons/icon-512.png` } },
  hexBackgroundColor: '#ff6b00',
  countryCode: 'MX',
  reviewStatus: 'UNDER_REVIEW',
})

/** Lo que cambia con cada sello: se manda completo al crear y en cada PATCH. */
const passState = ({ card, meta, premio }) => {
  const sellos = Math.min(card.sellos ?? 0, meta)
  const ready = sellos >= meta
  return {
    loyaltyPoints: { label: 'Sellos', balance: { string: `${sellos}/${meta}` } },
    textModulesData: [
      ready
        ? { id: 'premio', header: '¡Premio listo!', body: `Enséñale esto a Mony${premio ? `: ${premio}` : ''}` }
        : { id: 'premio', header: 'Premio', body: premio || `Junta ${meta} sellos` },
    ],
  }
}

export const passObject = ({ issuerId, cardId, card, meta, premio }) => ({
  id: `${issuerId}.${cardId}`,
  classId: `${issuerId}.sellos`,
  state: 'ACTIVE',
  accountName: card.nombre,
  linksModuleData: {
    uris: [{ id: 'tarjeta', uri: `${SITE}/tarjeta?c=${cardId}`, description: 'Ver mi tarjeta' }],
  },
  ...passState({ card, meta, premio }),
})

/** Link "Agregar a Google Wallet". La clase va incluida: Google la crea si no existe. */
export const saveUrl = ({ key, issuerId, ...pass }) => {
  const token = signJwt(
    {
      iss: key.client_email,
      aud: 'google',
      typ: 'savetowallet',
      iat: Math.floor(Date.now() / 1000),
      origins: [SITE],
      payload: {
        loyaltyClasses: [passClass(issuerId)],
        loyaltyObjects: [passObject({ issuerId, ...pass })],
      },
    },
    key,
  )
  return `https://pay.google.com/gp/v/save/${token}`
}

let cachedToken = { value: '', expires: 0 }

const accessToken = async (key) => {
  if (cachedToken.expires > Date.now() + 60_000) return cachedToken.value
  const now = Math.floor(Date.now() / 1000)
  const assertion = signJwt(
    { iss: key.client_email, scope: SCOPE, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 },
    key,
  )
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  })
  const json = await res.json()
  if (!res.ok) throw new Error(`Token de Google: ${json.error_description ?? res.status}`)
  cachedToken = { value: json.access_token, expires: Date.now() + json.expires_in * 1000 }
  return cachedToken.value
}

/** Actualiza el pase en el celular. 404 = generó el link pero no lo guardó: se ignora. */
export const updatePass = async ({ key, issuerId, cardId, ...pass }) => {
  const res = await fetch(`${API}/${issuerId}.${cardId}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${await accessToken(key)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(passState(pass)),
  })
  if (!res.ok && res.status !== 404) throw new Error(`Google Wallet ${res.status}: ${await res.text()}`)
}
