import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { StoreProvider } from './context/StoreContext'
import { CartProvider } from './context/CartContext'
import { ToastProvider } from './context/ToastContext'
import UpdateBanner from './components/PwaPrompts/UpdateBanner'
import StampScreen from './components/StampScreen/StampScreen'

const isStampPage = ['/sello', '/tarjeta'].includes(window.location.pathname.replace(/\/$/, ''))

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {/* UpdateBanner va fuera de App a propósito: se monta una sola vez y no se
        desmonta al pasar de la pantalla de carga al menú, así el service
        worker se registra una vez y no acumula listeners. */}
    <UpdateBanner />
    {isStampPage ? (
      <StampScreen />
    ) : (
      <ToastProvider>
        <StoreProvider>
          <CartProvider>
            <App />
          </CartProvider>
        </StoreProvider>
      </ToastProvider>
    )}
  </StrictMode>,
)
