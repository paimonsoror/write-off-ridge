/**
 * Intro dev page. Uses the real loading markup and styles from index.html.
 *   ?state=loading&p=0.4&label=...   the loading screen, held
 *   ?state=title                     straight through to the title; &still, &back=<css colour>, &muted
 *   ?state=error
 *   ?state=wipe                      the garage-to-road wipe, back and forth
 *   ?state=play                      all of it with a mock load and a busy main thread, then Enter
 *   &at=<ms>                         freeze every animation this long after the crash or wipe begins
 * Behind the title is the real course flying past, unless `still` or `back` is given.
 */
import { createIntro } from '../src/intro/index.ts';

const query = new URLSearchParams(location.search);
const num = (key: string, fallback: number): number => Number(query.get(key) ?? fallback);
const state = query.get('state') ?? 'play';
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const page = new DOMParser().parseFromString(await (await fetch('/index.html')).text(), 'text/html');
for (const style of page.querySelectorAll('head style')) document.head.append(document.importNode(style, true));
const app = document.createElement('div');
app.id = 'app';
document.body.append(app);

const garage = document.createElement('div');
garage.id = 'garage';
garage.textContent = 'Garage';
garage.hidden = state !== 'wipe';
app.append(garage);

if (state !== 'loading' && state !== 'error' && !query.has('still')) {
  if (query.has('back')) app.style.background = query.get('back')!;
  else {
    const course = document.createElement('iframe');
    course.id = 'behind';
    course.src = `/dev/track.html?drive=150&hud=0&d=${num('d', 1300)}&h=2&fov=58`;
    app.prepend(course);
    await new Promise((resolve) => course.addEventListener('load', resolve));
    await wait(1500);
  }
}
app.append(document.importNode(page.querySelector('#boot')!, true));

let isMuted = query.has('muted');
const start = (): void => void intro.hide(() => { garage.hidden = false; });
const intro = createIntro(app, {
  onStart: start,
  onToggleMute: () => intro.setMuted((isMuted = !isMuted)),
});
intro.setMuted(isMuted);
addEventListener('keydown', (event) => {
  if (event.key === 'Enter') start();
  if (event.key.toLowerCase() === 'm') intro.setMuted((isMuted = !isMuted));
});

/** Holds every running animation at one moment, for screenshots. */
async function freeze(ms: number): Promise<void> {
  await wait(30);
  for (let last = -1; last !== document.getAnimations().length; ) {
    last = document.getAnimations().length;
    await wait(20);
  }
  for (const animation of document.getAnimations()) {
    animation.pause();
    animation.currentTime = ms;
  }
}

await document.fonts.ready;
await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));
if (state === 'loading') {
  intro.setProgress(num('p', 0.4), query.get('label') ?? 'Paving the road');
  await wait(900);
} else if (state === 'error') intro.showError({
  title: query.get('title') ?? "It won't start",
  message: query.get('message') ?? 'This game needs WebGL 2, and your browser could not provide it.',
  advice: query.get('advice') ?? "Turn on hardware acceleration in your browser's settings, close other heavy tabs, then try again.",
});
else if (state === 'title') {
  const shown = intro.showTitle({ still: query.has('still') });
  if (query.has('at')) {
    while (!document.querySelector('.boot-wreck')) await wait(1);
    await freeze(num('at', 0));
  } else await shown;
} else if (state === 'wipe') {
  const swap = (): void => void (garage.hidden = !garage.hidden);
  await intro.hide();
  void intro.transition(swap);
  if (query.has('at')) await freeze(num('at', 0));
} else {
  const labels = ['Fetching the game', 'Paving the road', 'Parking the cars', 'Loosening the bolts'];
  for (let i = 1; i <= 8; i++) {
    intro.setProgress(i / 8, labels[Math.floor((i - 1) / 2)]!);
    await wait(120);
    // The real start-up blocks like this; nothing on screen should stutter.
    for (const until = performance.now() + num('block', 350); performance.now() < until; );
  }
  await intro.showTitle({ still: query.has('still') });
}
Object.assign(window, { __ready: true, __intro: intro });
