/**
 * A standing sheep, measured in metres from halfway up it. It looks along +Z, at whoever is coming.
 * Plain numbers: the physics tests load this without three.
 */
export const SHEEP = {
  halfHeight: 0.55,
  halfWidth: 0.46,
  halfLength: 0.68,
  /** Middle of the wool, and half its size. */
  body: [[0, 0.03, -0.14], [0.4, 0.37, 0.5]],
  /** Where the head turns, and where the eyes are when it looks straight ahead. */
  neck: [0, 0.22, 0.24],
  eyes: [[-0.175, 0.33, 0.44], [0.175, 0.33, 0.44]],
  eyeRadius: 0.15,
} as const;
