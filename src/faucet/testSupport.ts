/** Fakes shared by the faucet tests. Not part of the service build output's API. */
import type { Address, ChainClient, TxHash } from './chain.js'
import type { FaucetConfig } from './config.js'

export const FAUCET_ADDRESS = '0x1111111111111111111111111111111111111111' as Address
export const USER = '0x2222222222222222222222222222222222222222'
export const ONE = 10n ** 18n

export function testConfig(overrides: Partial<FaucetConfig> = {}): FaucetConfig {
  return {
    privateKey: `0x${'a'.repeat(64)}`,
    rpcUrls: ['https://rpctest.kinta.network'],
    chainId: 71777,
    networkName: 'KintaChain Testnet',
    symbol: 'KINTA',
    amountWei: ONE,
    amountText: '1',
    cooldownMs: 24 * 60 * 60 * 1000,
    maxRecipientBalanceWei: 10n * ONE,
    hourlyLimit: 60,
    dataFile: './data/claims.json',
    ...overrides,
  }
}

export interface FakeChain extends ChainClient {
  readonly balances: Map<string, bigint>
  readonly sent: { to: Address; value: bigint }[]
  failSend: boolean
}

export function fakeChain(faucetBalance = 100n * ONE): FakeChain {
  const balances = new Map<string, bigint>([[FAUCET_ADDRESS.toLowerCase(), faucetBalance]])
  const sent: { to: Address; value: bigint }[] = []
  const chain: FakeChain = {
    faucetAddress: FAUCET_ADDRESS,
    balances,
    sent,
    failSend: false,
    getChainId: async () => 71777,
    getBalance: async (address) => balances.get(address.toLowerCase()) ?? 0n,
    send: async (to, value) => {
      if (chain.failSend) throw new Error('nonce too low')
      sent.push({ to, value })
      return `0x${sent.length.toString(16).padStart(64, '0')}` as TxHash
    },
  }
  return chain
}
