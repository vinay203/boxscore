export function downloadHistoryBackup(text: string, now = new Date()): boolean {
  try {
    const blob = new Blob([text], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `boxscore-backup-${now.toISOString().slice(0, 10)}.json`
    anchor.click()
    URL.revokeObjectURL(url)
    return true
  } catch { return false }
}
