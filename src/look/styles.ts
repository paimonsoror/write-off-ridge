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
  /** Quieter drawing: strokes only in deep shade, lines in the colour of what they surround and lighter with distance, air between near and far. 0 or absent = none. */
  calm?: number;
}

/** A look with its own light, sky and materials. It has no pen to adjust. */
export interface FilmStyle {
  film: 'film' | 'tabletop';
  /** What a slow machine can do without. Everything is on unless switched off here. */
  spare?: {
    /** Looks per pixel along edges: 4, 2 or 0. With 0 a cheaper smoothing pass takes over. */
    edges?: 0 | 2 | 4;
    /** Darkening where things touch. */
    contact?: boolean;
    glow?: boolean;
    /** Soft background behind a parked car. */
    focus?: boolean;
  };
}

export type LookStyle = InkStyle | FilmStyle;

export const STYLES = {
  /** Clean line: thin outlines, softer steps, no texture. */
  light: { cel: 0.7, shade: 0.35, hatch: 0, scuffs: 0, outline: 0.75, weight: 0.35, width: 1, crease: 0.35, punch: 0.04, dots: 0 },
  /** Pen and brush. */
  inked: { cel: 1, shade: 0.8, hatch: 0.8, scuffs: 0.55, outline: 1, weight: 1, width: 1, crease: 0.75, punch: 0.12, dots: 0 },
  /** Pulp cover: brush lines, near-black shade, printed dots. */
  pulp: { cel: 1, shade: 1, hatch: 0, scuffs: 0.8, outline: 1, weight: 1.9, width: 1, crease: 1, punch: 0.28, dots: 1 },
  /** The same pen in a lighter hand: lines where they matter, open colour, distance in the air. */
  refined: { cel: 0.8, shade: 0.55, hatch: 0.6, scuffs: 0.12, outline: 0.9, weight: 0.85, width: 1, crease: 0.5, punch: -0.04, dots: 0, calm: 1 },
  /** Low sun, deep air, rich materials: a frame from an animated film. */
  film: { film: 'film' },
  /** The adjuster's scale model of the scene. */
  tabletop: { film: 'tabletop' },
} as const satisfies Record<string, LookStyle>;

export type StyleName = keyof typeof STYLES;
