/**
 * Remembers who claimed and when, so cooldowns survive a restart. Stored as a small
 * JSON file; writes go to a temporary file first and are renamed into place.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'

const HOUR_MS = 60 * 60 * 1000

interface StoreData {
  /** Last claim time per recipient address (lowercase). */
  addresses: Record<string, number>
  /** Last claim time per client IP. */
  ips: Record<string, number>
  /** Times of recent claims, for the hourly limit. */
  claims: number[]
}

function isTimestampRecord(value: unknown): value is Record<string, number> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.values(value).every((item) => typeof item === 'number' && Number.isFinite(item))
  )
}

function parseData(raw: string): StoreData {
  const parsed: unknown = JSON.parse(raw)
  if (typeof parsed !== 'object' || parsed === null) throw new Error('Claim data is not an object')
  const { addresses, ips, claims } = parsed as Partial<StoreData>
  if (!isTimestampRecord(addresses) || !isTimestampRecord(ips) || !Array.isArray(claims)) {
    throw new Error('Claim data has the wrong shape')
  }
  return { addresses, ips, claims: claims.filter((item) => typeof item === 'number') }
}

export interface Remaining {
  /** Milliseconds until this address may claim again (0 = now). */
  readonly address: number
  /** Milliseconds until this IP may claim again (0 = now). */
  readonly ip: number
}

export class ClaimStore {
  private data: StoreData
  private writing: Promise<void> = Promise.resolve()

  private constructor(
    private readonly file: string | null,
    private readonly cooldownMs: number,
    data: StoreData,
  ) {
    this.data = data
  }

  /** Opens the store. Pass null for a memory-only store (tests). */
  static async open(file: string | null, cooldownMs: number): Promise<ClaimStore> {
    let data: StoreData = { addresses: {}, ips: {}, claims: [] }
    if (file) {
      try {
        data = parseData(await readFile(file, 'utf8'))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          throw new Error(`Could not read ${file}: ${(error as Error).message}`)
        }
      }
    }
    return new ClaimStore(file, cooldownMs, data)
  }

  remainingFor(address: string, ip: string, now: number): Remaining {
    const left = (last: number | undefined) => (last === undefined ? 0 : Math.max(0, last + this.cooldownMs - now))
    return { address: left(this.data.addresses[address]), ip: left(this.data.ips[ip]) }
  }

  claimsInLastHour(now: number): number {
    return this.data.claims.filter((at) => at > now - HOUR_MS).length
  }

  /** Milliseconds until the oldest claim in the last hour drops out of the window. */
  hourlyResetIn(now: number): number {
    const recent = this.data.claims.filter((at) => at > now - HOUR_MS)
    return recent.length === 0 ? 0 : Math.max(0, Math.min(...recent) + HOUR_MS - now)
  }

  async record(address: string, ip: string, now: number): Promise<void> {
    const keep = (entries: Record<string, number>) =>
      Object.fromEntries(Object.entries(entries).filter(([, at]) => at > now - this.cooldownMs))
    this.data = {
      addresses: { ...keep(this.data.addresses), [address]: now },
      ips: { ...keep(this.data.ips), [ip]: now },
      claims: [...this.data.claims.filter((at) => at > now - HOUR_MS), now],
    }
    await this.persist()
  }

  private persist(): Promise<void> {
    if (!this.file) return Promise.resolve()
    const file = this.file
    const snapshot = JSON.stringify(this.data)
    this.writing = this.writing.then(async () => {
      await mkdir(path.dirname(file), { recursive: true })
      const temp = `${file}.tmp`
      await writeFile(temp, snapshot, 'utf8')
      await rename(temp, file)
    })
    return this.writing
  }
}
