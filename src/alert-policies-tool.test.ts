import { describe, expect, it, vi } from 'vitest'

import { findTool } from './tools'
import { resetTokenCache } from './api-client'

// Lo que pregunta un asistente ("¿por qué no me avisó?") se responde con el nivel concreto: cliente o cuenta van por query.
describe('get_alert_policies', () => {
  it('pasa el nivel por query y omite el que no se da', async () => {
    resetTokenCache()
    const urls: string[] = []
    const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
      const url = String(input)
      urls.push(url)
      const body = url.endsWith('/v1/oauth/token') ? { access_token: 't', expires_in: 3600 } : { level: { type: 'account' } }
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body) } as unknown as Response
    })
    const tool = findTool('get_alert_policies')!
    await tool.handler(tool.argsSchema.parse({ accountId: 'acc-1' }), { baseUrl: 'https://api.test', clientId: 'c', clientSecret: 's', fetchImpl })

    const call = new URL(urls.find((u) => u.includes('/v1/alerts/policies'))!)
    expect(call.searchParams.get('accountId')).toBe('acc-1')
    expect(call.searchParams.has('clientId')).toBe(false)
  })
})
