/** How heavily the picture is drawn. Everything here is a shader uniform, so it can change at any time. */
export interface InkStyle {
  /** 0 = smooth light, 1 = light in hard steps. */
  cel: number;
  /** How much the shade cools and darkens. */
  shade: number;
  /** Pen strokes in the shade. */
  hatch: number;
  /** Nicks and scratches everywhere. */
  scuffs: number;
  /** Outline strength, and extra weight on things close by. */
  outline: number;
  weight: number;
  /** Width of the pen itself. Posters are drawn with a fatter one than the game. */
  width: number;
  /** Lines along folds in a surface, as opposed to around it. */
  crease: number;
  /** Extra colour, 0 = as painted. */
  punch: number;
  /** Printed dots in the shade. */
  dots: number;
}

export const STYLES = {
  /** Clean line: thin outlines, softer steps, no texture. */
  light: { cel: 0.7, shade: 0.35, hatch: 0, scuffs: 0, outline: 0.75, weight: 0.35, width: 1, crease: 0.35, punch: 0.04, dots: 0 },
  /** Pen and brush. */
  inked: { cel: 1, shade: 0.8, hatch: 0.8, scuffs: 0.55, outline: 1, weight: 1, width: 1, crease: 0.75, punch: 0.12, dots: 0 },
  /** Pulp cover: brush lines, near-black shade, printed dots. */
  pulp: { cel: 1, shade: 1, hatch: 0, scuffs: 0.8, outline: 1, weight: 1.9, width: 1, crease: 1, punch: 0.28, dots: 1 },
} as const satisfies Record<string, InkStyle>;

export type StyleName = keyof typeof STYLES;
