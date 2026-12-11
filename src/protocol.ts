// ─────────────────────────────────────────────────────────────
//  Servidor MCP mínimo, sin el SDK oficial — decisión de diseño
//
//  Se implementa a mano el subconjunto de JSON-RPC 2.0 sobre stdio que el
//  protocolo MCP exige (`initialize`, `notifications/initialized`,
//  `tools/list`, `tools/call`, `ping`) en vez de depender de
//  `@modelcontextprotocol/sdk`. Motivo, en línea con cómo se empaquetó el
//  CLI de `iac-cost` (esbuild, sin arrastrar dependencias que no se usan):
//  el SDK oficial trae su propio árbol de transportes (stdio, HTTP, SSE)
//  que aquí no hace falta —sólo stdio— y esto es <200 líneas
//  puras y testeables sin mocks de proceso. Coste asumido: cada versión nueva
//  del protocolo hay que revisarla y añadirla a mano a
//  `SUPPORTED_PROTOCOL_VERSIONS`; con el SDK vendría hecho.
// ─────────────────────────────────────────────────────────────

import { TOOLS, findTool } from './tools.js'
import type { McpClientConfig } from './api-client.js'
import { ApiError } from './api-client.js'

export const SERVER_NAME = 'aaa-sentinel-mcp'
export const SERVER_VERSION = '0.30.0'

/**
 * Versiones del protocolo que este servidor implementa de verdad, la preferida primero.
 * Hacer eco de la que pida el cliente sin comprobarla sería afirmar que hablamos un
 * protocolo que quizá no existe todavía; ante una desconocida se responde con la nuestra
 * y es el cliente quien decide si sigue.
 */
export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const

export interface JsonRpcMessage {
  jsonrpc?: unknown
  id?: string | number | null
  method?: unknown
  params?: unknown
}

export interface JsonRpcResponse {
  jsonrpc: '2.0'
  id: string | number | null
  result?: unknown
  error?: { code: number; message: string }
}

const PARSE_ERROR = -32700
const INVALID_REQUEST = -32600
const METHOD_NOT_FOUND = -32601
const INVALID_PARAMS = -32602
const INTERNAL_ERROR = -32603

function errorResponse(id: string | number | null, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: '2.0', id, error: { code, message } }
}

function okResponse(id: string | number | null, result: unknown): JsonRpcResponse {
  return { jsonrpc: '2.0', id, result }
}

/** Respuesta al JSON ilegible: sin `id` que devolver, el spec manda `null`. */
export function parseErrorResponse(): JsonRpcResponse {
  return errorResponse(null, PARSE_ERROR, 'Invalid JSON')
}

/** `null` sólo para una línea en blanco; el JSON ilegible se distingue con `'parse-error'`. */
export function parseMessage(line: string): JsonRpcMessage | 'parse-error' | null {
  const trimmed = line.trim()
  if (trimmed === '') return null
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return 'parse-error'
  }
  // Un escalar o un array (lote JSON-RPC, que no soportamos) no es un mensaje manejable.
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return 'parse-error'
  return parsed as JsonRpcMessage
}

function toolErrorContent(message: string): { content: Array<{ type: 'text'; text: string }>; isError: true } {
  return { content: [{ type: 'text', text: message }], isError: true }
}

async function handleToolsCall(params: unknown, config: McpClientConfig): Promise<unknown> {
  if (typeof params !== 'object' || params === null || !('name' in params)) {
    throw Object.assign(new Error('Missing tool name'), { rpcCode: INVALID_PARAMS })
  }
  const { name, arguments: rawArgs } = params as { name: unknown; arguments?: unknown }
  if (typeof name !== 'string') {
    throw Object.assign(new Error('Tool name must be a string'), { rpcCode: INVALID_PARAMS })
  }
  const tool = findTool(name)
  if (!tool) return toolErrorContent(`Herramienta desconocida: ${name}`)

  const parsed = tool.argsSchema.safeParse(rawArgs ?? {})
  if (!parsed.success) {
    return toolErrorContent(`Invalid arguments for ${name}: ${parsed.error.issues.map((i) => i.message).join('; ')}`)
  }

  try {
    const result = await tool.handler(parsed.data as Record<string, unknown>, config)
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] }
  } catch (error) {
    // `ApiError.message` ya lleva el estado; añadirlo otra vez lo duplicaría en el texto.
    if (error instanceof ApiError) return toolErrorContent(`${name}: ${error.message}`)
    return toolErrorContent(`${name} failed: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * Despacha un mensaje ya parseado. Devuelve `null` para notificaciones (sin `id`,
 * sin respuesta esperada por el protocolo) — `notifications/initialized` es la única
 * que se recibe hoy, pero cualquier método sin `id` se trata igual por si el cliente
 * manda otra.
 */
export async function handleRequest(message: JsonRpcMessage, config: McpClientConfig): Promise<JsonRpcResponse | null> {
  const id = message.id ?? null
  const isNotification = !('id' in message) || message.id === undefined

  if (message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return isNotification ? null : errorResponse(id, INVALID_REQUEST, 'Invalid JSON-RPC message')
  }

  try {
    switch (message.method) {
      case 'initialize': {
        const params = message.params as { protocolVersion?: unknown } | undefined
        const requested = params?.protocolVersion
        const supported = SUPPORTED_PROTOCOL_VERSIONS as readonly string[]
        const protocolVersion =
          typeof requested === 'string' && supported.includes(requested) ? requested : SUPPORTED_PROTOCOL_VERSIONS[0]
        return okResponse(id, {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
        })
      }
      case 'notifications/initialized':
        return null
      case 'ping':
        return okResponse(id, {})
      case 'tools/list':
        return okResponse(id, {
          tools: TOOLS.map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema })),
        })
      case 'tools/call':
        return okResponse(id, await handleToolsCall(message.params, config))
      default:
        return isNotification ? null : errorResponse(id, METHOD_NOT_FOUND, `Método desconocido: ${message.method}`)
    }
  } catch (error) {
    const rpcCode = typeof error === 'object' && error !== null && 'rpcCode' in error ? (error as { rpcCode: number }).rpcCode : INTERNAL_ERROR
    const detail = error instanceof Error ? error.message : String(error)
    return isNotification ? null : errorResponse(id, rpcCode, detail)
  }
}
