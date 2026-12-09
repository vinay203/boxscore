import { loadSettings, type ThemeSetting } from './settings'

export type ResolvedTheme = 'light' | 'dark'

export function resolveTheme(setting: ThemeSetting, prefersDark: boolean): ResolvedTheme {
  return setting === 'system' ? (prefersDark ? 'dark' : 'light') : setting
}

export interface ThemeDocument {
  documentElement: { dataset: { theme?: string } }
  querySelector(selector: string): { content: string } | null
}

export function applyTheme(doc: ThemeDocument, theme: ResolvedTheme): void {
  doc.documentElement.dataset.theme = theme
  const meta = doc.querySelector('meta[name="theme-color"]')
  if (meta) meta.content = theme === 'dark' ? '#0B0B0B' : '#FAFAFA'
}

interface ThemeMediaQuery {
  matches: boolean
  subscribe(listener: (matches: boolean) => void): () => void
}

export interface ThemeSyncDependencies {
  doc: ThemeDocument
  loadSettings: typeof loadSettings
  matchMedia(query: string): ThemeMediaQuery
}

function browserDependencies(): ThemeSyncDependencies {
  return {
    doc: document,
    loadSettings,
    matchMedia: (query) => {
      if (typeof window.matchMedia !== 'function') return { matches: false, subscribe: () => () => undefined }
      const media = window.matchMedia(query)
      const subscribe = (listener: (matches: boolean) => void) => {
        const onChange = (event: MediaQueryListEvent) => listener(event.matches)
        if (media.addEventListener) {
          media.addEventListener('change', onChange)
          return () => media.removeEventListener('change', onChange)
        }
        media.addListener(onChange)
        return () => media.removeListener(onChange)
      }
      return { matches: media.matches, subscribe }
    },
  }
}

export function startThemeSync(deps: ThemeSyncDependencies = browserDependencies()): () => void {
  const media = deps.matchMedia('(prefers-color-scheme: dark)')
  applyTheme(deps.doc, resolveTheme(deps.loadSettings().theme, media.matches))
  const unsubscribe = media.subscribe((prefersDark) => {
    const setting = deps.loadSettings().theme
    if (setting === 'system') applyTheme(deps.doc, resolveTheme(setting, prefersDark))
  })
  return unsubscribe
}
