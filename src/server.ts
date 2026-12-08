/** Entry point: reads .env, checks the RPC is the expected chain, then serves the API. */
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { ConfigError, loadAppConfig } from './config.js'
import { createChainClient } from './faucet/chain.js'
import { createFaucet } from './faucet/faucet.js'
import { ClaimStore } from './faucet/store.js'
import { createHandler } from './http.js'

const log = (message: string) => console.log(message)

async function main(): Promise<void> {
  if (existsSync('.env')) process.loadEnvFile('.env')
  const { server: serverConfig, faucet: config } = loadAppConfig(process.env)

  const chain = createChainClient(config)
  const actual = await chain.getChainId()
  if (actual !== config.chainId) {
    throw new Error(`The RPC reports chain ID ${actual}, but FAUCET_CHAIN_ID is ${config.chainId}. Refusing to start.`)
  }
  const store = await ClaimStore.open(config.dataFile, config.cooldownMs)
  const faucet = createFaucet({ config, chain, store })
  log(`Faucet: ${config.amountText} ${config.symbol} per claim on ${config.networkName} from ${chain.faucetAddress}.`)

  const handler = createHandler({ config: serverConfig, faucet })
  const server = createServer((req, res) => void handler(req, res))
  server.listen(serverConfig.port, serverConfig.host, () => {
    log(`Listening on http://${serverConfig.host}:${serverConfig.port}.`)
  })

  const shutdown = () => {
    server.close(() => process.exit(0))
  }
  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)
}

main().catch((error: unknown) => {
  console.error(error instanceof ConfigError ? `Configuration error: ${error.message}` : error instanceof Error ? error.message : String(error))
  process.exit(1)
})
