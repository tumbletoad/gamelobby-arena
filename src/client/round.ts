import type { GameSession } from 'gamelobby-sdk'

/** Says that the round has failed, with `graphics` when the device is gone for good. */
export interface Failure {
  (reason?: 'graphics'): void
  /** Nobody may use a part any more. That is so before the first one is closed. */
  over: boolean
  /**
   * Takes what has to be closed before the lobby hears of a failure. What was kept last is closed first, because it may need what came before it.
   * What comes after the end is closed at once.
   */
  keep(part: { dispose(): void }): void
}

/** Plays a round. The lobby hears at most once that it failed, whether the start breaks off, the picture is gone for good, or one follows from the other. */
export async function round(session: Pick<GameSession, 'failed'>, play: (fail: Failure) => Promise<void>): Promise<void> {
  const parts: { dispose(): void }[] = []
  const fail: Failure = Object.assign((reason?: 'graphics') => {
    if (fail.over) return
    fail.over = true
    while (parts.length) try { parts.pop()!.dispose() } catch (error) { console.error(error) }
    reason ? session.failed(reason) : session.failed()
  }, { over: false, keep(part: { dispose(): void }) { if (fail.over) part.dispose(); else parts.push(part) } })
  try { await play(fail) } catch (error) { console.error(error); fail() }
}
