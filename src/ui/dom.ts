type Attrs = Readonly<Record<string, string | number | boolean | undefined>>;
type Child = Node | string;

const SVG_NS = 'http://www.w3.org/2000/svg';

function apply(el: Element, attrs: Attrs, children: Child[]): void {
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    el.setAttribute(name, value === true ? '' : String(value));
  }
  el.append(...children);
}

/** Strings always become text nodes, never markup. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  apply(el, attrs, children);
  return el;
}

export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  apply(el, attrs, children);
  return el;
}

/** A text node that is only written when its content changes. */
export class LiveText {
  readonly node = document.createTextNode('');
  private last = '';

  set(value: string): void {
    if (value === this.last) return;
    this.last = value;
    this.node.data = value;
  }
}

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

/** Movement is dropped under reduced motion; opacity changes stay. */
export function animate(el: Element, frames: Keyframe[], options: KeyframeAnimationOptions): Animation {
  const safe = reducedMotion.matches
    ? frames.map(({ transform: _transform, ...rest }) => ({ opacity: 1, ...rest }))
    : frames;
  return el.animate(safe, options);
}

/** After a mouse click, hand the keyboard back to the game. Keyboard users keep their focus. */
export function releaseAfterClick(event: MouseEvent): void {
  if (event.detail > 0 && event.currentTarget instanceof HTMLElement) event.currentTarget.blur();
}
