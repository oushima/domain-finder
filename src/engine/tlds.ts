export type TldCategory = 'popular' | 'tech' | 'creative' | 'country' | 'short'

export interface TldInfo {
  ext: string
  category: TldCategory
  wholesaleUsd: number
  renewalUsd: number
  prestigeWeight: number
  rdapBase?: string
}

export const SUPPORTED_TLDS: TldInfo[] = [
  {
    ext: 'com',
    category: 'popular',
    wholesaleUsd: 10.44,
    renewalUsd: 10.44,
    prestigeWeight: 26,
    rdapBase: 'https://rdap.verisign.com/com/v1/domain/',
  },
  {
    ext: 'ai',
    category: 'tech',
    wholesaleUsd: 70.0,
    renewalUsd: 70.0,
    prestigeWeight: 22,
    rdapBase: 'https://rdap.identitydigital.services/rdap/domain/',
  },
  {
    ext: 'io',
    category: 'tech',
    wholesaleUsd: 45.0,
    renewalUsd: 45.0,
    prestigeWeight: 21,
    rdapBase: 'https://rdap.identitydigital.services/rdap/domain/',
  },
  {
    ext: 'dev',
    category: 'tech',
    wholesaleUsd: 14.0,
    renewalUsd: 14.0,
    prestigeWeight: 20,
    rdapBase: 'https://pubapi.registry.google/rdap/domain/',
  },
  {
    ext: 'app',
    category: 'tech',
    wholesaleUsd: 14.0,
    renewalUsd: 14.0,
    prestigeWeight: 20,
    rdapBase: 'https://pubapi.registry.google/rdap/domain/',
  },
  {
    ext: 'co',
    category: 'short',
    wholesaleUsd: 24.0,
    renewalUsd: 24.0,
    prestigeWeight: 19,
  },
  {
    ext: 'net',
    category: 'popular',
    wholesaleUsd: 11.86,
    renewalUsd: 11.86,
    prestigeWeight: 17,
    rdapBase: 'https://rdap.verisign.com/net/v1/domain/',
  },
  {
    ext: 'org',
    category: 'popular',
    wholesaleUsd: 10.11,
    renewalUsd: 10.11,
    prestigeWeight: 18,
    rdapBase: 'https://rdap.publicinterestregistry.org/rdap/domain/',
  },
  {
    ext: 'nl',
    category: 'country',
    wholesaleUsd: 6.5,
    renewalUsd: 6.5,
    prestigeWeight: 18,
    rdapBase: 'https://rdap.sidn.nl/domain/',
  },
  {
    ext: 'jp',
    category: 'country',
    wholesaleUsd: 28.0,
    renewalUsd: 28.0,
    prestigeWeight: 18,
  },
  {
    ext: 'so',
    category: 'short',
    wholesaleUsd: 45.0,
    renewalUsd: 45.0,
    prestigeWeight: 16,
  },
  {
    ext: 'sh',
    category: 'tech',
    wholesaleUsd: 35.0,
    renewalUsd: 35.0,
    prestigeWeight: 15,
    rdapBase: 'https://rdap.identitydigital.services/rdap/domain/',
  },
  {
    ext: 'gg',
    category: 'short',
    wholesaleUsd: 52.0,
    renewalUsd: 52.0,
    prestigeWeight: 15,
  },
  {
    ext: 'me',
    category: 'short',
    wholesaleUsd: 15.0,
    renewalUsd: 15.0,
    prestigeWeight: 15,
    rdapBase: 'https://rdap.identitydigital.services/rdap/domain/',
  },
  {
    ext: 'to',
    category: 'short',
    wholesaleUsd: 38.0,
    renewalUsd: 38.0,
    prestigeWeight: 14,
  },
  {
    ext: 'studio',
    category: 'creative',
    wholesaleUsd: 24.0,
    renewalUsd: 24.0,
    prestigeWeight: 15,
    rdapBase: 'https://rdap.identitydigital.services/rdap/domain/',
  },
  {
    ext: 'design',
    category: 'creative',
    wholesaleUsd: 42.0,
    renewalUsd: 42.0,
    prestigeWeight: 15,
  },
  {
    ext: 'cloud',
    category: 'tech',
    wholesaleUsd: 19.0,
    renewalUsd: 19.0,
    prestigeWeight: 14,
  },
  {
    ext: 'page',
    category: 'creative',
    wholesaleUsd: 10.0,
    renewalUsd: 10.0,
    prestigeWeight: 14,
    rdapBase: 'https://pubapi.registry.google/rdap/domain/',
  },
  {
    ext: 'xyz',
    category: 'popular',
    wholesaleUsd: 10.44,
    renewalUsd: 10.44,
    prestigeWeight: 12,
    rdapBase: 'https://rdap.centralnic.com/xyz/domain/',
  },
  {
    ext: 'tech',
    category: 'tech',
    wholesaleUsd: 44.0,
    renewalUsd: 44.0,
    prestigeWeight: 13,
    rdapBase: 'https://rdap.centralnic.com/tech/domain/',
  },
  {
    ext: 'uk',
    category: 'country',
    wholesaleUsd: 6.8,
    renewalUsd: 6.8,
    prestigeWeight: 16,
    rdapBase: 'https://rdap.nominet.uk/uk/domain/',
  },
  {
    ext: 'de',
    category: 'country',
    wholesaleUsd: 6.2,
    renewalUsd: 6.2,
    prestigeWeight: 16,
  },
  {
    ext: 'eu',
    category: 'country',
    wholesaleUsd: 6.0,
    renewalUsd: 6.0,
    prestigeWeight: 14,
  },
]

export const DEFAULT_TLDS = ['com', 'dev', 'io', 'ai', 'app', 'co']

const tldLookup = new Map<string, TldInfo>(SUPPORTED_TLDS.map((t) => [t.ext, t]))

export function getTldInfo(ext: string): TldInfo {
  const clean = ext.toLowerCase().replace(/^\./, '')
  return (
    tldLookup.get(clean) ?? {
      ext: clean,
      category: 'popular',
      wholesaleUsd: 14.0,
      renewalUsd: 14.0,
      prestigeWeight: 12,
    }
  )
}

export function formatUsd(amount: number): string {
  return `$${amount.toFixed(2)}`
}
