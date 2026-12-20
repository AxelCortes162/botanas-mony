// src/components/AdminModal/LoyaltyTab.jsx
import { useEffect, useMemo, useState } from 'react'
import Button from '../ui/Button'
import StaleNotice from './StaleNotice'
import { useDraft } from '../../hooks/useDraft'
import { useToast } from '../../context/ToastContext'
import { normalize } from '../../lib/format'
import { dateKey } from '../../lib/schedule'
import {
  callFunction,
  listenToCards,
  listenToLoyaltyConfig,
  listenToStampLog,
  saveLoyaltyConfig,
} from '../../lib/firebase'

const DEFAULT_CONFIG = { meta: 10, premio: '' }

const inputClass =
  'w-full rounded-2xl border-2 border-line bg-white px-4 py-3 text-sm font-semibold text-ink focus:border-brand-400 focus:outline-none'

const labelClass = 'mb-1.5 block text-xs font-extrabold uppercase tracking-wide text-ink-faint'

const Section = ({ title, children }) => (
  <section className="rounded-2xl border-2 border-line bg-white p-4">
    <h3 className={labelClass}>{title}</h3>
    {children}
  </section>
)

const SmallButton = ({ children, ...props }) => (
  <button
    type="button"
    className="no-tap-highlight rounded-full border-2 border-line bg-white px-3 py-1.5 text-xs font-extrabold text-ink transition hover:border-brand-300 active:scale-95 disabled:opacity-40"
    {...props}
  >
    {children}
  </button>
)

const LoyaltyTab = () => {
  const { toast, confirm } = useToast()
  const [config, setConfig] = useState(DEFAULT_CONFIG)
  const [cards, setCards] = useState([])
  const [query, setQuery] = useState('')
  const [fecha, setFecha] = useState(() => dateKey())
  const [log, setLog] = useState([])
  const [busy, setBusy] = useState('')
  const [saving, setSaving] = useState(false)

  const { draft, update, markSaved, discard, dirty, stale } = useDraft(config)

  useEffect(() => listenToLoyaltyConfig((data) => setConfig({ ...DEFAULT_CONFIG, ...data })), [])
  useEffect(() => listenToCards(setCards), [])
  useEffect(() => listenToStampLog(fecha, setLog), [fecha])

  const meta = Number(config.meta) || DEFAULT_CONFIG.meta
  const byId = useMemo(() => Object.fromEntries(cards.map((card) => [card.id, card])), [cards])

  const found = useMemo(() => {
    const needle = normalize(query.trim())
    if (!needle) return []
    const digits = query.replace(/\D/g, '')
    return cards
      .filter(
        (card) =>
          normalize(card.nombre).includes(needle) || (digits && card.telefono?.includes(digits)),
      )
      .sort((a, b) => a.nombre.localeCompare(b.nombre))
      .slice(0, 20)
  }, [cards, query])

  const run = async (key, data, message) => {
    setBusy(key)
    try {
      await callFunction('ajustarTarjeta', data)
      toast(message, 'success')
    } catch (failure) {
      toast(failure.message, 'error', 4000)
    } finally {
      setBusy('')
    }
  }

  const redeem = async (card) => {
    const ok = await confirm({
      title: `¿Canjear el premio de ${card.nombre}?`,
      message: 'Sus sellos regresan a 0.',
      confirmText: 'Sí, canjear',
    })
    if (ok) run(`canjear-${card.id}`, { cardId: card.id, accion: 'canjear' }, '🎁 Premio canjeado')
  }

  const removeStamp = async (entry) => {
    const ok = await confirm({
      title: `¿Borrar el sello de ${entry.nombre}?`,
      message: `Se le resta 1 sello (${entry.hora}).`,
      confirmText: 'Sí, borrar',
      danger: true,
    })
    if (ok) {
      run(
        `log-${entry.id}`,
        { cardId: entry.cardId, accion: 'borrarSello', fecha, logId: entry.id },
        'Sello borrado',
      )
    }
  }

  const saveConfig = async () => {
    setSaving(true)
    const next = { meta: Math.min(50, Math.max(1, Number(draft.meta) || 10)), premio: draft.premio.trim() }
    const result = await saveLoyaltyConfig(next)
    if (result.ok) {
      markSaved()
      toast('Tarjeta de sellos guardada', 'success')
    } else {
      toast(result.error, 'error', 4000)
    }
    setSaving(false)
  }

  return (
    <div className="space-y-4">
      <Section title="🔎 Buscar cliente">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Nombre o teléfono"
          className={inputClass}
        />
        <p className="mt-1.5 text-[11px] font-semibold text-ink-faint">
          {cards.length} tarjetas en total
        </p>

        {query.trim() && found.length === 0 && (
          <p className="mt-3 text-sm font-semibold text-ink-faint">Nadie con ese nombre o teléfono.</p>
        )}

        <ul className="mt-2 divide-y divide-line">
          {found.map((card) => {
            const sellos = card.sellos ?? 0
            return (
              <li key={card.id} className="py-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-extrabold text-ink">
                    {card.nombre}
                    <small className="block text-[11px] font-semibold text-ink-faint">
                      {card.telefono} · {card.canjes ?? 0} canjes
                    </small>
                  </span>
                  <b className={sellos >= meta ? 'text-lima-600' : 'text-brand-700'}>
                    {sellos}/{meta}
                  </b>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <SmallButton
                    disabled={busy !== '' || sellos === 0}
                    onClick={() => run(`restar-${card.id}`, { cardId: card.id, accion: 'restar' }, '−1 sello')}
                    aria-label={`Quitar un sello a ${card.nombre}`}
                  >
                    −1
                  </SmallButton>
                  <SmallButton
                    disabled={busy !== '' || sellos >= meta}
                    onClick={() => run(`sumar-${card.id}`, { cardId: card.id, accion: 'sumar' }, '+1 sello')}
                    aria-label={`Dar un sello a ${card.nombre}`}
                  >
                    +1
                  </SmallButton>
                  <SmallButton disabled={busy !== '' || sellos < meta} onClick={() => redeem(card)}>
                    🎁 Canjear premio
                  </SmallButton>
                </div>
              </li>
            )
          })}
        </ul>
      </Section>

      <Section title="🎟️ Sellos del día">
        <input
          type="date"
          value={fecha}
          max={dateKey()}
          onChange={(event) => event.target.value && setFecha(event.target.value)}
          className={inputClass}
        />
        {log.length === 0 ? (
          <p className="mt-3 text-sm font-semibold text-ink-faint">Sin sellos este día.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {log.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-2 py-2.5">
                <span className="text-sm font-semibold text-ink">
                  <b className="mr-2 tabular-nums">{entry.hora}</b>
                  {entry.nombre}
                  {byId[entry.cardId] && (
                    <small className="ml-1 text-[11px] text-ink-faint">
                      ({byId[entry.cardId].sellos ?? 0}/{meta})
                    </small>
                  )}
                </span>
                <SmallButton disabled={busy !== ''} onClick={() => removeStamp(entry)}>
                  Borrar
                </SmallButton>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="⚙️ Tarjeta">
        <div className="space-y-3">
          <label className="block">
            <span className={labelClass}>Sellos para el premio</span>
            <input
              type="number"
              min="1"
              max="50"
              inputMode="numeric"
              value={draft.meta}
              onChange={(event) => update((current) => ({ ...current, meta: Number(event.target.value) || '' }))}
              className={inputClass}
            />
          </label>
          <label className="block">
            <span className={labelClass}>Premio</span>
            <input
              maxLength={80}
              value={draft.premio}
              onChange={(event) => update((current) => ({ ...current, premio: event.target.value }))}
              placeholder="Ej. Una botana chica gratis"
              className={inputClass}
            />
          </label>
          {stale && <StaleNotice onDiscard={discard} />}
          <Button full disabled={!dirty || saving} onClick={saveConfig}>
            {saving ? 'Guardando…' : dirty ? 'Guardar cambios' : 'Todo guardado'}
          </Button>
          <p className="text-[11px] font-semibold text-ink-faint">
            Link del QR y la etiqueta NFC: <b>botanasmony.vercel.app/sello</b>
          </p>
        </div>
      </Section>
    </div>
  )
}

export default LoyaltyTab
