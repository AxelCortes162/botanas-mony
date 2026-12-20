// Las funciones usan el mismo horario que la app: se copia antes de desplegar.
import { copyFileSync, mkdirSync } from 'node:fs'

const from = new URL('../src/lib/', import.meta.url)
const to = new URL('./shared/', import.meta.url)
mkdirSync(to, { recursive: true })
for (const file of ['schedule.js', 'format.js']) copyFileSync(new URL(file, from), new URL(file, to))
