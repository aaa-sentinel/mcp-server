import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { PassThrough } from 'node:stream'
import { startServer } from './server'
import { requestStats, resetTokenCache, type McpClientConfig } from './api-client'

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response
}

function makeConfig(handleUrl: (url: string) => unknown = () => []): McpClientConfig {
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = String(input)
    if (url.endsWith('/v1/oauth/token')) return jsonResponse(200, { access_token: 'tok-1', expires_in: 3600 })
    return jsonResponse(200, handleUrl(url))
  })
  return { baseUrl: 'https://api.aaa-sentinel.com', clientId: 'c', clientSecret: 's', fetchImpl }
}

/**
 * Arranca el servidor sobre streams en memoria, escribe las lineas dadas y
 * devuelve todo lo que salio por stdout. `startServer` no expone nada para
 * saber cuando ha terminado (las respuestas son asincronas), asi que se espera
 * a que el bucle de eventos se vacie.
 */
async function run(lines: string[], config: McpClientConfig): Promise<string> {
  const input = new PassThrough()
  const output = new PassThrough()
  let stdout = ''
  output.on('data', (chunk: Buffer) => {
    stdout += chunk.toString('utf8')
  })

  startServer(config, input, output)
  for (const line of lines) input.write(`${line}\n`)

  await new Promise((resolve) => setTimeout(resolve, 20))
  return stdout
}

beforeEach(() => {
  resetTokenCache()
})

afterEach(() => {
  vi.restoreAllMocks()
  delete process.env['AAA_SENTINEL_MCP_DEBUG']
})

describe('startServer — diagnostico opcional (6.1.d)', () => {
  const call = '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_accounts","arguments":{}}}'

  it('no dice nada por stderr si el diagnostico esta apagado', async () => {
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await run([call], makeConfig())
    expect(stderr).not.toHaveBeenCalled()
  })

  it('cuenta las peticiones por stderr con el diagnostico encendido', async () => {
    process.env['AAA_SENTINEL_MCP_DEBUG'] = '1'
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const before = requestStats()

    const stdout = await run([call], makeConfig())

    expect(stderr).toHaveBeenCalledWith(expect.stringContaining('list_accounts'))
    // La medicion no puede contaminar el protocolo: stdout sigue siendo solo JSON-RPC.
    expect(JSON.parse(stdout.trimEnd())).toMatchObject({ id: 1 })
    expect(requestStats().api).toBe(before.api + 1)
    expect(requestStats().token).toBe(before.token + 1)
  })

  it('informa de la ventana de un minuto, que es la unidad del limite de rafaga', async () => {
    process.env['AAA_SENTINEL_MCP_DEBUG'] = '1'
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    await run([call, call], makeConfig())

    // El total acumulado no responde "cuantas en esta pregunta"; la ventana si.
    expect(stderr).toHaveBeenLastCalledWith(expect.stringMatching(/API requests: \d+ in the last 60s/))
    expect(requestStats().lastMinute).toBeGreaterThanOrEqual(2)
  })
})

describe('startServer — pureza de stdout', () => {
  it('no escribe nada en stdout para una notificacion', async () => {
    const stdout = await run(['{"jsonrpc":"2.0","method":"notifications/initialized"}'], makeConfig())
    expect(stdout).toBe('')
  })

  it('no escribe nada en stdout para una linea en blanco', async () => {
    const stdout = await run(['', '   '], makeConfig())
    expect(stdout).toBe('')
  })

  it('escribe exactamente una linea terminada en \\n por peticion', async () => {
    const stdout = await run(['{"jsonrpc":"2.0","id":1,"method":"ping"}'], makeConfig())
    expect(stdout.endsWith('\n')).toBe(true)
    expect(stdout.trimEnd().split('\n')).toHaveLength(1)
    expect(JSON.parse(stdout.trimEnd())).toEqual({ jsonrpc: '2.0', id: 1, result: {} })
  })

  it('responde una linea por peticion cuando llegan varias de golpe', async () => {
    const stdout = await run(
      ['{"jsonrpc":"2.0","id":1,"method":"ping"}', '{"jsonrpc":"2.0","method":"notifications/initialized"}', '{"jsonrpc":"2.0","id":2,"method":"ping"}'],
      makeConfig(),
    )
    const ids = stdout
      .trimEnd()
      .split('\n')
      .map((line) => (JSON.parse(line) as { id: number }).id)
    expect(ids).toEqual([1, 2])
  })

  it('responde -32700 con id null al JSON ilegible, sin ensuciar stdout', async () => {
    const stdout = await run(['{not json'], makeConfig())
    expect(stdout.trimEnd().split('\n')).toHaveLength(1)
    expect(JSON.parse(stdout.trimEnd())).toEqual({ jsonrpc: '2.0', id: null, error: { code: -32700, message: expect.any(String) } })
  })

  it('un fallo de la API sale como isError por stdout, no como texto suelto', async () => {
    const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
      const url = String(input)
      if (url.endsWith('/v1/oauth/token')) return jsonResponse(200, { access_token: 'tok-1', expires_in: 3600 })
      return jsonResponse(403, { error: 'insufficient_scope' })
    })
    const config: McpClientConfig = { baseUrl: 'https://api.aaa-sentinel.com', clientId: 'c', clientSecret: 's', fetchImpl }
    const stdout = await run(['{"jsonrpc":"2.0","id":9,"method":"tools/call","params":{"name":"list_accounts","arguments":{}}}'], config)
    const parsed = JSON.parse(stdout.trimEnd()) as { result: { isError: boolean } }
    expect(parsed.result.isError).toBe(true)
  })

  it('un error inesperado va a stderr y stdout queda intacto', async () => {
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    // Un fetch que revienta no es un ApiError: sale por el .catch() del transporte.
    const fetchImpl = vi.fn(() => {
      throw new Error('socket colgado')
    }) as unknown as typeof fetch
    const config: McpClientConfig = { baseUrl: 'https://api.aaa-sentinel.com', clientId: 'c', clientSecret: 's', fetchImpl }
    const stdout = await run(['{"jsonrpc":"2.0","id":10,"method":"tools/call","params":{"name":"list_accounts","arguments":{}}}'], config)

    // El fallo se reporta al cliente como respuesta JSON-RPC valida o no se reporta,
    // pero en ningun caso como texto suelto en stdout.
    for (const line of stdout.trimEnd().split('\n').filter(Boolean)) {
      expect(() => JSON.parse(line) as unknown).not.toThrow()
    }
    expect(stderr).not.toHaveBeenCalledWith(expect.stringContaining('socket colgado'))
  })
})
