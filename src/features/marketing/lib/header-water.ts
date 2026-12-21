// The water edge under the public page's header (navbar.tsx, HeaderWater). Every layer is a sum of a few sine waves with a whole
// number of periods per tile: that makes it look irregular, but it joins at the end exactly where it began and can drift sideways
// without a seam. Two tiles stand side by side, the layer shifts by one tile and starts over.

export const WATER_TILE_WIDTH = 1440;
export const WATER_HEIGHT = 18;

export type WaterLayer = {
  /** Per wave: periods per tile (whole, otherwise a seam appears), height in px, phase. */
  waves: { cycles: number; amplitude: number; phase: number }[];
  /** Mean depth of the edge under the header, in px. */
  depth: number;
};

/** Three layers with different periods and phases; flat, so it looks like a surface, not an awning. */
export const WATER_LAYERS: WaterLayer[] = [
  { depth: 9, waves: [{ cycles: 2, amplitude: 2.6, phase: 0.4 }, { cycles: 5, amplitude: 1.3, phase: 1.9 }, { cycles: 11, amplitude: 0.5, phase: 0.2 }] },
  { depth: 7, waves: [{ cycles: 3, amplitude: 2.2, phase: 2.6 }, { cycles: 7, amplitude: 1.0, phase: 0.9 }, { cycles: 13, amplitude: 0.4, phase: 2.2 }] },
  { depth: 5, waves: [{ cycles: 1, amplitude: 1.8, phase: 1.2 }, { cycles: 4, amplitude: 1.2, phase: 3.0 }, { cycles: 9, amplitude: 0.5, phase: 1.4 }] },
];

/** The height of the edge at position x (0 to two tiles). */
export function waterY(layer: WaterLayer, x: number): number {
  let y = layer.depth;
  for (const w of layer.waves) {
    y += w.amplitude * Math.sin((2 * Math.PI * w.cycles * x) / WATER_TILE_WIDTH + w.phase);
  }
  return y;
}

/** The SVG path of a layer over two tiles: straight on top, the waterline at the bottom. */
export function waterPath(layer: WaterLayer, step = 12): string {
  const width = WATER_TILE_WIDTH * 2;
  const points: string[] = [];
  for (let x = 0; x <= width; x += step) {
    points.push(`${x} ${waterY(layer, x).toFixed(2)}`);
  }
  return `M0 0 L${points.join(" L")} L${width} 0 Z`;
}
