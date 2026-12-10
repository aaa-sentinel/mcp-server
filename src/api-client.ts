// ─────────────────────────────────────────────────────────────
//  Cliente HTTP de la superficie pública /v1, de sólo lectura.
//
//  Diferencia con `packages/iac-cost-cli/src/estimate-client.ts`: aquel vive
//  una sola invocación de CI y pide un token con un scope fijo (`iac:estimate`).
//  Este servidor es un proceso de larga duración (stdio) que puede
//  llamar a varios endpoints con distintos scopes, así que pide un único
//  token SIN `scope` — `issueToken` concede entonces la intersección completa
//  de los scopes que la app tiene registrados (`services/developer/src/
//  handler.ts`, `issueToken`) — y lo cachea en memoria hasta que caduque.
// ─────────────────────────────────────────────────────────────

export interface McpClientConfig {
  baseUrl: string
  clientId: string
  clientSecret: string
  fetchImpl?: typeof fetch
  /** Sólo para los tests: evita esperas reales entre reintentos. */
  sleepImpl?: (ms: number) => Promise<void>
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

const REQUEST_TIMEOUT_MS = 25_000
/** Refrescar antes de que caduque, no al fallar con 401. */
const TOKEN_REFRESH_MARGIN_MS = 60_000
const MAX_ATTEMPTS = 3
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504])
/** Dormir más que esto en una herramienta agéntica es peor que fallar ya. */
const MAX_RETRY_DELAY_MS = 10_000

// Estado de módulo, no por configuración: `cli.ts` construye una única `McpClientConfig`
// y el proceso muere con el cliente MCP. Si algún día se sirven dos configuraciones
// en el mismo proceso, esto hay que mover a una clave por `clientId` — tal cual,
// la segunda reutilizaría el token de la primera.
let cachedToken: { value: string; expiresAt: number } | null = null
let inflightToken: Promise<string> | null = null

// El multiplicador que decide si la ráfaga del plan sobra —cuántas herramientas encadena el
// modelo por pregunta— no está en este código: sólo se puede medir usándolo de verdad.
let apiRequestCount = 0
let tokenRequestCount = 0
// La ventana es de un minuto porque esa es la unidad de `BURST_LIMIT_RPM`: así el número que
// se imprime se compara con el límite del plan directamente, sin restar totales a mano.
const RATE_WINDOW_MS = 60_000
let apiRequestTimes: number[] = []

/** Los reintentos cuentan: cada uno llega al servidor y consume ráfaga. */
export function requestStats(): { api: number; token: number; lastMinute: number } {
  const cutoff = Date.now() - RATE_WINDOW_MS
  apiRequestTimes = apiRequestTimes.filter((at) => at > cutoff)
  return { api: apiRequestCount, token: tokenRequestCount, lastMinute: apiRequestTimes.length }
}

/** Sólo para tests: fuerza a pedir un token nuevo en la siguiente llamada. */
export function resetTokenCache(): void {
  cachedToken = null
  inflightToken = null
}

/** Mismas reglas que `estimate-client.ts`: sólo TLS o loopback, el secreto no puede salir en claro. */
export function resolveBaseUrl(raw: string): string | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const loopback = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
  if (url.protocol !== 'https:' && !loopback) return null
  return raw.replace(/\/+$/, '')
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

interface HeaderBag {
  get(name: string): string | null
}

/** `null` = no reintentar; el servidor pide esperar más de lo que un agente puede aguantar. */
function retryDelayMs(headers: HeaderBag, attempt: number): number | null {
  const retryAfter = Number(headers.get('retry-after'))
  if (Number.isFinite(retryAfter) && retryAfter > 0) {
    const requested = retryAfter * 1000
    return requested > MAX_RETRY_DELAY_MS ? null : requested
  }
  return 2 ** attempt * 500
}

async function requestToken(config: McpClientConfig): Promise<string> {
  const fetchImpl = config.fetchImpl ?? fetch
  const sleepImpl = config.sleepImpl ?? sleep

  for (let attempt = 0; ; attempt++) {
    tokenRequestCount++
    const response = await fetchImpl(`${config.baseUrl}/v1/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      body: JSON.stringify({
        grant_type: 'client_credentials',
        client_id: config.clientId,
        client_secret: config.clientSecret,
      }),
    })

    if (response.ok) {
      const body = (await response.json()) as { access_token?: string; expires_in?: number }
      if (typeof body.access_token !== 'string') {
        throw new ApiError(response.status, 'The server did not return a token')
      }
      const ttlSeconds = typeof body.expires_in === 'number' && body.expires_in > 0 ? body.expires_in : 3600
      cachedToken = { value: body.access_token, expiresAt: Date.now() + ttlSeconds * 1000 }
      return cachedToken.value
    }

    // Este endpoint tiene su propio límite por IP (20/min) ajeno a la ráfaga por plan:
    // sin reintento, una ráfaga de arranque se queda sin credenciales.
    const canRetry = RETRYABLE_STATUS.has(response.status) && attempt < MAX_ATTEMPTS - 1
    const delay = canRetry ? retryDelayMs(response.headers, attempt) : null
    if (delay !== null) {
      await sleepImpl(delay)
      continue
    }
    const code = await errorCode(response)
    const why = code ? TOKEN_REFUSALS[code] : undefined
    throw new ApiError(response.status, `Could not obtain an access token (HTTP ${response.status}${code ? ` ${code}` : ''})${why ? `: ${why}` : ''}`)
  }
}

/** Por qué no se emite el token cuando el motivo es la persona que creó la app: lo que hay que hacer en el portal. */
const TOKEN_REFUSALS: Record<string, string> = {
  APP_OWNER_NOT_MEMBER:
    'the person who created this app is no longer a member of the organization. An administrator can reassign the app to another member in Developers > Apps.',
  APP_OWNER_NOT_ACTIVE:
    'the access of the person who created this app is suspended. An administrator can reactivate it or reassign the app in Developers > Apps.',
  OWNER_CHECK_UNAVAILABLE: 'the server could not check the person who created this app. Try again in a few minutes.',
}

async function errorCode(response: Response): Promise<string | null> {
  const body = (await response.json().catch(() => null)) as { code?: unknown } | null
  return typeof body?.code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(body.code) ? body.code : null
}

async function getToken(config: McpClientConfig): Promise<string> {
  if (cachedToken && cachedToken.expiresAt - TOKEN_REFRESH_MARGIN_MS > Date.now()) return cachedToken.value
  // Las llamadas MCP llegan en paralelo: sin compartir la petición en vuelo, el primer lote
  // dispara un POST /oauth/token por herramienta y se provoca a sí mismo el 429 por IP.
  inflightToken ??= requestToken(config).finally(() => {
    inflightToken = null
  })
  return inflightToken
}

function buildQueryString(query: Record<string, string | boolean | undefined> | undefined): string {
  if (!query) return ''
  const entries = Object.entries(query).filter((entry): entry is [string, string | boolean] => entry[1] !== undefined)
  if (entries.length === 0) return ''
  const params = new URLSearchParams(entries.map(([key, value]): [string, string] => [key, String(value)]))
  return `?${params.toString()}`
}

/**
 * `GET` autenticado contra la superficie pública. Un 401 se reintenta una vez con un token
 * nuevo y **no consume intento**: el token pudo revocarse o caducar antes de lo que dijo
 * `expires_in`, así que no es reintentar lo mismo.
 */
export async function apiGet<T>(
  path: string,
  query: Record<string, string | boolean | undefined> | undefined,
  config: McpClientConfig,
): Promise<T> {
  const fetchImpl = config.fetchImpl ?? fetch
  const sleepImpl = config.sleepImpl ?? sleep
  const qs = buildQueryString(query)
  let token = await getToken(config)
  let retriedAfter401 = false
  let attempt = 0

  for (;;) {
    apiRequestCount++
    apiRequestTimes.push(Date.now())
    const response = await fetchImpl(`${config.baseUrl}${path}${qs}`, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })

    if (response.ok) return (await response.json()) as T

    if (response.status === 401 && !retriedAfter401) {
      retriedAfter401 = true
      resetTokenCache()
      token = await getToken(config)
      continue
    }

    const canRetry = RETRYABLE_STATUS.has(response.status) && attempt < MAX_ATTEMPTS - 1
    const delay = canRetry ? retryDelayMs(response.headers, attempt) : null
    if (delay !== null) {
      attempt++
      await sleepImpl(delay)
      continue
    }

    const body = await response.text().catch(() => '')
    // Un 429 de ráfaga trae `Retry-After` de hasta 60 s (hasta el próximo minuto) y por eso no lo
    // esperamos. Sin propagarlo, el modelo sólo ve "429" y no puede distinguir "vuelve en 4 s" de
    // "te has quedado sin cuota"; con él, se lo dice al usuario en vez de reintentar en bucle.
    const retryAfter = RETRYABLE_STATUS.has(response.status) ? response.headers.get('retry-after') : null
    const hint = retryAfter ? ` (retryable in ${retryAfter}s)` : ''
    throw new ApiError(
      response.status,
      `HTTP ${response.status} on ${path}${hint}${body ? `: ${body.slice(0, 300)}` : ''}`,
    )
  }
}
