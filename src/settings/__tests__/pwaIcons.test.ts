import { describe, expect, it } from 'vitest'
// @ts-expect-error Node's fs module is available to Vitest tests.
import { existsSync, readFileSync } from 'node:fs'

describe('generated PWA icon files', () => {
  it('contains all PNG files listed in the Vite manifest config', () => {
    const configUrl = new URL('../../../vite.config.ts', import.meta.url)
    const publicDir = new URL('../../../public/', import.meta.url)
    const config = readFileSync(configUrl, 'utf8') as string
    const names = [...config.matchAll(/src:\s*'([^']+\.png)'/g)].map((match) => match[1]!)
    expect(names).toEqual(expect.arrayContaining(['pwa-64x64.png', 'pwa-192x192.png', 'pwa-512x512.png', 'maskable-icon-512x512.png']))
    for (const name of names) expect(existsSync(new URL(name, publicDir))).toBe(true)
    expect(existsSync(new URL('apple-touch-icon-180x180.png', publicDir))).toBe(true)
    expect(existsSync(new URL('favicon.ico', publicDir))).toBe(true)
  })
})
