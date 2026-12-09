import { loadSettings, type ThemeSetting } from './settings'

export type ResolvedTheme = 'light' | 'dark'

export function resolveTheme(setting: ThemeSetting, prefersDark: boolean): ResolvedTheme {
  return setting === 'system' ? (prefersDark ? 'dark' : 'light') : setting
}

export function resolveInitialTheme(savedJson: string | null, prefersDark: boolean, isViewer: boolean): ResolvedTheme {
  try {
    if (savedJson) {
      const parsed: unknown = JSON.parse(savedJson)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>
        if (record.schemaVersion === 1 || !('schemaVersion' in record)) return 'light'
        if (record.schemaVersion === 2 && record.settings && typeof record.settings === 'object' && !Array.isArray(record.settings)) {
          const theme = (record.settings as Record<string, unknown>).theme
          if (theme === 'light' || theme === 'dark' || theme === 'system') return resolveTheme(theme, prefersDark)
        }
      }
    }
  } catch { /* Invalid saved settings fall through to the initial app theme. */ }
  return isViewer && prefersDark ? 'dark' : 'light'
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
  readSavedJson?(): string | null
  isViewer?(): boolean
}

function browserDependencies(): ThemeSyncDependencies {
  return {
    doc: document,
    loadSettings,
    readSavedJson: () => {
      try { return localStorage.getItem('boxscore_settings') } catch { return null }
    },
    isViewer: () => typeof location !== 'undefined' && location.hash.startsWith('#live='),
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
  const readTheme = (prefersDark: boolean) => {
    const savedJson = deps.readSavedJson?.() ?? null
    return savedJson !== null || deps.readSavedJson
      ? resolveInitialTheme(savedJson, prefersDark, deps.isViewer?.() ?? false)
      : resolveTheme(deps.loadSettings().theme, prefersDark)
  }
  const followsSystem = () => {
    if (!deps.readSavedJson) return deps.loadSettings().theme === 'system'
    const savedJson = deps.readSavedJson()
    if (savedJson === null) return deps.isViewer?.() ?? false
    try {
      const parsed = JSON.parse(savedJson) as { schemaVersion?: unknown; settings?: { theme?: unknown } }
      if (parsed.schemaVersion !== 2) return false
      const theme = parsed.settings?.theme
      return theme === 'system' || (!['system', 'light', 'dark'].includes(String(theme)) && (deps.isViewer?.() ?? false))
    } catch { return deps.isViewer?.() ?? false }
  }
  applyTheme(deps.doc, readTheme(media.matches))
  const unsubscribe = media.subscribe((prefersDark) => {
    if (followsSystem()) applyTheme(deps.doc, readTheme(prefersDark))
  })
  return unsubscribe
}
