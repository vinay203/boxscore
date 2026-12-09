import { describe, expect, it, vi } from 'vitest'
// @ts-expect-error Node's fs module is available to Vitest tests.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { DEFAULT_APP_SETTINGS } from '../settings'
import { applyTheme, resolveTheme, startThemeSync, type ThemeDocument, type ThemeSyncDependencies } from '../theme'

function fakeDocument() {
  const doc = {
    documentElement: { dataset: {} as { theme?: string } },
    meta: { content: '' },
    querySelector: vi.fn(() => doc.meta),
  }
  return doc
}

describe('theme setting', () => {
  it.each([
    ['system', false, 'light'], ['system', true, 'dark'],
    ['light', false, 'light'], ['light', true, 'light'],
    ['dark', false, 'dark'], ['dark', true, 'dark'],
  ] as const)('resolves %s with prefersDark=%s to %s', (setting, prefersDark, expected) => {
    expect(resolveTheme(setting, prefersDark)).toBe(expected)
  })

  it('applies the dataset theme and updates the theme-color meta when present', () => {
    const doc = fakeDocument()
    applyTheme(doc, 'dark')
    expect(doc.documentElement.dataset.theme).toBe('dark')
    expect(doc.meta.content).toBe('#0B0B0B')
    applyTheme(doc, 'light')
    expect(doc.meta.content).toBe('#FAFAFA')
    expect(doc.querySelector).toHaveBeenCalledWith('meta[name="theme-color"]')
    applyTheme({ ...doc, querySelector: () => null }, 'dark')
  })

  it('starts from saved settings, follows system only in system mode, and unsubscribes', () => {
    const doc = fakeDocument()
    let setting: 'system' | 'light' | 'dark' = 'system'
    let prefersDark = false
    const listeners = new Set<(matches: boolean) => void>()
    const deps: ThemeSyncDependencies = {
      doc: doc as unknown as ThemeDocument,
      loadSettings: () => ({ ...DEFAULT_APP_SETTINGS, theme: setting }),
      matchMedia: (query) => {
        expect(query).toBe('(prefers-color-scheme: dark)')
        return {
          get matches() { return prefersDark },
          subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
        }
      },
    }

    setting = 'dark'
    const stopSavedTheme = startThemeSync(deps)
    expect(doc.documentElement.dataset.theme).toBe('dark')
    stopSavedTheme()
    setting = 'system'
    const unsubscribe = startThemeSync(deps)
    expect(doc.documentElement.dataset.theme).toBe('light')
    prefersDark = true
    for (const listener of listeners) listener(prefersDark)
    expect(doc.documentElement.dataset.theme).toBe('dark')

    setting = 'light'
    applyTheme(doc as unknown as ThemeDocument, 'light')
    prefersDark = false
    for (const listener of listeners) listener(prefersDark)
    expect(doc.documentElement.dataset.theme).toBe('light')

    setting = 'dark'
    applyTheme(doc as unknown as ThemeDocument, 'dark')
    prefersDark = false
    for (const listener of listeners) listener(prefersDark)
    expect(doc.documentElement.dataset.theme).toBe('dark')
    unsubscribe()
    expect(listeners.size).toBe(0)
  })
})

describe('dark theme color tokens', () => {
  const cssUrl = new URL('../../index.css', import.meta.url)
  const componentsUrl = new URL('../../components/', import.meta.url)

  it('defines every root token in the dark theme and leaves no unapproved component or stylesheet hex colors', () => {
    const css = readFileSync(cssUrl, 'utf8') as string
    const root = css.match(/:root\s*\{([^}]+)\}/)?.[1] ?? ''
    const dark = css.match(/\[data-theme=['"]dark['"]\]\s*\{([^}]+)\}/)?.[1] ?? ''
    const tokenNames = (block: string) => new Set([...block.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]!))
    const darkTokens = tokenNames(dark)
    const missing = [...tokenNames(root)].filter((name) => !darkTokens.has(name))
    expect(missing, `Missing dark definitions: ${missing.join(', ')}`).toEqual([])

    const files: URL[] = []
    for (const entry of readdirSync(componentsUrl, { withFileTypes: true })) {
      if (!entry.isDirectory() && entry.name.endsWith('.tsx')) files.push(new URL(entry.name, componentsUrl))
    }
    const allowlist = new Set(['#F97316', '#7C3AED', '#22C55E'])
    const offenders: string[] = []
    for (const [file, source] of [[cssUrl, css] as const, ...files.map((file) => [file, readFileSync(file, 'utf8') as string] as const)]) {
      const scan = file === cssUrl
        ? source.replace(/:root\s*\{[^}]+\}/, '').replace(/\[data-theme=['"]dark['"]\]\s*\{[^}]+\}/, '')
        : source
      for (const match of scan.matchAll(/#[0-9a-fA-F]{3,8}\b/g)) {
        if (!allowlist.has(match[0]!.toUpperCase())) offenders.push(`${file.pathname}: ${match[0]}`)
      }
    }
    expect(offenders, offenders.join('\n')).toEqual([])
  })

  it('has the generated maskable icon', () => {
    expect(existsSync(new URL('../../../public/maskable-icon-512x512.png', import.meta.url))).toBe(true)
  })
})
