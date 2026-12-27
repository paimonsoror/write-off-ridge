/** A suspension bridge along an open stretch of road. Distances along the course; colours are sRGB hex. */
export interface BridgeSpec {
  readonly towers: readonly number[];
  /** Where the main cables come down to the deck, before the first tower and after the last. */
  readonly anchors: readonly [number, number];
  /** Middle of the toll plaza. */
  readonly tollAt?: number;
  readonly paint: {
    readonly tower: number;
    readonly towerShade: number;
    readonly cable: number;
    readonly girder: number;
    readonly truss: number;
    readonly concrete: number;
    readonly pier: number;
    readonly rust: number;
    readonly lamp: number;
  };
}
