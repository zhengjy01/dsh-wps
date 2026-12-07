/**
 * dsh-wps — one in-flight browser authorization per plugin instance.
 *
 * The settings panel and the `wps_oauth_start` tool are two entry points to the
 * same flow, so they share this coordinator: the first call creates the
 * auth_code and starts polling, later calls return the same URL while the
 * background poll is still alive. Nothing here tries to launch a browser — the
 * URL goes back to whoever asked and is opened by the user's browser.
 */

import type { WpsStore } from './store.ts'
import type { WpsSupervisor } from './mcp.ts'
import { completeAuthorization, createAuthRequest } from './auth.ts'

/** Outcome of asking the coordinator to start (or join) an authorization. */
export interface AuthorizationStart {
  /** The auth-guide URL the user's browser must open. */
  authUrl: string
  /** False when an authorization was already pending; `authUrl` is the same one. */
  started: boolean
}

/** Shared handle used by the routes and the helper tools. */
export interface AuthCoordinator {
  /** Start an authorization, or return the pending one. */
  start(): AuthorizationStart
}

/**
 * Create the authorization coordinator for one plugin instance.
 * @param store - credential store the token is written to.
 * @param supervisor - MCP supervisor connected once the token arrives.
 * @param onError - receives background failures (the caller logs them).
 */
export function createAuthCoordinator(
  store: WpsStore,
  supervisor: WpsSupervisor,
  onError?: (error: unknown) => void,
): AuthCoordinator {
  let pending: { authUrl: string; done: Promise<void> } | null = null

  return {
    start(): AuthorizationStart {
      if (pending !== null) return { authUrl: pending.authUrl, started: false }
      const request = createAuthRequest()
      const done = completeAuthorization(store, request.code)
        .then(() => supervisor.ensureConnected())
        .catch((error: unknown) => { onError?.(error) })
        .finally(() => { pending = null })
      pending = { authUrl: request.url, done }
      return { authUrl: request.url, started: true }
    },
  }
}
