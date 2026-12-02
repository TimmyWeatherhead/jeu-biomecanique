/** Taille d'une case en pixels. */
export const TILE = 32;

/** Durée d'un assaut, en secondes (CU-02, CU-10). */
export const ASSAULT_DURATION = 180;

/** Jauge d'Influx partagée par la meute. */
export const INFLUX_MAX = 100;
export const INFLUX_REGEN = 5;

/** Vie rendue par un débris absorbé (CU-08). */
export const DEBRIS_HEAL = 90;

/** Vitesse des projectiles, en cases par seconde. */
export const PROJECTILE_SPEED = 14;

export const COLORS = {
  ground: 0x2c3b22,
  groundAlt: 0x31432a,
  grid: 0x3a4d2f,
  hatchZone: 0x7fb83a,
  membrane: 0x8c3a5c,
  membraneEdge: 0x5a1f3a,
  metal: 0x9a9fab,
  metalDark: 0x3b3e47,
  flesh: 0x7a2f4a,
  glow: 0xd4ff6b,
  danger: 0xe0565f,
  spore: 0xe0912f,
  nid: 0x5e2a4a,
  bone: 0xe8dcc4,
  debris: 0xb2f06a,
  husk: 0x55515e,
};
