import './intro.css';
import { fling, play, rest, settle, startWipe } from './motion.ts';
import frameArt from './art/frame.svg?raw';
import hatchedFrameArt from './art/frame-hatched.svg?raw';
import ruleArt from './art/rule.svg?raw';
import signArt from './art/sign.svg?raw';
import wreckedArt from './art/word-wrecked.svg?raw';

export interface IntroCallbacks {
  /** The player clicked or tapped to start. Called once. */
  onStart(): void;
  /** Adds a sound button to the title screen. Report the result back through `setMuted`. */
  onToggleMute?(): void;
}

export interface Trouble {
  title: string;
  message: string;
  advice: string;
}

export interface Intro {
  /** Real loading progress, 0..1, with a short label. Takes over the static markup in index.html. */
  setProgress(fraction: number, label: string): void;
  /**
   * Loading is done; the live game is rendering behind. Resolves when the entrance has finished.
   * With `still`, a slideshow of key art stands in for the live game.
   */
  showTitle(options?: { still?: boolean }): Promise<void>;
  /**
   * Leave for the garage. Resolves when the screen is clear. `swap` runs while the screen is
   * covered, which is the moment to put the garage behind it.
   */
  hide(swap?: () => void | Promise<void>): Promise<void>;
  /** Cover the screen, run `swap` while covered, then reveal. */
  transition(swap: () => void | Promise<void>): Promise<void>;
  /** The game can't go on: a clear, in-character message plus what to do. The first one stays. */
  showError(trouble: Trouble): void;
  setMuted(muted: boolean): void;
  dispose(): void;
}

/** Key art behind the title when there is no live game, in order. */
const STILLS = ['/assets/key-wreck.webp', '/assets/key-roll.webp', '/assets/key-lineup.webp'];

const isCalm = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** `container` holds the #boot element from index.html; everything else is added to it. */
export function createIntro(container: HTMLElement, callbacks: IntroCallbacks): Intro {
  const found = container.querySelector<HTMLElement>('#boot');
  if (!found) throw new Error('createIntro needs the #boot markup from index.html');
  const boot = found;
  const part = <T extends HTMLElement>(selector: string): T => {
    const element = boot.querySelector<T>(selector);
    if (!element) throw new Error(`#boot has no ${selector}`);
    return element;
  };
  for (const [name, art] of [['--frame', frameArt], ['--frame-hatched', hatchedFrameArt], ['--rule', ruleArt]] as const) {
    boot.style.setProperty(name, `url("data:image/svg+xml,${encodeURIComponent(art.trim())}")`);
  }
  const photo = part('.boot-photo');
  const form = part('.boot-form');
  const run = part('.boot-run');
  const word = part('.boot-word');
  const fill = part('.boot-fill');
  const count = part('.boot-count');
  const label = part('.boot-count span');
  const percent = part('.boot-count b');

  let phase: 'loading' | 'title' | 'leaving' | 'gone' | 'error' = 'loading';
  let progress = 0;
  let isMuted = false;
  let hasStarted = false;
  let title: HTMLElement | null = null;
  let muteButton: HTMLButtonElement | null = null;

  // The word starts a little in from the left and has the rest of the screen to drive across.
  const START = 0.034;
  const placeWord = (at: number): string => `translateX(${((START + (1 - START) * at) * 100).toFixed(2)}%)`;

  function setProgress(fraction: number, text: string): void {
    if (phase !== 'loading') return;
    progress = Math.max(progress, Math.min(1, Number.isFinite(fraction) ? fraction : 0));
    // Stop a bumper's width short: the last of it is the crash.
    const shown = progress * 0.97;
    run.style.transform = placeWord(shown);
    fill.style.transform = `translateX(${((progress - 1) * 100).toFixed(2)}%)`;
    const whole = Math.round(progress * 100);
    percent.textContent = `${whole}%`;
    label.textContent = text;
    count.setAttribute('aria-valuenow', String(whole));
    count.setAttribute('aria-valuetext', `${text}, ${whole}%`);
  }

  function start(): void {
    if (hasStarted || phase !== 'title') return;
    hasStarted = true;
    callbacks.onStart();
  }

  function buildTitle(): HTMLElement {
    const root = document.createElement('div');
    root.className = 'boot-title';
    root.innerHTML = `
      <div class="boot-wreck" aria-hidden="true">
        <div class="boot-sign"><div>${signArt}</div></div>
        <div class="boot-wrecked">${wreckedArt}</div>
      </div>
      <button type="button" class="boot-start">
        <span class="boot-keys">Press <kbd>Enter</kbd> or click to start</span>
        <span class="boot-tap">Tap to start</span>
      </button>
      <div class="boot-print">
        <p>Not covered: ramps, gaps, pillars, the sea.</p>
      </div>`;
    if (callbacks.onToggleMute) {
      muteButton = document.createElement('button');
      muteButton.type = 'button';
      muteButton.className = 'boot-mute';
      muteButton.addEventListener('click', (event) => {
        event.stopPropagation();
        // Enter on this button also starts the game; by the time the click arrives we are leaving.
        if (phase === 'title') callbacks.onToggleMute?.();
      });
      root.querySelector('.boot-print')!.append(muteButton);
      paintMute();
    }
    // The whole screen starts the game; the button is there to be seen, focused and read aloud.
    root.addEventListener('click', start);
    return root;
  }

  function focusQuietly(button: HTMLButtonElement): void {
    button.dataset['quiet'] = '';
    button.addEventListener('blur', () => delete button.dataset['quiet'], { once: true });
    button.focus({ preventScroll: true });
  }

  function paintMute(): void {
    if (!muteButton) return;
    muteButton.innerHTML = `Sound ${isMuted ? 'off' : 'on'} <kbd>M</kbd>`;
    muteButton.setAttribute('aria-pressed', String(isMuted));
    muteButton.setAttribute('aria-label', isMuted ? 'Turn sound on' : 'Turn sound off');
  }

  async function buildStills(): Promise<HTMLElement> {
    const root = document.createElement('div');
    root.className = 'boot-stills';
    root.setAttribute('aria-hidden', 'true');
    const images = STILLS.map((src) => {
      const image = new Image();
      image.src = src;
      image.alt = '';
      root.append(image);
      return image;
    });
    // The first one has to be there for the cut; the others can arrive while it is up.
    await Promise.race([images[0]!.decode().catch(() => undefined), rest(1500)]);
    return root;
  }

  async function showTitle(options: { still?: boolean } = {}): Promise<void> {
    if (phase !== 'loading') return;
    setProgress(1, 'Loaded');
    phase = 'title';
    const stills = options.still ? await buildStills() : null;
    title = buildTitle();
    const button = title.querySelector<HTMLButtonElement>('.boot-start')!;
    const clearLoading = (): void => {
      if (phase === 'error') return;
      for (const element of [photo, form, run]) element.remove();
    };

    if (isCalm()) {
      if (stills) boot.prepend(stills);
      boot.append(title);
      await Promise.all([
        play(title, [{ opacity: 0 }, { opacity: 1 }], { duration: 300 }),
        ...[photo, form, run].map((e) => play(e, [{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' })),
      ]);
      clearLoading();
      focusQuietly(button);
      return;
    }

    // The last few metres: foot down, nose diving.
    word.style.animation = 'none';
    run.style.transition = 'none';
    const width = run.getBoundingClientRect().width;
    const from = new DOMMatrix(getComputedStyle(run).transform).m41;
    await play(run, [{ transform: `translateX(${from}px)` }, { transform: `translateX(${width}px)` }], {
      duration: 130 + 260 * Math.min(1, Math.max(0, 1 - from / width) * 2),
      easing: 'cubic-bezier(0.6, 0, 0.95, 0.6)',
      fill: 'forwards',
    });
    if (phase !== 'title') return;

    // Impact. Everything below starts on the same frame.
    const before = word.getBoundingClientRect();
    if (stills) boot.prepend(stills);
    boot.append(title);
    run.style.visibility = 'hidden';
    const wreck = title.querySelector<HTMLElement>('.boot-wreck')!;
    const after = wreck.getBoundingClientRect();
    const size = before.width / after.width;
    const lift = before.bottom - after.bottom;
    const steel = wreck.querySelector<HTMLElement>('.boot-wrecked')!;
    const sign = wreck.querySelector<HTMLElement>('.boot-sign')!;
    fling(boot, { x: innerWidth, y: before.top + before.height * 0.5 }, before.height);

    await Promise.all([
      play(
        steel,
        [
          { transform: `translateY(${lift}px) scale(${size}, ${size * 0.8})`, easing: 'cubic-bezier(0.1, 0.7, 0.3, 1)' },
          { transform: 'translateY(0) scale(0.93, 1.09)', offset: 0.36, easing: 'ease-in-out' },
          { transform: 'scale(1.02, 0.98)', offset: 0.62, easing: 'ease-in-out' },
          { transform: 'none' },
        ],
        { duration: 460 },
      ),
      // One bolt holds.
      play(
        sign,
        [
          { opacity: 1, transform: `translateY(${lift}px) scale(${size}) rotate(0deg)`, easing: 'cubic-bezier(0.2, 0.6, 0.4, 1)' },
          { transform: 'translateY(0) rotate(-3deg)', offset: 0.12, easing: 'cubic-bezier(0.5, 0, 0.8, 0.6)' },
          { transform: 'rotate(31deg)', offset: 0.3, easing: 'ease-in-out' },
          { transform: 'rotate(-6deg)', offset: 0.47, easing: 'ease-in-out' },
          { transform: 'rotate(17deg)', offset: 0.64, easing: 'ease-in-out' },
          { transform: 'rotate(2deg)', offset: 0.81, easing: 'ease-in-out' },
          { transform: 'rotate(7deg)' },
        ],
        { duration: 1500 },
      ),
      play(form, [{ transform: 'none' }, { transform: 'translateY(105%) rotate(1.2deg)' }], { duration: 380, easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)', fill: 'forwards' }),
      play(
        photo,
        [
          { transform: 'none', easing: 'cubic-bezier(0.2, 0.6, 0.4, 1)' },
          { transform: 'translate(-1.5%, -3%) rotate(-2deg)', offset: 0.22, easing: 'cubic-bezier(0.5, 0, 0.9, 0.55)' },
          { transform: 'translate(-9%, 128%) rotate(-15deg)' },
        ],
        { duration: 720, fill: 'forwards' },
      ),
      settle(title, before.height * 0.09),
      play(title.querySelector('.boot-print')!, [{ opacity: 0 }, { opacity: 1 }], { duration: 120, delay: 250, fill: 'backwards' }),
      play(
        button,
        [
          { opacity: 0, transform: 'translateY(160%) rotate(-7deg)', easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' },
          { opacity: 1, transform: 'translateY(-14%) rotate(1.6deg)', offset: 0.55, easing: 'ease-in-out' },
          { transform: 'translateY(3%) rotate(-0.4deg)', offset: 0.8, easing: 'ease-in-out' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 440, delay: 420, fill: 'backwards' },
      ).then(() => focusQuietly(button)),
    ]);
    clearLoading();
  }

  function clear(): void {
    phase = 'gone';
    boot.replaceChildren();
    boot.hidden = true;
    title = muteButton = null;
  }

  async function hide(swap?: () => void | Promise<void>): Promise<void> {
    if (phase === 'leaving' || phase === 'gone') return;
    phase = 'leaving';
    hasStarted = true;
    // Drives on through the edge of the screen, and the wipe follows it out.
    if (title && !isCalm()) {
      const wreck = title.querySelector<HTMLElement>('.boot-wreck')!;
      void play(wreck, [{ transform: 'none' }, { transform: 'translateX(-1.5%)', offset: 0.3 }, { transform: 'translateX(60%)' }], { duration: 300, easing: 'ease-in', fill: 'forwards' });
      await rest(70);
    }
    await wipe(() => {
      clear();
      return swap?.();
    });
  }

  // -------------------------------------------------------------- wipes

  let active: { isCovering: boolean; swaps: (() => void | Promise<void>)[]; done: Promise<void> } | null = null;

  async function wipe(swap: () => void | Promise<void>): Promise<void> {
    if (active?.isCovering) {
      active.swaps.push(swap);
      return active.done;
    }
    if (active) await active.done;
    const job = { isCovering: true, swaps: [swap], done: Promise.resolve() };
    active = job;
    job.done = startWipe(container, isCalm(), async () => {
      job.isCovering = false;
      for (const each of job.swaps) if (phase !== 'error') await each();
    }).finally(() => {
      if (active === job) active = null;
    });
    return job.done;
  }

  // -------------------------------------------------------------- failure

  function showError(trouble: Trouble): void {
    if (phase === 'error') return;
    phase = 'error';
    boot.hidden = false;
    title?.remove();
    const panel = document.createElement('div');
    panel.className = 'boot-error';
    panel.setAttribute('role', 'alert');
    panel.innerHTML = `
      <div>
        <h2></h2>
        <p></p>
        <p></p>
        <button type="button" class="boot-start">Try again</button>
      </div>
      <strong class="boot-stamp" aria-hidden="true">Claim denied</strong>
      <svg class="boot-worn" aria-hidden="true"><filter id="boot-worn"><feTurbulence type="fractalNoise" baseFrequency="0.09 0.22" numOctaves="3" seed="4"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -9 6.1"/><feComposite in="SourceGraphic" operator="in"/></filter></svg>`;
    panel.querySelectorAll('h2, p').forEach((line, i) => {
      line.textContent = [trouble.title, trouble.message, trouble.advice][i]!;
    });
    const button = panel.querySelector('button')!;
    button.addEventListener('click', () => location.reload());
    run.remove();
    if (!photo.isConnected) boot.append(photo);
    const edge = form.querySelector('.boot-edge')!;
    form.replaceChildren(edge, panel);
    form.classList.add('is-error');
    boot.append(form);
    // Leaving for the title threw both off the screen.
    for (const element of [photo, form]) for (const animation of element.getAnimations()) animation.cancel();
    button.focus({ preventScroll: true });
  }

  return {
    setProgress,
    showTitle,
    hide,
    transition: wipe,
    showError,
    setMuted(muted) {
      isMuted = muted;
      paintMute();
    },
    dispose() {
      clear();
      boot.remove();
      for (const wipeElement of container.querySelectorAll('.boot-wipe')) wipeElement.remove();
    },
  };
}
