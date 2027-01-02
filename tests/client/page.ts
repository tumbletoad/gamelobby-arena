/** As much of a page as the display needs. */
export class Page {
  className = ''; children: Page[] = []; parent: Page | null = null; dataset = {}; own = ''; found = new Map<string, Page>()
  offsetWidth = 0; offsetHeight = 0; offsetTop = 0; offsetLeft = 0
  getBoundingClientRect() { const { offsetWidth: width, offsetHeight: height, offsetTop: top } = this, left = (innerWidth - width) / 2; return { left, right: left + width, top, bottom: top + height, width, height } }
  style: Record<string, any> = { setProperty() {} }
  classList = {
    toggle: (name: string, on = !this.is(name)) => { this.className = this.className.split(' ').filter(n => n && n !== name).concat(on ? name : []).join(' ') },
    add: (name: string) => this.classList.toggle(name, true), remove: (name: string) => this.classList.toggle(name, false),
  }
  is(name: string) { return this.className.split(' ').includes(name) }
  append(...nodes: (Page | string)[]) { for (const node of nodes) if (node instanceof Page) { node.remove(); node.parent = this; this.children.push(node) } else this.own += node }
  before(node: Page) { const { parent } = this; if (!parent) return; node.remove(); parent.children.splice(parent.children.indexOf(this), 0, node); node.parent = parent }
  prepend(node: Page) { this.append(node) }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(node => node !== this); this.parent = null }
  replaceChildren(...nodes: (Page | string)[]) { this.children = []; this.own = ''; this.markup = ''; this.append(...nodes) }
  set textContent(value: string) { this.replaceChildren(); this.own = value }
  get textContent(): string { return this.own + this.children.map(node => node.textContent).join(' ') }
  get firstElementChild() { return this.children[0] }
  animate() { return { cancel() {} } }
  getAnimations() { return [] }
  setAttribute() {}
  markup = ''
  insertAdjacentHTML(position: string, html: string) {
    if (position === 'beforeend') this.markup += html
  }
  querySelectorAll() { return [] }
  /** Whatever was written as text exists once somebody asks for it. */
  querySelector(name: string) { return this.found.get(name) ?? this.found.set(name, new Page()).get(name)! }
  /** All boxes with this class. */
  all(name: string): Page[] { return [...this.is(name) ? [this] : [], ...this.children.flatMap(node => node.all(name))] }
}
/** What the page calls after a change of a size. */
export const resized: (() => void)[] = []
Object.assign(globalThis, {
  document: { createElement: () => new Page(), createElementNS: () => new Page() }, ResizeObserver: class { constructor(change: () => void) { resized.push(change) } observe() {} }, addEventListener() {}, getComputedStyle: () => ({ color: '' }),
  innerWidth: 1920, innerHeight: 1080, devicePixelRatio: 1,
})
