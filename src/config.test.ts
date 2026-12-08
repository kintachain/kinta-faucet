import { describe, expect, it } from 'vitest'
import { ConfigError, loadServerConfig } from './config.js'
import { loadFaucetConfig } from './faucet/config.js'

const KEY = 'ab'.repeat(32)

describe('loadFaucetConfig', () => {
  it('uses the testnet defaults: 1 KINTA every 24 hours', () => {
    const config = loadFaucetConfig({ FAUCET_PRIVATE_KEY: KEY })
    expect(config.privateKey).toBe(`0x${KEY}`)
    expect(config.chainId).toBe(71777)
    expect(config.rpcUrls).toEqual(['https://rpctest.kinta.network', 'https://rpctest2.kinta.network'])
    expect(config.amountWei).toBe(10n ** 18n)
    expect(config.amountText).toBe('1')
    expect(config.cooldownMs).toBe(24 * 60 * 60 * 1000)
    expect(config.maxRecipientBalanceWei).toBe(10n * 10n ** 18n)
  })

  it('reads overrides', () => {
    const config = loadFaucetConfig({
      FAUCET_PRIVATE_KEY: `0x${KEY}`,
      FAUCET_AMOUNT: '0.5',
      FAUCET_COOLDOWN_HOURS: '12',
      FAUCET_MAX_RECIPIENT_BALANCE: 'off',
    })
    expect(config.amountWei).toBe(5n * 10n ** 17n)
    expect(config.cooldownMs).toBe(12 * 60 * 60 * 1000)
    expect(config.maxRecipientBalanceWei).toBeNull()
  })

  it('requires a private key and never echoes it in errors', () => {
    expect(() => loadFaucetConfig({})).toThrow(ConfigError)
    const bad = 'zz'.repeat(32)
    try {
      loadFaucetConfig({ FAUCET_PRIVATE_KEY: bad })
      throw new Error('expected a ConfigError')
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError)
      expect((error as Error).message).not.toContain(bad)
    }
  })

  it.each([
    [{ FAUCET_AMOUNT: '-1' }, /FAUCET_AMOUNT/],
    [{ FAUCET_AMOUNT: '0' }, /greater than zero/],
    [{ FAUCET_COOLDOWN_HOURS: 'soon' }, /FAUCET_COOLDOWN_HOURS/],
    [{ FAUCET_RPC_URLS: 'ftp://rpc.example' }, /FAUCET_RPC_URLS/],
  ])('rejects %o', (overrides, message) => {
    expect(() => loadFaucetConfig({ FAUCET_PRIVATE_KEY: KEY, ...overrides })).toThrow(message)
  })
})

describe('loadServerConfig', () => {
  it('listens locally and trusts no proxy by default', () => {
    const config = loadServerConfig({})
    expect(config).toMatchObject({ host: '127.0.0.1', port: 8787, trustProxy: false })
    expect(config.allowedOrigins).toEqual(['https://kinta.network', 'https://www.kinta.network'])
  })

  it('reads overrides and rejects bad values', () => {
    expect(loadServerConfig({ ALLOWED_ORIGINS: 'https://kinta.network, http://localhost:5173/', TRUST_PROXY: 'true' })).toMatchObject({
      allowedOrigins: ['https://kinta.network', 'http://localhost:5173'],
      trustProxy: true,
    })
    expect(() => loadServerConfig({ PORT: '70000' })).toThrow(/PORT/)
    expect(() => loadServerConfig({ TRUST_PROXY: 'maybe' })).toThrow(/TRUST_PROXY/)
  })
})
