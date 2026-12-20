// src/components/StampScreen/StampScreen.jsx
//
// /sello (el QR y la etiqueta NFC del puesto) agrega un sello.
// /tarjeta solo muestra la tarjeta.
import { useCallback, useEffect, useRef, useState } from 'react'
import Button from '../ui/Button'
import { cn } from '../../lib/format'
import { normalizePhone } from '../../lib/whatsapp'
import { callFunction, listenToLoyaltyConfig, listenToPublicCard } from '../../lib/firebase'
import { isIos } from '../../lib/pwa'

const CARD_KEY = 'bm.sellos.card'

const readCardId = () => {
  // El pase de Google Wallet abre /tarjeta?c=<id>, quizá en otro navegador
  const fromLink = new URLSearchParams(window.location.search).get('c')
  if (/^[A-Za-z0-9_-]{22}$/.test(fromLink ?? '')) {
    writeCardId(fromLink)
    return fromLink
  }
  try {
    return window.localStorage.getItem(CARD_KEY) ?? ''
  } catch {
    return ''
  }
}

const writeCardId = (id) => {
  try {
    if (id) window.localStorage.setItem(CARD_KEY, id)
    else window.localStorage.removeItem(CARD_KEY)
  } catch {
    /* sin almacenamiento: tendrá que escribir su teléfono otra vez */
  }
}

const inputClass =
  'w-full rounded-2xl border-2 border-line bg-white px-4 py-3 text-sm font-semibold text-ink placeholder:font-medium placeholder:text-ink-faint focus:border-brand-400 focus:outline-none'

const labelClass = 'mb-1.5 block text-xs font-extrabold uppercase tracking-wide text-ink-faint'

const Stamps = ({ sellos, meta }) => (
  <ol className="mx-auto grid max-w-xs grid-cols-5 gap-2.5" aria-label={`${sellos} de ${meta} sellos`}>
    {Array.from({ length: meta }, (_, index) => (
      <li
        key={index}
        className={cn(
          'grid aspect-square place-items-center rounded-full border-2 text-xl',
          index < sellos
            ? 'border-brand-600 bg-brand-500 shadow-glow'
            : 'border-dashed border-brand-200 bg-white text-xs font-extrabold text-brand-200',
        )}
      >
        {index < sellos ? '🍿' : index + 1}
      </li>
    ))}
  </ol>
)

const SignUp = ({ busy, error, onSubmit }) => {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [localError, setLocalError] = useState('')

  const submit = (event) => {
    event.preventDefault()
    const validPhone = normalizePhone(phone)
    if (!name.trim()) return setLocalError('Escribe tu nombre')
    if (!validPhone) return setLocalError('Escribe tu celular a 10 dígitos')
    setLocalError('')
    onSubmit(name.trim(), validPhone)
  }

  return (
    <form onSubmit={submit} className="space-y-3 rounded-3xl border-2 border-line bg-white p-5">
      <h2 className="font-display text-xl font-extrabold text-ink">Tu tarjeta de sellos</h2>
      <p className="text-sm font-semibold text-ink-soft">
        Un sello por visita. Junta los sellos y llévate tu premio.
      </p>
      <div>
        <label htmlFor="stamp-name" className={labelClass}>
          Tu nombre
        </label>
        <input
          id="stamp-name"
          autoComplete="given-name"
          maxLength={40}
          value={name}
          onChange={(event) => setName(event.target.value)}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor="stamp-phone" className={labelClass}>
          Tu celular (10 dígitos)
        </label>
        <input
          id="stamp-phone"
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          placeholder="55 1234 5678"
          className={inputClass}
        />
      </div>
      {(localError || error) && (
        <p role="alert" className="text-xs font-bold text-chili-600">
          {localError || error}
        </p>
      )}
      <Button type="submit" size="lg" full disabled={busy}>
        {busy ? 'Un momento…' : 'Crear mi tarjeta'}
      </Button>
    </form>
  )
}

const StampScreen = () => {
  const stamping = window.location.pathname.startsWith('/sello')
  const [cardId, setCardId] = useState(readCardId)
  const [config, setConfig] = useState(null)
  const [card, setCard] = useState(null)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [walletBusy, setWalletBusy] = useState(false)
  const started = useRef(false)

  useEffect(() => listenToLoyaltyConfig(setConfig), [])

  useEffect(() => {
    if (!cardId) return undefined
    return listenToPublicCard(cardId, setCard)
  }, [cardId])

  const forget = useCallback(() => {
    writeCardId('')
    setCardId('')
    setCard(null)
    setResult(null)
  }, [])

  const stamp = useCallback(async (id) => {
    setBusy(true)
    setError('')
    try {
      setResult(await callFunction('agregarSello', { cardId: id }))
    } catch (failure) {
      if (failure.code === 'functions/not-found') forget()
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }, [forget])

  // Una sola vez por visita (StrictMode corre los efectos dos veces en desarrollo)
  useEffect(() => {
    if (!stamping || !cardId || started.current) return
    started.current = true
    stamp(cardId)
  }, [stamping, cardId, stamp])

  const signUp = async (nombre, telefono) => {
    setBusy(true)
    setError('')
    try {
      const { cardId: id } = await callFunction('crearTarjeta', { nombre, telefono })
      writeCardId(id)
      started.current = true
      setCardId(id)
      if (stamping) await stamp(id)
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  const addToWallet = async () => {
    setWalletBusy(true)
    setError('')
    try {
      const { url } = await callFunction('walletGoogle', { cardId })
      window.location.assign(url)
    } catch (failure) {
      setError(failure.message)
      setWalletBusy(false)
    }
  }

  const meta = Number(config?.meta) || card?.meta || result?.meta || 10
  const sellos = card?.sellos ?? result?.sellos ?? 0
  const ready = sellos >= meta
  const premio = config?.premio || result?.premio

  let title = 'Tu tarjeta'
  let subtitle = `Llevas ${sellos} de ${meta} sellos`
  if (ready) {
    title = '¡Premio listo!'
    subtitle = 'Enséñale esto a Mony'
  } else if (result?.agregado) {
    title = '¡Sello agregado!'
    subtitle = `${sellos}/${meta}`
  } else if (result?.motivo === 'hoy') {
    title = 'Ya tienes tu sello de hoy'
    subtitle = `${sellos}/${meta} · Vuelve mañana por otro`
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col bg-cream-deep">
      <header className="bg-linear-to-b from-brand-500 to-brand-600 px-5 pb-6 pt-[max(1rem,env(safe-area-inset-top))] text-center">
        <a href="/" aria-label="Ir al menú">
          <img src="/logo-header.svg" alt="Botanas Mony" className="mx-auto h-16 w-auto" />
        </a>
      </header>

      <main className="flex-1 space-y-4 px-4 py-5">
        {!cardId ? (
          <SignUp busy={busy} error={error} onSubmit={signUp} />
        ) : (
          <section
            className={cn(
              'rounded-3xl border-2 bg-white p-5 text-center',
              ready ? 'border-lima-500' : 'border-line',
            )}
          >
            {busy && !result ? (
              <p className="py-10 text-sm font-semibold text-ink-soft">Poniendo tu sello…</p>
            ) : (
              <>
                <h1
                  aria-live="polite"
                  className={cn(
                    'font-display text-3xl font-extrabold',
                    ready ? 'text-lima-600' : 'text-ink',
                  )}
                >
                  {title}
                </h1>
                <p className="mt-1 font-display text-lg font-bold text-brand-700">{subtitle}</p>
                {result?.nombre && (
                  <p className="mt-1 text-sm font-semibold text-ink-soft">{result.nombre}</p>
                )}
                <div className="mt-5">
                  <Stamps sellos={Math.min(sellos, meta)} meta={meta} />
                </div>
                {premio && (
                  <p className="mt-5 rounded-2xl bg-brand-50 px-4 py-3 text-sm font-extrabold text-brand-900">
                    🎁 Premio: {premio}
                  </p>
                )}
                {error && (
                  <p role="alert" className="mt-4 text-sm font-bold text-chili-600">
                    {error}
                  </p>
                )}
              </>
            )}
          </section>
        )}

        <p className="text-center text-xs font-semibold text-ink-faint">
          1 sello por día al escanear el QR o tocar la etiqueta en el puesto.
        </p>

        <div className="space-y-2">
          <Button variant="secondary" full onClick={() => window.location.assign('/')}>
            🍿 Ver el menú
          </Button>
          {cardId && !isIos() && (
            <Button variant="secondary" full onClick={addToWallet} disabled={walletBusy}>
              {walletBusy ? 'Un momento…' : 'Agregar a Google Wallet'}
            </Button>
          )}
          {cardId && (
            <Button variant="ghost" full onClick={forget}>
              Esta no es mi tarjeta
            </Button>
          )}
        </div>
      </main>
    </div>
  )
}

export default StampScreen
