/** Faucet settings (FAUCET_* variables). The faucet pays out on KintaChain Testnet. */
import {
  ConfigError,
  parseEvmPrivateKey,
  parsePositiveInt,
  parseTokenAmount,
  parseUrlList,
  readEnv,
  type Env,
} from '../shared/env.js'

export interface FaucetConfig {
  readonly privateKey: `0x${string}`
  readonly rpcUrls: readonly string[]
  readonly chainId: number
  readonly networkName: string
  readonly symbol: string
  /** Amount sent per claim, in wei, and as entered (for display). */
  readonly amountWei: bigint
  readonly amountText: string
  readonly cooldownMs: number
  /** Recipients holding at least this much are refused. Null disables the check. */
  readonly maxRecipientBalanceWei: bigint | null
  /** Most claims the faucet pays out per hour, across everyone. */
  readonly hourlyLimit: number
  readonly dataFile: string
}

const HOUR_MS = 60 * 60 * 1000

export function loadFaucetConfig(env: Env): FaucetConfig {
  const amountText = readEnv(env, 'FAUCET_AMOUNT', '1')
  const maxBalanceText = readEnv(env, 'FAUCET_MAX_RECIPIENT_BALANCE', '10')
  return {
    privateKey: parseEvmPrivateKey(env, 'FAUCET_PRIVATE_KEY'),
    rpcUrls: parseUrlList('FAUCET_RPC_URLS', readEnv(env, 'FAUCET_RPC_URLS', 'https://rpctest.kinta.network,https://rpctest2.kinta.network')),
    chainId: parsePositiveInt('FAUCET_CHAIN_ID', readEnv(env, 'FAUCET_CHAIN_ID', '71777'), 2 ** 32),
    networkName: readEnv(env, 'FAUCET_NETWORK_NAME', 'KintaChain Testnet'),
    symbol: readEnv(env, 'FAUCET_SYMBOL', 'KINTA'),
    amountWei: parseTokenAmount('FAUCET_AMOUNT', amountText, 18),
    amountText,
    cooldownMs: parsePositiveInt('FAUCET_COOLDOWN_HOURS', readEnv(env, 'FAUCET_COOLDOWN_HOURS', '24'), 24 * 365) * HOUR_MS,
    maxRecipientBalanceWei:
      maxBalanceText === 'off' ? null : parseTokenAmount('FAUCET_MAX_RECIPIENT_BALANCE', maxBalanceText, 18),
    hourlyLimit: parsePositiveInt('FAUCET_HOURLY_LIMIT', readEnv(env, 'FAUCET_HOURLY_LIMIT', '60'), 100_000),
    dataFile: readEnv(env, 'FAUCET_DATA_FILE', './data/claims.json'),
  }
}

export { ConfigError }
