import { VOLATILE_GAS } from '../mods/index.ts';
import type { CameraMode, CrashProgress, HudFrame, StageLayout, TrackZone, UiCallbacks } from '../shared/contract.ts';
import { shownTenths } from './breakdown.ts';
import { createZoneSign } from './emblems.ts';
import { createCameraControl, keyButton } from './controls.ts';
import { createCrashSign } from './crash-sign.ts';
import { animate, h, LiveText, svg } from './dom.ts';
import { group, metres } from './format.ts';
import { createStageSign } from './stage-sign.ts';
import { StuntFeed, stuntResult } from './stunts.ts';
import type { StuntView } from './stunts.ts';

export interface Hud {
  readonly root: HTMLElement;
  show(zones: readonly TrackZone[], trackLengthMeters: number, stage?: StageLayout, crash?: CrashProgress): void;
  update(frame: HudFrame): void;
  setMuted(muted: boolean): void;
  setCamera(mode: CameraMode, announce: boolean): void;
}

const DIAL_MAX_KMH = 360;
const DIAL_START_DEG = -135;
const DIAL_SWEEP_DEG = 270;
const REDLINE = 0.87;
/** Losses closer together than this add up into one "+points" tag. */
const HIT_WINDOW_MS = 900;
const BRAKES_HOT = 0.55;
const BRAKES_FADED = 0.85;
/** Hops shorter than this aren't worth announcing, and past this many seconds the sign stops growing. */
const AIR_MIN_S = 0.3;
const AIR_HUGE_S = 4;
const AIR_HOLD_MS = 1300;

type PlateState = 'clean' | 'dented' | 'pulling' | 'severe';

/** Clean matches the grade: a finish under 5.0% earns the no-claims bonus. */
const PLATE_NOTES: Readonly<Record<PlateState, string>> = {
  clean: 'No-claims bonus intact',
  dented: '',
  pulling: 'Steering pulls',
  severe: 'Losing power',
};

const polar = (deg: number, r: number): [number, number] => {
  const rad = ((deg - 90) * Math.PI) / 180;
  return [120 + Math.cos(rad) * r, 120 + Math.sin(rad) * r];
};

function arc(from01: number, to01: number, r: number): string {
  const [x0, y0] = polar(DIAL_START_DEG + from01 * DIAL_SWEEP_DEG, r);
  const [x1, y1] = polar(DIAL_START_DEG + to01 * DIAL_SWEEP_DEG, r);
  const isLarge = (to01 - from01) * DIAL_SWEEP_DEG > 180 ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${isLarge} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

/** Light falling from above over three even steps. */
const lit = (id: string, colors: readonly string[]): SVGElement =>
  svg('linearGradient', { id, x2: 0, y2: 1 }, ...colors.map((color, i) => svg('stop', { offset: i / (colors.length - 1), 'stop-color': color })));

function dialFace(): SVGSVGElement {
  const parts: SVGElement[] = [
    svg(
      'defs',
      {},
      lit('dial-rim', ['#aab4b4', '#4c595b', '#141f21']),
      lit('dial-glass', ['#e3e5de', '#fbfaf4', '#fff']),
    ),
    svg('circle', { cx: 120, cy: 120, r: 118, fill: 'url(#dial-rim)' }),
    svg('circle', { cx: 120, cy: 120, r: 111, fill: 'url(#dial-glass)' }),
    svg('path', { d: arc(0, 1, 101), class: 'rpm-bed' }),
    svg('path', { d: arc(REDLINE, 1, 101), class: 'rpm-red' }),
  ];
  for (let kmh = 0; kmh <= DIAL_MAX_KMH; kmh += 20) {
    const deg = DIAL_START_DEG + (kmh / DIAL_MAX_KMH) * DIAL_SWEEP_DEG;
    const isMajor = kmh % 60 === 0;
    const [x0, y0] = polar(deg, 90);
    const [x1, y1] = polar(deg, isMajor ? 78 : 84);
    parts.push(svg('path', { d: `M${x0} ${y0}L${x1} ${y1}`, stroke: '#1b2627', 'stroke-width': isMajor ? 3.4 : 1.8 }));
    // The end labels would run into the digital read-out below the hub.
    if (isMajor && kmh > 0 && kmh < DIAL_MAX_KMH) {
      const [x, y] = polar(deg, 63);
      parts.push(svg('text', { x, y: y + 5, class: 'dial-number' }, String(kmh)));
    }
  }
  return svg('svg', { viewBox: '0 0 240 240', class: 'dial-face' }, ...parts);
}

function muteIcon(): SVGSVGElement {
  return svg(
    'svg',
    { viewBox: '0 0 24 24', 'aria-hidden': 'true' },
    svg('path', { d: 'M3 9h4l6-5v16l-6-5H3z', fill: 'currentColor' }),
    svg('path', { d: 'M16 8.500c1.800 1.800 1.800 5.200 0 7M18.500 6c3.200 3.200 3.200 8.800 0 12', class: 'icon-line when-on' }),
    svg('path', { d: 'M16.500 9.500l5 5M21.500 9.500l-5 5', class: 'icon-line when-off' }),
  );
}

export function createHud(callbacks: UiCallbacks): Hud {
  // ---- controls
  let isMuted = false;
  const mute = h('button', { type: 'button', class: 'act act-plain act-icon', title: 'Mute (M)', 'aria-label': 'Mute' }, muteIcon());
  mute.addEventListener('click', () => {
    mute.blur();
    showMuted(!isMuted);
    callbacks.onToggleMute(isMuted);
  });
  function showMuted(muted: boolean): void {
    isMuted = muted;
    mute.setAttribute('aria-pressed', String(muted));
  }
  showMuted(false);
  const camera = createCameraControl(() => callbacks.onCycleCamera());
  const controls = h(
    'div',
    { class: 'hud-controls' },
    keyButton('Pause', 'P', 'Stop the clock', () => callbacks.onPause(true)),
    keyButton('Finish', 'Esc', 'End the run here and file the claim', () => callbacks.onFinishRun()),
    keyButton('Restart', 'R', 'Start again with the same setup', () => callbacks.onRestart()),
    mute,
    camera.root,
  );

  // ---- progress
  const distance = new LiveText();
  const length = new LiveText();
  const clock = new LiveText();
  const zoneStrip = h('div', { class: 'zone-strip' });
  const fill = h('div', { class: 'progress-fill' });
  const marker = h('div', { class: 'progress-marker' });
  const progress = h(
    'div',
    { class: 'sign guide progress' },
    h('div', { class: 'progress-text' }, h('b', {}, distance.node), h('span', {}, clock.node), h('span', {}, 'Finish ', length.node)),
    h('div', { class: 'progress-bar' }, zoneStrip, fill, marker),
  );

  // ---- the jump, in place of the progress and zone signs
  const stageSign = createStageSign();
  const crashSign = createCrashSign(() => callbacks.onAirbag());

  // ---- totaled
  const totaledNote = new LiveText();
  const totaledWhole = new LiveText();
  const totaledDecimal = new LiveText();
  const hitText = new LiveText();
  const hit = h('span', { class: 'hit' }, hitText.node);
  const plateNote = h('span', { class: 'plate-note' }, totaledNote.node);
  const plate = h('div', { class: 'plate' }, 'Totaled', h('strong', {}, totaledWhole.node, h('small', {}, totaledDecimal.node)), plateNote);
  const totaled = h('div', { class: 'totaled', 'data-state': 'clean' }, plate, hit);

  // ---- stunts
  const stuntTotalText = new LiveText();
  const stuntTotal = h('div', { class: 'sign scenic stunt-total' }, 'Points ', h('b', {}, stuntTotalText.node));
  const timesText = new LiveText();
  const disaster = h('div', { class: 'sign warn disaster' }, 'Disaster ', h('b', {}, timesText.node));
  const stuntLabel = new LiveText();
  const stuntPoints = new LiveText();
  const stuntCall = h('div', { class: 'sign stunt-call' }, h('b', {}, stuntLabel.node), h('b', { class: 'stunt-score' }, stuntPoints.node));
  const stunts = h('div', { class: 'stunts' }, h('div', {}, disaster, stuntTotal), stuntCall);
  const feed = new StuntFeed();

  // ---- zone
  const zoneName = new LiveText();
  const zoneNext = new LiveText();
  const pictogram = createZoneSign();
  const zoneCall = h(
    'div',
    { class: 'zone-call' },
    h('div', { class: 'diamond' }, pictogram.root),
    h('div', { class: 'sign warn zone-plaque' }, h('b', { role: 'status' }, zoneName.node), h('span', {}, zoneNext.node)),
  );

  // ---- dial
  const speed = new LiveText();
  const gear = new LiveText();
  const gearBox = h('div', { class: 'gear' }, h('b', {}, gear.node), h('span', {}, 'gear'));
  const rpm = svg('path', { d: arc(0, 1, 101), pathLength: 1, class: 'rpm-now' });
  const needle = h('div', { class: 'needle' });
  const dial = h(
    'div',
    { class: 'dial' },
    dialFace(),
    svg('svg', { viewBox: '0 0 240 240', class: 'dial-rpm' }, rpm),
    needle,
    h('div', { class: 'dial-speed' }, h('b', {}, speed.node), h('span', {}, 'km/h')),
    gearBox,
  );
  const brakeText = new LiveText();
  const brakeFill = h('i', {});
  const brakes = h('div', { class: 'sign warn notice brakes' }, h('b', {}, brakeText.node), h('span', { class: 'heat' }, brakeFill));
  const airText = new LiveText();
  const air = h('div', { class: 'big-sign notice air' }, h('span', {}, 'Airborne'), h('strong', {}, airText.node));
  // Blue is what road signs use for fuel stops.
  const gasText = new LiveText();
  const gasFill = h('i', { class: 'gas-fill' });
  const gas = h(
    'div',
    { class: 'sign gas', hidden: true },
    h('kbd', {}, 'F'),
    h('b', {}, gasText.node),
    h('span', { class: 'gas-bar', style: `--touchy:${VOLATILE_GAS}` }, gasFill),
  );
  const cluster = h('div', { class: 'cluster' }, h('div', { class: 'notices' }, air, brakes), gas, dial);

  const root = h('div', { class: 'screen hud' }, controls, h('div', { class: 'hud-top' }, progress, stageSign.root, crashSign.root), stunts, zoneCall, totaled, cluster, crashSign.airbag);

  // Last values written, in display units, so unchanged frames touch nothing.
  let zones: readonly TrackZone[] = [];
  let segments: HTMLElement[] = [];
  let trackLength = 1;
  let shownDistance = -1;
  let shownProgress = -1;
  let shownSecond = -1;
  let wasWaiting = false;
  let shownTotal = -1;
  let shownState: PlateState | null = null;
  let zoneIndex = -2;
  let shownNext = -1;
  let shownSpeed = -1;
  let shownNeedle = NaN;
  let shownGear: number | null = NaN;
  let shownRpm = -1;
  let shownHeat = -1;
  let shownGas = -2;
  let gasState = '';
  let isBrakeShown = false;
  let isAirShown = false;
  let airUntil = 0;
  let shownAir = -1;
  let hitPoints = 0;
  let hitAt = -Infinity;
  let isHitShown = false;
  let shownStunt: StuntView | null = null;
  let shownStuntTotal = -1;
  let shownTimes = 1;

  function reset(): void {
    shownDistance = shownProgress = shownSecond = shownTotal = shownNext = shownSpeed = shownRpm = shownHeat = -1;
    shownGas = -2;
    gasState = '';
    shownNeedle = shownGear = NaN;
    zoneIndex = -2;
    shownState = null;
    hitPoints = 0;
    hitAt = -Infinity;
    airUntil = 0;
    shownAir = -1;
    isHitShown = isBrakeShown = isAirShown = false;
    hit.classList.remove('is-on');
    brakes.classList.remove('is-on');
    air.classList.remove('is-on');
    feed.reset();
    shownStunt = null;
    shownStuntTotal = -1;
    shownTimes = 1;
    disaster.classList.remove('is-on');
  }

  function updateTotaled(frame: HudFrame, now: number): void {
    const tenths = shownTenths(frame.totaledPercent, frame.isWrecked);
    if (tenths !== shownTotal) {
      const gained = shownTotal < 0 ? 0 : tenths - shownTotal;
      shownTotal = tenths;
      totaledWhole.set(String(Math.floor(tenths / 10)));
      totaledDecimal.set(`.${tenths % 10}%`);
      const state: PlateState = tenths >= 800 ? 'severe' : tenths >= 500 ? 'pulling' : tenths < 50 ? 'clean' : 'dented';
      if (state !== shownState) {
        shownState = state;
        totaled.dataset.state = state;
        // The no-claims bonus is for finishing the course.
        const note = frame.crash || (state === 'clean' && frame.stage) ? '' : PLATE_NOTES[state];
        totaledNote.set(note);
        plateNote.hidden = !note;
      }
      if (gained > 0) {
        hitPoints = now - hitAt < HIT_WINDOW_MS ? hitPoints + gained : gained;
        hitAt = now;
        hitText.set(`+${(hitPoints / 10).toFixed(1)}`);
        if (!isHitShown) {
          isHitShown = true;
          hit.classList.add('is-on');
        }
        // Scrapes tick the figure up quietly; only a real hit rocks the sign.
        if (gained >= 8) {
          const swingDeg = Math.min(11, 2 + gained / 12);
          animate(
            plate,
            [
              { transform: 'rotate(0deg)' },
              { transform: `rotate(${swingDeg}deg)`, offset: 0.15 },
              { transform: `rotate(${-swingDeg * 0.6}deg)`, offset: 0.42 },
              { transform: `rotate(${swingDeg * 0.3}deg)`, offset: 0.7 },
              { transform: 'rotate(0deg)' },
            ],
            { duration: 620, easing: 'ease-out' },
          );
          animate(hit, [{ transform: 'scale(1.5)' }, { transform: 'scale(1)' }], { duration: 220, easing: 'ease-out' });
        }
      }
    }
    if (isHitShown && now - hitAt > HIT_WINDOW_MS) {
      isHitShown = false;
      hit.classList.remove('is-on');
    }
  }

  function updateStunts(frame: HudFrame, now: number): void {
    const total = Math.round(frame.stuntPoints);
    if (total !== shownStuntTotal) {
      const isGain = shownStuntTotal >= 0 && total > shownStuntTotal;
      shownStuntTotal = total;
      stuntTotalText.set(group(total));
      stuntTotal.classList.toggle('is-on', total > 0);
      if (isGain) animate(stuntTotal, [{ transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' });
    }

    const times = frame.disasterTimes ?? 1;
    if (times !== shownTimes) {
      disaster.classList.toggle('is-on', times > 1);
      // The last figure stays on it while it fades.
      if (times > 1) timesText.set(`\u00d7${times}`);
      if (times > shownTimes) animate(disaster, [{ transform: 'scale(1.3) rotate(-3deg)' }, { transform: 'none' }], { duration: 260, easing: 'ease-out' });
      shownTimes = times;
    }

    // A disaster has a sign of its own, so there is room here for what happens in it.
    const view = feed.update(times > 1 ? null : frame.liveStunt, frame.lastStunt, now);
    if (view === shownStunt) return;
    const was = shownStunt?.mode;
    shownStunt = view;
    if (view.mode === 'none') {
      stuntCall.classList.remove('is-on');
      return;
    }
    stuntCall.classList.add('is-on');
    if (view.mode === 'live') {
      stuntCall.dataset.state = 'live';
      stuntLabel.set(view.label);
      stuntPoints.set('');
      if (was !== 'live') animate(stuntCall, [{ transform: 'translateY(-30%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 160, easing: 'ease-out' });
      return;
    }
    const { stunt } = view;
    const result = stuntResult(stunt);
    stuntCall.dataset.state = result;
    stuntLabel.set(stunt.label);
    stuntPoints.set(`+${group(Math.round(stunt.points))}`);
    // A landing settles with one bounce; a crash lands crooked and rattles.
    animate(
      stuntCall,
      result === 'crash'
        ? [
            { transform: 'scale(1.25) rotate(4deg)' },
            { transform: 'scale(1) rotate(-3deg)', offset: 0.3 },
            { transform: 'rotate(2deg)', offset: 0.55 },
            { transform: 'rotate(-1deg)', offset: 0.8 },
            { transform: 'none' },
          ]
        : [{ transform: 'scale(1.25)' }, { transform: 'scale(0.97)', offset: 0.6 }, { transform: 'none' }],
      { duration: result === 'crash' ? 480 : 300, easing: 'ease-out' },
    );
  }

  function updateZone(frame: HudFrame): void {
    const current = zoneIndex >= 0 ? zones[zoneIndex] : undefined;
    if (zoneIndex === -2 || current?.name !== frame.currentZone) {
      const isFirst = zoneIndex === -2;
      zoneIndex = zones.findIndex((zone) => zone.name === frame.currentZone);
      shownNext = -1;
      zoneName.set(frame.currentZone);
      zoneNext.set('');
      pictogram.set(zones[zoneIndex] ?? null);
      segments.forEach((segment, i) => segment.classList.toggle('is-current', i === zoneIndex));
      if (!isFirst) {
        animate(
          zoneCall,
          [
            { transform: 'translateX(-60%)', opacity: 0 },
            { transform: 'translateX(4%)', opacity: 1, offset: 0.6 },
            { transform: 'none', opacity: 1 },
          ],
          { duration: 420, easing: 'cubic-bezier(.2,.8,.3,1)' },
        );
      }
    }
    if (zoneIndex < 0) return;
    // Rounded like a road sign, so it only changes every 10 m.
    const ahead = Math.max(0, Math.ceil((zones[zoneIndex].endM - frame.distanceMeters) / 10));
    if (ahead !== shownNext) {
      shownNext = ahead;
      const next = zones[zoneIndex + 1];
      zoneNext.set(`${next ? next.name : 'Finish'} in ${group(ahead * 10)} m`);
    }
  }

  function updateProgress(frame: HudFrame): void {
    const metre = Math.floor(Math.max(0, frame.distanceMeters));
    if (metre !== shownDistance) {
      shownDistance = metre;
      distance.set(metres(metre));
    }
    const progress01 = Math.round(Math.min(1, Math.max(0, frame.distanceMeters / trackLength)) * 2000) / 2000;
    if (progress01 !== shownProgress) {
      shownProgress = progress01;
      fill.style.transform = `scaleX(${progress01})`;
      marker.style.transform = `translateX(${progress01 * 100}%)`;
    }
    const isWaiting = frame.elapsedSeconds === 0;
    if (isWaiting !== wasWaiting) {
      wasWaiting = isWaiting;
      progress.classList.toggle('is-waiting', isWaiting);
    }
    const second = Math.floor(frame.elapsedSeconds);
    if (second !== shownSecond) {
      shownSecond = second;
      clock.set(`${Math.floor(second / 60)}:${String(second % 60).padStart(2, '0')}`);
    }
    updateZone(frame);
  }

  function updateNotices(frame: HudFrame, now: number): void {
    if (frame.isAirborne && frame.airTimeSeconds > AIR_MIN_S) {
      airUntil = now + AIR_HOLD_MS;
      const tenths = Math.round(frame.airTimeSeconds * 10);
      if (tenths !== shownAir) {
        shownAir = tenths;
        airText.set(`${(tenths / 10).toFixed(1)} s`);
        air.style.setProperty('--air', Math.min(1, tenths / 10 / AIR_HUGE_S).toFixed(2));
      }
    }
    const showAir = now < airUntil;
    if (showAir !== isAirShown) {
      isAirShown = showAir;
      air.classList.toggle('is-on', showAir);
    }
    const showBrakes = frame.brakeHeat01 >= BRAKES_HOT;
    if (showBrakes !== isBrakeShown) {
      isBrakeShown = showBrakes;
      brakes.classList.toggle('is-on', showBrakes);
    }
    if (showBrakes) {
      const heat = Math.round(Math.min(1, frame.brakeHeat01) * 50);
      if (heat !== shownHeat) {
        shownHeat = heat;
        brakeText.set(frame.brakeHeat01 >= BRAKES_FADED ? 'Brakes fading' : 'Brakes hot');
        brakeFill.style.transform = `scaleX(${heat / 50})`;
      }
    }
  }

  function updateGas({ nitrous01, isBoosting }: HudFrame): void {
    const level = nitrous01 === undefined ? -1 : Math.ceil(Math.max(0, nitrous01) * 100);
    if (level !== shownGas) {
      if (level < 0 !== shownGas < 0 || shownGas === -2) gas.hidden = level < 0;
      shownGas = level;
      gasFill.style.transform = `scaleX(${Math.max(0, level) / 100})`;
    }
    if (level < 0) return;
    const state = isBoosting ? 'on' : level === 0 ? 'empty' : level > VOLATILE_GAS * 100 ? 'touchy' : 'calm';
    if (state === gasState) return;
    gasState = gas.dataset.state = state;
    gasText.set(isBoosting ? 'Boosting' : level === 0 ? 'Empty' : 'Nitrous');
    if (isBoosting) animate(gas, [{ transform: 'scale(1.12)' }, { transform: 'none' }], { duration: 180, easing: 'ease-out' });
  }

  function updateDial(frame: HudFrame): void {
    const kmh = Math.max(0, Math.round(Math.abs(frame.speedKmh)));
    if (kmh !== shownSpeed) {
      shownSpeed = kmh;
      speed.set(String(kmh));
    }
    const deg = Math.round((DIAL_START_DEG + Math.min(1, Math.abs(frame.speedKmh) / DIAL_MAX_KMH) * DIAL_SWEEP_DEG) * 4) / 4;
    if (deg !== shownNeedle) {
      shownNeedle = deg;
      needle.style.transform = `rotate(${deg}deg)`;
    }
    // Held on the brakes at the start line it is ready to reverse, but it isn't going anywhere yet.
    const inGear = frame.gear !== null && frame.gear < 0 && Math.abs(frame.speedKmh) < 1 ? 0 : frame.gear;
    if (inGear !== shownGear) {
      shownGear = inGear;
      gearBox.hidden = inGear === null;
      if (inGear !== null) gear.set(inGear < 0 ? 'R' : inGear === 0 ? 'N' : String(inGear));
    }
    const revs = Math.round(Math.min(1, Math.max(0, frame.rpm01)) * 120);
    if (revs !== shownRpm) {
      const wasRed = shownRpm / 120 >= REDLINE;
      shownRpm = revs;
      rpm.style.strokeDashoffset = String(1 - revs / 120);
      const isRed = revs / 120 >= REDLINE;
      if (isRed !== wasRed) rpm.classList.toggle('is-red', isRed);
    }
  }

  return {
    root,
    setMuted: showMuted,
    setCamera(mode, announce) {
      root.dataset.camera = mode;
      camera.set(mode, announce);
    },
    show(nextZones, trackLengthMeters, stage, crash) {
      const isShort = stage !== undefined || crash !== undefined;
      root.classList.toggle('is-stage', isShort);
      progress.hidden = zoneCall.hidden = isShort;
      stageSign.root.hidden = stage === undefined;
      crashSign.root.hidden = crashSign.airbag.hidden = crash === undefined;
      if (stage) stageSign.show(stage);
      if (crash) crashSign.show(crash);
      zones = nextZones;
      trackLength = Math.max(1, trackLengthMeters);
      length.set(metres(trackLengthMeters));
      segments = zones.map((zone) => {
        const from = Math.max(0, Math.min(1, zone.startM / trackLength));
        const to = Math.max(0, Math.min(1, zone.endM / trackLength));
        return h('i', { style: `left:${from * 100}%;width:${(to - from) * 100}%` });
      });
      zoneStrip.replaceChildren(...segments);
      reset();
    },
    update(frame) {
      const now = performance.now();
      if (frame.stage) stageSign.update(frame.stage, frame.speedKmh);
      else if (frame.crash) crashSign.update(frame.crash);
      else updateProgress(frame);
      updateTotaled(frame, now);
      updateStunts(frame, now);
      updateNotices(frame, now);
      updateGas(frame);
      updateDial(frame);
    },
  };
}
