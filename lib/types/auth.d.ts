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
import { WpsStore } from './store.ts';
/** Maximum wait for the user to complete browser authorization (5 minutes). */
export declare const AUTH_TIMEOUT_MS: number;
/** How often to poll the exchange endpoint (1 second). */
export declare const POLL_INTERVAL_MS = 1000;
/** Client identity reported to WPS. */
export declare const WPS_CLIENT_NAME = "dsh-wps";
/** Skill version reported to WPS. */
export declare const WPS_SKILL_VERSION = "1.0.0";
/** Result of the token polling loop. */
export interface PollOutcome {
    token: string;
    expiresIn?: number;
}
/** One browser-flow authorization request. */
export interface AuthRequest {
    /** The `auth_code` the exchange is polled with. */
    code: string;
    /** The auth-guide URL the user's browser must open. */
    url: string;
}
/**
 * Create one browser-flow authorization request.
 * @returns the auth_code and the URL that carries it.
 */
export declare function createAuthRequest(): AuthRequest;
/**
 * Wait for the browser flow to produce a token, then persist it.
 * The caller is responsible for having shown `code`'s URL to the user.
 * @param store - credential store the token is written to.
 * @param code - the auth_code the user authorized.
 * @returns the access token.
 * @throws on timeout, a fatal exchange error, or a store write failure.
 */
export declare function completeAuthorization(store: WpsStore, code: string): Promise<string>;
/**
 * Open the OS browser for a URL without an extra npm dependency.
 *
 * Best effort only: a headless server has no display, and `xdg-open` may exit
 * successfully without a window ever appearing. The plugin therefore never
 * calls this on the authorization path; the settings panel opens the URL in
 * the browser the user is already looking at.
 */
export declare function openBrowser(url: string): void;
/**
 * Poll the WPS exchange endpoint until the auth_code yields a token.
 * @param authCode - the browser-flow auth_code.
 * @param timeoutMs - overall deadline.
 * @returns the token (and optional expiry seconds).
 * @throws on timeout or a fatal exchange error (403 enterprise reject / 409 cancelled).
 */
export declare function pollToken(authCode: string, timeoutMs?: number): Promise<PollOutcome>;
/**
 * Legacy one-shot flow: open the browser here, then poll.
 *
 * Kept for CLI use and for hosts that do have a desktop session. The plugin no
 * longer calls it — see {@link createAuthRequest} and {@link completeAuthorization}.
 */
export declare function authorize(store: WpsStore): Promise<string>;
/**
 * Return the stored token, or throw when the user never authorized.
 *
 * It deliberately never starts an authorization: the auth-guide page has to be
 * opened by the user's browser, which this host process cannot assume it can
 * reach.
 */
export declare function ensureAuthenticated(store: WpsStore): Promise<string>;
