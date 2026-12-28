import type { CarArea, Headline, RunSummary, UiCallbacks } from '../shared/contract.ts';
import { specOf } from '../shared/vehicle-catalog.ts';
import { billRows } from './bill.ts';
import type { BillRow } from './bill.ts';
import { splitBreakdown } from './breakdown.ts';
import type { Breakdown } from './breakdown.ts';
import { button } from './buttons.ts';
import { mark, penRing } from './claim-parts.ts';
import { courseClaim } from './course-claim.ts';
import { crashClaim } from './crash-claim.ts';
import { damageDiagram } from './damage-diagram.ts';
import { h } from './dom.ts';
import { exhibits } from './exhibits.ts';
import { group } from './format.ts';
import { findPlace } from './places.ts';
import { createSignIn } from './sign-in.ts';
import { stageClaim } from './stage-claim.ts';

export interface PostRun {
  readonly root: HTMLElement;
  /** Needs the page on screen: it measures where the wreck can go. */
  show(summary: RunSummary): void;
  carArea(): CarArea;
}

/** Gold is for the board. */
const GOLD = '#ffc629';
const PLAIN = '#fffaf0';

/** Rows on the bill: as many as there is room for. */
const ROWS_MOST = 12;
const ROWS_LEAST = 5;

function damagePanel(summary: RunSummary, { rows, total }: Breakdown): HTMLElement {
  const worst = Math.max(...rows.map(({ points }) => points));
  return h(
    'section',
    { class: 'damage-panel', 'aria-label': 'Damage' },
    h('p', {}, 'Totaled ', h('strong', {}, `${total.toFixed(total === 100 ? 0 : 1)}%`)),
    damageDiagram(summary.config.modelId, summary.damage),
    h('dl', {}, ...rows.map(({ label, points }) =>
      h('div', { class: points > 0 && points === worst ? 'is-worst' : undefined }, h('dt', {}, label), h('dd', {}, points.toFixed(1))),
    )),
  );
}

/** Only what went wrong gets a remark: the rest says what it is. */
const billRow = ({ kind, what, why, points }: BillRow, i: number): HTMLElement =>
  h(
    'li',
    { class: `is-${kind}`, style: `--order:${i}` },
    h('b', {}, what),
    h('span', {}, group(points)),
    ...(why && (kind === 'accident' || kind === 'chain') ? [h('small', {}, why)] : []),
  );

/** The damage claim: what the run was worth, in giant letters over the wreck, and the bill for it beside them. */
export function createPostRun(callbacks: UiCallbacks, onElsewhere: () => void): PostRun {
  const signIn = createSignIn(() => root.focus({ preventScroll: true }));
  const bill = h('ol', { class: 'bill' });
  const slip = h('section', { class: 'slip', 'aria-label': 'Damage claim' });
  const replay = button('claim-act', () => callbacks.onWatchReplay(), 'Watch replay', h('kbd', {}, 'V'));
  replay.title = "See the run's best moment again";
  const other = button('claim-act', onElsewhere, 'Somewhere else');
  const restart = button('claim-act', () => callbacks.onRestart(), 'Same again', h('kbd', {}, 'Enter'));
  restart.title = 'Run again without changing anything (R)';
  const tweak = button('big-sign tweak', () => callbacks.onTweak(), h('strong', {}, 'Tweak & Retry'));
  const hero = h('div', { class: 'hero' }, signIn.root, slip);
  const strip = h('div', { class: 'claim-strip' });
  const root = h('div', { class: 'screen page claim' }, hero, h('div', { class: 'deck' }, strip, h('div', { class: 'claim-acts' }, tweak, restart, replay, other)));

  let shown: RunSummary | null = null;
  let headline: Omit<Headline, 'area'> = { text: '', color: '' };

  /** Between the board and the bill, as fractions of the page. */
  const middle = (): { left: number; right: number; bottom: number } => {
    const { offsetWidth: width, offsetHeight: height } = root;
    return { left: (signIn.root.offsetLeft + signIn.root.offsetWidth) / width, right: slip.offsetLeft / width, bottom: hero.offsetHeight / height };
  };

  /** Folds small things together until the bill ends above the photographs. */
  const fit = (): void => {
    const lines = shown?.score?.lines ?? [];
    for (let most = ROWS_MOST; most >= ROWS_LEAST; most--) {
      const rows = billRows(lines, most);
      bill.replaceChildren(...rows.map(billRow));
      slip.style.setProperty('--rows', String(rows.length));
      if (slip.offsetTop * 2 + slip.offsetHeight <= hero.offsetHeight) return;
    }
  };

  const layOut = (): void => {
    if (!root.isConnected || !shown) return;
    fit();
    const { left, right, bottom } = middle();
    callbacks.onHeadline({ ...headline, area: { left: left + 0.015, right: right - 0.015, top: bottom * 0.04, bottom: bottom * 0.27 } });
  };
  new ResizeObserver(layOut).observe(root);

  return {
    root,
    show(summary) {
      // Back from a replay: the claim is already filled in, signed and stamped, so it just reappears.
      root.classList.toggle('is-settled', summary === shown);
      if (summary !== shown) {
        shown = summary;
        const { stage, crash, config, damage, courseId = null, score, board } = summary;
        const breakdown = splitBreakdown(damage, config.modelId);
        const text = stage ? stageClaim(summary, stage, breakdown) : crash ? crashClaim(summary, crash) : courseClaim(summary, breakdown);
        const points = score?.points ?? 0;
        headline = { text: group(points), color: board?.rank ? GOLD : PLAIN };

        replay.hidden = !summary.canReplay;
        signIn.root.hidden = !board;
        if (board) signIn.show(board, points, findPlace(stage?.report.stage.id ?? crash?.report.spec.id ?? courseId).name);
        slip.replaceChildren(
          h('header', {}, h('h1', {}, 'Damage claim'), h('p', {}, specOf(config.modelId).name)),
          h('p', { class: 'verdict' }, h('b', {}, text.headline), ' ', ...text.where, '. ', text.grade.verdict),
          bill,
          h('p', { class: 'total' }, 'Total', h('strong', {}, group(points), ...(board?.rank === 1 ? [penRing()] : [])), ' points'),
          h('div', { class: 'remarks' }, h('q', { class: 'adjuster' }, text.note), mark(text.grade)),
        );
        strip.replaceChildren(
          ...(text.sketch ? [text.sketch] : []),
          ...exhibits(summary, stage ? 2 : 3),
          damagePanel(summary, breakdown),
          h('dl', { class: 'facts' }, ...text.facts),
        );
      }
      layOut();
    },
    carArea() {
      const { left, right, bottom } = middle();
      return { left, right, top: bottom * 0.2, bottom, distance: 1 };
    },
  };
}
