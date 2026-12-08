import { describe, expect, it } from 'vitest'
import { networkKey } from './http.js'

describe('networkKey', () => {
  it('keeps IPv4 addresses as they are', () => {
    expect(networkKey('203.0.113.7')).toBe('203.0.113.7')
    expect(networkKey('::ffff:203.0.113.7')).toBe('203.0.113.7')
  })

  it('groups IPv6 addresses by their /64 network', () => {
    expect(networkKey('2001:db8:85a3:12:8a2e:370:7334:1')).toBe('2001:db8:85a3:12::/64')
    expect(networkKey('2001:db8:85a3:12::99')).toBe('2001:db8:85a3:12::/64')
    expect(networkKey('2001:0db8:85a3:0012:ffff::')).toBe('2001:db8:85a3:12::/64')
    expect(networkKey('2001:db8::1')).toBe('2001:db8:0:0::/64')
    expect(networkKey('::1')).toBe('0:0:0:0::/64')
    expect(networkKey('fe80::1%eth0')).toBe('fe80:0:0:0::/64')
    expect(networkKey('64:ff9b::192.0.2.33')).toBe('64:ff9b:0:0::/64')
  })

  it('passes through values that are not IP addresses', () => {
    expect(networkKey('unknown')).toBe('unknown')
  })
})
