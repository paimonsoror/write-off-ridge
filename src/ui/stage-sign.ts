import type { StageLayout, StageProgress } from '../shared/contract.ts';
import { animate, h, LiveText } from './dom.ts';
import { group } from './format.ts';
import { describeProgress } from './stage-progress.ts';

export interface StageSign {
  readonly root: HTMLElement;
  show(layout: StageLayout): void;
  update(progress: StageProgress, speedKmh: number): void;
}

/** The one instrument a jump needs: speed until the lip, then the count. */
export function createStageSign(): StageSign {
  const figure = new LiveText();
  const unit = new LiveText();
  const metres = new LiveText();
  const remark = new LiveText();
  const number = h('b', { class: 'stage-figure' }, figure.node);
  const fill = h('i', { class: 'stage-bar-fill' });
  const bar = h('div', { class: 'stage-bar' }, fill);
  const root = h(
    'div',
    { class: 'sign stage-sign' },
    number,
    h('div', { class: 'stage-lines' }, h('b', {}, unit.node), h('b', {}, metres.node), h('span', {}, remark.node)),
    bar,
  );

  let layout: StageLayout | null = null;
  let shownState = '';
  let shownCleared = -1;
  let shownFill = -1;
  let lipKmh = 0;
  let pop: Animation | null = null;

  const kick = (scale: number, duration: number) => {
    pop?.cancel();
    pop = animate(number, [{ transform: `scale(${scale})` }, { transform: 'none' }], { duration, easing: 'ease-out' });
  };

  return {
    root,
    show(next) {
      layout = next;
      shownState = '';
      shownCleared = shownFill = -1;
      lipKmh = 0;
      bar.style.setProperty('--count', String(next.stage.count));
    },
    update(progress, speedKmh) {
      if (!layout) return;
      const { stage, lipMeters } = layout;
      const speed = Math.max(0, Math.round(Math.abs(speedKmh)));
      // Taken on the first frame off the ramp, as the judge does, so the claim agrees.
      if (shownState !== 'flight' && progress.phase !== 'aftermath') lipKmh = speed;
      const view = describeProgress(progress, stage, speed, lipKmh);
      if (view.state !== shownState) {
        const wasLive = shownState === 'flight';
        shownState = root.dataset.state = view.state;
        // The count stops with a thump, bigger for a clean sweep.
        if (wasLive) kick(view.state === 'swept' ? 1.9 : 1.4, view.state === 'swept' ? 520 : 320);
      } else if (view.state === 'flight' && progress.cleared > shownCleared) kick(1.16, 120);
      shownCleared = progress.cleared;
      figure.set(group(view.figure));
      unit.set(view.unit);
      metres.set(view.metres);
      remark.set(view.remark);
      const filled = view.state === 'ramp' ? 1 - Math.max(0, progress.toLipMeters) / Math.max(1, lipMeters) : progress.cleared / stage.count;
      const level = Math.round(Math.min(1, Math.max(0, filled)) * 1000) / 1000;
      if (level !== shownFill) {
        shownFill = level;
        fill.style.transform = `scaleX(${level})`;
      }
    },
  };
}
