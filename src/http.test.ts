import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { createFaucet } from './faucet/faucet.js'
import { createHandler } from './http.js'
import { createRateLimiter } from './shared/rateLimit.js'
import { ClaimStore } from './faucet/store.js'
import { USER, fakeChain, testConfig } from './faucet/testSupport.js'

let server: Server | undefined

afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()))
  server = undefined
})

async function start(options: { limit?: number; trustProxy?: boolean } = {}) {
  const config = testConfig()
  const store = await ClaimStore.open(null, config.cooldownMs)
  const faucet = createFaucet({ config, chain: fakeChain(), store, log: () => {} })
  const handler = createHandler({
    faucet,
    config: { allowedOrigins: ['https://kinta.network'], trustProxy: options.trustProxy ?? false },
    limiter: createRateLimiter(options.limit ?? 100, 60_000),
    log: () => {},
  })
  server = createServer((req, res) => void handler(req, res))
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return `http://127.0.0.1:${port}`
}

const claim = (base: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${base}/faucet/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://kinta.network', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

describe('faucet HTTP API', () => {
  it('answers the health check', async () => {
    const base = await start()
    const res = await fetch(`${base}/health`)
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ ok: true })
  })

  it('returns faucet info with CORS for the site', async () => {
    const base = await start()
    const res = await fetch(`${base}/faucet/info`, { headers: { Origin: 'https://kinta.network' } })
    expect(res.status).toBe(200)
    expect(res.headers.get('access-control-allow-origin')).toBe('https://kinta.network')
    expect(res.headers.get('cache-control')).toBe('no-store')
    await expect(res.json()).resolves.toMatchObject({ ok: true, amount: '1', cooldownHours: 24 })
  })

  it('pays a claim and then enforces the cooldown with Retry-After', async () => {
    const base = await start()
    const first = await claim(base, { address: USER })
    expect(first.status).toBe(200)
    await expect(first.json()).resolves.toMatchObject({ ok: true, amount: '1' })

    const second = await claim(base, { address: USER })
    expect(second.status).toBe(429)
    expect(second.headers.get('retry-after')).toBe(String(24 * 60 * 60))
  })

  it('answers CORS preflight for allowed sites only', async () => {
    const base = await start()
    const ok = await fetch(`${base}/faucet/claim`, { method: 'OPTIONS', headers: { Origin: 'https://kinta.network' } })
    expect(ok.status).toBe(204)
    expect(ok.headers.get('access-control-allow-methods')).toContain('POST')
    const other = await fetch(`${base}/faucet/claim`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } })
    expect(other.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('refuses requests from other websites', async () => {
    const base = await start()
    const res = await claim(base, { address: USER }, { Origin: 'https://evil.example' })
    expect(res.status).toBe(403)
  })

  it('rejects bad JSON, oversized bodies, wrong methods and unknown paths', async () => {
    const base = await start()
    expect((await claim(base, '{not json')).status).toBe(400)
    expect((await claim(base, { address: USER, pad: 'x'.repeat(4000) })).status).toBe(413)
    expect((await fetch(`${base}/faucet/claim`)).status).toBe(405)
    expect((await fetch(`${base}/faucet/nope`)).status).toBe(404)
    expect((await fetch(`${base}/`)).status).toBe(404)
  })

  it('rate limits bursts of requests per IP', async () => {
    const base = await start({ limit: 2 })
    await fetch(`${base}/faucet/info`)
    await fetch(`${base}/faucet/info`)
    const third = await fetch(`${base}/faucet/info`)
    expect(third.status).toBe(429)
  })

  it('uses X-Forwarded-For only when told the proxy is trusted', async () => {
    const base = await start({ trustProxy: true })
    expect((await claim(base, { address: USER }, { 'X-Forwarded-For': '8.8.8.8' })).status).toBe(200)
    const other = '0x3333333333333333333333333333333333333333'
    // Same forwarded IP: the IP cooldown applies.
    expect((await claim(base, { address: other }, { 'X-Forwarded-For': '8.8.8.8, 10.0.0.1' })).status).toBe(429)
    // Different forwarded IP: allowed.
    expect((await claim(base, { address: other }, { 'X-Forwarded-For': '9.9.9.9' })).status).toBe(200)
  })
})
