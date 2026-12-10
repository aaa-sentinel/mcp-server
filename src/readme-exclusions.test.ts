import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { EXCLUDED_READ_ROUTES } from './tools'

// El README se publica en npm y en GitHub: dice qué lecturas de la API no tienen herramienta, y tiene que ser la lista real.
describe('README del paquete', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')

  it('nombra cada ruta de lectura que no tiene herramienta', () => {
    for (const route of Object.keys(EXCLUDED_READ_ROUTES)) expect(readme).toContain(`\`${route}\``)
  })

  it('dice cuántas son', () => {
    const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
    expect(readme).toContain(`except these ${words[Object.keys(EXCLUDED_READ_ROUTES).length]}`)
  })
})
