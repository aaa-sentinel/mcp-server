// ─────────────────────────────────────────────────────────────
//  Transporte stdio: una línea de stdin = un mensaje JSON-RPC, una línea de
//  stdout = una respuesta. Regla que no se puede romper: **stdout sólo lleva
//  mensajes del protocolo**. Cualquier log/diagnóstico va a stderr, o el
//  cliente MCP (Claude Desktop, Cursor, VS Code) intenta parsear texto suelto
//  como JSON-RPC y la conexión entera se rompe.
// ─────────────────────────────────────────────────────────────

import { createInterface } from 'node:readline'
import { handleRequest, parseErrorResponse, parseMessage } from './protocol.js'
import { requestStats, type McpClientConfig } from './api-client.js'

export function startServer(
  config: McpClientConfig,
  input: NodeJS.ReadableStream = process.stdin,
  output: NodeJS.WritableStream = process.stdout,
): void {
  const rl = createInterface({ input, terminal: false })
  const write = (response: unknown) => output.write(`${JSON.stringify(response)}\n`)
  // Sirve para medir cuántas herramientas encadena el modelo por pregunta, que es lo que
  // decide si la ráfaga del plan se queda corta. A stderr, nunca a stdout.
  const debug = process.env['AAA_SENTINEL_MCP_DEBUG'] === '1'

  rl.on('line', (line) => {
    const message = parseMessage(line)
    if (message === null) return // línea en blanco: no es un mensaje, no hay nada que responder
    if (message === 'parse-error') {
      write(parseErrorResponse())
      return
    }
    void handleRequest(message, config)
      .then((response) => {
        if (response) write(response)
        if (debug && message.method === 'tools/call') {
          const { api, token, lastMinute } = requestStats()
          const name = (message.params as { name?: unknown } | undefined)?.name
          console.error(
            `[mcp] ${typeof name === 'string' ? name : '?'} — API requests: ${lastMinute} in the last 60s, ${api} total (tokens: ${token})`,
          )
        }
      })
      .catch((error: unknown) => {
        console.error(`aaa-sentinel-mcp: unhandled internal error: ${error instanceof Error ? error.message : String(error)}`)
      })
  })

  rl.on('close', () => {
    process.exit(0)
  })
}
