import type { HudFrame, StageLayout } from '../shared/contract.ts';
import { LiveText, h } from '../ui/dom.ts';
import { group, metres } from '../ui/format.ts';
import { StuntFeed } from '../ui/stunts.ts';
import { createGlass } from '../touch/glass.ts';
import type { TouchGlass } from '../touch/glass.ts';
import { schemeInfo } from '../touch/steering.ts';
import type { Thumbs } from '../touch/thumbs.ts';
import { tap } from './controls.ts';

export interface Drive {
  readonly root: HTMLElement;
  readonly glass: TouchGlass;
  show(trackLengthMeters: number, stage: StageLayout | null, hasHint: boolean): void;
  update(frame: HudFrame): void;
}

/** Above this the number on the screen turns red. */
const BAD_PERCENT = 60;
/** By then everybody has found out what the thumbs do. */
const HINT_UNTIL_M = 260;

const inTheAir = (isRoller: boolean): string => (isRoller ? 'Right thumb: push up to bounce further, down to stop sooner' : 'Right thumb: flick any way to flip');

/** Driving: only what changes what the thumbs do. */
export function createDrive(thumbs: Thumbs, onPause: () => void): Drive {
  const glass = createGlass(thumbs);
  const far = h('i', {});
  const [number, label, line, trick] = [new LiveText(), new LiveText(), new LiveText(), new LiveText()];
  const toll = h('div', { class: 'toll' }, number.node, h('small', {}, label.node));
  const times = new LiveText();
  const badge = h('b', { hidden: true }, times.node);
  const stunt = h('div', { class: 'stunt', hidden: true }, h('span', {}, trick.node), badge);
  const hint = h('div', { class: 'hint card', hidden: true });
  const stop = tap('round stop', onPause, '❚❚');
  stop.setAttribute('aria-label', 'Pause');
  const root = h('section', { class: 'drive' }, glass.root, h('div', { class: 'far' }, far), toll, h('div', { class: 'meters' }, line.node), stunt, hint, stop);
  const feed = new StuntFeed();
  let stage: StageLayout | null = null;
  let trackLength = 1;
  let hasFlown = false;

  function updateHint({ stage: jump, distanceMeters }: HudFrame): void {
    if (jump?.phase === 'flight') {
      hasFlown = true;
      hint.textContent = thumbs.scheme.id === 'slide' ? inTheAir(thumbs.scheme.isRoller) : 'Hang on';
      // The first frame of a run can still be about the one before.
    } else if (jump ? hasFlown && jump.phase !== 'in_run' : distanceMeters > HINT_UNTIL_M) hint.hidden = true;
  }

  return {
    root,
    glass,
    show(trackLengthMeters, layout, hasHint) {
      stage = layout;
      trackLength = trackLengthMeters;
      toll.classList.remove('is-bad');
      number.set('0%');
      label.set('totaled');
      line.set('');
      trick.set('');
      feed.reset();
      stunt.hidden = true;
      far.style.transform = 'scaleX(0)';
      hint.hidden = !hasHint;
      hasFlown = false;
      hint.textContent = schemeInfo(thumbs.scheme.id).hint;
      glass.fit();
    },
    update(frame) {
      const { stage: jump, totaledPercent, distanceMeters } = frame;
      const damage = `${Math.round(totaledPercent)}%`;
      const share = jump && stage ? 1 - jump.toLipMeters / stage.lipMeters : distanceMeters / trackLength;
      far.style.transform = `scaleX(${Math.min(1, Math.max(0, share)).toFixed(4)})`;
      const isCounting = jump !== undefined && jump.phase !== 'in_run' && stage !== null;
      number.set(isCounting ? String(jump.cleared) : damage);
      label.set(isCounting ? `of ${stage!.stage.count} ${stage!.stage.unit.many}, ${damage} totaled` : 'totaled');
      toll.classList.toggle('is-bad', totaledPercent >= BAD_PERCENT);
      if (!jump) line.set(metres(distanceMeters));
      else if (jump.phase === 'in_run') line.set(`${Math.round(frame.speedKmh)} km/h, ramp in ${Math.max(0, Math.round(jump.toLipMeters))} m`);
      else line.set(jump.phase === 'flight' ? `${frame.airTimeSeconds.toFixed(1)} s` : '');
      const view = feed.update(frame.liveStunt, frame.lastStunt, performance.now());
      const { disasterTimes = 1 } = frame;
      const isDisaster = disasterTimes > 1;
      // The badge already says how big a disaster it is.
      const live = view.mode !== 'live' ? '' : isDisaster ? 'Disaster' : view.label;
      const news = view.mode === 'result' ? `${view.stunt.label} +${group(view.stunt.points)}` : live;
      trick.set(news);
      times.set(`×${disasterTimes}`);
      badge.hidden = !isDisaster;
      stunt.hidden = news === '';
      if (!hint.hidden) updateHint(frame);
      glass.draw();
    },
  };
}
