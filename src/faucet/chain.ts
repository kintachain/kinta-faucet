/** The faucet's wallet on KintaChain Testnet: plain native-token transfers, no contracts. */
import { createPublicClient, createWalletClient, defineChain, fallback, http } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import type { FaucetConfig } from './config.js'

export type Address = `0x${string}`
export type TxHash = `0x${string}`

export interface ChainClient {
  readonly faucetAddress: Address
  getChainId(): Promise<number>
  getBalance(address: Address): Promise<bigint>
  /** Sends native tokens and resolves with the transaction hash once the node accepts it. */
  send(to: Address, value: bigint): Promise<TxHash>
}

export function createChainClient(config: FaucetConfig): ChainClient {
  const chain = defineChain({
    id: config.chainId,
    name: config.networkName,
    nativeCurrency: { name: config.symbol, symbol: config.symbol, decimals: 18 },
    rpcUrls: { default: { http: [...config.rpcUrls] } },
  })
  const transport = fallback(config.rpcUrls.map((url) => http(url, { timeout: 15_000, retryCount: 1 })))
  const account = privateKeyToAccount(config.privateKey)
  const publicClient = createPublicClient({ chain, transport })
  const walletClient = createWalletClient({ account, chain, transport })

  // Transfers are signed one at a time so two of them can never pick the same nonce.
  let queue: Promise<unknown> = Promise.resolve()

  return {
    faucetAddress: account.address,
    getChainId: () => publicClient.getChainId(),
    getBalance: (address) => publicClient.getBalance({ address }),
    send: (to, value) => {
      const run = queue.then(() => walletClient.sendTransaction({ account, chain, to, value }))
      queue = run.catch(() => undefined)
      return run
    },
  }
}
