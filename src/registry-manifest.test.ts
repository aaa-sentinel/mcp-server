import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

// El registro oficial de MCP rechaza la publicación si server.json y package.json no cuadran: se comprueba aquí, no al publicar.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const pkg = JSON.parse(read('../package.json')) as { name: string; version: string; mcpName: string; repository: { url: string } }
const manifest = JSON.parse(read('../server.json')) as {
  name: string
  description: string
  version: string
  repository: { url: string; source: string }
  packages: { registryType: string; identifier: string; version: string; transport: { type: string }; environmentVariables: { name: string; isRequired: boolean }[] }[]
}
const cli = read('./cli.ts')

describe('server.json del registro de MCP', () => {
  it('lleva el mismo nombre que mcpName y la versión del paquete', () => {
    expect(manifest.name).toBe(pkg.mcpName)
    expect(manifest.name).toMatch(/^com\.aaa-sentinel\//)
    expect(manifest.version).toBe(pkg.version)
    expect(manifest.packages).toEqual([
      expect.objectContaining({ registryType: 'npm', identifier: pkg.name, version: pkg.version, transport: { type: 'stdio' } }),
    ])
  })

  it('enlaza el espejo público de GitHub, nunca el monorepo privado', () => {
    expect(manifest.repository).toEqual({ url: 'https://github.com/aaa-sentinel/mcp-server', source: 'github', id: '1491408364' })
    expect(pkg.repository.url).toBe(`git+${manifest.repository.url}.git`)
  })

  it('cabe en el límite de 100 caracteres de la descripción', () => {
    expect(manifest.description.length).toBeLessThanOrEqual(100)
  })

  it('declara como obligatorias justo las variables que el CLI exige para arrancar', () => {
    const required = manifest.packages[0]!.environmentVariables.filter((v) => v.isRequired).map((v) => v.name)
    expect(required.sort()).toEqual(['AAA_SENTINEL_MCP_CLIENT_ID', 'AAA_SENTINEL_MCP_CLIENT_SECRET'])
    for (const name of required) expect(cli).toContain(`process.env['${name}']`)
  })
})
