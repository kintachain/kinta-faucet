/**
 * Faucet rules: who may claim, how much, and how often. Independent of HTTP, so it can
 * be tested with a fake chain.
 */
import { formatEther } from 'viem'
import type { Address, ChainClient, TxHash } from './chain.js'
import type { FaucetConfig } from './config.js'
import type { ClaimStore } from './store.js'

/** Kept back for gas so the faucet never tries to send more than it can pay for. */
const GAS_RESERVE_WEI = 10n ** 15n // 0.001 KINTA

const ADDRESS = /^0x[0-9a-fA-F]{40}$/
const ZERO_ADDRESS = `0x${'0'.repeat(40)}`

export type ClaimErrorCode =
  | 'invalid-address'
  | 'busy'
  | 'cooldown'
  | 'ip-cooldown'
  | 'rate-limited'
  | 'recipient-funded'
  | 'faucet-empty'
  | 'send-failed'

export type ClaimResult =
  | { readonly ok: true; readonly txHash: TxHash; readonly amount: string; readonly recipient: Address }
  | {
      readonly ok: false
      readonly status: number
      readonly code: ClaimErrorCode
      readonly message: string
      readonly retryAfterSeconds?: number
    }

export interface FaucetInfo {
  readonly network: string
  readonly chainId: number
  readonly symbol: string
  readonly amount: string
  readonly cooldownHours: number
  readonly faucetAddress: Address
  /** Faucet balance in whole tokens, or null if the RPC could not be read. */
  readonly balance: string | null
  /** False when the balance is too low to pay another claim. */
  readonly available: boolean
  /** Addresses holding at least this many whole tokens are refused; null when the check is off. */
  readonly maxRecipientBalance: string | null
}

export interface FaucetDeps {
  readonly config: FaucetConfig
  readonly chain: ChainClient
  readonly store: ClaimStore
  readonly now?: () => number
  readonly log?: (message: string) => void
}

export interface Faucet {
  info(): Promise<FaucetInfo>
  claim(rawAddress: unknown, ip: string): Promise<ClaimResult>
}

const seconds = (ms: number) => Math.ceil(ms / 1000)

function formatWait(ms: number): string {
  const hours = Math.floor(ms / 3_600_000)
  const minutes = Math.ceil((ms % 3_600_000) / 60_000)
  if (hours === 0) return `${minutes} minute${minutes === 1 ? '' : 's'}`
  return `${hours} hour${hours === 1 ? '' : 's'}${minutes ? ` ${minutes} minute${minutes === 1 ? '' : 's'}` : ''}`
}

export function createFaucet({ config, chain, store, now = Date.now, log = console.error }: FaucetDeps): Faucet {
  // Claims in progress, checked and set synchronously so parallel requests cannot double-claim.
  const pendingAddresses = new Set<string>()
  const pendingIps = new Set<string>()
  const needed = config.amountWei + GAS_RESERVE_WEI

  const fail = (status: number, code: ClaimErrorCode, message: string, retryAfterMs?: number): ClaimResult => ({
    ok: false,
    status,
    code,
    message,
    ...(retryAfterMs !== undefined ? { retryAfterSeconds: seconds(retryAfterMs) } : {}),
  })

  return {
    async info() {
      let balance: bigint | null = null
      try {
        balance = await chain.getBalance(chain.faucetAddress)
      } catch (error) {
        log(`Could not read faucet balance: ${(error as Error).message}`)
      }
      return {
        network: config.networkName,
        chainId: config.chainId,
        symbol: config.symbol,
        amount: config.amountText,
        cooldownHours: config.cooldownMs / 3_600_000,
        faucetAddress: chain.faucetAddress,
        balance: balance === null ? null : formatEther(balance),
        available: balance !== null && balance >= needed,
        maxRecipientBalance:
          config.maxRecipientBalanceWei === null ? null : formatEther(config.maxRecipientBalanceWei),
      }
    },

    async claim(rawAddress, ip) {
      if (typeof rawAddress !== 'string' || !ADDRESS.test(rawAddress.trim())) {
        return fail(400, 'invalid-address', 'Enter a valid address: 0x followed by 40 hexadecimal characters.')
      }
      const address = rawAddress.trim().toLowerCase() as Address
      if (address === ZERO_ADDRESS || address === chain.faucetAddress.toLowerCase()) {
        return fail(400, 'invalid-address', 'That address cannot receive from the faucet.')
      }

      if (pendingAddresses.has(address) || pendingIps.has(ip)) {
        return fail(429, 'busy', 'A claim for this address is already being sent. Wait a moment.')
      }

      const at = now()
      const remaining = store.remainingFor(address, ip, at)
      if (remaining.address > 0) {
        return fail(
          429,
          'cooldown',
          `This address already received ${config.amountText} ${config.symbol}. It can claim again in ${formatWait(remaining.address)}.`,
          remaining.address,
        )
      }
      if (remaining.ip > 0) {
        return fail(
          429,
          'ip-cooldown',
          `A claim was already made from your connection. Try again in ${formatWait(remaining.ip)}.`,
          remaining.ip,
        )
      }
      if (store.claimsInLastHour(at) >= config.hourlyLimit) {
        const wait = store.hourlyResetIn(at)
        return fail(429, 'rate-limited', `The faucet is busy right now. Try again in ${formatWait(wait)}.`, wait)
      }

      pendingAddresses.add(address)
      pendingIps.add(ip)
      try {
        if (config.maxRecipientBalanceWei !== null) {
          const recipientBalance = await chain.getBalance(address)
          if (recipientBalance >= config.maxRecipientBalanceWei) {
            return fail(
              400,
              'recipient-funded',
              `This address already holds ${formatEther(recipientBalance)} ${config.symbol}, which is enough for testing.`,
            )
          }
        }

        const faucetBalance = await chain.getBalance(chain.faucetAddress)
        if (faucetBalance < needed) {
          log(`Faucet balance too low: ${formatEther(faucetBalance)} ${config.symbol}`)
          return fail(503, 'faucet-empty', 'The faucet is out of funds right now. Please try again later.')
        }

        const txHash = await chain.send(address, config.amountWei)
        await store.record(address, ip, at)
        return { ok: true, txHash, amount: config.amountText, recipient: address }
      } catch (error) {
        log(`Claim for ${address} failed: ${(error as Error).message}`)
        return fail(502, 'send-failed', 'The transfer could not be sent. Please try again in a few minutes.')
      } finally {
        pendingAddresses.delete(address)
        pendingIps.delete(ip)
      }
    },
  }
}
