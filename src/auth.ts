/**
 * dsh-wps — WPS SkillHub browser authorization.
 *
 * The official WPS cloud-doc MCP uses a custom, non-standard auth flow (no
 * MCP OAuth discovery — the well-known endpoint 404s):
 *
 *   1. Generate a random `auth_code`; the browser opens
 *      `https://mcp-center.wps.cn/kdocs-auth/auth-guide?auth_code=<uuid>`.
 *   2. The user logs into WPS and consents; the server marks that auth_code
 *      as authorized.
 *   3. The plugin POLLS the exchange endpoint
 *      `https://api.wps.cn/office/v5/ai/skill_hub/wps_auth/exchange` with the
 *      same auth_code every second until the server returns an access token
 *      (or times out). No loopback callback server is required.
 *
 * The returned token is then used as the `Authorization: Bearer <token>` on
 * every MCP request to https://mcp-center.wps.cn/skill_hub/mcp.
 *
 * Split of responsibilities: this module only creates the auth request and
 * polls the exchange. Showing the URL is the caller's job — the settings panel
 * opens it in the user's browser, because the host process may be headless or
 * remote and `xdg-open`/`open`/`rundll32` has no browser to drive there.
 */

import { randomUUID } from 'node:crypto'
import { execSync } from 'node:child_process'
import {
  WpsStore,
  AUTH_GUIDE_URL,
  EXCHANGE_URL,
} from './store.ts'

/** Maximum wait for the user to complete browser authorization (5 minutes). */
export const AUTH_TIMEOUT_MS = 5 * 60 * 1000
/** How often to poll the exchange endpoint (1 second). */
export const POLL_INTERVAL_MS = 1_000
/** Client identity reported to WPS. */
export const WPS_CLIENT_NAME = 'dsh-wps'
/** Skill version reported to WPS. */
export const WPS_SKILL_VERSION = '1.0.0'

/** Result of the token polling loop. */
export interface PollOutcome {
  token: string
  expiresIn?: number
}

/** One browser-flow authorization request. */
export interface AuthRequest {
  /** The `auth_code` the exchange is polled with. */
  code: string
  /** The auth-guide URL the user's browser must open. */
  url: string
}

/**
 * Create one browser-flow authorization request.
 * @returns the auth_code and the URL that carries it.
 */
export function createAuthRequest(): AuthRequest {
  const code = randomUUID()
  return { code, url: `${AUTH_GUIDE_URL}?auth_code=${code}` }
}

/**
 * Wait for the browser flow to produce a token, then persist it.
 * The caller is responsible for having shown `code`'s URL to the user.
 * @param store - credential store the token is written to.
 * @param code - the auth_code the user authorized.
 * @returns the access token.
 * @throws on timeout, a fatal exchange error, or a store write failure.
 */
export async function completeAuthorization(store: WpsStore, code: string): Promise<string> {
  const { token, expiresIn } = await pollToken(code)
  await store.setToken(token, expiresIn)
  return token
}

/**
 * Open the OS browser for a URL without an extra npm dependency.
 *
 * Best effort only: a headless server has no display, and `xdg-open` may exit
 * successfully without a window ever appearing. The plugin therefore never
 * calls this on the authorization path; the settings panel opens the URL in
 * the browser the user is already looking at.
 */
export function openBrowser(url: string): void {
  const platform = process.platform
  let command: string
  let args: string[]
  switch (platform) {
    case 'win32':
      command = 'rundll32'
      args = ['url.dll,FileProtocolHandler', url]
      break
    case 'darwin':
      command = 'open'
      args = [url]
      break
    default:
      command = 'xdg-open'
      args = [url]
      break
  }
  execSync(`${command} ${args.map((a) => `"${a}"`).join(' ')}`, { stdio: 'ignore' })
}

/**
 * Poll the WPS exchange endpoint until the auth_code yields a token.
 * @param authCode - the browser-flow auth_code.
 * @param timeoutMs - overall deadline.
 * @returns the token (and optional expiry seconds).
 * @throws on timeout or a fatal exchange error (403 enterprise reject / 409 cancelled).
 */
export async function pollToken(authCode: string, timeoutMs = AUTH_TIMEOUT_MS): Promise<PollOutcome> {
  const deadline = Date.now() + timeoutMs
  const body = JSON.stringify({ code: authCode })
  let pollCount = 0

  while (Date.now() < deadline) {
    pollCount += 1
    try {
      const response = await fetch(EXCHANGE_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': `${WPS_CLIENT_NAME}/${WPS_SKILL_VERSION}`,
        },
        body,
        signal: AbortSignal.timeout(15_000),
      })

      if (!response.ok) {
        // Still likely waiting for the user; keep polling but back off slightly.
        await sleep(POLL_INTERVAL_MS)
        continue
      }

      const data = (await response.json()) as Record<string, unknown>
      const nested = (typeof data.data === 'object' && data.data !== null ? data.data as Record<string, unknown> : {})
      const code = data.code ?? nested.code
      const token = (data.token ?? nested.token) as string | undefined
      const expiresIn = (data.expires_in ?? nested.expires_in) as number | undefined

      if (Number(code) === 200 && token) {
        return { token, expiresIn: typeof expiresIn === 'number' ? expiresIn : undefined }
      }
      if (Number(code) === 403) {
        throw new Error('企业账号授权被拒绝，请使用个人 WPS 账号重新授权')
      }
      if (Number(code) === 409) {
        throw new Error('本次授权已取消，请重新授权')
      }
      // Otherwise keep polling for the user to finish logging in.
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('企业') || error instanceof Error && error.message.startsWith('本次')) {
        throw error
      }
      // Network or protocol error during a poll: keep polling for the deadline.
    }
    await sleep(POLL_INTERVAL_MS)
  }

  throw new Error('授权超时（5 分钟），请重新触发授权')
}

/**
 * Legacy one-shot flow: open the browser here, then poll.
 *
 * Kept for CLI use and for hosts that do have a desktop session. The plugin no
 * longer calls it — see {@link createAuthRequest} and {@link completeAuthorization}.
 */
export async function authorize(store: WpsStore): Promise<string> {
  const request = createAuthRequest()
  openBrowser(request.url)
  return completeAuthorization(store, request.code)
}

/**
 * Return the stored token, or throw when the user never authorized.
 *
 * It deliberately never starts an authorization: the auth-guide page has to be
 * opened by the user's browser, which this host process cannot assume it can
 * reach.
 */
export async function ensureAuthenticated(store: WpsStore): Promise<string> {
  const cfg = await store.load()
  if (cfg.token && cfg.token.trim() !== '') return cfg.token
  throw new Error('尚未授权：请在「设置 → WPS」面板点「开始授权」，或调用 wps_oauth_start 获取授权链接。')
}

/** Small sleep helper. */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
