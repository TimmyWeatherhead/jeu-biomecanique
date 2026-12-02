export interface ScoredStructure {
  kind: string;
  hp: number;
  maxHp: number;
}

/**
 * Pourcentage de destruction de la colonie, calculé sur les points de vie
 * de toutes les structures, membranes exclues (CU-10). Arrondi à l'inférieur :
 * 100 % n'est affiché que si tout est détruit.
 */
export function destructionPercent(structures: ScoredStructure[]): number {
  let total = 0;
  let lost = 0;
  for (const s of structures) {
    if (s.kind === 'membrane') continue;
    total += s.maxHp;
    lost += s.maxHp - Math.max(0, s.hp);
  }
  if (total === 0) return 0;
  return Math.floor((lost / total) * 100);
}

/** Les trois étoiles : 50 % de destruction, nid détruit, 100 % de destruction. */
export function starsFor(percent: number, nidDestroyed: boolean): [boolean, boolean, boolean] {
  return [percent >= 50, nidDestroyed, percent >= 100];
}

export function isVictory(stars: [boolean, boolean, boolean]): boolean {
  return stars.some(Boolean);
}

/** Influx après dt secondes de régénération, plafonné. */
export function regenInflux(current: number, dt: number, regenPerSecond: number, max: number): number {
  return Math.min(max, current + regenPerSecond * dt);
}
