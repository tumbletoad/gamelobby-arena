import type { Say } from '../map/view.ts'

// One short line of news beside the panel of a map. Its place says whose it is, as in the score: what happens to us stands left of the panel,
// what the others do or suffer stands right of it. Nobody needs the colours for that, and whoever stands before the crosshair stays in view.
// Where only kills count there is no panel, and the one line stands in the middle below the score, always in the same place.
const stay = 2.8

const style = `
.news { position: absolute; top: 0; width: max-content; font-size: 1.12em }
.news p { margin: 0; padding: .2em .7em .25em; background: var(--plate); text-shadow: none; text-wrap: balance; overflow-wrap: break-word; opacity: 0 }
.news p:empty { display: none }
.news span { display: block }
.news.us { right: calc(100% + .63em); max-width: min(15.2em, 50vw - 10.6em); text-align: right }
.news.them { left: calc(100% + .63em); max-width: min(10.8em, 50vw - 10.6em); text-align: left }
.news.all { left: 50%; transform: translateX(-50%); max-width: min(20em, 100vw - 3em) }
`

export interface News { side: 'us' | 'them'; color: string; rows: string[] }

/** `colors` has one for each team, or for each runner where everybody is alone, and `own` and `about` count in it. What concerns everybody is about nobody: it stands on the own side, in `tint` if it has one. */
export function news(message: string, own: number, colors: readonly string[], about = -1, tint = ''): News {
  // Each sentence begins its own row.
  return { side: about < 0 || about === own ? 'us' : 'them', color: about < 0 ? tint : colors[about], rows: message.split(/(?<=\.) /) }
}

/** Call it after the panel has its content. Without any, all news has one place, and the next line takes the place of the last one. */
export function createNews(panel: HTMLElement, own: number, colors: readonly string[]): Say {
  const places = panel.firstElementChild ? ['us', 'them'] : ['all']
  panel.insertAdjacentHTML('beforeend', `<style>${style}</style>${places.map(name => `<div class="news ${name}"><p></p></div>`).join('')}`)
  const plate = (name: string) => ({ node: panel.querySelector<HTMLElement>(`.news.${name} p`)!, fades: undefined as Animation | undefined })
  const us = plate(places[0]), plates = { us, them: places[1] ? plate(places[1]) : us }
  return (message, about, tint) => {
    const { side, color, rows } = news(message, own, colors, about, tint), { node, fades } = plates[side]
    node.replaceChildren(...rows.map(row => { const part = document.createElement('span'); part.textContent = row; return part }))
    node.style.color = color
    fades?.cancel()
    const shown = plates[side].fades = node.animate([{ opacity: 0 }, { opacity: 1, offset: 0.06 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], stay * 1000)
    // Only its own words: the next ones have a time of their own. An empty plate has no size, so nobody can be behind it.
    const clear = () => { if (plates[side].fades === shown) node.replaceChildren() }
    shown.onfinish = clear
    return () => { clear(); shown.cancel() }
  }
}
