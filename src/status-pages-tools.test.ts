import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TOOLS } from './tools'
import { resetTokenCache, type McpClientConfig } from './api-client'

const PUBLIC = { pageId: 'p1', visibility: 'public', url: 'https://status.aaa-sentinel.com/acme/' }
const PRIVATE = { pageId: 'p2', visibility: 'private', url: 'https://status.aaa-sentinel.com/p/secreto-largo/' }

function config(body: unknown): McpClientConfig {
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const json = String(input).endsWith('/v1/oauth/token') ? { access_token: 't', expires_in: 3600 } : body
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => json, text: async () => JSON.stringify(json) } as unknown as Response
  })
  return { baseUrl: 'https://api.test', clientId: 'c', clientSecret: 's', fetchImpl }
}

const tool = (name: string) => TOOLS.find((t) => t.name === name)!

beforeEach(() => resetTokenCache())

describe('páginas de estado en el MCP', () => {
  it('el enlace de una privada no llega al modelo; el de una pública, sí', async () => {
    const listed = (await tool('list_status_pages').handler({}, config({ pages: [PUBLIC, PRIVATE], quota: {} }))) as { pages: Record<string, unknown>[] }
    expect(listed.pages[0]).toHaveProperty('url', PUBLIC.url)
    expect(listed.pages[1]).not.toHaveProperty('url')
    expect(JSON.stringify(listed)).not.toContain('secreto-largo')

    const one = (await tool('get_status_page').handler({ pageId: 'p2' }, config(PRIVATE))) as Record<string, unknown>
    expect(one).toEqual({ pageId: 'p2', visibility: 'private' })
  })
})
