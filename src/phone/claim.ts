import type { CarArea, RunSummary, UiCallbacks } from '../shared/contract.ts';
import { bestLines, neighbours, placeText, rememberedText, shortText } from '../ui/board-words.ts';
import { splitBreakdown } from '../ui/breakdown.ts';
import { courseClaim } from '../ui/course-claim.ts';
import { crashClaim } from '../ui/crash-claim.ts';
import { h } from '../ui/dom.ts';
import { group } from '../ui/format.ts';
import { findPlace } from '../ui/places.ts';
import { stageClaim } from '../ui/stage-claim.ts';
import { standing, tenBest } from './board.ts';
import { tap } from './controls.ts';
import { createNames, createTyping } from './name-tag.ts';
import { isBoxy, pageShape } from './shape.ts';

export interface Claim {
  readonly root: HTMLElement;
  show(summary: RunSummary): void;
  carArea(): CarArea;
}

const PHOTOS = 3;
const LINES = 3;

const line = (what: string, points: number, ...more: Node[]): HTMLElement => h('li', {}, h('span', {}, what, ...more), h('b', {}, group(points)));

/** The points, where they stand, and Again. Everything else is one tap away. */
export function createClaim(callbacks: UiCallbacks): Claim {
  const root = h('section', { class: 'claim' });
  let shown: RunSummary | null = null;

  function fill(summary: RunSummary): void {
    const { stage, crash, damage, config, evidence = [], canReplay, score, board, courseId } = summary;
    const breakdown = splitBreakdown(damage, config.modelId);
    const { headline, note } = stage ? stageClaim(summary, stage, breakdown) : crash ? crashClaim(summary, crash) : courseClaim(summary, breakdown);
    const total = `${breakdown.total.toFixed(breakdown.total === 100 ? 0 : 1)}% totaled`;
    const facts = `${headline}, ${total}`;
    const place = stage?.report.stage.name ?? crash?.report.spec.name ?? findPlace(courseId ?? null).name;
    const points = score?.points ?? 0;
    const standsAt = !board ? '' : board.rank ? placeText(board.rank, place) : shortText(board.entries, points);

    /** Where it got in, once there is a name to it. */
    let mine: { rank: number; name: string } | null = null;
    const card = h('div', { class: 'verdict card' });
    const strip = h('div', { class: 'strip' });

    function drawCard(): void {
      card.replaceChildren(
        h('strong', {}, group(points), h('small', {}, 'points')),
        ...(standsAt ? [h('b', { class: board?.rank ? 'place is-in' : 'place' }, standsAt)] : []),
        ...(score ? [h('q', {}, rememberedText(score.remembered.name))] : []),
        mine
          ? h('ol', { class: 'ten' }, ...neighbours(board!.entries, mine.rank).map((each) => standing(each, each.rank === mine!.rank)))
          : h('ol', {}, ...(score ? bestLines(score, LINES, summary.crash !== undefined) : []).map(({ what, points: worth }) => line(what, worth))),
        h('footer', {}, h('span', {}, facts), tap('more', openSheet, 'The bill ›')),
      );
    }

    const photos = evidence.slice(-PHOTOS).map(({ picture }) => picture);
    function drawStrip(isAsking: boolean): void {
      root.classList.toggle('is-asking', isAsking);
      strip.replaceChildren(
        ...(isAsking && board ? [createNames(board, mine?.name ?? null, sign, type)] : []),
        h('div', { class: 'photos' }, ...photos),
        ...(mine && !isAsking ? [tap('quiet wrong', () => drawStrip(true), 'Wrong name?')] : []),
      );
    }

    function sign(name: string): void {
      const rank = board!.enter(name);
      // Null when the game is open twice and somebody was better in the meantime.
      mine = rank === null ? null : { rank, name: board!.entries[rank - 1]!.name };
      root.classList.remove('is-typing');
      root.querySelector('.typing')?.remove();
      drawCard();
      drawStrip(false);
    }

    function type(): void {
      const typing = createTyping(mine?.name ?? '', sign, () => {
        root.classList.remove('is-typing');
        typing.root.remove();
      });
      root.classList.add('is-typing');
      root.append(typing.root);
      typing.focus();
    }

    /** The whole bill, and who else has been here. Again stays where it is. */
    function openSheet(): void {
      closeSheet();
      const lines = score?.lines ?? [];
      root.append(
        h(
          'section',
          { class: 'sheet card', 'aria-label': 'The bill and the ten best' },
          h(
            'div',
            { class: 'bill' },
            h('h2', {}, 'The bill'),
            h('ol', {}, h('li', { class: 'note' }, h('q', {}, note)), ...lines.map(({ what, points: worth, why }) => line(what, worth, h('small', {}, why)))),
            h('p', { class: 'sum' }, 'Points', h('b', {}, group(points))),
          ),
          ...(board ? [h('div', {}, h('h2', {}, 'The ten best'), tenBest(board.entries, mine?.rank ?? null))] : []),
          tap('back', closeSheet, 'Back'),
        ),
      );
    }

    drawCard();
    drawStrip(board !== undefined && board.rank !== null);
    root.classList.remove('is-typing');
    root.replaceChildren(
      card,
      strip,
      h(
        'div',
        { class: 'acts' },
        h('div', {}, tap('quiet', () => callbacks.onTweak(), 'Garage'), ...(canReplay ? [tap('quiet', () => { closeSheet(); callbacks.onWatchReplay(); }, 'Watch it')] : [])),
        tap('loud', () => callbacks.onRestart(), 'Again'),
      ),
    );
  }

  const closeSheet = (): void => root.querySelector('.sheet')?.remove();

  return {
    root,
    show(summary) {
      // Back from a replay everything is still there, and so is the name.
      if (summary !== shown) fill((shown = summary));
    },
    // Beside the card, or below it where there is no beside.
    carArea: () => (isBoxy(pageShape()) ? { left: 0.05, top: 0.31, right: 0.95, bottom: root.classList.contains('is-asking') ? 0.62 : 0.78, distance: 8 } : { left: 0.42, top: 0.05, right: 1, bottom: 0.85, distance: 8 }),
  };
}
