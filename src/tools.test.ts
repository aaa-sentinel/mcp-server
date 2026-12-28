import { describe, it, expect, vi, beforeEach } from 'vitest'
import { TOOLS, findTool } from './tools'
import { resetTokenCache, type McpClientConfig } from './api-client'

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response
}

function configWithFetch(handleUrl: (url: string) => unknown): McpClientConfig {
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

describe('TOOLS', () => {
  it('son ciento seis, todas de sólo lectura', () => {
    expect(TOOLS).toHaveLength(106)
  })

  it('cada nombre es único', () => {
    expect(new Set(TOOLS.map((t) => t.name)).size).toBe(TOOLS.length)
  })
})

describe('findTool', () => {
  it('devuelve undefined para un nombre desconocido', () => {
    expect(findTool('does_not_exist')).toBeUndefined()
  })
})

describe('herramientas de seguridad y de informes', () => {
  const casos: Array<[string, Record<string, unknown>, string]> = [
    ['get_security_overview', {}, '/v1/security/overview'],
    ['get_security_score', { accountId: 'acc 1' }, '/v1/security/score?accountId=acc+1'],
    ['list_security_findings', { accountId: 'acc-1', source: 'own' }, '/v1/security/findings?accountId=acc-1&source=own'],
    ['list_security_findings', { accountId: 'acc-1', category: 'security_iam' }, '/v1/security/findings?accountId=acc-1&category=security_iam'],
    ['get_security_conformance', { clientId: 'cli-1' }, '/v1/security/conformance?clientId=cli-1'],
    ['get_security_tool_spend', { accountId: 'acc-1' }, '/v1/security/tools?accountId=acc-1'],
    ['get_security_posture_history', { accountId: 'acc-1', days: 365 }, '/v1/security/posture-history?accountId=acc-1&days=365'],
    ['get_security_posture_history', { clientId: 'cli-1' }, '/v1/security/posture-history?clientId=cli-1'],
    ['get_security_pillars', { accountId: 'acc-1' }, '/v1/security/pillars?accountId=acc-1'],
    ['list_compliance_questionnaires', {}, '/v1/security/questionnaires'],
    ['get_compliance_questionnaire', { questionnaireId: 'q 1' }, '/v1/security/questionnaires/q%201'],
    ['list_questionnaire_answer_library', {}, '/v1/security/questionnaires/library'],
    ['list_evidence_documents', {}, '/v1/security/evidence'],
    ['get_dashboard', {}, '/v1/dashboard'],
    ['get_cost_forecast', { accountId: 'acc 1' }, '/v1/reports/forecast/acc%201'],
    ['list_planned_changes', {}, '/v1/finops/planned-changes'],
    ['get_forecast_accuracy', { accountId: 'acc-1' }, '/v1/finops/forecast-accuracy?accountId=acc-1'],
    ['get_forecast_accuracy', { by: 'scope' }, '/v1/finops/forecast-accuracy?by=scope'],
    ['get_invoice_reconciliation', {}, '/v1/finops/invoices'],
    ['list_saas_contracts', {}, '/v1/finops/contracts'],
    ['list_finops_assessments', {}, '/v1/finops/assessments'],
    ['list_practice_actions', {}, '/v1/finops/practice-actions'],
    ['list_finops_reviews', {}, '/v1/finops/reviews'],
    ['get_finops_review', { reviewId: 'anomalies_2026-W51' }, '/v1/finops/reviews/anomalies_2026-W51'],
    ['list_cost_risks', {}, '/v1/finops/risks'],
    ['explore_costs', {}, '/v1/reports/explorer'],
    ['explore_costs', { window: 14, groupBy: 'account', service: 'Amazon S3', groupDaily: true }, '/v1/reports/explorer?window=14&groupBy=account&service=Amazon+S3&groupDaily=true'],
    ['get_month_close', { month: '2026-11', clientId: 'c1' }, '/v1/reports/month-close?month=2026-11&clientId=c1'],
    ['get_commitments', { month: '2026-11' }, '/v1/reports/commitments?month=2026-11'],
    ['get_rule_thresholds', {}, '/v1/rules/thresholds'],
    ['get_rule_thresholds', { clientId: 'cl 1' }, '/v1/rules/thresholds?clientId=cl+1'],
    ['get_finops_year_goals', { year: '2026' }, '/v1/finops/goals/2026'],
    ['get_technology_costs', {}, '/v1/finops/cost-sources/summary'],
    ['get_carbon_emissions', {}, '/v1/finops/emissions'],
    ['get_scope_costs', {}, '/v1/finops/scopes/costs'],
    ['get_scope_costs', { months: 3, scopeId: 'tienda' }, '/v1/finops/scopes/costs?months=3&scopeId=tienda'],
    ['get_carbon_emissions', { method: 'market', month: '2026-11' }, '/v1/finops/emissions?method=market&month=2026-11'],
    ['compare_workload_placement', { vcpus: 4, memoryGib: 16, os: 'linux', provider: 'aws', type: 'm6i.xlarge' }, '/v1/finops/placement?vcpus=4&memoryGib=16&os=linux&provider=aws&type=m6i.xlarge'],
    ['list_placement_decisions', {}, '/v1/finops/placement/decisions'],
    ['get_invoice_reconciliation', { period: '2026-11' }, '/v1/finops/invoices?period=2026-11'],
    ['get_client_closed_billing', { clientId: 'cl 1' }, '/v1/finops/clients/cl%201/billing'],
    ['get_client_closed_billing', { clientId: 'cl-1', period: '2026-10' }, '/v1/finops/clients/cl-1/billing?period=2026-10'],
    ['list_cost_anomalies', { accountId: 'acc-1' }, '/v1/reports/anomalies?accountId=acc-1'],
    ['list_architecture_apps', { accountId: 'acc 1', limit: 50 }, '/v1/architecture/accounts/acc%201/apps?limit=50'],
    ['get_architecture_app', { accountId: 'acc-1', appId: 'unassigned', cursor: 'c1' }, '/v1/architecture/accounts/acc-1/apps/unassigned?cursor=c1'],
    ['get_architecture_graph', { accountId: 'acc-1' }, '/v1/architecture/accounts/acc-1/graph'],
    ['get_architecture_graph', { accountId: 'acc-1', app: 'app_abcdefghijklmnopabcd' }, '/v1/architecture/accounts/acc-1/graph?app=app_abcdefghijklmnopabcd'],
    // Las notas solo si se piden.
    ['get_architecture_graph', { accountId: 'acc-1', includeNotes: false }, '/v1/architecture/accounts/acc-1/graph'],
    ['get_architecture_graph', { accountId: 'acc-1', app: 'app_abcdefghijklmnopabcd', includeNotes: true }, '/v1/architecture/accounts/acc-1/graph?app=app_abcdefghijklmnopabcd&notes=1'],
  ]
  for (const [nombre, args, ruta] of casos) {
    it(`${nombre} llama a ${ruta}`, async () => {
      const urls: string[] = []
      const config = configWithFetch((url) => {
        urls.push(url)
        return {}
      })
      await findTool(nombre)!.handler(args, config)
      expect(urls).toEqual([`https://api.aaa-sentinel.com${ruta}`])
    })
  }

  it('get_security_conformance exige exactamente uno de accountId o clientId', () => {
    const schema = findTool('get_security_conformance')!.argsSchema
    expect(schema.safeParse({}).success).toBe(false)
    expect(schema.safeParse({ accountId: 'a', clientId: 'c' }).success).toBe(false)
    expect(schema.safeParse({ accountId: 'a' }).success).toBe(true)
  })

  it('get_security_posture_history solo acepta 30, 90 o 365 días y uno de accountId o clientId', () => {
    const schema = findTool('get_security_posture_history')!.argsSchema
    expect(schema.safeParse({ accountId: 'a', days: 7 }).success).toBe(false)
    expect(schema.safeParse({ accountId: 'a', clientId: 'c' }).success).toBe(false)
    expect(schema.safeParse({ accountId: 'a', days: 90 }).success).toBe(true)
  })

  it('list_security_findings rechaza un origen desconocido', () => {
    const schema = findTool('list_security_findings')!.argsSchema
    expect(schema.safeParse({ accountId: 'a', source: 'native' }).success).toBe(false)
    expect(schema.safeParse({ accountId: 'a', source: 'guardduty' }).success).toBe(true)
  })
})

describe('list_monitoring_incidents', () => {
  it('pasa la severidad a la query junto a los demás filtros', async () => {
    const urls: string[] = []
    const config = configWithFetch((url) => {
      urls.push(url)
      return { incidents: [] }
    })
    await findTool('list_monitoring_incidents')!.handler({ state: 'open', severity: 'critical', limit: 20 }, config)
    expect(urls).toEqual(['https://api.aaa-sentinel.com/v1/monitoring/incidents?state=open&severity=critical&limit=20'])
  })

  it('argsSchema solo acepta las severidades de la API', () => {
    const schema = findTool('list_monitoring_incidents')!.argsSchema
    expect(schema.safeParse({ severity: 'urgent' }).success).toBe(false)
    for (const severity of ['critical', 'high', 'medium', 'low']) expect(schema.safeParse({ severity }).success).toBe(true)
  })
})

describe('list_accounts', () => {
  it('llama a GET /v1/accounts sin parámetros', async () => {
    const config = configWithFetch((url) => {
      expect(url).toBe('https://api.aaa-sentinel.com/v1/accounts')
      return { accounts: [] }
    })
    const tool = findTool('list_accounts')!
    await tool.handler({}, config)
  })
})

describe('list_scans', () => {
  it('interpola accountId en la ruta, codificado', async () => {
    const config = configWithFetch((url) => {
      expect(url).toBe('https://api.aaa-sentinel.com/v1/accounts/acc%201/scans')
      return { scans: [] }
    })
    const tool = findTool('list_scans')!
    await tool.handler({ accountId: 'acc 1' }, config)
  })

  it('argsSchema rechaza accountId vacío', () => {
    const tool = findTool('list_scans')!
    expect(tool.argsSchema.safeParse({ accountId: '' }).success).toBe(false)
    expect(tool.argsSchema.safeParse({}).success).toBe(false)
  })
})

describe('get_scan', () => {
  it('llama a GET /v1/scans/{scanId}', async () => {
    const config = configWithFetch((url) => {
      expect(url).toBe('https://api.aaa-sentinel.com/v1/scans/scan_1')
      return { scanId: 'scan_1' }
    })
    const tool = findTool('get_scan')!
    await tool.handler({ scanId: 'scan_1' }, config)
  })
})

describe('list_findings', () => {
  it('incluye includeSuppressed en la query sólo si se pasa', async () => {
    const config = configWithFetch((url) => {
      expect(url).toBe('https://api.aaa-sentinel.com/v1/scans/scan_1/findings?includeSuppressed=true')
      return { findings: [] }
    })
    const tool = findTool('list_findings')!
    await tool.handler({ scanId: 'scan_1', includeSuppressed: true }, config)
  })
})

describe('get_reports_summary', () => {
  it('funciona sin accountId', async () => {
    const config = configWithFetch((url) => {
      expect(url).toBe('https://api.aaa-sentinel.com/v1/reports/summary')
      return { summary: {} }
    })
    const tool = findTool('get_reports_summary')!
    await tool.handler({}, config)
  })
})

describe('list_savings', () => {
  it('argsSchema rechaza un type que no está en la lista cerrada', () => {
    const tool = findTool('list_savings')!
    expect(tool.argsSchema.safeParse({ type: 'not-a-real-type' }).success).toBe(false)
    expect(tool.argsSchema.safeParse({ type: 'compute' }).success).toBe(true)
  })

  // La API no tiene cursor: prometer páginas haría que el modelo pidiera una segunda que no existe.
  it('dice que no hay páginas y qué campo va en la divisa de la organización', () => {
    const description = findTool('list_savings')!.description
    expect(description).toContain('not paginated')
    expect(description).toContain('hasMore')
    for (const name of ['list_savings', 'get_cost_forecast', 'get_cost_history', 'get_reports_summary']) {
      expect(findTool(name)!.description).toContain('Converted is always in the organization currency')
    }
  })
})

// Lo que devuelve cada endpoint con importes: el modelo no debe citar como euros un campo en dólares ni al revés.
describe('divisa de los importes en las descripciones', () => {
  const AMOUNT_TOOLS = [
    'list_scans', 'get_scan', 'list_findings', 'get_reports_summary', 'list_savings', 'get_chargeback', 'get_dashboard',
    'get_cost_forecast', 'list_planned_changes', 'get_forecast_accuracy', 'list_cost_anomalies', 'list_security_findings', 'get_security_tool_spend', 'get_security_posture_history',
    'get_account_monthly_costs', 'list_architecture_apps', 'get_architecture_app', 'get_architecture_graph', 'get_cost_history',
    'get_cost_by_tags', 'get_multicloud_report', 'get_unit_cost', 'list_ai_connections', 'get_ai_usage', 'get_ai_connection_usage',
    'get_client_billing', 'get_client_closed_billing', 'get_invoice_reconciliation', 'list_saas_contracts', 'get_finops_review', 'get_finops_year_goals', 'get_technology_costs', 'get_agent_dashboard', 'get_agent_auto_approval', 'list_agent_actions', 'get_agent_action', 'list_agent_history',
    'list_monitoring_incidents', 'get_monitoring_incident', 'list_budgets', 'get_budget', 'get_budget_plan', 'list_leases', 'get_lease',
    'list_environments', 'get_environment_cost', 'list_owner_sources', 'get_team_costs',
  ]

  it.each(AMOUNT_TOOLS)('%s dice en qué divisa va cada importe', (name) => {
    const description = findTool(name)!.description
    expect(description).toMatch(/\bUSD\b|organization currency/)
    // Un nombre de campo concreto: la regla general sola no le dice al modelo qué campo citar.
    expect(description).toMatch(/\w+Usd\b|\w+Converted\b|"currency"/)
  })

  it('get_team_costs dice que solo unassigned.cost y teams[].cost llevan costConverted', () => {
    const description = findTool('get_team_costs')!.description
    expect(description).toContain('Only in that USD case do unassigned.cost and teams[].cost carry a costConverted sibling')
    expect(description).toContain('total and byOrigin never do')
  })

  it('ninguna dice que un importe convertido vaya en USD', () => {
    for (const name of ['list_security_findings', 'get_security_posture_history', 'get_security_tool_spend']) {
      expect(findTool(name)!.description).not.toContain('in USD and approximate')
      expect(findTool(name)!.description).toMatch(/monthlyUsd|spendUsd/)
    }
  })

  it('nombra el campo en dólares y su hermano convertido donde la API los da', () => {
    expect(findTool('list_scans')!.description).toContain('totalMonthlyCostConverted')
    expect(findTool('list_findings')!.description).toContain('estimatedMonthlySavingsUsd is USD')
    expect(findTool('get_dashboard')!.description).toContain('totalPotentialSavingsConverted')
    expect(findTool('get_lease')!.description).toContain('usdMonthly, USD only')
    expect(findTool('get_budget')!.description).toContain("budget's own \"currency\"")
    expect(findTool('get_client_billing')!.description).toContain('can differ from the organization currency')
    expect(findTool('get_unit_cost')!.description).toContain('unitCost is never converted')
    expect(findTool('get_unit_cost')!.description).toContain('When costSource is ai')
    expect(findTool('list_finops_kpis')!.description).toContain('ai_cost_per_million_tokens')
    expect(findTool('get_multicloud_report')!.description).toContain('USD only')
  })
})

describe('get_chargeback', () => {
  it('acepta clientId opcional', async () => {
    const config = configWithFetch((url) => {
      expect(url).toBe('https://api.aaa-sentinel.com/v1/reports/chargeback?clientId=client_1')
      return { byAccount: [] }
    })
    const tool = findTool('get_chargeback')!
    await tool.handler({ clientId: 'client_1' }, config)
  })

  it('pide el reparto por equipo de un mes cerrado', async () => {
    const config = configWithFetch((url) => {
      expect(url).toBe('https://api.aaa-sentinel.com/v1/reports/chargeback?view=team&period=2026-10')
      return { view: 'team', teams: [] }
    })
    const tool = findTool('get_chargeback')!
    await tool.handler(tool.argsSchema.parse({ view: 'team', period: '2026-10' }) as Record<string, unknown>, config)
    expect(tool.argsSchema.safeParse({ view: 'service' }).success).toBe(false)
    expect(tool.argsSchema.safeParse({ period: '2026-13' }).success).toBe(false)
  })
})

describe('herramientas nuevas: lo que no es una llamada directa', () => {
  async function urlOf(name: string, args: Record<string, unknown>): Promise<string> {
    const urls: string[] = []
    const config = configWithFetch((url) => {
      urls.push(url)
      return {}
    })
    const tool = findTool(name)!
    await tool.handler(tool.argsSchema.parse(args) as Record<string, unknown>, config)
    return urls[0]!.replace('https://api.aaa-sentinel.com', '')
  }

  it('count_monitors_by_client pide los recuentos por cliente', async () => {
    expect(await urlOf('count_monitors_by_client', {})).toBe('/v1/monitoring/clients/counts')
  })

  it('list_monitors solo manda pinned cuando es true, y filtra por cliente', async () => {
    expect(await urlOf('list_monitors', {})).toBe('/v1/monitoring/monitors')
    expect(await urlOf('list_monitors', { pinned: false })).toBe('/v1/monitoring/monitors')
    expect(await urlOf('list_monitors', { pinned: true, clientId: 'cli 1' })).toBe('/v1/monitoring/monitors?pinned=true&clientId=cli+1')
  })

  it('get_agent_dashboard va al panel del cliente cuando se le da uno', async () => {
    expect(await urlOf('get_agent_dashboard', {})).toBe('/v1/agent/dashboard')
    expect(await urlOf('get_agent_dashboard', { clientId: 'cli/1' })).toBe('/v1/clients/cli%2F1/agent/dashboard')
  })

  it('list_finops_scopes y get_allocation_rules leen las definiciones, sin argumentos', async () => {
    expect(await urlOf('list_finops_scopes', {})).toBe('/v1/finops/scopes')
    expect(await urlOf('get_allocation_rules', {})).toBe('/v1/finops/allocation/rules')
  })

  it('get_tag_policy lee la de un cliente cuando se le da uno, y get_tag_coverage el mes pedido', async () => {
    expect(await urlOf('get_tag_policy', {})).toBe('/v1/tagging/policy')
    expect(await urlOf('get_tag_policy', { clientId: 'cli/1' })).toBe('/v1/clients/cli%2F1/tagging/policy')
    expect(await urlOf('get_tag_coverage', {})).toBe('/v1/finops/tag-coverage')
    expect(await urlOf('get_tag_coverage', { period: '2026-11' })).toBe('/v1/finops/tag-coverage?period=2026-11')
    expect(findTool('get_tag_coverage')!.argsSchema.safeParse({ period: '2026-13' }).success).toBe(false)
  })

  it('get_region_policy lee la de un cliente cuando se le da uno, y las otras dos no llevan argumentos', async () => {
    expect(await urlOf('get_region_policy', {})).toBe('/v1/policies/regions')
    expect(await urlOf('get_region_policy', { clientId: 'cli/1' })).toBe('/v1/clients/cli%2F1/policies/regions')
    expect(await urlOf('list_region_exceptions', {})).toBe('/v1/policies/regions/exceptions')
    expect(await urlOf('get_region_compliance', {})).toBe('/v1/policies/regions/compliance')
  })

  it('los números van a la query como texto y los que no se pasan no van', async () => {
    expect(await urlOf('list_monitor_results', { monitorId: 'm1', limit: 5, before: '2026-10-15T10:05:00.000Z#eu-west-1' })).toBe(
      '/v1/monitoring/monitors/m1/results?limit=5&before=2026-10-15T10%3A05%3A00.000Z%23eu-west-1',
    )
    expect(await urlOf('get_monitor_uptime', { monitorId: 'm1' })).toBe('/v1/monitoring/monitors/m1/days')
    expect(await urlOf('get_ai_usage', { days: 7, groupBy: 'holder' })).toBe('/v1/ai-providers/usage?days=7&groupBy=holder')
    expect(await urlOf('list_agent_actions', { status: 'pending_approval', limit: 10 })).toBe('/v1/agent/actions?status=pending_approval&limit=10')
  })

  it('list_deployments manda solo los filtros que se pasan y valida servicio y fechas', async () => {
    expect(await urlOf('list_deployments', {})).toBe('/v1/deployments')
    expect(await urlOf('list_deployments', { service: 'checkout-api', environment: 'production', from: '2026-11-01T00:00:00Z', limit: 20 })).toBe(
      '/v1/deployments?service=checkout-api&environment=production&from=2026-11-01T00%3A00%3A00Z&limit=20',
    )
    const schema = findTool('list_deployments')!.argsSchema
    expect(schema.safeParse({ service: 'Checkout API' }).success).toBe(false)
    expect(schema.safeParse({ from: 'yesterday' }).success).toBe(false)
    expect(schema.safeParse({ limit: 201 }).success).toBe(false)
  })

  it('list_budgets y get_budget leen los presupuestos; el id no puede salirse de su ruta', async () => {
    expect(await urlOf('list_budgets', {})).toBe('/v1/budgets')
    const id = 'bud_' + 'a'.repeat(32)
    expect(await urlOf('get_budget', { budgetId: id })).toBe('/v1/budgets/' + id)
    expect(await urlOf('get_budget', { budgetId: '../x' })).toBe('/v1/budgets/..%2Fx')
    expect(await urlOf('get_budget_plan', { budgetId: id, year: '2027' })).toBe('/v1/budgets/' + id + '/plans/2027')
    expect(findTool('get_budget_plan')!.argsSchema.safeParse({ budgetId: id, year: '2027/approve' }).success).toBe(false)
  })

  it('list_leases filtra por entorno, get_lease y get_environment_cost no se salen de su ruta', async () => {
    expect(await urlOf('list_leases', {})).toBe('/v1/leases')
    expect(await urlOf('list_leases', { env: 'pr-412' })).toBe('/v1/leases?env=pr-412')
    const id = 'lse_' + 'b'.repeat(32)
    expect(await urlOf('get_lease', { leaseId: id })).toBe('/v1/leases/' + id)
    expect(await urlOf('get_lease', { leaseId: '../x' })).toBe('/v1/leases/..%2Fx')
    expect(await urlOf('list_environments', {})).toBe('/v1/environments')
    expect(await urlOf('get_environment_cost', { env: 'pr-412' })).toBe('/v1/environments/pr-412/cost')
    expect(await urlOf('list_owner_sources', {})).toBe('/v1/owners')
    expect(await urlOf('get_team_costs', {})).toBe('/v1/owners/teams')
    // El nombre de entorno sigue la regla de la API: minúsculas y sin barras.
    expect(findTool('list_leases')!.argsSchema.safeParse({ env: 'PR 412' }).success).toBe(false)
    expect(findTool('get_environment_cost')!.argsSchema.safeParse({ env: '../x' }).success).toBe(false)
  })

  it('un identificador con barras o espacios no puede salirse de su ruta', async () => {
    expect(await urlOf('get_monitor', { monitorId: '../signing-secret' })).toBe('/v1/monitoring/monitors/..%2Fsigning-secret')
    expect(await urlOf('get_agent_playbook', { playbookId: 'templates' })).toBe('/v1/agent/playbooks/templates')
  })

  it('valida antes de llamar: mes como AAAA-MM, límites y estados del agente', () => {
    const values = findTool('get_metric_values')!.argsSchema
    expect(values.safeParse({ metricId: 'orders', billingPeriod: '2026-08' }).success).toBe(true)
    expect(values.safeParse({ metricId: 'orders', billingPeriod: '2026-13' }).success).toBe(false)
    expect(values.safeParse({ metricId: 'orders', billingPeriod: 'agosto' }).success).toBe(false)
    expect(findTool('get_monitor_uptime')!.argsSchema.safeParse({ monitorId: 'm', days: 91 }).success).toBe(false)
    expect(findTool('list_monitor_results')!.argsSchema.safeParse({ monitorId: 'm', limit: 201 }).success).toBe(false)
    expect(findTool('list_alerts')!.argsSchema.safeParse({ limit: 1.5 }).success).toBe(false)
    expect(findTool('list_agent_actions')!.argsSchema.safeParse({ status: 'done' }).success).toBe(false)
  })
})
