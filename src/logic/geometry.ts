export interface Vec {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function dist(a: Vec, b: Vec): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Point du rectangle le plus proche de p (p lui-même s'il est dedans). */
export function closestPointOnRect(p: Vec, r: Rect): Vec {
  return {
    x: Math.max(r.x, Math.min(p.x, r.x + r.w)),
    y: Math.max(r.y, Math.min(p.y, r.y + r.h)),
  };
}

/**
 * Fraction (0..1) du segment a→b à laquelle il entre dans le rectangle,
 * ou null s'il ne le touche pas (algorithme de Liang-Barsky).
 */
export function segmentRectEntry(a: Vec, b: Vec, r: Rect): number | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const p = [-dx, dx, -dy, dy];
  const q = [a.x - r.x, r.x + r.w - a.x, a.y - r.y, r.y + r.h - a.y];
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > t1) return null;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return null;
        if (t < t1) t1 = t;
      }
    }
  }
  return t0;
}

export function segmentIntersectsRect(a: Vec, b: Vec, r: Rect): boolean {
  return segmentRectEntry(a, b, r) !== null;
}

/** Vrai si aucun obstacle ne coupe le segment a→b. */
export function hasLineOfSight(a: Vec, b: Vec, blockers: Rect[]): boolean {
  return !blockers.some((r) => segmentIntersectsRect(a, b, r));
}

/**
 * Zone visible depuis origin dans un rayon donné : on lance des rayons et
 * on les coupe au premier obstacle. Sert à dessiner les zones de tir.
 */
export function visibilityPolygon(origin: Vec, radius: number, blockers: Rect[], rays = 120): Vec[] {
  const points: Vec[] = [];
  for (let i = 0; i < rays; i++) {
    const angle = (i / rays) * Math.PI * 2;
    const end = { x: origin.x + Math.cos(angle) * radius, y: origin.y + Math.sin(angle) * radius };
    let t = 1;
    for (const r of blockers) {
      const entry = segmentRectEntry(origin, end, r);
      if (entry !== null && entry < t) t = entry;
    }
    points.push({ x: origin.x + (end.x - origin.x) * t, y: origin.y + (end.y - origin.y) * t });
  }
  return points;
}
