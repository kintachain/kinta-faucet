/**
 * Helpers for reading settings from environment variables (a .env file next to the service).
 * Error messages name the variable but never repeat secret values.
 */

export class ConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ConfigError'
  }
}

export type Env = Readonly<Record<string, string | undefined>>

/** The trimmed value of `name`, or `fallback` when it is missing or empty. */
export function readEnv(env: Env, name: string, fallback: string): string {
  const value = env[name]?.trim()
  return value === undefined || value === '' ? fallback : value
}

export function parseBool(env: Env, name: string, fallback: boolean): boolean {
  const value = readEnv(env, name, fallback ? 'true' : 'false').toLowerCase()
  if (value === 'true' || value === '1' || value === 'yes') return true
  if (value === 'false' || value === '0' || value === 'no') return false
  throw new ConfigError(`${name} must be true or false, got "${value}".`)
}

export function parsePositiveInt(name: string, text: string, max: number, min = 1): number {
  if (!/^\d+$/.test(text)) throw new ConfigError(`${name} must be a whole number, got "${text}".`)
  const value = Number(text)
  if (value < min || value > max) throw new ConfigError(`${name} must be between ${min} and ${max}, got ${value}.`)
  return value
}

/**
 * Parses a decimal token amount such as "1" or "0.5" into base units with `decimals`
 * decimal places. Refuses more precision than the token has.
 */
export function parseTokenAmount(name: string, text: string, decimals: number): bigint {
  const match = /^(\d{1,15})(?:\.(\d+))?$/.exec(text)
  if (!match) throw new ConfigError(`${name} must be a positive number such as 1 or 0.5, got "${text}".`)
  const fraction = match[2] ?? ''
  if (fraction.length > decimals) throw new ConfigError(`${name} allows at most ${decimals} decimal places.`)
  const units = BigInt(match[1] ?? '0') * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, '0') || '0')
  if (units <= 0n) throw new ConfigError(`${name} must be greater than zero.`)
  return units
}

export function parseUrlList(name: string, text: string, protocols: readonly string[] = ['https:', 'http:']): string[] {
  const urls = text
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean)
  if (urls.length === 0) throw new ConfigError(`${name} must list at least one URL.`)
  for (const url of urls) {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      throw new ConfigError(`${name} contains an invalid URL: "${url}".`)
    }
    if (!protocols.includes(parsed.protocol)) {
      throw new ConfigError(`${name} URLs must use ${protocols.join(' or ')}: "${url}".`)
    }
  }
  return urls
}

const EVM_PRIVATE_KEY = /^(0x)?[0-9a-fA-F]{64}$/

export function parseEvmPrivateKey(env: Env, name: string): `0x${string}` {
  const raw = env[name]?.trim() ?? ''
  if (!raw) throw new ConfigError(`${name} is missing. Run "npm run keygen" to create it.`)
  if (!EVM_PRIVATE_KEY.test(raw)) {
    throw new ConfigError(`${name} is not a valid private key (expected 64 hexadecimal characters).`)
  }
  return (raw.startsWith('0x') ? raw : `0x${raw}`) as `0x${string}`
}
