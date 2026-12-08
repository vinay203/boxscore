import { afterEach, describe, expect, it, vi } from 'vitest'
import { areHapticsEnabled, setHapticsEnabled } from '../../settings/settings'
import { vibrate } from '../cricket'

describe('vibration helper', () => {
  afterEach(() => {
    setHapticsEnabled(true)
    vi.unstubAllGlobals()
  })

  it('gates vibration by haptics settings and guards missing browser support', () => {
    const mock = vi.fn()
    vi.stubGlobal('navigator', { vibrate: mock })
    setHapticsEnabled(false)
    vibrate('boundary')
    expect(mock).not.toHaveBeenCalled()
    setHapticsEnabled(true)
    vi.stubGlobal('navigator', {})
    expect(() => vibrate('wicket')).not.toThrow()
    expect(areHapticsEnabled()).toBe(true)
  })

  it('passes the named boundary and wicket patterns through when enabled', () => {
    const mock = vi.fn()
    vi.stubGlobal('navigator', { vibrate: mock })
    setHapticsEnabled(true)
    vibrate('boundary')
    vibrate('wicket')
    vibrate()
    expect(mock).toHaveBeenNthCalledWith(1, [15, 40, 15])
    expect(mock).toHaveBeenNthCalledWith(2, [60])
    expect(mock).toHaveBeenNthCalledWith(3, 30)
  })
})
