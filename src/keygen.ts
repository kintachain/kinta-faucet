/**
 * `npm run keygen`: creates a new faucet wallet on this machine, writes its private key into
 * .env (permissions 600) and prints only the public address to fund. Refuses to overwrite a
 * key that is already set. The key itself is never printed.
 */
import { chmodSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'

const VARIABLE = 'FAUCET_PRIVATE_KEY'
const ENV_FILE = '.env'

const addressOf = (secret: string): string =>
  privateKeyToAccount((secret.startsWith('0x') ? secret : `0x${secret}`) as `0x${string}`).address

const current = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, 'utf8') : ''
const line = new RegExp(`^${VARIABLE}=(.*)$`, 'm')
const existing = current.match(line)?.[1]?.trim()

if (existing) {
  try {
    console.log(`${VARIABLE} is already set. Wallet address: ${addressOf(existing)}`)
  } catch {
    console.error(`${VARIABLE} is set but is not a valid key. Fix or remove it in ${ENV_FILE}.`)
    process.exitCode = 1
  }
} else {
  const secret = generatePrivateKey()
  const next = line.test(current)
    ? current.replace(line, `${VARIABLE}=${secret}`)
    : `${current}${current && !current.endsWith('\n') ? '\n' : ''}${VARIABLE}=${secret}\n`
  // Tighten an existing file before the secret goes in. A new file is created as 600.
  if (existsSync(ENV_FILE)) chmodSync(ENV_FILE, statSync(ENV_FILE).mode & 0o640)
  writeFileSync(ENV_FILE, next, { mode: 0o600 })
  console.log(`Created a new faucet wallet. Fund this address with test KINTA: ${addressOf(secret)}`)
}
