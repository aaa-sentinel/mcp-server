import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  handleRequest,
  parseErrorResponse,
  parseMessage,
  SERVER_NAME,
  SERVER_VERSION,
  SUPPORTED_PROTOCOL_VERSIONS,
} from './protocol'
import { resetTokenCache, type McpClientConfig } from './api-client'
import { TOOLS } from './tools'

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response
}

function makeConfig(handleUrl: (url: string) => unknown = () => ({})): McpClientConfig {
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = String(input)
    if (url.endsWith('/v1/oauth/token')) return jsonResponse(200, { access_token: 'tok-1', expires_in: 3600 })
    return jsonResponse(200, handleUrl(url))
  })
  return { baseUrl: 'https://api.aaa-sentinel.com', clientId: 'c', clientSecret: 's', fetchImpl }
}

beforeEach(() => {
  resetTokenCache()
})

describe('SERVER_VERSION', () => {
  it('coincide con la version del package.json', () => {
    // Es lo que el servidor le dice al cliente en `initialize`, y nada las sincroniza:
    // sin esto, `npm version` deja al soporte diagnosticando la version equivocada.
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }
    expect(SERVER_VERSION).toBe(pkg.version)
  })
})

describe('parseMessage', () => {
  it('parsea una línea JSON válida', () => {
    expect(parseMessage('{"jsonrpc":"2.0","id":1,"method":"ping"}')).toEqual({ jsonrpc: '2.0', id: 1, method: 'ping' })
  })
  it('devuelve null para una línea vacía', () => {
    expect(parseMessage('   ')).toBeNull()
  })
  it('distingue el JSON ilegible de la linea vacia', () => {
    expect(parseMessage('{not json')).toBe('parse-error')
  })
  it('trata un escalar o un lote como ilegible (no soportamos lotes)', () => {
    expect(parseMessage('42')).toBe('parse-error')
    expect(parseMessage('[{"jsonrpc":"2.0","id":1,"method":"ping"}]')).toBe('parse-error')
  })
  it('parseErrorResponse usa id null y el codigo -32700 del spec', () => {
    expect(parseErrorResponse()).toEqual({ jsonrpc: '2.0', id: null, error: { code: -32700, message: expect.any(String) } })
  })
})

describe('handleRequest — initialize', () => {
  it('devuelve la versión de protocolo pedida por el cliente', async () => {
    const response = await handleRequest({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } }, makeConfig())
    expect(response?.result).toEqual({
      protocolVersion: '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
    })
  })

  it('recurre a la versión por defecto si el cliente no manda una', async () => {
    const response = await handleRequest({ jsonrpc: '2.0', id: 1, method: 'initialize' }, makeConfig())
    expect((response?.result as { protocolVersion: string }).protocolVersion).toBe(SUPPORTED_PROTOCOL_VERSIONS[0])
  })

  it('no hace eco de una version que no implementamos', async () => {
    const response = await handleRequest(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2099-01-01' } },
      makeConfig(),
    )
    expect((response?.result as { protocolVersion: string }).protocolVersion).toBe(SUPPORTED_PROTOCOL_VERSIONS[0])
  })

  it('ignora un protocolVersion que no es una cadena', async () => {
    const response = await handleRequest(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 42 } },
      makeConfig(),
    )
    expect((response?.result as { protocolVersion: string }).protocolVersion).toBe(SUPPORTED_PROTOCOL_VERSIONS[0])
  })
})

describe('handleRequest — notifications/initialized', () => {
  it('no devuelve respuesta (es una notificación)', async () => {
    const response = await handleRequest({ jsonrpc: '2.0', method: 'notifications/initialized' }, makeConfig())
    expect(response).toBeNull()
  })
})

describe('handleRequest — ping', () => {
  it('responde con un resultado vacío', async () => {
    const response = await handleRequest({ jsonrpc: '2.0', id: 2, method: 'ping' }, makeConfig())
    expect(response).toEqual({ jsonrpc: '2.0', id: 2, result: {} })
  })
})

describe('handleRequest — tools/list', () => {
  it('lista todas las herramientas con su inputSchema', async () => {
    const response = await handleRequest({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, makeConfig())
    const tools = (response?.result as { tools: Array<{ name: string }> }).tools
    expect(tools).toHaveLength(TOOLS.length)
    expect(tools.map((t) => t.name)).toContain('list_accounts')
  })
})

describe('handleRequest — tools/call', () => {
  it('devuelve el resultado como texto JSON', async () => {
    const config = makeConfig(() => ({ accounts: [{ id: 'acc_1' }] }))
    const response = await handleRequest({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'list_accounts', arguments: {} } }, config)
    const result = response?.result as { content: Array<{ type: string; text: string }> }
    expect(JSON.parse(result.content[0]!.text)).toEqual({ accounts: [{ id: 'acc_1' }] })
  })

  it('devuelve isError (no un fallo JSON-RPC) para una herramienta desconocida', async () => {
    const response = await handleRequest({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'delete_everything', arguments: {} } }, makeConfig())
    const result = response?.result as { isError?: boolean }
    expect(result.isError).toBe(true)
  })

  it('devuelve isError para argumentos inválidos, sin llamar a la API', async () => {
    const fetchImpl = vi.fn()
    const config: McpClientConfig = { baseUrl: 'https://api.aaa-sentinel.com', clientId: 'c', clientSecret: 's', fetchImpl }
    const response = await handleRequest({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'list_scans', arguments: {} } }, config)
    const result = response?.result as { isError?: boolean }
    expect(result.isError).toBe(true)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('devuelve isError si la API falla, sin tirar el proceso', async () => {
    const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
      const url = String(input)
      if (url.endsWith('/v1/oauth/token')) return jsonResponse(200, { access_token: 'tok-1', expires_in: 3600 })
      return jsonResponse(403, { error: 'insufficient_scope' })
    })
    const config: McpClientConfig = { baseUrl: 'https://api.aaa-sentinel.com', clientId: 'c', clientSecret: 's', fetchImpl }
    const response = await handleRequest({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'list_accounts', arguments: {} } }, config)
    const result = response?.result as { isError?: boolean; content?: { text: string }[] }
    expect(result.isError).toBe(true)
    // El estado ya viene en `ApiError.message`: no debe aparecer dos veces en el texto.
    expect(result.content?.[0]?.text.match(/HTTP 403/g)).toHaveLength(1)
  })

  it('error JSON-RPC (no isError) si faltan params por completo', async () => {
    const response = await handleRequest({ jsonrpc: '2.0', id: 8, method: 'tools/call' }, makeConfig())
    expect(response?.error?.code).toBe(-32602)
  })
})

describe('handleRequest — método desconocido', () => {
  it('responde con -32601', async () => {
    const response = await handleRequest({ jsonrpc: '2.0', id: 9, method: 'does/not/exist' }, makeConfig())
    expect(response?.error?.code).toBe(-32601)
  })
})

describe('handleRequest — mensaje inválido', () => {
  it('responde con -32600 si falta jsonrpc:"2.0"', async () => {
    const response = await handleRequest({ id: 10, method: 'ping' }, makeConfig())
    expect(response?.error?.code).toBe(-32600)
  })
})
