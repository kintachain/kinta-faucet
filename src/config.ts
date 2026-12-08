/**
 * Settings, read from environment variables (the .env file next to the service).
 * The private key is validated but never printed or logged.
 */
import { loadFaucetConfig, type FaucetConfig } from './faucet/config.js'
import { ConfigError, parseBool, parsePositiveInt, parseUrlList, readEnv, type Env } from './shared/env.js'

export interface ServerConfig {
  readonly port: number
  readonly host: string
  /** Websites allowed to call the API from a browser. */
  readonly allowedOrigins: readonly string[]
  /** Read the client IP from X-Forwarded-For (only behind a reverse proxy you control). */
  readonly trustProxy: boolean
}

export interface AppConfig {
  readonly server: ServerConfig
  readonly faucet: FaucetConfig
}

export function loadServerConfig(env: Env): ServerConfig {
  return {
    port: parsePositiveInt('PORT', readEnv(env, 'PORT', '8787'), 65_535),
    host: readEnv(env, 'HOST', '127.0.0.1'),
    allowedOrigins: parseUrlList('ALLOWED_ORIGINS', readEnv(env, 'ALLOWED_ORIGINS', 'https://kinta.network,https://www.kinta.network')),
    trustProxy: parseBool(env, 'TRUST_PROXY', false),
  }
}

export function loadAppConfig(env: Env): AppConfig {
  return { server: loadServerConfig(env), faucet: loadFaucetConfig(env) }
}

export { ConfigError }
