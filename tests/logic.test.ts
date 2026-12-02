import { describe, expect, it } from 'vitest';
import { hasLineOfSight, segmentIntersectsRect, visibilityPolygon, closestPointOnRect } from '../src/logic/geometry';
import { findPath, nearestFree } from '../src/logic/pathfinding';
import { destructionPercent, isVictory, regenInflux, starsFor } from '../src/logic/score';

describe('ligne de vue (CU-07)', () => {
  const wall = { x: 10, y: 0, w: 2, h: 10 };
  it('une membrane bloque la vue', () => {
    expect(hasLineOfSight({ x: 0, y: 5 }, { x: 20, y: 5 }, [wall])).toBe(false);
  });
  it('la vue passe à côté de la membrane', () => {
    expect(hasLineOfSight({ x: 0, y: 15 }, { x: 20, y: 15 }, [wall])).toBe(true);
  });
  it('détecte un segment vertical qui traverse', () => {
    expect(segmentIntersectsRect({ x: 11, y: -5 }, { x: 11, y: 20 }, wall)).toBe(true);
  });
  it('la zone visible est coupée derrière la membrane', () => {
    const poly = visibilityPolygon({ x: 0, y: 5 }, 30, [wall], 4);
    // le rayon vers la droite (angle 0) s'arrête à la membrane
    expect(poly[0].x).toBeCloseTo(10);
    // le rayon vers la gauche va jusqu'au bout
    expect(poly[2].x).toBeCloseTo(-30);
  });
  it('point le plus proche d\'un rectangle', () => {
    expect(closestPointOnRect({ x: 0, y: 5 }, wall)).toEqual({ x: 10, y: 5 });
  });
});

describe('déplacement (CU-04)', () => {
  // 5x5 avec un mur vertical en x=2 sauf en y=4
  const grid = Array.from({ length: 5 }, (_, y) => Array.from({ length: 5 }, (_, x) => x === 2 && y < 4));
  it('contourne un obstacle', () => {
    const path = findPath(grid, { x: 0, y: 0 }, { x: 4, y: 0 })!;
    expect(path).not.toBeNull();
    expect(path[path.length - 1]).toEqual({ x: 4, y: 0 });
    expect(path.some((c) => c.x === 2 && c.y < 4)).toBe(false);
  });
  it('ne traverse jamais un obstacle en diagonale', () => {
    const path = findPath(grid, { x: 1, y: 3 }, { x: 3, y: 3 })!;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1];
      const b = path[i];
      if (a.x !== b.x && a.y !== b.y) {
        expect(grid[a.y][b.x] || grid[b.y][a.x]).toBe(false);
      }
    }
  });
  it('point inaccessible : case libre la plus proche', () => {
    expect(nearestFree(grid, { x: 2, y: 1 })).not.toEqual({ x: 2, y: 1 });
    expect(grid[nearestFree(grid, { x: 2, y: 1 })!.y][nearestFree(grid, { x: 2, y: 1 })!.x]).toBe(false);
  });
});

describe('fin d\'assaut (CU-10)', () => {
  const colony = (nidHp: number, tourHp: number) => [
    { kind: 'nid', hp: nidHp, maxHp: 1000 },
    { kind: 'tour', hp: tourHp, maxHp: 1000 },
    { kind: 'membrane', hp: 0, maxHp: 300 },
  ];
  it('les membranes ne comptent pas dans le pourcentage', () => {
    expect(destructionPercent(colony(1000, 1000))).toBe(0);
  });
  it('pourcentage calculé sur les points de vie', () => {
    expect(destructionPercent(colony(0, 1000))).toBe(50);
    expect(destructionPercent(colony(0, 1))).toBe(99);
    expect(destructionPercent(colony(0, -20))).toBe(100);
  });
  it('étoiles et victoire', () => {
    expect(starsFor(49, false)).toEqual([false, false, false]);
    expect(isVictory(starsFor(49, false))).toBe(false);
    expect(starsFor(50, true)).toEqual([true, true, false]);
    expect(starsFor(100, true)).toEqual([true, true, true]);
    expect(isVictory(starsFor(30, true))).toBe(true);
  });
  it('l\'Influx se régénère sans dépasser le maximum', () => {
    expect(regenInflux(90, 1, 5, 100)).toBe(95);
    expect(regenInflux(98, 1, 5, 100)).toBe(100);
  });
});
