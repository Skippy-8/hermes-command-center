// A stable four-character "train describer" headcode per run, e.g. 2H47.
export function headcode(runId: string): string {
  let h = 2166136261
  for (let i = 0; i < runId.length; i++) {
    h ^= runId.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ" // no I or O: they read as digits
  return `${(h % 9) + 1}${letters[(h >>> 4) % letters.length]}${String((h >>> 9) % 100).padStart(2, "0")}`
}
