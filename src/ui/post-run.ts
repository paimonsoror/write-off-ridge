import type { CarArea, Headline, RunSummary, UiCallbacks } from '../shared/contract.ts';
import { isRide, specOf } from '../shared/vehicle-catalog.ts';
import { splitBreakdown } from './breakdown.ts';
import type { Breakdown } from './breakdown.ts';
import { mark } from './claim-parts.ts';
import { button, shout } from './comic.ts';
import { courseClaim } from './course-claim.ts';
import { damageDiagram } from './damage-diagram.ts';
import { h, LiveText, svg } from './dom.ts';
import { exhibits } from './exhibits.ts';
import type { GradeTone } from './grade.ts';
import { stageClaim } from './stage-claim.ts';

export interface PostRun {
  readonly root: HTMLElement;
  /** Needs the page on screen: it measures where the wreck can go. */
  show(summary: RunSummary): void;
  carArea(): CarArea;
}

const LETTERS: Readonly<Record<GradeTone, string>> = { honour: '#ffc629', good: '#3fcbb8', fair: '#ff9a3d', bad: '#ff6a4d' };

/** Breaks up the stamp's ink so it doesn't look typeset. */
function inkFilter(): SVGSVGElement {
  return svg(
    'svg',
    { width: 0, height: 0, class: 'defs', 'aria-hidden': 'true' },
    svg(
      'filter',
      { id: 'stamp-ink', x: '-5%', y: '-10%', width: '110%', height: '120%' },
      svg('feTurbulence', { type: 'fractalNoise', baseFrequency: '0.09 0.13', numOctaves: 3, seed: 11, result: 'noise' }),
      svg('feColorMatrix', { in: 'noise', type: 'matrix', values: '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -7 5.75', result: 'holes' }),
      svg('feComposite', { in: 'SourceGraphic', in2: 'holes', operator: 'in' }),
    ),
  );
}

function damagePanel(summary: RunSummary, { rows }: Breakdown): HTMLElement {
  const worst = Math.max(...rows.map(({ points }) => points));
  return h(
    'section',
    { class: 'damage-panel', 'aria-label': 'Totaled % by section' },
    damageDiagram(summary.config.modelId, summary.damage),
    h('dl', {}, ...rows.map(({ label, points }) =>
      h('div', { class: points > 0 && points === worst ? 'is-worst' : undefined }, h('dt', {}, label), h('dd', {}, points.toFixed(1))),
    )),
  );
}

/** The damage claim: the wreck in front of the verdict, and under it how it came to this. */
export function createPostRun(callbacks: UiCallbacks, onAnotherStage: () => void): PostRun {
  const where = h('p', {});
  const total = new LiveText();
  const slip = h('section', { class: 'slip', 'aria-label': 'Damage claim' });
  const again = new LiveText();
  const replay = button('claim-act', () => callbacks.onWatchReplay(), 'Watch replay', h('kbd', {}, 'V'));
  replay.title = "See the run's best moment again";
  const other = button('claim-act', onAnotherStage, 'Another stage');
  const restart = button('claim-act', () => callbacks.onRestart(), again.node, h('kbd', {}, 'Enter'));
  restart.title = 'Run again without changing anything';
  const tweak = button('tweak', () => callbacks.onTweak(), shout(15, 0.8), h('strong', {}, 'Tweak & Retry'));
  const hero = h('div', { class: 'hero' }, h('div', { class: 'toll' }, 'Totaled', h('strong', {}, total.node), where), slip, tweak);
  const strip = h('div', { class: 'claim-strip' });
  const root = h('div', { class: 'screen comic claim' }, inkFilter(), hero, h('div', { class: 'deck' }, h('div', { class: 'claim-acts' }, restart, replay, other), strip));

  let shown: RunSummary | null = null;
  let headline: Omit<Headline, 'area'> = { text: '', color: '' };

  /** Over the wreck, where the garage has the name of the car. */
  const announce = (): void => {
    if (!root.isConnected || !shown) return;
    const room = hero.offsetHeight / root.offsetHeight;
    callbacks.onHeadline({ ...headline, area: { left: 0.27, right: 0.67, top: room * 0.05, bottom: room * 0.23 } });
  };
  new ResizeObserver(announce).observe(root);

  return {
    root,
    show(summary) {
      // Back from a replay: the claim is already filled in and stamped, so it just reappears.
      root.classList.toggle('is-settled', summary === shown);
      if (summary !== shown) {
        shown = summary;
        const { stage, config, damage } = summary;
        const breakdown = splitBreakdown(damage, !isRide(config.modelId));
        const text = stage ? stageClaim(summary, stage, breakdown) : courseClaim(summary, breakdown);
        const { tone, verdict } = text.grade;
        headline = { text: text.headline.toUpperCase(), color: LETTERS[tone] };

        replay.hidden = !summary.canReplay;
        other.hidden = !stage;
        again.set(stage ? 'Same again' : 'Restart, same setup');
        where.replaceChildren(...text.where);
        total.set(`${breakdown.total.toFixed(breakdown.total === 100 ? 0 : 1)}%`);
        slip.replaceChildren(
          h('header', {}, h('h1', {}, 'Damage claim'), h('p', {}, specOf(config.modelId).name)),
          h('p', { class: 'verdict' }, h('span', { class: 'sr-only' }, `${text.headline}. `), verdict),
          h('q', { class: 'adjuster' }, text.note),
          mark(text.grade),
        );
        strip.replaceChildren(
          ...(text.sketch ? [text.sketch] : []),
          ...exhibits(summary, stage ? 2 : 3),
          damagePanel(summary, breakdown),
          h('dl', { class: 'facts' }, ...text.facts),
        );
      }
      announce();
    },
    carArea() {
      // A little to the left: the slip hangs on the right.
      const bottom = hero.offsetHeight / root.offsetHeight;
      return { left: 0.05, right: 0.89, top: bottom * 0.14, bottom, distance: 1 };
    },
  };
}
