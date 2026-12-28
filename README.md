# @aaa-sentinel/mcp-server

Ask Claude, Cursor, VS Code or any other MCP client about your actual **AWS, Azure and Google Cloud**
costs, and get the answer from your own accounts. It is the read-only
[Model Context Protocol](https://modelcontextprotocol.io) server for
[AAA Sentinel](https://app.aaa-sentinel.com/en), and it also covers savings and forecasts, AI spend,
security posture, uptime monitoring, the remediation agent and, for MSPs, your managed clients.

## What you can ask

- *"How much did we spend on AWS, Azure and Google Cloud last month, and which account grew the most?"*
- *"Which account has the most waste right now?"*
- *"How much have we spent on OpenAI, Anthropic and GitHub Copilot this month?"*
- *"Which cost anomalies are open, and which team owns them?"*
- *"Which critical security findings are open in the production account?"*
- *"Why was checkout failing this morning?"*

For example, when you ask which account has the most waste, the assistant calls `list_accounts`,
then `get_reports_summary` and `list_findings`, and answers with your own figures: which account
costs the most, how much of it the open findings could save each month and which resources those
findings point at. When you ask why checkout was failing, it calls `list_monitoring_services`,
`get_service_history` and `list_monitor_results` and tells you when the service went down, when it
recovered and which component failed.

## Your spend, not a price list

Many cost MCP servers answer with public list prices. This one reads the spend AAA Sentinel has
already collected from each provider: AWS Cost Explorer, Azure Cost Management and the Google Cloud
billing export. If that billing data cannot be read, the scan falls back to an estimate. A few tools
do work with list prices, such as comparing regions, and their descriptions say so.

You give this server no cloud credentials: it only holds an OAuth2 client for the AAA Sentinel API,
limited to the scopes you choose. No tool changes anything in your cloud.

## Requirements

- Node.js 20 or newer.
- An OAuth2 application created in the [developer portal](https://app.aaa-sentinel.com/developer/apps).
- Scopes depend on what you want the assistant to be able to read — see the table below. Grant
  only those; the scopes you leave out are simply not reachable from the assistant.
- A **Pro** plan or above: the API is not available on the free plan. Chargeback, cost anomalies,
  unit cost, managed clients and the agent need **Business**, and the security tools also need the
  risk and compliance add-on on the account — the table below says which.

## Configuration

The server speaks stdio: your MCP client launches it as a child process and keeps it alive. All
clients use the same shape of configuration file.

**Claude Desktop** — `claude_desktop_config.json`
(`%APPDATA%\Claude` on Windows, `~/Library/Application Support/Claude` on macOS):

```json
{
  "mcpServers": {
    "aaa-sentinel": {
      "command": "npx",
      "args": ["--yes", "@aaa-sentinel/mcp-server@latest"],
      "env": {
        "AAA_SENTINEL_MCP_CLIENT_ID": "your-client-id",
        "AAA_SENTINEL_MCP_CLIENT_SECRET": "your-client-secret"
      }
    }
  }
}
```

**VS Code** — `.vscode/mcp.json`, using an input so the secret is never written to a file that
could be committed:

```json
{
  "inputs": [
    { "id": "sentinel-secret", "type": "promptString", "description": "AAA Sentinel client secret", "password": true }
  ],
  "servers": {
    "aaa-sentinel": {
      "type": "stdio",
      "command": "npx",
      "args": ["--yes", "@aaa-sentinel/mcp-server@latest"],
      "env": {
        "AAA_SENTINEL_MCP_CLIENT_ID": "your-client-id",
        "AAA_SENTINEL_MCP_CLIENT_SECRET": "${input:sentinel-secret}"
      }
    }
  }
}
```

| Variable | Required | Meaning |
| --- | --- | --- |
| `AAA_SENTINEL_MCP_CLIENT_ID` | yes | Client ID of the OAuth2 application |
| `AAA_SENTINEL_MCP_CLIENT_SECRET` | yes | Client secret. Treat it as a password |
| `AAA_SENTINEL_MCP_BASE_URL` | no | Defaults to `https://api.aaa-sentinel.com`. Must be `https` — the secret is never sent over plain HTTP |
| `AAA_SENTINEL_MCP_DEBUG` | no | Set to `1` to print one line to stderr per tool call with the number of API requests used so far. Off by default |

If a credential is missing or the base URL is not `https`, the process prints one line to
**stderr** and exits with code 1. It does not start half-configured: a client that believes it is
connected to a server that can answer nothing is worse than a client that reports a failure.

## Tools

All of them are **read-only**, and together they cover every read endpoint of the public API
except these seven, which make no sense in a conversation:

- `/v1/accounts/setup`: the data to connect a new account.
- `/v1/ai-usage/telemetry`: the probe SDKs use to learn which usage source reports the token.
- `/v1/integrations`: the Jira/Linear configuration, which carries partially masked tokens.
- `/v1/finops/focus/exports/{exportId}`: signs download links to billing files and writes an audit
  entry per call.
- `/v1/security/code-fixes`: input for `iac-cost fix` in CI; `list_security_findings` already
  returns each finding with its fix.
- `/v1/monitoring/metrics`: Prometheus text for scrapers; `list_monitors` and `get_monitor_uptime`
  give the same data as JSON.
- `/v1/monitoring/services/{serviceId}/health`: the `health+json` endpoint for load balancers — `get_monitoring_service` returns the same
status as plain JSON.

| Tool | Arguments | Scope | Plan |
| --- | --- | --- | --- |
| `list_accounts` | — | `accounts:read` | Pro |
| `list_scans` | `accountId` | `scans:read` | Pro |
| `get_scan` | `scanId` | `scans:read` | Pro |
| `list_findings` | `scanId`, `includeSuppressed?` | `findings:read` | Pro |
| `get_reports_summary` | `accountId?` | `reports:read` | Pro |
| `list_finops_kpis` | `accountId?` | `reports:read` | Pro |
| `list_focus_exports` | — | `reports:read` | Business |
| `list_savings` | `accountId?`, `type?` | `savings:read` | Pro |
| `get_chargeback` | `clientId?`, `view?`, `period?` | `reports:read` | Business |
| `get_dashboard` | `accountId?` | `dashboard:read` | Pro |
| `get_cost_forecast` | `accountId` | `reports:read` | Pro |
| `list_planned_changes` | `accountId?` | `reports:read` | Pro |
| `get_forecast_accuracy` | `accountId?`, `by?` | `reports:read` | Pro (`by=usage` and `by=scope`: Business) |
| `get_invoice_reconciliation` | `period?` | `reports:read` | Business |
| `get_technology_costs` | — | `reports:read` | Business |
| `get_carbon_emissions` | `method?`, `month?` | `reports:read` | Pro |
| `compare_workload_placement` | `vcpus?`, `memoryGib?`, `count?`, `os?`, `hours?`, `diskGb?`, `provider?`, `type?`, `dbEngine?`, `dbVcpus?`, `dbMemoryGib?`, `dbType?` | `reports:read` | Pro |
| `list_placement_decisions` | — | `reports:read` | Pro |
| `list_saas_contracts` | — | `savings:read` | Pro |
| `list_finops_assessments` | — | `reports:read` | Pro |
| `list_practice_actions` | — | `reports:read` | Pro |
| `list_finops_reviews` | — | `reports:read` | Business |
| `get_finops_review` | `reviewId` | `reports:read` | Business |
| `list_cost_risks` | — | `reports:read` | Pro |
| `get_finops_year_goals` | `year` | `reports:read` | Business |
| `list_cost_anomalies` | `accountId?` | `reports:read` | Business |
| `get_security_overview` | — | `security:read` | Pro (accounts without the risk and compliance add-on come back as `teaser`, with no data) |
| `get_security_score` | `accountId` | `security:read` | Pro (without the add-on: `teaser`, no data) |
| `list_security_findings` | `accountId`, `source?`, `category?` | `security:read` | Pro (without the add-on: `teaser`, empty list) |
| `get_security_critical_changes` | `accountId` | `security:read` | Pro (without the add-on: empty list) |
| `list_security_vulnerabilities` | `accountId` | `security:read` | Pro (without the add-on: `teaser`, empty list) |
| `get_security_tool_spend` | `accountId` | `security:read` | Pro + risk and compliance add-on (402 `SECURITY_ADDON_INACTIVE` without it) |
| `get_security_conformance` | `accountId` or `clientId` | `security:read` | Pro + risk and compliance add-on (402 `SECURITY_ADDON_INACTIVE` without it) |
| `get_security_posture_history` | `accountId` or `clientId`, `days?` | `security:read` | Pro (without the add-on: `teaser`, no points) |
| `get_security_pillars` | `accountId` | `findings:read` | Pro (security and reliability counts need the risk and compliance add-on) |
| `list_compliance_questionnaires` | — | `security:read` | Pro |
| `get_compliance_questionnaire` | `questionnaireId` | `security:read` | Pro |
| `list_questionnaire_answer_library` | — | `security:read` | Pro |
| `list_evidence_documents` | — | `security:read` | Pro |
| `get_account` | `accountId` | `accounts:read` | Pro |
| `get_account_monthly_costs` | `accountId` | `accounts:read` | Pro |
| `list_architecture_apps` | `accountId`, `limit?`, `cursor?` | `accounts:read` | Pro |
| `get_architecture_app` | `accountId`, `appId`, `limit?`, `cursor?` | `accounts:read` | Pro |
| `get_architecture_graph` | `accountId`, `app?`, `includeNotes?` (team notes, only when the user asks) | `accounts:read` | Pro |
| `get_cost_history` | `accountId` | `reports:read` | Pro |
| `get_cost_by_tags` | `accountId` | `reports:read` | Pro |
| `get_multicloud_report` | — | `reports:read` | Pro |
| `explore_costs` | `window?`, `groupBy?`, `accountId?`, `clientId?`, `provider?`, `service?`, `groupDaily?`, `limit?` | `reports:read` | Pro |
| `get_month_close` | `month?`, `clientId?` | `reports:read` | Pro |
| `get_commitments` | `month?`, `clientId?` | `reports:read`, `savings:read` | Pro |
| `list_alerts` | `limit?` | `alerts:read` | Pro |
| `get_alert_policies` | `clientId?`, `accountId?` | `alerts:read` | Pro |
| `list_disabled_rules` | `clientId?` | `rules:read` | Pro |
| `get_rule_thresholds` | `clientId?` | `rules:read` | Pro |
| `list_business_metrics` | — | `metrics:read` | Business |
| `get_metric_values` | `metricId`, `billingPeriod` | `metrics:read` | Business |
| `get_unit_cost` | `metricId`, `billingPeriod` | `metrics:read` | Business |
| `list_ai_connections` | — | `ai:read` | Pro |
| `get_ai_usage` | `days?`, `groupBy?` | `ai:read` | Pro |
| `get_ai_connection_usage` | `connectionId` | `ai:read` | Pro |
| `list_clients` | — | `clients:read` | Business |
| `get_client` | `clientId` | `clients:read` | Business |
| `get_client_billing` | `clientId` | `clients:read` | Business |
| `get_client_closed_billing` | `clientId`, `period?` | `clients:read` | Business |
| `get_agent_dashboard` | `clientId?` | `agent:read` | Business |
| `get_agent_auto_approval` | — | `agent:read` | Business |
| `list_agent_actions` | `status?`, `accountId?`, `type?`, `limit?`, `cursor?` | `agent:read` | Business |
| `get_agent_action` | `actionId` | `agent:read` | Business |
| `list_agent_history` | `status?`, `limit?`, `cursor?` | `agent:read` | Business |
| `list_agent_schedules` | — | `agent:read` | Business |
| `get_agent_schedule` | `scheduleId` | `agent:read` | Business |
| `list_agent_playbooks` | — | `agent:read` | Business |
| `get_agent_playbook` | `playbookId` | `agent:read` | Business |
| `list_agent_playbook_templates` | — | `agent:read` | Business |
| `list_monitors` | `pinned?`, `clientId?` | `monitoring:read` | Pro |
| `count_monitors_by_client` | — | `monitoring:read` | Pro |
| `get_monitor` | `monitorId` | `monitoring:read` | Pro |
| `list_monitor_results` | `monitorId`, `limit?`, `before?` | `monitoring:read` | Pro |
| `get_monitor_uptime` | `monitorId`, `days?` | `monitoring:read` | Pro |
| `list_monitoring_services` | — | `monitoring:read` | Pro |
| `get_monitoring_service` | `serviceId` | `monitoring:read` | Pro |
| `get_service_history` | `serviceId`, `limit?` | `monitoring:read` | Pro |
| `list_monitoring_incidents` | `state?`, `monitorId?`, `severity?`, `limit?`, `before?` | `monitoring:read` | Pro |
| `get_monitoring_incident` | `incidentId` | `monitoring:read` | Pro |
| `list_status_pages` | — | `monitoring:read` | Pro |
| `get_status_page` | `pageId` | `monitoring:read` | Pro |
| `list_status_notices` | `pageId` | `monitoring:read` | Pro |
| `list_maintenances` | `monitorId?`, `serviceId?`, `clientId?` | `monitoring:read` | Pro |
| `list_deployments` | `service?`, `environment?`, `accountId?`, `monitoringServiceId?`, `from?`, `to?`, `limit?`, `cursor?` | `deployments:read` | Pro |
| `list_budgets` | — | `budgets:read` | Pro |
| `get_budget` | `budgetId` | `budgets:read` | Pro |
| `get_budget_plan` | `budgetId`, `year` | `budgets:read` | Pro |
| `list_leases` | `env?` | `leases:read` | Pro |
| `get_lease` | `leaseId` | `leases:read` | Pro |
| `list_environments` | — | `leases:read` | Pro |
| `get_environment_cost` | `env` | `leases:read` | Pro |
| `list_owner_sources` | — | `owners:read` | Business |
| `get_team_costs` | — | `owners:read` | Business |
| `get_tag_policy` | `clientId?` | `tagging:read` | Pro |
| `get_tag_coverage` | `period?` | `reports:read` | Business |
| `get_region_policy` | `clientId?` | `policies:read` | Pro |
| `list_region_exceptions` | — | `policies:read` | Pro |
| `get_region_compliance` | — | `policies:read` | Pro |
| `list_finops_scopes` | — | `allocation:read` | Business |
| `get_scope_costs` | `months?`, `scopeId?` | `reports:read` | Business |
| `get_allocation_rules` | — | `allocation:read` | Business |

In `list_savings`, `type` is one of `compute`, `storage`, `network`, `database`, `serverless`,
`governance`; it returns the 50 largest, not paginated (`count` and `hasMore` say whether there are
more). Amounts: a field ending in `Converted` is always in the organization currency
(`currency.code`, approximate) and a field ending in `Usd` is always USD. `source` is one of `own`, `corroborated`, `securityhub`, `guardduty`, `defender`,
`scc`. `billingPeriod` is a month as `YYYY-MM`. The agent `status` filter is one of `proposed`,
`pending_approval`, `pending_second_approval`, `approved`, `executing`, `completed`, `failed`,
`cancelled`, `expired`; `pending_approval` also returns the second-approval queue, since both
wait for a human.

A monitor is `up`, `suspect` or `confirming` (a failure being confirmed from a second region —
not an outage yet), `down`, or `recovering` (still counted as down until the recovery is
confirmed). The last result carries a reason code such as `timeout`, `status_mismatch` or
`queue_dlq_not_empty`; the full list is in the API reference.

The security tools need the risk and compliance add-on enabled on the account (20 €/month per account, taxes included).
Without it they answer with `access: "teaser"` and no scan data, so the assistant can tell
"not enabled" apart from "nothing found".

### Why there is nothing that writes

There is no tool to approve a remediation, launch a playbook, stop an instance, start a security
scan or enable the (billed) risk and compliance add-on, and that is a
decision rather than a gap. An MCP server with write access puts a model — with its own idea of
what is convenient, and a prompt an attacker may have influenced — inside the path that changes
your infrastructure. Execution stays in the product, where it is gated by approvals, dry runs and
an audit trail. The assistant reads and reasons; it does not act.

The same reasoning applies to the scopes: an OAuth2 application registered with only
`accounts:read` and `findings:read` cannot be talked into doing anything else, no matter what the
conversation contains.

## Rate limits and quota

Calls made through this server count against the same monthly quota and per-minute burst limit as
any other API client, and they are billed to the same plan. An assistant that loops over every
account calling `list_findings` will consume quota quickly — the usage page in the portal shows
the consumption per application, so keep this server on its own OAuth2 application if you want to
be able to tell its traffic apart from your CI's.

The server holds a single access token in memory, refreshes it a minute before it expires, and
serialises concurrent refreshes into one request. Every tool costs exactly one API request — none
of them paginates or fans out — so the burst limit maps directly to tool calls per minute. `429`
and `5xx` responses are retried with backoff, honouring `Retry-After` unless the server asks for
more than 10 seconds; when it asks for longer, the error carries the wait so the assistant can
tell you instead of retrying blindly.

What the numbers above do **not** tell you is how many tools your assistant chains together to
answer one question — that is decided by the model, not by us, and it is the multiplier that
decides whether the limit is comfortable. Set `AAA_SENTINEL_MCP_DEBUG=1`, ask a few of your real
questions, and read the running count from your client's MCP log:

```
[mcp] list_accounts — API requests: 1 in the last 60s, 1 total (tokens: 1)
[mcp] list_findings — API requests: 2 in the last 60s, 2 total (tokens: 1)
```

The first number is the one to watch: it is counted over a rolling minute, which is the same
unit as the burst limit, so you can compare it with your plan without doing arithmetic.

## Troubleshooting

**The client shows the server as failed and there is no output.** Look at your client's MCP log,
not at stdout: stdout carries only protocol messages, so every diagnostic goes to stderr. The
usual cause is a missing `AAA_SENTINEL_MCP_CLIENT_ID` or `AAA_SENTINEL_MCP_CLIENT_SECRET`.

**Tools appear but every call answers with an error mentioning HTTP 403.** The OAuth2 application
does not have the scope that tool needs, or your plan does not include it. Scopes are fixed when
the application is created — register a new one rather than trying to widen the old one.

**A tool answers with HTTP 429.** You reached the per-minute burst limit of your plan. The error
states how many seconds are left; it clears on its own, and asking the assistant to work over
fewer accounts at a time is usually enough.

## About AAA Sentinel

AAA Sentinel is a SaaS platform that controls AWS, Azure and Google Cloud costs, AI tool spend, cloud account security and compliance, and the monitoring of serverless APIs, queues and flows. It is for the platform, FinOps, security and finance teams that run their company's cloud, and for MSPs that run their clients' clouds.

Website: <https://app.aaa-sentinel.com/en> · Public MCP server documentation: <https://app.aaa-sentinel.com/en/docs#mcp>

## License

MIT — see [LICENSE](LICENSE). The licence covers this client only; access to the API is governed by
the terms of service at <https://app.aaa-sentinel.com>.
