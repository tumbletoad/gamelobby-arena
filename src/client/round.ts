import type { GameSession } from 'gamelobby-sdk'

/** Plays a round. The lobby hears at most once that it failed, whether the start breaks off, the picture is gone for good, or one follows from the other. */
export async function round(session: Pick<GameSession, 'failed'>, play: (fail: () => void) => Promise<void>): Promise<void> {
  let told = false
  const fail = () => { if (!told) { told = true; session.failed() } }
  try { await play(fail) } catch (error) { console.error(error); fail() }
}
