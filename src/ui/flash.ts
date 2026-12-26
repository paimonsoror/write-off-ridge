import { animate, h } from './dom.ts';

export interface Flash {
  readonly root: HTMLElement;
  show(message: string, durationMs: number): void;
  clear(): void;
}

export function createFlash(): Flash {
  const text = h('span', {});
  const root = h('div', { class: 'flash', role: 'status' }, text);
  let running: Animation | null = null;

  const clear = () => {
    running?.cancel();
    running = null;
    text.textContent = '';
  };
  return {
    root,
    clear,
    show(message, durationMs) {
      clear();
      text.textContent = message;
      text.classList.toggle('is-short', message.length <= 3);
      text.classList.toggle('is-long', message.length > 14);
      // Lands fast, holds, leaves fast: the message has to be readable for most of its time.
      const animation = animate(
        text,
        [
          { opacity: 0, transform: 'scale(1.6)' },
          { opacity: 1, transform: 'scale(1)', offset: 0.14 },
          { opacity: 1, transform: 'scale(1)', offset: 0.8 },
          { opacity: 0, transform: 'scale(0.96)' },
        ],
        { duration: durationMs, easing: 'ease-out', fill: 'both' },
      );
      running = animation;
      animation.onfinish = () => {
        if (running === animation) clear();
      };
    },
  };
}
