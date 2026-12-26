/** Movement for the intro. Transform and opacity only, so it all runs on the compositor. */

export const rest = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Resolves when the animation ends, or shortly after it should have if the page is hidden or stalled. */
export async function play(element: Element, frames: Keyframe[], options: KeyframeAnimationOptions): Promise<void> {
  const animation = element.animate(frames, options);
  const length = Number(options.duration ?? 0) + Number(options.delay ?? 0);
  await Promise.race([animation.finished.catch(() => undefined), rest(length + 120)]);
}

/** Two frames, so whatever was just swapped in has been drawn. Hidden pages have no frames. */
const nextPaint = (): Promise<void> =>
  Promise.race([new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))), rest(250)]);

/** The knock that goes through the screen on impact. */
export function settle(element: Element, amount: number): Promise<void> {
  const swings = [1, -0.72, 0.5, -0.32, 0.18, -0.08, 0];
  const frames = swings.map((s, i) => ({
    transform: `translate(${(s * amount).toFixed(1)}px, ${(swings[(i + 2) % swings.length]! * amount * -0.6).toFixed(1)}px)`,
  }));
  return play(element, frames, { duration: 380, easing: 'linear' });
}

/** Chips off the lettering, plus a bolt and some sparks. Each is a CSS shape on its own little arc. */
const DEBRIS = [
  { shape: '0 20%, 70% 0, 100% 60%, 30% 100%', color: '#fbf8ec', size: 0.34, vx: -7.4, vy: -8.2, spin: 620 },
  { shape: '10% 0, 100% 30%, 60% 100%, 0 70%', color: '#d8202c', size: 0.2, vx: -9.8, vy: -5.4, spin: -900 },
  { shape: '0 0, 100% 10%, 80% 90%, 20% 100%', color: '#5d7a86', size: 0.28, vx: -4.8, vy: -10.6, spin: 480 },
  { shape: '0 30%, 60% 0, 100% 100%', color: '#ff7417', size: 0.17, vx: -11.6, vy: -8.4, spin: 1100 },
  { shape: '20% 0, 100% 40%, 40% 100%, 0 60%', color: '#e3e6dc', size: 0.24, vx: -6, vy: -3.6, spin: -520 },
  { shape: '0 0, 100% 40%, 30% 100%', color: '#ffc629', size: 0.16, vx: -8.6, vy: -11, spin: 860 },
  { shape: '30% 0, 70% 0, 100% 50%, 70% 100%, 30% 100%, 0 50%', color: '#8b9a94', size: 0.13, vx: -3.4, vy: -12.4, spin: 1400 },
  { shape: '0 10%, 90% 0, 100% 80%, 10% 100%', color: '#0b4a3a', size: 0.22, vx: -10.4, vy: -2.2, spin: -760 },
] as const;

/** `unit` is the height of the lettering; the arcs scale with it. */
export function fling(parent: HTMLElement, from: { x: number; y: number }, unit: number): void {
  const pieces: HTMLElement[] = [];
  for (const { shape, color, size, vx, vy, spin } of DEBRIS) {
    const chip = document.createElement('i');
    chip.className = 'boot-chip';
    chip.style.cssText = `left:${from.x}px;top:${from.y}px;width:${size * unit}px;height:${size * unit * 0.7}px;background:${color};clip-path:polygon(${shape})`;
    parent.append(chip);
    pieces.push(chip);
    const seconds = 1.15;
    const frames = Array.from({ length: 13 }, (_, i): Keyframe => {
      const t = (i / 12) * seconds;
      const x = vx * t * unit * 0.62;
      const y = (vy * t + 13 * t * t) * unit * 0.62;
      return { transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${(spin * t).toFixed(0)}deg)` };
    });
    void play(chip, frames, { duration: seconds * 1000, fill: 'forwards' });
  }
  for (let i = 0; i < 11; i++) {
    const spark = document.createElement('i');
    spark.className = 'boot-chip boot-spark';
    const angle = Math.PI * (0.62 + 0.078 * i);
    const reach = unit * (1.3 + 1.5 * ((i * 0.618) % 1));
    const turn = (angle * 180) / Math.PI;
    spark.style.cssText = `left:${from.x}px;top:${from.y}px;width:${unit * 0.5}px;height:${Math.max(2, unit * 0.022)}px`;
    parent.append(spark);
    pieces.push(spark);
    const at = (d: number, length: number): string => `rotate(${turn}deg) translateX(${(d * reach).toFixed(1)}px) scaleX(${length})`;
    void play(spark, [{ opacity: 1, transform: at(0, 0.1) }, { opacity: 1, transform: at(0.55, 1), offset: 0.4 }, { opacity: 0, transform: at(1, 0.2) }], {
      duration: 260 + 160 * ((i * 0.37) % 1),
      easing: 'cubic-bezier(0.1, 0.7, 0.4, 1)',
      fill: 'forwards',
    });
  }
  void rest(1300).then(() => pieces.forEach((piece) => piece.remove()));
}

/**
 * The wipe between garage and road: a curve warning sign, the kind with one fat chevron, crossing
 * the screen at speed. Covers in 200 ms and clears in 230.
 */
export async function startWipe(container: HTMLElement, isCalm: boolean, onCovered: () => void): Promise<void> {
  const root = document.createElement('div');
  root.className = 'boot-wipe';
  root.setAttribute('aria-hidden', 'true');
  if (isCalm) {
    root.classList.add('is-calm');
    container.append(root);
    await play(root, [{ opacity: 0 }, { opacity: 1 }], { duration: 160, fill: 'forwards' });
    onCovered();
    await nextPaint();
    await play(root, [{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
    root.remove();
    return;
  }
  // Ends are chevrons: they stick out ahead and are cut in behind by the same amount.
  root.innerHTML =
    '<div><svg viewBox="0 0 200 100" preserveAspectRatio="none"><path fill="#ffc629" d="M0 0H160L200 50 160 100H0L40 50z"/>' +
    '<path d="M150 0H160L200 50 160 100H150L190 50zM118 0H138L178 50 138 100H118L158 50zM0 0H10L50 50 10 100H0L40 50zM22 0H42L82 50 42 100H22L62 50z"/></svg></div>';
  container.append(root);
  const board = root.firstElementChild!;
  // The board is twice the screen's width; centred, its solid middle and both chevrons cover everything.
  await play(board, [{ transform: 'translateX(-76%)' }, { transform: 'translateX(0)' }], {
    duration: 200,
    easing: 'cubic-bezier(0.3, 0.1, 0.5, 1)',
    fill: 'forwards',
  });
  onCovered();
  await nextPaint();
  await play(board, [{ transform: 'translateX(0)' }, { transform: 'translateX(76%)' }], {
    duration: 230,
    easing: 'cubic-bezier(0.5, 0, 0.8, 0.7)',
    fill: 'forwards',
  });
  root.remove();
}
