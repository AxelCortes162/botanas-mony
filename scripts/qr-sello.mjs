// QR del link /sello para imprimir: node scripts/qr-sello.mjs
import { writeFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QRCodeSVG } from 'qrcode.react'

const LINK = 'https://botanasmony.vercel.app/sello'
const FONT = "font-family=\"'Baloo 2', 'Arial Rounded MT Bold', Arial, sans-serif\" font-weight=\"800\""

const qr = renderToStaticMarkup(
  createElement(QRCodeSVG, { value: LINK, size: 440, level: 'H', marginSize: 0, fgColor: '#7a2e00', bgColor: '#ffffff' }),
).replace('<svg ', '<svg x="80" y="230" ')

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900" viewBox="0 0 600 900">
  <rect width="600" height="900" rx="36" fill="#fffaf3"/>
  <rect width="600" height="180" rx="36" fill="#ff6b00"/>
  <rect y="144" width="600" height="36" fill="#ff6b00"/>
  <text x="300" y="88" text-anchor="middle" ${FONT} font-size="58" fill="#ffffff">Botanas Mony</text>
  <text x="300" y="140" text-anchor="middle" ${FONT} font-size="30" fill="#fff5eb">Tarjeta de sellos</text>
  <rect x="56" y="206" width="488" height="488" rx="28" fill="#ffffff" stroke="#ffcd99" stroke-width="4"/>
  ${qr}
  <text x="300" y="760" text-anchor="middle" ${FONT} font-size="34" fill="#241a14">Escanea o acerca tu celular</text>
  <text x="300" y="808" text-anchor="middle" ${FONT} font-size="28" fill="#d14e00">1 sello por visita · junta y gana</text>
  <text x="300" y="856" text-anchor="middle" font-family="Arial, sans-serif" font-size="20" fill="#9c8d84">botanasmony.vercel.app/sello</text>
</svg>
`
writeFileSync(new URL('../public/qr-sello.svg', import.meta.url), svg)
console.log('public/qr-sello.svg listo')
