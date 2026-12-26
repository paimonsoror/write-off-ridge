import type { StageChoice, StageRecord, StageSpec } from '../shared/contract.ts';
import { STAGES } from '../stages/plans.ts';
import { bestText } from './destinations.ts';
import { h } from './dom.ts';
import { group } from './format.ts';
import { stagePicture } from './stage-art.ts';
import { stageGap } from './stage-sketch.ts';

export interface StageBoard {
  readonly root: HTMLElement;
  readonly isOpen: boolean;
  open(choice: StageChoice): void;
  close(): void;
}

interface StageCard {
  readonly root: HTMLButtonElement;
  update(isPicked: boolean, record: StageRecord | undefined): void;
}

function createCard(stage: StageSpec, onPick: () => void): StageCard {
  const frame = h('span', { class: 'picture-slot' });
  const facts = h('span', {});
  const root = h(
    'button',
    { type: 'button', class: 'stage-card', 'aria-pressed': 'false' },
    h(
      'span',
      { class: 'stage-card-head' },
      h('strong', {}, stage.name),
      facts,
    ),
    frame,
    h('span', { class: 'stage-brief' }, stage.brief),
  );
  root.addEventListener('click', onPick);
  let drawn: StageRecord | null | undefined = null;
  return {
    root,
    update(isPicked, record) {
      root.setAttribute('aria-pressed', String(isPicked));
      root.classList.toggle('is-swept', record !== undefined && record.cleared >= stage.count);
      if (record === drawn) return;
      drawn = record;
      frame.replaceChildren(stagePicture(stage.id, { attempt: record }));
      const [main, extra] = record
        ? [bestText(stage, record), `, ${group(record.points)} points`]
        : [`${stage.count} ${stage.unit.many}`, `, ${stageGap(stage.id)} m`];
      facts.replaceChildren(main, h('span', { class: 'is-roomy' }, extra));
      facts.className = record ? 'pen-best' : '';
    },
  };
}

/** Every stage as the sketch from a claim form. Lies over the car and its cards; picking one puts it away. */
export function createStageBoard(onPick: (id: string) => void, onClose: () => void): StageBoard {
  // Eight drawings are only worth making for somebody who looks at them.
  let cards: Map<string, StageCard> | null = null;
  const grid = h('div', { class: 'stage-grid', role: 'group', 'aria-label': 'Stages' });
  const back = h('button', { type: 'button', class: 'act act-plain' }, 'Back to the car', h('kbd', {}, 'Esc'));
  back.addEventListener('click', () => onClose());
  const root = h(
    'section',
    { class: 'paper stage-board', 'aria-label': 'Survival jumps', hidden: true },
    h(
      'header',
      { class: 'stage-board-head' },
      h('h2', {}, 'Survival jumps'),
      h('p', {}, 'Clear the lot. Land it if you can.'),
      back,
    ),
    grid,
  );
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    onClose();
  });
  return {
    root,
    get isOpen() {
      return !root.hidden;
    },
    open({ selected, records }) {
      if (!cards) {
        cards = new Map(STAGES.map((stage) => [stage.id, createCard(stage, () => onPick(stage.id))]));
        grid.append(...[...cards.values()].map((card) => card.root));
      }
      for (const [id, card] of cards) card.update(id === selected, records[id]);
      root.hidden = false;
      cards.get(selected ?? STAGES[0]!.id)!.root.focus({ preventScroll: true });
    },
    close() {
      root.hidden = true;
    },
  };
}
