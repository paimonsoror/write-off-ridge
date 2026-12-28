import type { CrashProgress, HudFrame, StageLayout } from '../shared/contract.ts';
import { crashRemark } from '../ui/crash-words.ts';
import { LiveText, animate, h } from '../ui/dom.ts';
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
  show(trackLengthMeters: number, stage: StageLayout | null, crash: CrashProgress | null, hasHint: boolean): void;
  update(frame: HudFrame): void;
}

/** Above this the number on the screen turns red. */
const BAD_PERCENT = 60;
/** By then everybody has found out what the thumbs do. */
const HINT_UNTIL_M = 260;

const inTheAir = (isRoller: boolean): string => (isRoller ? 'Right thumb: push up to bounce further, down to stop sooner' : 'Right thumb: flick any way to flip');

/** Driving: only what changes what the thumbs do. */
export function createDrive(thumbs: Thumbs, onPause: () => void, onAirbag: () => void): Drive {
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
  const airbag = h('button', { type: 'button', class: 'airbag', hidden: true }, 'Airbag');
  // At once, and not when the thumb comes up again.
  airbag.addEventListener('pointerdown', onAirbag);
  const root = h('section', { class: 'drive' }, glass.root, h('div', { class: 'far' }, far), toll, h('div', { class: 'meters' }, line.node), stunt, hint, airbag, stop);
  const feed = new StuntFeed();
  let stage: StageLayout | null = null;
  let trackLength = 1;
  let hasFlown = false;
  let shownTimes = 1;

  function updateCrash(crash: CrashProgress, points: number): void {
    const { times, round, rounds, banked, phase, hasAirbag } = crash;
    number.set(`×${times}`);
    label.set(`round ${round} of ${rounds}${banked > 0 ? `, ${group(banked)} so far` : ''}`);
    line.set(phase === 'drive' ? crashRemark(crash) : `${group(points)} × ${times}`);
    if (times > shownTimes) animate(toll, [{ transform: 'scale(1.7)' }, { transform: 'none' }], { duration: 360, easing: 'ease-out' });
    shownTimes = times;
    const state = phase === 'crash' && hasAirbag ? 'ready' : hasAirbag ? 'waiting' : 'spent';
    if (airbag.dataset['state'] !== state) airbag.dataset['state'] = state;
    if (phase !== 'drive') hint.hidden = true;
  }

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
    show(trackLengthMeters, layout, crash, hasHint) {
      stage = layout;
      trackLength = trackLengthMeters;
      toll.classList.remove('is-bad');
      number.set('0%');
      label.set('totaled');
      line.set('');
      airbag.hidden = crash === null;
      root.classList.toggle('is-crash', crash !== null);
      root.dataset['scheme'] = thumbs.scheme.id;
      shownTimes = 1;
      trick.set('');
      feed.reset();
      stunt.hidden = true;
      far.style.transform = 'scaleX(0)';
      hint.hidden = !hasHint;
      hasFlown = false;
      hint.textContent = crash ? (thumbs.scheme.id === 'slide' ? 'Left thumb steers. The rest goes by itself.' : 'Hold a side to go there. The rest goes by itself.') : schemeInfo(thumbs.scheme.id).hint;
      glass.fit();
    },
    update(frame) {
      const { stage: jump, crash, totaledPercent, distanceMeters } = frame;
      const damage = `${Math.round(totaledPercent)}%`;
      const share = jump && stage ? 1 - jump.toLipMeters / stage.lipMeters : distanceMeters / trackLength;
      far.style.transform = `scaleX(${Math.min(1, Math.max(0, share)).toFixed(4)})`;
      const isCounting = jump !== undefined && jump.phase !== 'in_run' && stage !== null;
      number.set(isCounting ? String(jump.cleared) : damage);
      label.set(isCounting ? `of ${stage!.stage.count} ${stage!.stage.unit.many}, ${damage} totaled` : 'totaled');
      toll.classList.toggle('is-bad', !crash && totaledPercent >= BAD_PERCENT);
      if (crash) updateCrash(crash, frame.stuntPoints);
      else if (!jump) line.set(metres(distanceMeters));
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
