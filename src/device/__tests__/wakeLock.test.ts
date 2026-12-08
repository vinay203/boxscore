import { describe, expect, it, vi } from 'vitest'
import { createWakeLockController, type WakeLockEnvironment } from '../wakeLock'

function fakeEnvironment(request?: WakeLockEnvironment['request']) {
  let visible = true
  let listener: (() => void) | undefined
  const env: WakeLockEnvironment = {
    request,
    isVisible: () => visible,
    onVisibilityChange: (next) => { listener = next; return () => { listener = undefined } },
  }
  return { env, setVisible: (value: boolean) => { visible = value; listener?.() }, listener: () => listener }
}

describe('wake lock controller', () => {
  it('acquires on activation, avoids duplicate requests, releases on inactive and dispose', async () => {
    const release = vi.fn()
    const request = vi.fn(async () => ({ release }))
    const fake = fakeEnvironment(request)
    const controller = createWakeLockController(fake.env)
    controller.setActive(true)
    controller.setActive(true)
    await Promise.resolve()
    expect(request).toHaveBeenCalledTimes(1)
    controller.setActive(false)
    expect(release).toHaveBeenCalledTimes(1)
    controller.setActive(true)
    await Promise.resolve()
    controller.dispose()
    expect(release).toHaveBeenCalledTimes(2)
    expect(fake.listener()).toBeUndefined()
  })

  it('re-requests after the page becomes visible again', async () => {
    const request = vi.fn(async () => ({ release: vi.fn() }))
    const fake = fakeEnvironment(request)
    const controller = createWakeLockController(fake.env)
    controller.setActive(true)
    await Promise.resolve()
    fake.setVisible(false)
    fake.setVisible(true)
    await Promise.resolve()
    expect(request).toHaveBeenCalledTimes(2)
    controller.dispose()
  })

  it('swallows unsupported and rejected requests', async () => {
    const unsupported = createWakeLockController(fakeEnvironment(undefined).env)
    expect(() => unsupported.setActive(true)).not.toThrow()
    unsupported.dispose()
    const rejected = createWakeLockController(fakeEnvironment(async () => { throw new Error('denied') }).env)
    expect(() => rejected.setActive(true)).not.toThrow()
    await Promise.resolve()
    rejected.dispose()
  })
})
