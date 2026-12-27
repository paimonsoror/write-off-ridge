import type { TunableKey, VehicleConfig } from '../shared/contract.ts';
import { isRide, specOf } from '../shared/vehicle-catalog.ts';
import { h, LiveText, svg } from './dom.ts';
import { picture, portrait } from './pictures.ts';
import { drawSetting } from './setting-art.ts';
import { estimateHandling, HANDLING_LABELS, sliderShare } from './tuning.ts';
import type { HandlingId } from './tuning.ts';

export interface AdjusterCard {
  readonly root: HTMLElement;
  /** `facts`: the small print. */
  say(lead: string, text: string, facts?: string): void;
  /** The one picture there is room for: a setting acted out, a part, or none. */
  drawSetting(key: TunableKey, config: VehicleConfig): void;
  showPart(src: string): void;
  clearPicture(): void;
  /** What the adjuster expects of this setup. */
  update(config: VehicleConfig): void;
}

/** The card in the corner: what is being looked at, and what to expect of all of it. */
export function createAdjusterCard(): AdjusterCard {
  const drawing = svg('svg', { viewBox: '0 0 100 60', 'aria-hidden': 'true' });
  const photo = picture('');
  const frame = h('div', { class: 'card-picture', hidden: true }, drawing, photo);
  const lead = new LiveText();
  const text = new LiveText();
  const facts = new LiveText();
  const small = h('small', {}, facts.node);

  const rows = (['carnage', ...Object.keys(HANDLING_LABELS)] as HandlingId[])
    .filter((id, i, all) => all.indexOf(id) === i)
    .map((id) => {
      const figure = new LiveText();
      const meter = h('span', { class: 'meter' }, h('i', { class: 'meter-now' }), h('i', { class: 'meter-stock' }));
      return { id, figure, meter, root: h('div', {}, h('dt', {}, HANDLING_LABELS[id]), h('dd', {}, meter, h('b', {}, figure.node))) };
    });

  let drawn = '';
  const show = (what: 'drawing' | 'photo' | null): void => {
    frame.hidden = what === null;
    drawing.toggleAttribute('hidden', what !== 'drawing');
    photo.hidden = what !== 'photo';
  };
  return {
    root: h(
      'section',
      { class: 'card', 'aria-label': 'Estimated handling' },
      frame,
      h('p', { role: 'status' }, h('b', {}, lead.node), ' ', text.node),
      small,
      h('dl', {}, ...rows.map(({ root }) => root)),
    ),
    say(about, what, print = '') {
      lead.set(about);
      text.set(what);
      facts.set(print);
      small.hidden = !print;
    },
    drawSetting(key, config) {
      show('drawing');
      const { modelId } = config;
      const share = sliderShare(config, key);
      const look = `${key} ${modelId} ${share}`;
      if (look === drawn) return;
      drawn = look;
      drawing.innerHTML = drawSetting(key, share, `#${specOf(modelId).paint.toString(16).padStart(6, '0')}`, portrait(modelId), isRide(modelId));
    },
    showPart(src) {
      show('photo');
      if (photo.getAttribute('src') !== src) photo.src = src;
    },
    clearPicture: () => show(null),
    update(config) {
      const now = estimateHandling(config);
      const stock = estimateHandling(specOf(config.modelId).stock);
      for (const { id, figure, meter } of rows) {
        figure.set((now[id] * 10).toFixed(1));
        meter.style.setProperty('--now', now[id].toFixed(3));
        meter.style.setProperty('--stock', stock[id].toFixed(3));
      }
    },
  };
}
