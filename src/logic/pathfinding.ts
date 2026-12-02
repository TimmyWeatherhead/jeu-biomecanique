export interface Cell {
  x: number;
  y: number;
}

/** blocked[y][x] vaut true si la case est infranchissable. */
export type Grid = boolean[][];

function inside(grid: Grid, x: number, y: number): boolean {
  return y >= 0 && y < grid.length && x >= 0 && x < grid[0].length;
}

export function isFree(grid: Grid, x: number, y: number): boolean {
  return inside(grid, x, y) && !grid[y][x];
}

/** Case libre la plus proche de goal (goal elle-même si elle est libre). */
export function nearestFree(grid: Grid, goal: Cell): Cell | null {
  const gx = Math.max(0, Math.min(grid[0].length - 1, goal.x));
  const gy = Math.max(0, Math.min(grid.length - 1, goal.y));
  if (isFree(grid, gx, gy)) return { x: gx, y: gy };
  const seen = new Set<string>([`${gx},${gy}`]);
  const queue: Cell[] = [{ x: gx, y: gy }];
  while (queue.length) {
    const c = queue.shift()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = c.x + dx;
      const ny = c.y + dy;
      const key = `${nx},${ny}`;
      if (!inside(grid, nx, ny) || seen.has(key)) continue;
      if (!grid[ny][nx]) return { x: nx, y: ny };
      seen.add(key);
      queue.push({ x: nx, y: ny });
    }
  }
  return null;
}

const DIRS: Array<[number, number, number]> = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
];

/**
 * Chemin A* en 8 directions, sans couper les coins des obstacles.
 * Renvoie la liste des cases de start (exclue) à goal (incluse), ou null.
 */
export function findPath(grid: Grid, start: Cell, goal: Cell): Cell[] | null {
  if (!isFree(grid, goal.x, goal.y)) return null;
  if (start.x === goal.x && start.y === goal.y) return [];
  const w = grid[0].length;
  const idx = (x: number, y: number) => y * w + x;
  const h = (x: number, y: number) => {
    const dx = Math.abs(x - goal.x);
    const dy = Math.abs(y - goal.y);
    return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy);
  };
  const g = new Map<number, number>([[idx(start.x, start.y), 0]]);
  const came = new Map<number, number>();
  const open: Array<{ x: number; y: number; f: number }> = [{ x: start.x, y: start.y, f: h(start.x, start.y) }];
  const closed = new Set<number>();
  while (open.length) {
    let best = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[best].f) best = i;
    const cur = open.splice(best, 1)[0];
    const ci = idx(cur.x, cur.y);
    if (closed.has(ci)) continue;
    if (cur.x === goal.x && cur.y === goal.y) {
      const path: Cell[] = [];
      let k = ci;
      while (k !== idx(start.x, start.y)) {
        path.unshift({ x: k % w, y: Math.floor(k / w) });
        k = came.get(k)!;
      }
      return path;
    }
    closed.add(ci);
    for (const [dx, dy, cost] of DIRS) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (!isFree(grid, nx, ny)) continue;
      if (dx !== 0 && dy !== 0 && (!isFree(grid, cur.x + dx, cur.y) || !isFree(grid, cur.x, cur.y + dy))) continue;
      const ni = idx(nx, ny);
      if (closed.has(ni)) continue;
      const ng = g.get(ci)! + cost;
      if (ng < (g.get(ni) ?? Infinity)) {
        g.set(ni, ng);
        came.set(ni, ci);
        open.push({ x: nx, y: ny, f: ng + h(nx, ny) });
      }
    }
  }
  return null;
}
