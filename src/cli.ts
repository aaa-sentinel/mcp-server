#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────
//  `npx @aaa-sentinel/mcp-server` — arranque del servidor MCP por stdio.
//
//  A diferencia del CLI de `iac-cost` (una invocación de CI que siempre sale
//  con código 0), esto es un proceso de larga duración que un cliente MCP lanza
//  y mantiene vivo. Si faltan credenciales no tiene sentido "seguir sin hacer
//  nada": no hay build que proteger, hay un cliente MCP esperando una
//  conexión que nunca va a servir para nada. Se falla rápido, alto y por
//  stderr (nunca por stdout — ver `server.ts`).
//
//  Prefijo de variables = nombre del binario en mayúsculas, igual que
//  `IAC_COST_*` para el binario `iac-cost`.
// ─────────────────────────────────────────────────────────────

import { startServer } from './server.js'
import { resolveBaseUrl } from './api-client.js'

const DEFAULT_BASE_URL = 'https://api.aaa-sentinel.com'

function fail(message: string): never {
  console.error(`aaa-sentinel-mcp: ${message}`)
  process.exit(1)
}

const baseUrl = resolveBaseUrl(process.env['AAA_SENTINEL_MCP_BASE_URL'] ?? DEFAULT_BASE_URL)
const clientId = process.env['AAA_SENTINEL_MCP_CLIENT_ID']
const clientSecret = process.env['AAA_SENTINEL_MCP_CLIENT_SECRET']

if (baseUrl === null) fail('AAA_SENTINEL_MCP_BASE_URL must be a valid https URL.')
if (!clientId || !clientSecret) {
  fail('AAA_SENTINEL_MCP_CLIENT_ID and AAA_SENTINEL_MCP_CLIENT_SECRET are required.')
}

startServer({ baseUrl, clientId, clientSecret })
