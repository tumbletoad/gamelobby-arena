import type { GameSession } from 'gamelobby-sdk'

/** Says that the round has failed, with `graphics` when the device is gone for good. `keep` takes what has to be closed before the lobby hears of that. */
export interface Failure { (reason?: 'graphics'): void; keep(part: { dispose(): void }): void }

/** Plays a round. The lobby hears at most once that it failed, whether the start breaks off, the picture is gone for good, or one follows from the other. */
export async function round(session: Pick<GameSession, 'failed'>, play: (fail: Failure) => Promise<void>): Promise<void> {
  const parts: { dispose(): void }[] = []
  let told = false
  const fail = Object.assign((reason?: 'graphics') => {
    if (told) return
    told = true
    for (const part of parts) try { part.dispose() } catch (error) { console.error(error) }
    reason ? session.failed(reason) : session.failed()
  }, { keep(part: { dispose(): void }) { if (told) part.dispose(); else parts.push(part) } })
  try { await play(fail) } catch (error) { console.error(error); fail() }
}
