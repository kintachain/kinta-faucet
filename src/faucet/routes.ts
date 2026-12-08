/**
 * Faucet routes:
 *   GET  /faucet/info   amount, cooldown, faucet address and balance
 *   POST /faucet/claim  body {"address": "0x..."}
 */
import { HttpError, field, readJsonBody, requireMethod, sendJson } from '../shared/http.js'
import type { RouteContext } from '../http.js'
import type { Faucet } from './faucet.js'

export async function handleFaucet({ req, res, url, ip, cors }: RouteContext, faucet: Faucet): Promise<void> {
  if (url.pathname === '/faucet/info') {
    requireMethod(req, 'GET')
    sendJson(res, 200, { ok: true, ...(await faucet.info()) }, cors)
    return
  }
  if (url.pathname === '/faucet/claim') {
    requireMethod(req, 'POST')
    const result = await faucet.claim(field(await readJsonBody(req), 'address'), ip)
    if (result.ok) {
      sendJson(res, 200, result, cors)
      return
    }
    const retry: Record<string, string> = result.retryAfterSeconds !== undefined ? { 'Retry-After': String(result.retryAfterSeconds) } : {}
    sendJson(res, result.status, result, { ...cors, ...retry })
    return
  }
  throw new HttpError(404, 'not-found', 'Not found.')
}
