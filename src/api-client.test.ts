import { describe, it, expect, vi, beforeEach } from 'vitest'
import { apiGet, resetTokenCache, resolveBaseUrl, ApiError, type McpClientConfig } from './api-client'

const config: McpClientConfig = {
  baseUrl: 'https://api.aaa-sentinel.com',
  clientId: 'client-1',
  clientSecret: 'secret-1',
}

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response
}

/** `fetch` acepta `string | URL | Request`; en estos tests siempre pasamos una cadena. */
function asUrl(input: Parameters<typeof fetch>[0]): string {
  return String(input)
}

beforeEach(() => {
  resetTokenCache()
})

describe('resolveBaseUrl', () => {
  it('acepta https', () => {
    expect(resolveBaseUrl('https://api.aaa-sentinel.com/')).toBe('https://api.aaa-sentinel.com')
  })
  it('acepta loopback sin TLS (desarrollo local)', () => {
    expect(resolveBaseUrl('http://localhost:3000')).toBe('http://localhost:3000')
  })
  it('rechaza http contra un host remoto', () => {
    expect(resolveBaseUrl('http://api.aaa-sentinel.com')).toBeNull()
  })
  it('rechaza una URL malformada', () => {
    expect(resolveBaseUrl('no-es-una-url')).toBeNull()
  })
  it('rechaza un esquema que no es http/https aunque sea loopback', () => {
    expect(resolveBaseUrl('ftp://localhost/x')).toBeNull()
    expect(resolveBaseUrl('file://localhost/etc/passwd')).toBeNull()
  })
})

describe('token', () => {
  it('comparte una sola peticion de token entre llamadas concurrentes', async () => {
    let tokenCalls = 0
    const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
      const url = asUrl(input)
      if (url.endsWith('/v1/oauth/token')) {
        tokenCalls++
        await new Promise((resolve) => setTimeout(resolve, 5))
        return jsonResponse(200, { access_token: 'tok-1', expires_in: 3600 })
      }
      return jsonResponse(200, { ok: true })
    })

    // El transporte stdio despacha cada linea sin esperar a la anterior: sin
    // compartir la peticion en vuelo, cada herramienta pediria su propio token
    // y el endpoint (20/min por IP) devolveria 429 al arrancar.
    await Promise.all([
      apiGet('/v1/accounts', undefined, { ...config, fetchImpl }),
      apiGet('/v1/savings', undefined, { ...config, fetchImpl }),
      apiGet('/v1/reports/summary', undefined, { ...config, fetchImpl }),
    ])

    expect(tokenCalls).toBe(1)
  })

  it('reintenta el endpoint de token cuando responde 429', async () => {
    let tokenCalls = 0
    const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
      const url = asUrl(input)
      if (url.endsWith('/v1/oauth/token')) {
        tokenCalls++
        if (tokenCalls === 1) return jsonResponse(429, { error: 'rate_limited' }, { 'retry-after': '1' })
        return jsonResponse(200, { access_token: 'tok-1', expires_in: 3600 })
      }
      return jsonResponse(200, { ok: true })
    })
    const sleepImpl = vi.fn(async () => undefined)

    await apiGet('/v1/accounts', undefined, { ...config, fetchImpl, sleepImpl })

    expect(tokenCalls).toBe(2)
    expect(sleepImpl).toHaveBeenCalledWith(1000)
  })

  it('no reintenta el token ante un 401 (credenciales malas, no es transitorio)', async () => {
    let tokenCalls = 0
    const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
      const url = asUrl(input)
      if (url.endsWith('/v1/oauth/token')) {
        tokenCalls++
        return jsonResponse(401, { error: 'invalid_client' })
      }
      return jsonResponse(200, { ok: true })
    })

    await expect(apiGet('/v1/accounts', undefined, { ...config, fetchImpl })).rejects.toBeInstanceOf(ApiError)
    expect(tokenCalls).toBe(1)
  })

  it('si el token se niega por quien creó la app, dice el código y qué hacer', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(403, { error: 'x', code: 'APP_OWNER_NOT_MEMBER' }))
    await expect(apiGet('/v1/accounts', undefined, { ...config, fetchImpl })).rejects.toThrow(
      /HTTP 403 APP_OWNER_NOT_MEMBER\): the person who created this app is no longer a member.*reassign/,
    )
  })

  it('con un código que no conoce, solo lo nombra', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(403, { code: 'SOMETHING_NEW' }))
    await expect(apiGet('/v1/accounts', undefined, { ...config, fetchImpl })).rejects.toThrow('Could not obtain an access token (HTTP 403 SOMETHING_NEW)')
  })
})

describe('apiGet', () => {
  it('pide un token sin `scope` y lo reutiliza en la segunda llamada', async () => {
    const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0], _init?: RequestInit) => {
      const url = asUrl(input)
      if (url.endsWith('/v1/oauth/token')) return jsonResponse(200, { access_token: 'tok-1', expires_in: 3600 })
      return jsonResponse(200, { accounts: [] })
    })

    await apiGet('/v1/accounts', undefined, { ...config, fetchImpl })
    await apiGet('/v1/accounts', undefined, { ...config, fetchImpl })

    const tokenCalls = fetchImpl.mock.calls.filter(([url]) => asUrl(url).endsWith('/v1/oauth/token'))
    expect(tokenCalls).toHaveLength(1)
    const [, tokenRequestInit] = tokenCalls[0]!
    expect(JSON.parse((tokenRequestInit as RequestInit).body as string)).not.toHaveProperty('scope')
  })

  it('adjunta el token como Bearer y sirve la query string', async () => {
    const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = asUrl(input)
      if (url.endsWith('/v1/oauth/token')) return jsonResponse(200, { access_token: 'tok-1', expires_in: 3600 })
      expect(url).toBe('https://api.aaa-sentinel.com/v1/savings?accountId=acc_1&type=compute')
      expect((init?.headers as Record<string, string>)['authorization']).toBe('Bearer tok-1')
      return jsonResponse(200, { savings: [] })
    })

    const result = await apiGet('/v1/savings', { accountId: 'acc_1', type: 'compute' }, { ...config, fetchImpl })
    expect(result).toEqual({ savings: [] })
  })

  it('omite los parametros de query indefinidos', async () => {
    const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
      const url = asUrl(input)
      if (url.endsWith('/v1/oauth/token')) return jsonResponse(200, { access_token: 'tok-1', expires_in: 3600 })
      expect(url).toBe('https://api.aaa-sentinel.com/v1/savings')
      return jsonResponse(200, { savings: [] })
    })
    await apiGet('/v1/savings', { accountId: undefined }, { ...config, fetchImpl })
  })

  it('reintenta un 401 una sola vez tras invalidar la cache', async () => {
    let tokenCalls = 0
    const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
      const url = asUrl(input)
      if (url.endsWith('/v1/oauth/token')) {
        tokenCalls++
        return jsonResponse(200, { access_token: `tok-${tokenCalls}`, expires_in: 3600 })
      }
      if (tokenCalls === 1) return jsonResponse(401, { error: 'expired' })
      return jsonResponse(200, { accounts: [] })
    })

    const result = await apiGet('/v1/accounts', undefined, { ...config, fetchImpl })
    expect(result).toEqual({ accounts: [] })
    expect(tokenCalls).toBe(2)
  })

  it('reintenta un 429 respetando Retry-After y luego funciona', async () => {
    let call = 0
    const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
      const url = asUrl(input)
      if (url.endsWith('/v1/oauth/token')) return jsonResponse(200, { access_token: 'tok-1', expires_in: 3600 })
      call++
      if (call === 1) return jsonResponse(429, { error: 'rate_limited' }, { 'retry-after': '1' })
      return jsonResponse(200, { accounts: [] })
    })
    const sleepImpl = vi.fn(async () => undefined)

    const result = await apiGet('/v1/accounts', undefined, { ...config, fetchImpl, sleepImpl })
    expect(result).toEqual({ accounts: [] })
    expect(sleepImpl).toHaveBeenCalledWith(1000)
  })

  it('no espera mas de lo razonable si el servidor pide un Retry-After enorme', async () => {
    const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
      const url = asUrl(input)
      if (url.endsWith('/v1/oauth/token')) return jsonResponse(200, { access_token: 'tok-1', expires_in: 3600 })
      return jsonResponse(429, { error: 'rate_limited' }, { 'retry-after': '3600' })
    })
    const sleepImpl = vi.fn(async () => undefined)

    await expect(apiGet('/v1/accounts', undefined, { ...config, fetchImpl, sleepImpl })).rejects.toThrow(ApiError)
    expect(sleepImpl).not.toHaveBeenCalled()
  })

  it('propaga el Retry-After en el mensaje cuando decide no esperar', async () => {
    const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
      const url = asUrl(input)
      if (url.endsWith('/v1/oauth/token')) return jsonResponse(200, { access_token: 'tok-1', expires_in: 3600 })
      return jsonResponse(429, { error: 'rate_limited' }, { 'retry-after': '47' })
    })
    const sleepImpl = vi.fn(async () => undefined)

    // Es lo que el modelo lee para decidir entre avisar al usuario o reintentar.
    await expect(apiGet('/v1/accounts', undefined, { ...config, fetchImpl, sleepImpl })).rejects.toThrow(
      /retryable in 47s/,
    )
  })

  it('lanza ApiError con el status y el cuerpo en un 403 (scope insuficiente)', async () => {
    const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
      const url = asUrl(input)
      if (url.endsWith('/v1/oauth/token')) return jsonResponse(200, { access_token: 'tok-1', expires_in: 3600 })
      return jsonResponse(403, { error: 'Scope insuficiente', code: 'INSUFFICIENT_SCOPE' })
    })

    const error = await apiGet('/v1/accounts', undefined, { ...config, fetchImpl }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).status).toBe(403)
  })

  it('propaga un fallo al pedir el token como ApiError', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(401, { error: 'invalid_client' }))
    await expect(apiGet('/v1/accounts', undefined, { ...config, fetchImpl })).rejects.toThrow(ApiError)
  })
})

