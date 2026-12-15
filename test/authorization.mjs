// Offline behavior test: auth-URL handoff and disconnect-and-reconnect.
// No network and no real WPS account: the MCP endpoint, the exchange endpoint,
// and the cordis context are stubbed.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const dir = mkdtempSync(path.join(tmpdir(), 'wps-behavior-'))
process.env.DSH_WPS_CONFIG = path.join(dir, 'dsh-wps.json')

const reply = (obj) => ({
  ok: true,
  status: 200,
  headers: new Headers({ 'mcp-session-id': 's1' }),
  async json() { return obj },
  async text() { return JSON.stringify(obj) },
})
const realFetch = globalThis.fetch
globalThis.fetch = async (url, init) => {
  const target = String(url)
  if (target.includes('skill_hub/mcp')) {
    const body = JSON.parse(init.body)
    if (body.method === 'initialize') return reply({ jsonrpc: '2.0', id: body.id, result: { sessionId: 's1' } })
    if (body.method === 'notifications/initialized') return reply({ jsonrpc: '2.0', id: body.id, result: {} })
    if (body.method === 'tools/list') {
      return reply({ jsonrpc: '2.0', id: body.id, result: { tools: [{ name: 'list_my_files', description: 'd', inputSchema: { type: 'object', properties: {} } }] } })
    }
    return reply({ jsonrpc: '2.0', id: body.id, result: { content: [] } })
  }
  if (target.includes('wps_auth/exchange')) return reply({ code: 202, message: 'waiting for login' })
  return realFetch(url, init)
}

const tools = []
const routes = []
let section
const ctx = {
  logger: { error() {}, warn() {}, info() {} },
  tools: { register(definition) { tools.push(definition); return () => {} } },
  webServer: { register(route) { routes.push(route); return () => {} } },
  systemPrompt: { section(value) { section = value; return () => {} } },
  effect(fn) { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => {} },
  on() { return () => {} },
}

const assert = (condition, message) => {
  if (!condition) throw new Error('behavior failed: ' + message)
  console.log('  ✓ ' + message)
}

console.log('dsh-wps behavior')

const mod = await import(new URL('../lib/index.js', import.meta.url).href)
mod.apply(ctx, { enabled: true, announceToAgent: true })

assert(tools.map((tool) => tool.name).join(',') === 'wps_status,wps_oauth_start,wps_test,wps_clear', 'four helper tools registered')
assert(routes.length === 4, 'four panel routes registered')
assert(section?.name === 'plugin:dsh-wps', 'system-prompt announcement registered')

const call = (route, method = 'POST') => new Promise((resolve) => {
  const res = {
    writeHead(status) { this.status = status },
    end(chunk) { resolve({ status: this.status, body: JSON.parse(String(chunk)) }) },
  }
  route.handler({ method, socket: { remoteAddress: '127.0.0.1' }, headers: { host: '127.0.0.1:3080' }, on() {} }, res)
})

const start = routes.find((route) => route.path === '/api/dsh-wps/oauth/start')
const first = await call(start)
const urlPattern = /^https:\/\/mcp-center\.wps\.cn\/kdocs-auth\/auth-guide\?auth_code=[0-9a-f-]{36}$/
assert(first.body.started === true, 'first start reports a fresh authorization')
assert(urlPattern.test(first.body.authUrl), 'first start returns an auth-guide URL')

const second = await call(start)
assert(second.body.started === false, 'second start joins the pending authorization')
assert(second.body.authUrl === first.body.authUrl, 'second start returns the same URL')

const oauthTool = tools.find((tool) => tool.name === 'wps_oauth_start')
const toolOutput = await oauthTool.execute({}, {})
assert(toolOutput.message.includes(first.body.authUrl), 'wps_oauth_start returns the pending URL')

const store = {
  async load() { return { token: 'test-token' } },
  async view() { return { authorized: true } },
}
const supervisor = mod.createSupervisor({ tools: { register() { return () => {} } } }, store)
await supervisor.ensureConnected()
assert(supervisor.isConnected() && supervisor.toolCount() === 1, 'connects and registers discovered tools')

await supervisor.disconnect()
assert(!supervisor.isConnected() && supervisor.toolCount() === 0, 'disconnect drops the connection and tools')
await supervisor.ensureConnected()
assert(supervisor.isConnected() && supervisor.toolCount() === 1, 'reconnects after disconnect')

await supervisor.dispose()
let disposedMessage = ''
try { await supervisor.ensureConnected() } catch (error) { disposedMessage = error.message }
assert(disposedMessage.includes('已卸载'), 'dispose still makes the supervisor unusable')

const testTool = tools.find((tool) => tool.name === 'wps_test')
const unauthorised = await testTool.execute({}, {})
assert(unauthorised.ok === false && unauthorised.message.includes('尚未授权'), 'wps_test reports the missing authorization')

console.log('  all behavior assertions passed')
process.exit(0)
