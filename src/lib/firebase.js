// src/lib/firebase.js
import { initializeApp } from 'firebase/app'
import { getDatabase, ref, set, onValue, connectDatabaseEmulator } from 'firebase/database'
import {
  getAuth,
  signInWithEmailAndPassword,
  signOut as fbSignOut,
  onAuthStateChanged as fbOnAuthStateChanged,
  connectAuthEmulator,
} from 'firebase/auth'

// La config de Firebase es pública por diseño: la seguridad real vive en
// database.rules.json (solo un usuario autenticado puede escribir).
// Aun así se puede sobreescribir por entorno para separar dev / producción.
const env = import.meta.env

const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY ?? 'AIzaSyAsvhj1JKzPR-DcC0U8Z5MyvZFrihHJtuA',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN ?? 'botanas-mony-ca4d0.firebaseapp.com',
  databaseURL:
    env.VITE_FIREBASE_DATABASE_URL ?? 'https://botanas-mony-ca4d0-default-rtdb.firebaseio.com',
  projectId: env.VITE_FIREBASE_PROJECT_ID ?? 'botanas-mony-ca4d0',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET ?? 'botanas-mony-ca4d0.firebasestorage.app',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? '972334705995',
  appId: env.VITE_FIREBASE_APP_ID ?? '1:972334705995:web:a956c8a11ad2dd2d960cce',
}

// VITE_EMULATORS=1 en .env.local para probar contra `npm run emulators`
const useEmulators = Boolean(env.VITE_EMULATORS)

let app = null
let database = null
let auth = null

try {
  app = initializeApp(firebaseConfig)
  database = getDatabase(app)
  auth = getAuth(app)
  if (useEmulators) {
    connectDatabaseEmulator(database, '127.0.0.1', 9000)
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  }
} catch (error) {
  console.warn('[Firebase] No se pudo inicializar:', error)
}

export const isFirebaseReady = () => database !== null

const PATHS = {
  status: 'store/status',
  products: 'store/products',
  delivery: 'store/delivery',
  ingredients: 'store/ingredients',
  loyalty: 'store/loyalty',
}

/** Escribe en la base y devuelve una promesa que nunca revienta la UI. */
const safeSet = async (path, data) => {
  if (!database) {
    return { ok: false, error: 'Sin conexión con el servidor' }
  }
  try {
    await set(ref(database, path), data)
    return { ok: true }
  } catch (error) {
    console.warn(`[Firebase] Error al escribir en ${path}:`, error)
    return { ok: false, error: error?.message ?? 'No se pudo guardar' }
  }
}

/** Suscripción segura. Devuelve siempre una función para cancelarla. */
const safeListen = (path, callback) => {
  if (!database) return () => {}
  try {
    return onValue(
      ref(database, path),
      (snapshot) => callback(snapshot.val()),
      (error) => console.warn(`[Firebase] Error al leer ${path}:`, error),
    )
  } catch (error) {
    console.warn(`[Firebase] No se pudo suscribir a ${path}:`, error)
    return () => {}
  }
}

/* ------------------------------- Escrituras ------------------------------ */

/**
 * Ajuste manual del día (abrir/cerrar, activar recoger o envío fuera de lo
 * que dicta el horario automático). Se guarda con la fecha para que caduque
 * solo: mañana vuelve a mandar el horario.
 *
 * Las claves en `undefined` se omiten, y así el campo vuelve a "automático".
 */
export const saveDayOverride = (override) => {
  const payload = { date: override.date, lastUpdated: new Date().toISOString() }
  if (typeof override.isOpen === 'boolean') payload.isOpen = override.isOpen
  if (typeof override.pickup === 'boolean') payload.pickup = override.pickup
  if (typeof override.delivery === 'boolean') payload.delivery = override.delivery
  return safeSet(PATHS.status, payload)
}

export const saveProducts = (products) => {
  const productsObj = {}
  products.forEach((product) => {
    productsObj[product.id] = product
  })
  return safeSet(PATHS.products, productsObj)
}

export const saveDeliveryConfig = (config) => safeSet(PATHS.delivery, config)

export const saveIngredients = (ingredients) => safeSet(PATHS.ingredients, ingredients)

/* ------------------------------- Lecturas -------------------------------- */

export const listenToStoreStatus = (callback) => safeListen(PATHS.status, callback)

export const listenToProducts = (callback) =>
  safeListen(PATHS.products, (data) => {
    if (!data) return callback(null)

    // OJO: los productos se guardan con el id como clave ("1".."9"). Realtime
    // Database convierte esos nodos en un ARRAY con huecos (el índice 0 llega
    // como null), así que hay que filtrar antes de ordenar o revienta el
    // listener entero y el menú se queda congelado en los datos locales.
    const list = Object.values(data)
      .filter((product) => product && typeof product === 'object' && product.id != null)
      .sort((a, b) => a.id - b.id)

    callback(list.length > 0 ? list : null)
  })

export const listenToDeliveryConfig = (callback) => safeListen(PATHS.delivery, callback)

export const listenToIngredients = (callback) =>
  safeListen(PATHS.ingredients, (data) => {
    if (!data) return callback(null)
    const list = (Array.isArray(data) ? data : Object.values(data)).filter(
      (item) => typeof item === 'string' && item.length > 0,
    )
    callback(list.length > 0 ? list : null)
  })

/** Estado real de la conexión con el servidor (se actualiza en vivo). */
export const listenToConnection = (callback) => {
  if (!database) {
    callback(false)
    return () => {}
  }
  try {
    return onValue(ref(database, '.info/connected'), (snapshot) => callback(Boolean(snapshot.val())))
  } catch {
    callback(false)
    return () => {}
  }
}

/* -------------------------------- Sellos --------------------------------- */

export const saveLoyaltyConfig = (config) => safeSet(PATHS.loyalty, config)

export const listenToLoyaltyConfig = (callback) => safeListen(PATHS.loyalty, callback)

export const listenToPublicCard = (cardId, callback) => safeListen(`loyaltyPublic/${cardId}`, callback)

/** Solo admin. Las claves son aleatorias, pero se filtran los null por si acaso. */
export const listenToCards = (callback) =>
  safeListen('loyalty/cards', (data) =>
    callback(
      Object.entries(data ?? {})
        .filter(([, card]) => card && typeof card === 'object')
        .map(([id, card]) => ({ id, ...card })),
    ),
  )

export const listenToStampLog = (fecha, callback) =>
  safeListen(`loyalty/log/${fecha}`, (data) =>
    callback(
      Object.entries(data ?? {})
        .filter(([, entry]) => entry && typeof entry === 'object')
        .map(([id, entry]) => ({ id, ...entry }))
        .sort((a, b) => b.hora.localeCompare(a.hora)),
    ),
  )

// Las funciones se cargan hasta que se usan: el menú no las necesita.
let functionsPromise = null

/** Llama una Cloud Function. Los errores traen un mensaje listo para mostrar. */
export const callFunction = async (name, data) => {
  if (!app) throw new Error('Sin conexión con el servidor')
  functionsPromise ??= import('firebase/functions').then((mod) => {
    const functions = mod.getFunctions(app)
    if (useEmulators) mod.connectFunctionsEmulator(functions, '127.0.0.1', 5001)
    return { functions, httpsCallable: mod.httpsCallable }
  })
  const { functions, httpsCallable } = await functionsPromise
  try {
    return (await httpsCallable(functions, name)(data)).data
  } catch (error) {
    const offline = ['functions/internal', 'functions/unavailable', 'functions/deadline-exceeded']
    throw Object.assign(
      new Error(offline.includes(error.code) ? 'No se pudo conectar. Revisa tu internet e intenta de nuevo.' : error.message),
      { code: error.code },
    )
  }
}

/* ----------------------------- Autenticación ----------------------------- */

const AUTH_ERRORS = {
  'auth/invalid-email': 'El correo no es válido',
  'auth/invalid-credential': 'Correo o contraseña incorrectos',
  'auth/wrong-password': 'Correo o contraseña incorrectos',
  'auth/user-not-found': 'Correo o contraseña incorrectos',
  'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos',
  'auth/network-request-failed': 'Sin conexión a internet',
  'auth/operation-not-allowed': 'Falta activar el acceso por correo en Firebase',
}

export const signIn = async (email, password) => {
  if (!auth) return { ok: false, error: 'Sin conexión con el servidor' }
  try {
    await signInWithEmailAndPassword(auth, email.trim(), password)
    return { ok: true }
  } catch (error) {
    return { ok: false, error: AUTH_ERRORS[error?.code] ?? 'No se pudo iniciar sesión' }
  }
}

export const signOut = async () => {
  if (!auth) return { ok: true }
  try {
    await fbSignOut(auth)
    return { ok: true }
  } catch (error) {
    console.warn('[Firebase] Error al cerrar sesión:', error)
    return { ok: false, error: 'No se pudo cerrar la sesión' }
  }
}

export const onAuthChange = (callback) => {
  if (!auth) {
    callback(null)
    return () => {}
  }
  return fbOnAuthStateChanged(auth, callback)
}
