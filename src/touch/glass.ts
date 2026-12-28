import { h, svg } from '../ui/dom.ts';
import type { Pad } from './steering.ts';
import type { Thumbs } from './thumbs.ts';

export interface TouchGlass {
  readonly root: HTMLElement;
  /** Fit it to the page. Lets go of every finger. */
  fit(): void;
  /** Forget every finger. One that is still down counts again once it moves. */
  letGo(): void;
  /** Show which pads are held and where the steering thumb is. Cheap enough for every frame. */
  draw(): void;
}

const LABELS: Readonly<Record<Pad['id'], string>> = { left: '◀', right: '▶', brake: 'Brake', boost: 'Nitrous' };
/** What the brake is for once there is no road under it. */
const IN_THE_AIR = 'Flick!';
/** Where the steering waits until a thumb comes down, from the left and from the bottom. */
const REST = { x: 118, y: 88 } as const;

const ring = (r: number, isDashed = false): SVGCircleElement =>
  svg('circle', { r, class: isDashed ? 'ring is-dashed' : 'ring' });

/** The pane over the road that two thumbs drive on. It takes every touch below the pause button. */
export function createGlass(thumbs: Thumbs): TouchGlass {
  const drawing = svg('svg', { class: 'pads', 'aria-hidden': 'true' });
  const root = h('div', { class: 'glass' }, drawing);
  const home = ring(58, true);
  const knob = svg('circle', { r: 30, class: 'knob' });
  let marks: { id: Pad['id']; root: SVGGElement; ring: SVGCircleElement; label: SVGTextElement; isHeld: boolean }[] = [];
  let word = '';
  let spot = '';

  const touching = new Set<number>();
  root.addEventListener('pointerdown', (event) => {
    touching.add(event.pointerId);
    // A finger stays with what it touched first. A mouse, on a computer that tries this out, has to be told.
    if (event.pointerType === 'mouse') root.setPointerCapture(event.pointerId);
    thumbs.scheme.press(event.pointerId, event.clientX, event.clientY);
    draw();
  });
  root.addEventListener('pointermove', (event) => {
    const { pointerId: id, clientX: x, clientY: y } = event;
    if (touching.has(id)) thumbs.scheme.drag(id, x, y);
    else if (event.buttons > 0) {
      // It was down before the screen changed under it, and still means it.
      touching.add(id);
      thumbs.scheme.press(id, x, y);
    } else return;
    draw();
  });
  for (const type of ['pointerup', 'pointercancel'] as const) {
    root.addEventListener(type, ({ pointerId }) => {
      touching.delete(pointerId);
      thumbs.scheme.lift(pointerId);
      draw();
    });
  }

  function fit(): void {
    touching.clear();
    thumbs.resize({ width: innerWidth, height: innerHeight });
    marks = thumbs.scheme.pads.map((pad) => {
      const circle = ring(pad.radius);
      const label = svg('text', { y: 6 }, LABELS[pad.id]);
      return { id: pad.id, root: svg('g', { class: `pad-${pad.id}`, transform: `translate(${pad.x} ${pad.y})` }, circle, label), ring: circle, label, isHeld: false };
    });
    drawing.replaceChildren(...marks.map((mark) => mark.root), ...(thumbs.scheme.stick ? [home, knob] : []));
    word = spot = '';
    draw();
  }

  function draw(): void {
    const { pads, stick, hasBoost, isFlying } = thumbs.scheme;
    const brake = isFlying && stick ? IN_THE_AIR : LABELS.brake;
    for (const [i, mark] of marks.entries()) {
      const { isHeld } = pads[i]!;
      if (isHeld !== mark.isHeld) mark.ring.classList.toggle('is-held', (mark.isHeld = isHeld));
      if (mark.id === 'boost') mark.root.style.display = hasBoost ? '' : 'none';
      if (mark.id === 'brake' && brake !== word) mark.label.textContent = word = brake;
    }
    if (!stick) return;
    const y = stick.isDown ? stick.y : innerHeight - REST.y;
    const at = `${stick.isDown ? stick.homeX : REST.x} ${stick.isDown ? stick.x : REST.x} ${y}`;
    if (at === spot) return;
    spot = at;
    const [homeX, x] = at.split(' ');
    home.setAttribute('transform', `translate(${homeX} ${y})`);
    knob.setAttribute('transform', `translate(${x} ${y})`);
    home.classList.toggle('is-idle', !stick.isDown);
  }

  function letGo(): void {
    touching.clear();
    thumbs.scheme.clear();
    draw();
  }

  return { root, fit, letGo, draw };
}
