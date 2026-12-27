export interface Shape {
  readonly width: number;
  readonly height: number;
}

/** A phone held upright. A tablet, or a folding phone laid open, is wide enough either way. */
export const isUpright = ({ width, height }: Shape): boolean => height > width * 1.15 && width < 600;

/** Closer to a square: a folding phone laid open, or a tablet. */
export const isBoxy = ({ width, height }: Shape): boolean => width < height * 1.25;

/** Whether the phone was opened, closed or turned, and not just rid of an address bar. Bars leave the width nearly alone. */
export const isAnotherShape = (before: Shape, now: Shape): boolean =>
  Math.abs(Math.log((now.width / now.height) * (before.height / before.width))) > 0.25 && Math.abs(Math.log(now.width / before.width)) > 0.12;

/** The page as it is now. */
export const pageShape = (): Shape => ({ width: innerWidth, height: innerHeight });
