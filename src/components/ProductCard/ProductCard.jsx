// src/components/ProductCard/ProductCard.jsx
import { useState } from 'react'
import { cn, money } from '../../lib/format'

const ProductCard = ({ product, onAddClick, disabled }) => {
  const [imageError, setImageError] = useState(false)
  const [isZoomed, setIsZoomed] = useState(false)

  const hasImage = Boolean(product.image) && !imageError

  return (
    <>
      <article className="flex gap-3.5 rounded-card border border-line bg-white p-2.5">
        <button
          type="button"
          onClick={() => hasImage && setIsZoomed(true)}
          disabled={!hasImage}
          aria-label={hasImage ? `Ver foto de ${product.name}` : product.name}
          className={cn(
            'no-tap-highlight size-28 shrink-0 overflow-hidden rounded-2xl bg-brand-100',
            hasImage ? 'cursor-zoom-in' : 'cursor-default',
          )}
        >
          {hasImage ? (
            <img
              src={product.image}
              alt={product.name}
              loading="lazy"
              onError={() => setImageError(true)}
              className="size-full object-cover"
            />
          ) : (
            <span className="grid size-full place-items-center font-display text-3xl font-extrabold text-brand-700">
              {product.name.charAt(0)}
            </span>
          )}
        </button>

        <div className="flex min-w-0 flex-1 flex-col py-0.5 pr-1">
          <h3 className="font-display text-[1.0625rem] font-extrabold leading-tight text-ink">
            {product.name}
          </h3>

          <p className="mt-1 line-clamp-2 text-[0.8125rem] leading-snug text-ink-soft">
            {product.description}
          </p>

          <div className="mt-auto flex items-end justify-between gap-2 pt-2">
            <p className="leading-none">
              <span className="font-display text-[1.375rem] font-extrabold text-brand-700">
                {money(product.price)}
              </span>
              {product.hasHalfOption && product.halfPrice > 0 && (
                <span className="mt-1 block text-xs font-bold text-ink-soft">
                  Mitad {money(product.halfPrice)}
                </span>
              )}
            </p>

            {!disabled && (
              <button
                type="button"
                onClick={() => onAddClick(product)}
                className="no-tap-highlight shrink-0 rounded-full bg-brand-700 px-4 py-2.5 text-sm font-extrabold text-white transition hover:bg-brand-800 active:scale-95"
              >
                {product.customizable ? 'Personalizar' : 'Añadir'}
              </button>
            )}
          </div>
        </div>
      </article>

      {isZoomed && (
        <div
          className="fixed inset-0 z-[150] grid place-items-center bg-ink/85 p-6 backdrop-blur-sm animate-fade-in"
          onClick={() => setIsZoomed(false)}
          role="presentation"
        >
          <div className="w-full max-w-md animate-pop-in" onClick={(e) => e.stopPropagation()}>
            <img
              src={product.image}
              alt={product.name}
              className="w-full rounded-3xl object-contain shadow-lift"
            />
            <p className="mt-3 text-center font-display text-lg font-extrabold text-white">
              {product.name}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsZoomed(false)}
            aria-label="Cerrar imagen"
            className="absolute right-5 top-[max(1.25rem,env(safe-area-inset-top))] grid size-10 place-items-center rounded-full bg-white/20 text-xl text-white backdrop-blur transition hover:bg-white/30 active:scale-90"
          >
            ✕
          </button>
        </div>
      )}
    </>
  )
}

export default ProductCard
