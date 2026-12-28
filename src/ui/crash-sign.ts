import type { CrashProgress } from '../shared/contract.ts';
import { crashRemark } from './crash-words.ts';
import { animate, h, LiveText } from './dom.ts';
import { group } from './format.ts';

export interface CrashSign {
  /** What the crash is worth, at the top. */
  readonly root: HTMLElement;
  /** The one button there is, near the middle of the screen. */
  readonly airbag: HTMLButtonElement;
  show(progress: CrashProgress): void;
  update(progress: CrashProgress): void;
}

/** The dashboard of a crash test: the multiplier, the round, and an airbag. */
export function createCrashSign(onAirbag: () => void): CrashSign {
  const [figure, round, forms, remark] = [new LiveText(), new LiveText(), new LiveText(), new LiveText()];
  const number = h('b', { class: 'stage-figure' }, figure.node);
  const fill = h('i', { class: 'stage-bar-fill' });
  const bar = h('div', { class: 'stage-bar' }, fill);
  const root = h('div', { class: 'sign stage-sign crash-sign' }, number, h('div', { class: 'stage-lines' }, h('b', {}, round.node), h('b', {}, forms.node), h('span', {}, remark.node)), bar);
  const airbag = h('button', { type: 'button', class: 'big-sign airbag', tabindex: '-1' }, h('strong', {}, 'Airbag'), h('kbd', {}, 'Space'));
  airbag.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    onAirbag();
  });
  let shownTimes = 0;
  let state = '';

  const update = (p: CrashProgress): void => {
    if (p.times !== shownTimes) {
      if (p.times > shownTimes && shownTimes > 0) animate(number, [{ transform: 'scale(1.7) rotate(-6deg)' }, { transform: 'none' }], { duration: 360, easing: 'ease-out' });
      shownTimes = p.times;
      figure.set(`×${p.times}`);
      fill.style.transform = `scaleX(${p.forms / p.formCount})`;
    }
    round.set(`Round ${p.round} of ${p.rounds}`);
    forms.set(p.banked > 0 ? `${group(p.banked)} so far` : `${p.forms} of ${p.formCount} forms`);
    remark.set(crashRemark(p));
    const now = p.phase === 'crash' ? (p.hasAirbag ? 'ready' : 'spent') : 'waiting';
    if (now === state) return;
    state = root.dataset.state = airbag.dataset.state = now;
  };
  return {
    root,
    airbag,
    show(progress) {
      shownTimes = 0;
      state = '';
      bar.style.setProperty('--count', String(progress.formCount));
      update(progress);
    },
    update,
  };
}
