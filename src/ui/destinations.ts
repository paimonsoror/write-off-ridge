import type { StageChoice, StageRecord, StageSpec } from '../shared/contract.ts';
import { STAGES } from '../stages/plans.ts';
import { h, LiveText, releaseAfterClick } from './dom.ts';
import { metres } from './format.ts';
import { coursePicture, stagePicture } from './stage-art.ts';
import { stageGap } from './stage-sketch.ts';

export const findStage = (id: string | null): StageSpec | null => STAGES.find((stage) => stage.id === id) ?? null;

export const DOWNHILL_NAME = 'Downhill run';

export function bestText({ count }: StageSpec, record: StageRecord | undefined): string {
  if (!record) return 'Not tried yet';
  return `Best ${record.cleared >= count ? `all ${count}` : `${record.cleared} of ${count}`}`;
}

export function downhillBest({ bestMeters, bestTotaled }: StageChoice['downhill']): string {
  if (bestTotaled !== null) return `Finished, ${bestTotaled.toFixed(1)}% totaled`;
  return bestMeters === null ? 'Not tried yet' : `Best ${metres(bestMeters)}`;
}

export interface Destinations {
  readonly root: HTMLElement;
  show(choice: StageChoice): void;
}

interface Actions {
  onDownhill(): void;
  onStage(): void;
  onBrowse(): void;
}

/** The two ways to play, as the pair of signs over a fork in the road. */
export function createDestinations({ onDownhill, onStage, onBrowse }: Actions): Destinations {
  const pick = (className: string, onClick: () => void, ...children: (Node | string)[]) => {
    const button = h('button', { type: 'button', class: `sign destination ${className}`, 'aria-pressed': 'false' }, ...children);
    button.addEventListener('click', (event) => {
      onClick();
      releaseAfterClick(event);
    });
    return button;
  };
  const tab = () => h('span', { class: 'this-launch' }, 'This launch');

  const courseLength = new LiveText();
  const courseBest = new LiveText();
  const downhill = pick(
    'guide',
    onDownhill,
    tab(),
    h('strong', {}, DOWNHILL_NAME),
    coursePicture(),
    h('span', { class: 'destination-line' }, h('span', {}, courseLength.node), h('span', {}, courseBest.node)),
  );

  const stageName = new LiveText();
  const stageBest = new LiveText();
  const frame = h('span', { class: 'picture-slot' });
  const jump = pick(
    'scenic',
    onStage,
    tab(),
    h('strong', {}, 'Survival jump'),
    frame,
    h('span', { class: 'destination-line' }, h('span', {}, h('b', {}, stageName.node)), h('span', {}, stageBest.node)),
  );
  const browse = h('button', { type: 'button', class: 'act act-plain browse' }, `All ${STAGES.length} jumps`);
  browse.addEventListener('click', onBrowse);

  let drawn = '';
  let drawnRecord: StageRecord | undefined;
  return {
    root: h('div', { class: 'destinations', role: 'group', 'aria-label': 'Where to' }, downhill, h('div', { class: 'destination-slot' }, jump, browse)),
    show({ selected, records, downhill: course }) {
      const stage = findStage(selected);
      downhill.setAttribute('aria-pressed', String(stage === null));
      jump.setAttribute('aria-pressed', String(stage !== null));
      courseLength.set(`${(course.lengthMeters / 1000).toFixed(1)} km, all of it steep`);
      courseBest.set(downhillBest(course));
      // With the downhill run chosen, the other sign keeps advertising the last stage looked at.
      const shown = stage ?? findStage(drawn) ?? STAGES[0]!;
      const record = records[shown.id];
      if (shown.id !== drawn || record !== drawnRecord) {
        drawn = shown.id;
        drawnRecord = record;
        frame.replaceChildren(stagePicture(shown.id, { attempt: record }));
      }
      stageName.set(`${shown.name}, ${stageGap(shown.id)} m`);
      stageBest.set(bestText(shown, record));
    },
  };
}
