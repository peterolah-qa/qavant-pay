// Does a public string contain part of a secret? Used to prove that ids shown to the visitor reveal
// nothing of the session cookie (#83). Compares lowercase hex only (dashes removed).
//
// Why a run of 6 and not 4: an honest 8-hex-character hash shares SOME 4-character run with a
// 32-hex-character UUID in about 0.2 % of sessions (5 × 29 / 16^4) – a test that would fail
// once in ~450 runs for no reason. A run of 6 happens by chance about once in 200 000 sessions
// (3 × 27 / 16^6), while the old leak shared a run of 8. The threshold catches the bug, not luck.
export const LEAK_RUN = 6

export function sharedRun(publicValue: string, secret: string, run = LEAK_RUN): string | null {
  const hex = (s: string) => s.toLowerCase().replace(/[^0-9a-f]/g, '')
  const haystack = hex(secret)
  const needle = hex(publicValue)
  for (let i = 0; i + run <= needle.length; i++) {
    const part = needle.slice(i, i + run)
    if (haystack.includes(part)) return part
  }
  return null
}
