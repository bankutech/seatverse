// Fit armrests to the available lateral pitch. Never move an eye point,
// change the ticket coordinates or conceal intersecting rows by tiny chairs.
type Position = { x: number; y: number; z: number; rotY: number };
export function fitWidths<T extends Position>(
  seats: T[],
  kind: (seat: T) => string,
  light: boolean,
) {
  const grid = new Map<string, number[]>();
  const scales = new Float32Array(seats.length).fill(1);

  const sizes: Record<string, number> = light
    ? {
        stadium: 0.46,
        concert: 0.61,
        theatre: 0.61,
        premium: 0.68,
        accessible: 0.964,
      }
    : {
        standard: 0.65,
        premium: 0.7,
        vip: 0.87,
        recliner: 0.76,
        accessible: 0.964,
      };
  const widths = seats.map((s) =>
    kind(s) === "transfer" ? 0.505 : (sizes[kind(s)] ?? 0.65),
  );
  seats.forEach((s, i) => {
    const x = Math.floor(s.x),
      z = Math.floor(s.z);
    const sin = Math.sin(s.rotY),
      cos = Math.cos(s.rotY);
    for (let a = x - 1; a <= x + 1; a++)
      for (let b = z - 1; b <= z + 1; b++) {
        for (const j of grid.get(a + "," + b) ?? []) {
          const t = seats[j];
          if (Math.abs(t.y - s.y) > 0.12) continue;
          const dx = t.x - s.x,
            dz = t.z - s.z;
          if (Math.abs(dx * sin + dz * cos) > 0.28) continue;
          const pitch = Math.abs(dx * cos - dz * sin);
          const allowance = 0.01 + 0.54 * Math.abs(Math.sin(t.rotY - s.rotY));
          const scale = Math.max(
            0.70,
            (2 * (pitch - allowance)) / (widths[i] + widths[j]),
          );
          scales[i] = Math.min(scales[i], scale);
          scales[j] = Math.min(scales[j], scale);
        }
      }
    const key = x + "," + z;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key)!.push(i);
  });
  return scales;
}

/** Do not compress a wheelchair bay to a standard seat pitch. */
export function fittedModels<T extends Position, K extends string>(
  seats: T[],
  kind: (seat: T) => K,
  light: boolean,
  stadium: boolean,
) {
  const kinds: (K | "transfer")[] = seats.map(kind);
  const models = new Map(seats.map((s, i) => [s, i]));
  const measure = (s: T) => {
    const model = kinds[models.get(s)!];
    return stadium && light && model === "concert" ? "stadium" : model;
  };
  const initial = fitWidths(seats, measure, light);
  let changed = false;
  kinds.forEach((model, i) => {
    if (model === "accessible" && initial[i] < 1) {
      kinds[i] = "transfer";
      changed = true;
    }
  });
  return {
    kinds,
    widths: changed ? fitWidths(seats, measure, light) : initial,
  };
}
