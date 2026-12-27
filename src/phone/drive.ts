import type { HudFrame, StageLayout } from '../shared/contract.ts';
import { LiveText, h } from '../ui/dom.ts';
import { metres } from '../ui/format.ts';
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

/** Driving: only what changes what the thumbs do. */
export function createDrive(thumbs: Thumbs, onPause: () => void): Drive {
  const glass = createGlass(thumbs);
  const far = h('i', {});
  const [number, label, line, trick] = [new LiveText(), new LiveText(), new LiveText(), new LiveText()];
  const toll = h('div', { class: 'toll' }, number.node, h('small', {}, label.node));
  const stunt = h('div', { class: 'stunt', hidden: true }, trick.node);
  const hint = h('div', { class: 'hint card', hidden: true });
  const stop = tap('round stop', onPause, '❚❚');
  stop.setAttribute('aria-label', 'Pause');
  const root = h('section', { class: 'drive' }, glass.root, h('div', { class: 'far' }, far), toll, h('div', { class: 'meters' }, line.node), stunt, hint, stop);
  let stage: StageLayout | null = null;
  let trackLength = 1;

  function updateHint({ stage: jump, distanceMeters }: HudFrame): void {
    if (jump?.phase === 'flight') hint.textContent = thumbs.scheme.id === 'slide' ? 'Right thumb: flick any way to flip' : 'Hang on';
    else if (jump ? jump.phase !== 'in_run' : distanceMeters > HINT_UNTIL_M) hint.hidden = true;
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
      stunt.hidden = true;
      far.style.transform = 'scaleX(0)';
      hint.hidden = !hasHint;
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
      const live = frame.liveStunt ?? '';
      trick.set(live);
      stunt.hidden = live === '';
      if (!hint.hidden) updateHint(frame);
      glass.draw();
    },
  };
}
