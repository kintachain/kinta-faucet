import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { FaucetConfig } from './config.js'
import { createFaucet } from './faucet.js'
import { ClaimStore } from './store.js'
import { FAUCET_ADDRESS, ONE, USER, fakeChain, testConfig } from './testSupport.js'

const DAY = 24 * 60 * 60 * 1000

async function setup(
  options: { faucetBalance?: bigint; hourlyLimit?: number; config?: Partial<FaucetConfig> } = {},
) {
  const config = testConfig({ hourlyLimit: options.hourlyLimit ?? 60, ...options.config })
  const chain = fakeChain(options.faucetBalance)
  const store = await ClaimStore.open(null, config.cooldownMs)
  let clock = 1_000_000
  const logs: string[] = []
  const faucet = createFaucet({ config, chain, store, now: () => clock, log: (m) => logs.push(m) })
  return { faucet, chain, logs, advance: (ms: number) => (clock += ms) }
}

describe('faucet claims', () => {
  it('sends exactly 1 KINTA to a valid address', async () => {
    const { faucet, chain } = await setup()
    const result = await faucet.claim(USER, '1.1.1.1')
    expect(result).toMatchObject({ ok: true, amount: '1', recipient: USER })
    expect(chain.sent).toEqual([{ to: USER, value: ONE }])
  })

  it('allows one claim per address every 24 hours', async () => {
    const { faucet, advance } = await setup()
    await faucet.claim(USER, '1.1.1.1')
    const again = await faucet.claim(USER, '2.2.2.2')
    expect(again).toMatchObject({ ok: false, status: 429, code: 'cooldown', retryAfterSeconds: DAY / 1000 })

    advance(DAY - 1000)
    expect(await faucet.claim(USER, '3.3.3.3')).toMatchObject({ ok: false, code: 'cooldown', retryAfterSeconds: 1 })

    advance(1000)
    expect(await faucet.claim(USER, '4.4.4.4')).toMatchObject({ ok: true })
  })

  it('treats addresses case-insensitively for cooldowns', async () => {
    const { faucet } = await setup()
    await faucet.claim(USER, '1.1.1.1')
    const upper = `0x${USER.slice(2).toUpperCase()}`
    expect(await faucet.claim(upper, '2.2.2.2')).toMatchObject({ ok: false, code: 'cooldown' })
  })

  it('limits one claim per IP every 24 hours', async () => {
    const { faucet } = await setup()
    await faucet.claim(USER, '1.1.1.1')
    const other = '0x3333333333333333333333333333333333333333'
    expect(await faucet.claim(other, '1.1.1.1')).toMatchObject({ ok: false, code: 'ip-cooldown' })
  })

  it('refuses parallel claims for the same address', async () => {
    const { faucet, chain } = await setup()
    const [first, second] = await Promise.all([faucet.claim(USER, '1.1.1.1'), faucet.claim(USER, '2.2.2.2')])
    expect([first.ok, second.ok].filter(Boolean)).toHaveLength(1)
    expect(chain.sent).toHaveLength(1)
  })

  it.each([undefined, 42, '', '0x123', `0x${'g'.repeat(40)}`, `0x${'0'.repeat(40)}`])('rejects address %j', async (value) => {
    const { faucet, chain } = await setup()
    expect(await faucet.claim(value, '1.1.1.1')).toMatchObject({ ok: false, status: 400, code: 'invalid-address' })
    expect(chain.sent).toHaveLength(0)
  })

  it("rejects the faucet's own address", async () => {
    const { faucet } = await setup()
    expect(await faucet.claim(FAUCET_ADDRESS, '1.1.1.1')).toMatchObject({ ok: false, code: 'invalid-address' })
  })

  it('refuses addresses that already hold enough for testing', async () => {
    const { faucet, chain } = await setup()
    chain.balances.set(USER, 10n * ONE)
    expect(await faucet.claim(USER, '1.1.1.1')).toMatchObject({ ok: false, code: 'recipient-funded' })
  })

  it('reports an empty faucet without recording a claim', async () => {
    const { faucet, logs } = await setup({ faucetBalance: ONE })
    expect(await faucet.claim(USER, '1.1.1.1')).toMatchObject({ ok: false, status: 503, code: 'faucet-empty' })
    expect(logs.join(' ')).toMatch(/balance too low/)
  })

  it('does not start a cooldown when sending fails', async () => {
    const { faucet, chain } = await setup()
    chain.failSend = true
    expect(await faucet.claim(USER, '1.1.1.1')).toMatchObject({ ok: false, status: 502, code: 'send-failed' })
    chain.failSend = false
    expect(await faucet.claim(USER, '1.1.1.1')).toMatchObject({ ok: true })
  })

  it('enforces the hourly limit across all users', async () => {
    const { faucet, advance } = await setup({ hourlyLimit: 2 })
    await faucet.claim('0x4444444444444444444444444444444444444444', '1.0.0.1')
    await faucet.claim('0x5555555555555555555555555555555555555555', '1.0.0.2')
    expect(await faucet.claim(USER, '1.0.0.3')).toMatchObject({ ok: false, code: 'rate-limited' })
    advance(60 * 60 * 1000)
    expect(await faucet.claim(USER, '1.0.0.3')).toMatchObject({ ok: true })
  })
})

describe('faucet info', () => {
  it('reports amount, cooldown, address and balance', async () => {
    const { faucet } = await setup()
    await expect(faucet.info()).resolves.toEqual({
      network: 'KintaChain Testnet',
      chainId: 71777,
      symbol: 'KINTA',
      amount: '1',
      cooldownHours: 24,
      faucetAddress: FAUCET_ADDRESS,
      balance: '100',
      available: true,
      maxRecipientBalance: '10',
    })
  })

  it('reports no recipient balance limit when the check is off', async () => {
    const { faucet } = await setup({ config: { maxRecipientBalanceWei: null } })
    await expect(faucet.info()).resolves.toMatchObject({ maxRecipientBalance: null })
  })

  it('marks the faucet unavailable when it cannot pay a claim', async () => {
    const { faucet } = await setup({ faucetBalance: ONE / 2n })
    await expect(faucet.info()).resolves.toMatchObject({ available: false, balance: '0.5' })
  })
})

describe('ClaimStore persistence', () => {
  it('keeps cooldowns across restarts', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'kinta-faucet-'))
    const file = path.join(dir, 'data', 'claims.json')
    try {
      const store = await ClaimStore.open(file, DAY)
      await store.record(USER, '1.1.1.1', 5000)
      expect(JSON.parse(await readFile(file, 'utf8')).addresses[USER]).toBe(5000)

      const reopened = await ClaimStore.open(file, DAY)
      expect(reopened.remainingFor(USER, '9.9.9.9', 6000).address).toBe(DAY - 1000)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
