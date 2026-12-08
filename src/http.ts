/**
 * The faucet's HTTP API:
 *   GET  /health        liveness check
 *   GET  /faucet/info   see faucet/routes.ts
 *   POST /faucet/claim
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ServerConfig } from './config.js'
import type { Faucet } from './faucet/faucet.js'
import { handleFaucet } from './faucet/routes.js'
import { HttpError, clientIp, sendJson } from './shared/http.js'
import { createRateLimiter, type RateLimiter } from './shared/rateLimit.js'

const REQUESTS_PER_MINUTE = 30

export interface RouteContext {
  readonly req: IncomingMessage
  readonly res: ServerResponse
  readonly url: URL
  readonly ip: string
  readonly cors: Readonly<Record<string, string>>
}

export interface HandlerDeps {
  readonly config: Pick<ServerConfig, 'allowedOrigins' | 'trustProxy'>
  readonly faucet: Faucet
  readonly limiter?: RateLimiter
  readonly now?: () => number
  readonly log?: (message: string) => void
}

export function createHandler({
  config,
  faucet,
  limiter = createRateLimiter(REQUESTS_PER_MINUTE, 60_000),
  now = Date.now,
  log = console.error,
}: HandlerDeps) {
  const allowed = new Set(config.allowedOrigins)

  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const origin = req.headers.origin
    const cors: Record<string, string> =
      origin && allowed.has(origin)
        ? {
            'Access-Control-Allow-Origin': origin,
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type',
            'Access-Control-Max-Age': '600',
            Vary: 'Origin',
          }
        : { Vary: 'Origin' }

    try {
      const url = new URL(req.url ?? '/', 'http://api.local')

      if (req.method === 'OPTIONS') {
        res.writeHead(204, cors)
        res.end()
        return
      }
      if (url.pathname === '/health') {
        sendJson(res, 200, { ok: true }, cors)
        return
      }

      if (!url.pathname.startsWith('/faucet/')) throw new HttpError(404, 'not-found', 'Not found.')

      // Browsers send Origin on cross-site requests; refuse sites that are not ours.
      if (origin && !allowed.has(origin)) throw new HttpError(403, 'origin-not-allowed', 'This site may not use the API.')

      const ip = clientIp(req, config.trustProxy)
      if (!limiter.hit(ip, now())) throw new HttpError(429, 'too-many-requests', 'Too many requests. Slow down.', 60)

      await handleFaucet({ req, res, url, ip, cors }, faucet)
    } catch (error) {
      if (error instanceof HttpError) {
        const retry: Record<string, string> = error.retryAfterSeconds ? { 'Retry-After': String(error.retryAfterSeconds) } : {}
        sendJson(
          res,
          error.status,
          { ok: false, code: error.code, message: error.message, ...(error.retryAfterSeconds ? { retryAfterSeconds: error.retryAfterSeconds } : {}) },
          { ...cors, ...retry },
        )
        return
      }
      log(`Unexpected error: ${error instanceof Error ? error.message : String(error)}`)
      sendJson(res, 500, { ok: false, code: 'internal', message: 'Something went wrong. Please try again.' }, cors)
    }
  }
}
