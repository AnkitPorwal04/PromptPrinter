import { WATER_HEIGHT, WATER_LAYERS, WATER_TILE_WIDTH, waterPath } from "@/features/marketing/lib/header-water";

// The water edge under the header: three translucent layers in the colour of the header surface, each with its own shape, phase and
// speed (features/marketing/lib/header-water.ts). It hangs 18 px below the bar and drifts slowly sideways; the motion is only a
// transform (globals.css, .header-water-layer) and stands still under reduced motion. The paths are computed once when the module
// loads.

const PATHS = WATER_LAYERS.map((layer) => waterPath(layer));

export function HeaderWater() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-x-0 top-full overflow-hidden"
      style={{ height: WATER_HEIGHT }}
    >
      {PATHS.map((d, i) => (
        <svg
          key={i}
          viewBox={`0 0 ${WATER_TILE_WIDTH * 2} ${WATER_HEIGHT}`}
          preserveAspectRatio="none"
          className="header-water-layer absolute left-0 top-0 h-full w-[200%]"
          data-layer={i}
        >
          <path d={d} />
        </svg>
      ))}
    </div>
  );
}
