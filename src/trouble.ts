export interface Trouble {
  title: string;
  message: string;
  advice: string;
}

/** Why the game won't start, as far as anybody can tell. */
export function whyItFailed(): Trouble {
  const canDraw = document.createElement('canvas').getContext('webgl2') !== null;
  return {
    title: "It won't start",
    ...(canDraw
      ? {
          message: 'Something went wrong while the game was loading. Your graphics are fine.',
          advice: 'Check your connection and try again. If it keeps happening, try Chrome or Firefox.',
        }
      : {
          message: 'This game needs WebGL 2, and your browser could not provide it.',
          advice: "Turn on hardware acceleration in your browser's settings, close other heavy tabs, then try again.",
        }),
  };
}
