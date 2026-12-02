import Phaser from 'phaser';
import creaturesData from '../data/creatures.json';
import structuresData from '../data/structures.json';
import colonie from '../data/colonie-01.json';
import {
  ASSAULT_DURATION, COLORS, DEBRIS_HEAL, INFLUX_MAX, INFLUX_REGEN, PROJECTILE_SPEED, TILE,
} from '../config';
import { closestPointOnRect, dist, hasLineOfSight, type Rect, type Vec, visibilityPolygon } from '../logic/geometry';
import { findPath, type Grid, nearestFree } from '../logic/pathfinding';
import { destructionPercent, isVictory, regenInflux, starsFor } from '../logic/score';
import { hud } from '../hud';

// ---------------------------------------------------------------- types

type StructureKind = 'tour' | 'mortier' | 'nid' | 'membrane';

interface StructureDef {
  nom: string;
  vie: number;
  taille: number;
  degats?: number;
  portee?: number;
  cadence?: number;
  tir?: string;
  rayon?: number;
  delai?: number;
  /** Vitesse de rotation de la tourelle, en radians par seconde. */
  rotation?: number;
  /** Temps de visée avant le tir, en secondes : la tourelle doit rester pointée sur sa cible. */
  visee?: number;
  /** Vitesse du projectile, en cases par seconde. */
  vitesseTir?: number;
}

interface AbilityDef {
  nom: string;
  degats: number;
  portee: number;
  recharge: number;
  cout: number;
  cibles: number;
}

interface CreatureDef {
  nom: string;
  vie: number;
  degats: number;
  portee: number;
  cadence: number;
  vitesse: number;
  capacite: AbilityDef;
}

interface Structure {
  id: number;
  kind: StructureKind;
  def: StructureDef;
  rect: Rect;
  center: Vec;
  tiles: Array<{ x: number; y: number }>;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  cooldown: number;
  /** Temps passé pointée sur la cible (tours à tir direct). */
  lock: number;
  gfx: Phaser.GameObjects.Graphics;
  turret?: Phaser.GameObjects.Graphics;
  hpBar: Phaser.GameObjects.Graphics;
  vision?: Vec[];
}

interface Creature {
  id: string;
  key: string;
  def: CreatureDef;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  deployed: boolean;
  alive: boolean;
  selected: boolean;
  path: Vec[];
  priority: Structure | null;
  cooldown: number;
  abilityCooldown: number;
  facing: number;
  sprite?: Phaser.GameObjects.Image;
  ring?: Phaser.GameObjects.Graphics;
  hpBar?: Phaser.GameObjects.Graphics;
}

interface Projectile {
  gfx: Phaser.GameObjects.Arc;
  x: number;
  y: number;
  speed: number;
  damage: number;
  toStructure?: Structure;
  toCreature?: Creature;
}

/** Projectile tiré en ligne droite par une tour : il peut être esquivé. */
interface Bolt {
  gfx: Phaser.GameObjects.Arc;
  x: number;
  y: number;
  vx: number;
  vy: number;
  left: number;
  damage: number;
}

interface Shell {
  from: Vec;
  to: Vec;
  radius: number;
  damage: number;
  timeLeft: number;
  total: number;
  warn: Phaser.GameObjects.Graphics;
  blob: Phaser.GameObjects.Arc;
}

interface Debris {
  x: number;
  y: number;
  gfx: Phaser.GameObjects.Graphics;
}

type Mode = 'intro' | 'play' | 'aim' | 'ended';

const CREATURES = creaturesData as Record<string, CreatureDef>;
const STRUCTURES = structuresData as Record<StructureKind, StructureDef>;
const HATCH_WIDTH = colonie.zoneEclosion * TILE;
const TEXT_FONT = '"IBM Plex Mono", ui-monospace, monospace';

// ---------------------------------------------------------------- scène

export class CombatScene extends Phaser.Scene {
  private mode: Mode = 'intro';
  private structures: Structure[] = [];
  private creatures: Creature[] = [];
  private projectiles: Projectile[] = [];
  private bolts: Bolt[] = [];
  private shells: Shell[] = [];
  private debris: Debris[] = [];
  private grid: Grid = [];
  private armed: Creature | null = null;
  private timerStarted = false;
  private timeLeft = ASSAULT_DURATION;
  private influx = INFLUX_MAX;
  private marked: Structure[] = [];
  private aimDragging = false;
  private hintTimer?: Phaser.Time.TimerEvent;
  private keyHandler?: (e: KeyboardEvent) => void;

  private visionGfx!: Phaser.GameObjects.Graphics;
  private hatchGfx!: Phaser.GameObjects.Graphics;
  private overlayGfx!: Phaser.GameObjects.Graphics;

  constructor() {
    super('combat');
  }

  preload() {
    this.load.svg('epineur', 'sprites/epineur.svg', { width: 64, height: 64 });
  }

  create(data: { skipIntro?: boolean }) {
    // Remise à zéro (la scène est réutilisée par « Recommencer »).
    this.mode = 'intro';
    this.structures = [];
    this.creatures = [];
    this.projectiles = [];
    this.bolts = [];
    this.shells = [];
    this.debris = [];
    this.armed = null;
    this.timerStarted = false;
    this.timeLeft = ASSAULT_DURATION;
    this.influx = INFLUX_MAX;
    this.marked = [];
    this.aimDragging = false;

    this.drawGround();
    this.hatchGfx = this.add.graphics().setDepth(2);
    this.drawHatchZone();
    this.visionGfx = this.add.graphics().setDepth(1);
    this.overlayGfx = this.add.graphics().setDepth(8);

    this.buildColony();
    this.rebuildGrid();
    this.computeVisions();
    this.buildPack();

    this.input.mouse?.disableContextMenu();
    this.input.on('pointerdown', this.onPointerDown, this);
    this.input.on('pointermove', this.onPointerMove, this);
    this.input.on('pointerup', this.onPointerUp, this);

    this.keyHandler = (e) => this.onKey(e);
    window.addEventListener('keydown', this.keyHandler);
    this.events.once('shutdown', () => {
      if (this.keyHandler) window.removeEventListener('keydown', this.keyHandler);
    });

    hud.hideAll();
    hud.onPause(() => this.openPause());
    hud.onAbility(() => this.toggleAim());
    hud.setDestruction(0, [false, false, false]);
    hud.setTimer(ASSAULT_DURATION);
    hud.setInflux(this.influx, INFLUX_MAX);

    if (data?.skipIntro) this.startAssault();
    else hud.showIntro(colonie.nom, () => this.startAssault());
  }

  // ------------------------------------------------------------ décor

  private drawGround() {
    const w = colonie.largeur * TILE;
    const h = colonie.hauteur * TILE;
    const g = this.add.graphics().setDepth(0);
    g.fillStyle(COLORS.ground, 1).fillRect(0, 0, w, h);
    const rnd = new Phaser.Math.RandomDataGenerator(['clairiere']);
    for (let i = 0; i < 70; i++) {
      g.fillStyle(rnd.pick([COLORS.groundAlt, 0x283620, 0x34482b]), 0.8);
      g.fillEllipse(rnd.between(0, w), rnd.between(0, h), rnd.between(40, 140), rnd.between(24, 80));
    }
    for (let i = 0; i < 260; i++) {
      g.fillStyle(rnd.pick([0x4f6b35, 0x5c7a3c, 0x23301b]), 0.9);
      g.fillCircle(rnd.between(0, w), rnd.between(0, h), rnd.between(1, 3));
    }
    for (let i = 0; i < 14; i++) {
      g.fillStyle(0x4a4652, 1);
      g.fillEllipse(rnd.between(HATCH_WIDTH + 20, w - 20), rnd.between(10, h - 10), rnd.between(8, 18), rnd.between(6, 12));
    }
    g.lineStyle(1, COLORS.grid, 0.25);
    for (let x = 0; x <= w; x += TILE) g.lineBetween(x, 0, x, h);
    for (let y = 0; y <= h; y += TILE) g.lineBetween(0, y, w, y);
  }

  private drawHatchZone() {
    const h = colonie.hauteur * TILE;
    const g = this.hatchGfx;
    g.clear();
    g.fillStyle(COLORS.hatchZone, 0.1).fillRect(0, 0, HATCH_WIDTH, h);
    g.lineStyle(2, COLORS.hatchZone, 0.7);
    for (let y = 0; y < h; y += 16) g.lineBetween(HATCH_WIDTH, y, HATCH_WIDTH, y + 8);
    for (let y = 40; y < h; y += 120) {
      g.fillStyle(COLORS.hatchZone, 0.35);
      g.fillEllipse(HATCH_WIDTH / 2, y, 34, 22);
      g.fillStyle(COLORS.glow, 0.5);
      g.fillCircle(HATCH_WIDTH / 2, y, 4);
    }
  }

  // ------------------------------------------------------------ colonie

  private buildColony() {
    let id = 0;
    const add = (kind: StructureKind, tx: number, ty: number) => {
      const def = STRUCTURES[kind];
      const size = def.taille;
      const rect = { x: tx * TILE, y: ty * TILE, w: size * TILE, h: size * TILE };
      const tiles = [];
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) tiles.push({ x: tx + x, y: ty + y });
      const s: Structure = {
        id: id++, kind, def, rect, tiles,
        center: { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 },
        hp: def.vie, maxHp: def.vie, destroyed: false,
        cooldown: Math.random(),
        lock: 0,
        gfx: this.add.graphics().setDepth(3),
        hpBar: this.add.graphics().setDepth(9),
      };
      this.structures.push(s);
      this.drawStructure(s);
    };
    for (const m of colonie.membranes) {
      for (let i = 0; i < m.longueur; i++) {
        add('membrane', m.sens === 'h' ? m.x + i : m.x, m.sens === 'v' ? m.y + i : m.y);
      }
    }
    for (const s of colonie.structures) add(s.type as StructureKind, s.x, s.y);
  }

  private drawStructure(s: Structure) {
    const g = s.gfx;
    const { x, y, w, h } = s.rect;
    const cx = s.center.x;
    const cy = s.center.y;
    g.clear();
    if (s.destroyed) {
      g.fillStyle(0x1e1a22, 0.85).fillEllipse(cx, cy, w * 0.8, h * 0.6);
      g.fillStyle(0x3a3546, 1);
      for (let i = 0; i < 5; i++) g.fillCircle(cx + Math.cos(i * 1.3) * w * 0.22, cy + Math.sin(i * 2.1) * h * 0.16, 3 + (i % 3) * 2);
      return;
    }
    switch (s.kind) {
      case 'membrane': {
        g.fillStyle(COLORS.membraneEdge, 1).fillRoundedRect(x + 1, y + 1, w - 2, h - 2, 7);
        g.fillStyle(COLORS.membrane, 1).fillRoundedRect(x + 3, y + 3, w - 6, h - 8, 6);
        g.lineStyle(1.5, 0xc76a8f, 0.7);
        g.beginPath();
        g.moveTo(x + 6, cy);
        g.lineTo(cx - 2, cy - 5);
        g.lineTo(x + w - 6, cy + 2);
        g.strokePath();
        break;
      }
      case 'tour': {
        g.fillStyle(0x000000, 0.25).fillEllipse(cx, cy + 6, w - 6, h * 0.5);
        g.fillStyle(COLORS.metalDark, 1).fillRoundedRect(x + 6, y + 6, w - 12, h - 12, 10);
        g.fillStyle(COLORS.flesh, 1).fillCircle(cx, cy, 20);
        g.lineStyle(2, COLORS.metal, 1).strokeCircle(cx, cy, 20);
        if (!s.turret) {
          s.turret = this.add.graphics({ x: cx, y: cy }).setDepth(3.5);
          const t = s.turret;
          t.fillStyle(COLORS.bone, 1).fillRect(4, -3.5, 22, 7);
          t.fillStyle(COLORS.metal, 1).fillCircle(0, 0, 11);
          t.fillStyle(COLORS.bone, 1);
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2 + 0.5;
            t.fillTriangle(Math.cos(a) * 9, Math.sin(a) * 9, Math.cos(a + 0.35) * 16, Math.sin(a + 0.35) * 16, Math.cos(a + 0.6) * 9, Math.sin(a + 0.6) * 9);
          }
          t.fillStyle(COLORS.danger, 1).fillCircle(0, 0, 3.5);
        }
        break;
      }
      case 'mortier': {
        g.fillStyle(0x000000, 0.25).fillEllipse(cx, cy + 6, w - 6, h * 0.5);
        g.fillStyle(COLORS.metalDark, 1).fillRoundedRect(x + 6, y + 6, w - 12, h - 12, 10);
        g.fillStyle(COLORS.spore, 1).fillCircle(cx, cy, 19);
        g.fillStyle(0x7a3f0e, 1).fillCircle(cx, cy, 8);
        g.fillStyle(0xffd27a, 1);
        for (let i = 0; i < 5; i++) g.fillCircle(cx + Math.cos(i * 1.26) * 13, cy + Math.sin(i * 1.26) * 13, 2.5);
        g.lineStyle(2, COLORS.metal, 1).strokeCircle(cx, cy, 19);
        break;
      }
      case 'nid': {
        g.fillStyle(0x000000, 0.3).fillEllipse(cx, cy + 10, w - 4, h * 0.6);
        g.fillStyle(COLORS.nid, 1).fillEllipse(cx, cy, w - 8, h - 8);
        g.fillStyle(0x7b3a63, 1).fillEllipse(cx - 4, cy - 6, w - 30, h - 34);
        g.lineStyle(3, COLORS.metal, 0.9);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          g.lineBetween(cx + Math.cos(a) * 18, cy + Math.sin(a) * 18, cx + Math.cos(a) * (w / 2 - 6), cy + Math.sin(a) * (h / 2 - 6));
        }
        g.fillStyle(0xff7ab8, 0.35).fillCircle(cx, cy, 18);
        g.fillStyle(0xffc2de, 1).fillCircle(cx, cy, 8);
        break;
      }
    }
  }

  private drawStructureHp(s: Structure) {
    const g = s.hpBar;
    g.clear();
    if (s.destroyed || s.hp >= s.maxHp) return;
    const w = Math.max(28, s.rect.w - 12);
    const x = s.center.x - w / 2;
    const y = s.rect.y - 7;
    g.fillStyle(0x000000, 0.6).fillRect(x - 1, y - 1, w + 2, 6);
    g.fillStyle(s.kind === 'membrane' ? 0xc76a8f : COLORS.danger, 1).fillRect(x, y, w * (s.hp / s.maxHp), 4);
  }

  private rebuildGrid() {
    this.grid = Array.from({ length: colonie.hauteur }, () => Array(colonie.largeur).fill(false));
    for (const s of this.structures) {
      if (s.destroyed) continue;
      for (const t of s.tiles) this.grid[t.y][t.x] = true;
    }
  }

  private membraneRects(except?: Structure): Rect[] {
    return this.structures.filter((s) => s.kind === 'membrane' && !s.destroyed && s !== except).map((s) => s.rect);
  }

  /** Zones de tir visibles au sol (CU-07). */
  private computeVisions() {
    const blockers = this.membraneRects();
    const g = this.visionGfx;
    g.clear();
    for (const s of this.structures) {
      if (s.destroyed || !s.def.portee) continue;
      const r = s.def.portee * TILE;
      if (s.def.tir === 'direct') {
        s.vision = visibilityPolygon(s.center, r, blockers);
        g.fillStyle(COLORS.danger, 0.1).fillPoints(s.vision, true);
        g.lineStyle(1.5, COLORS.danger, 0.55).strokePoints(s.vision, true);
      } else {
        g.fillStyle(COLORS.spore, 0.06).fillCircle(s.center.x, s.center.y, r);
        g.lineStyle(1.5, COLORS.spore, 0.6);
        const steps = 48;
        for (let i = 0; i < steps; i += 2) {
          const a0 = (i / steps) * Math.PI * 2;
          const a1 = ((i + 1) / steps) * Math.PI * 2;
          g.lineBetween(s.center.x + Math.cos(a0) * r, s.center.y + Math.sin(a0) * r, s.center.x + Math.cos(a1) * r, s.center.y + Math.sin(a1) * r);
        }
      }
    }
  }

  // ------------------------------------------------------------ meute

  private buildPack() {
    const keys = ['1', '2', '3'];
    Object.entries(CREATURES).slice(0, 3).forEach(([id, def], i) => {
      this.creatures.push({
        id, key: keys[i], def, x: 0, y: 0, hp: def.vie, maxHp: def.vie,
        deployed: false, alive: true, selected: false, path: [], priority: null,
        cooldown: 0, abilityCooldown: 0, facing: 0,
      });
    });
    hud.buildPack(
      this.creatures.map((c) => ({ id: c.id, name: c.def.nom, sprite: `sprites/${c.id}.svg`, key: c.key })),
      (id) => this.onCardClick(id),
    );
  }

  private startAssault() {
    this.mode = 'play';
    hud.showCombatHud();
    const first = this.creatures.find((c) => !c.deployed);
    if (first) this.arm(first);
  }

  private arm(c: Creature) {
    this.armed = c;
    hud.setHint(`Clique dans la zone d'éclosion, à gauche, pour déployer ${c.def.nom === 'Épineur' ? "l'Épineur" : c.def.nom}.`);
    this.tweens.killTweensOf(this.hatchGfx);
    this.hatchGfx.setAlpha(1);
    this.tweens.add({ targets: this.hatchGfx, alpha: 0.45, duration: 600, yoyo: true, repeat: -1 });
  }

  private deploy(c: Creature, p: Vec) {
    c.deployed = true;
    c.x = p.x;
    c.y = p.y;
    c.ring = this.add.graphics().setDepth(5);
    c.hpBar = this.add.graphics().setDepth(9);
    c.sprite = this.add.image(p.x, p.y, c.id).setDepth(6).setScale(0.2);
    this.tweens.add({ targets: c.sprite, scale: 1, duration: 350, ease: 'Back.Out' });
    this.burst(p.x, p.y, COLORS.hatchZone, 40);
    this.armed = null;
    this.tweens.killTweensOf(this.hatchGfx);
    this.hatchGfx.setAlpha(0.5);
    this.selectOnly(c);
    hud.setHint(null);
    if (!this.timerStarted) {
      this.timerStarted = true;
      this.flashHint('Le chrono est lancé. Clique sur le sol pour avancer, sur une structure pour l\'attaquer.', 4500);
    }
    const next = this.creatures.find((o) => !o.deployed);
    if (next) this.flashHint(`Sélectionne ${next.def.nom} dans la barre pour le déployer.`, 3000);
  }

  private onCardClick(id: string) {
    const c = this.creatures.find((o) => o.id === id);
    if (!c || this.mode === 'ended') return;
    if (!c.deployed) this.arm(c);
    else if (c.alive) this.selectOnly(c);
  }

  private aliveDeployed() {
    return this.creatures.filter((c) => c.deployed && c.alive);
  }

  private selectOnly(c: Creature) {
    for (const o of this.creatures) o.selected = o === c;
  }

  private ensureSelection() {
    const alive = this.aliveDeployed();
    if (alive.length && !alive.some((c) => c.selected)) alive[0].selected = true;
  }

  private selected() {
    return this.aliveDeployed().filter((c) => c.selected);
  }

  // ------------------------------------------------------------ entrées

  private onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (hud.isPauseOpen()) this.closePause();
      else if (this.mode === 'aim') this.cancelAim();
      else if (this.mode === 'play') this.openPause();
      return;
    }
    if (this.mode !== 'play' && this.mode !== 'aim') return;
    if (hud.isPauseOpen()) return;
    const k = e.key.toLowerCase();
    const idx = ['1', '2', '3'].indexOf(k);
    if (idx >= 0 && this.creatures[idx]) this.onCardClick(this.creatures[idx].id);
    else if (k === 'a') {
      for (const c of this.aliveDeployed()) c.selected = true;
    } else if (k === 'q') this.toggleAim();
  }

  private onPointerDown(pointer: Phaser.Input.Pointer) {
    const p = { x: pointer.worldX, y: pointer.worldY };
    if (pointer.rightButtonDown()) {
      if (this.mode === 'aim') this.cancelAim();
      return;
    }
    if (this.mode === 'aim') {
      this.aimDragging = true;
      this.tryMark(p);
      return;
    }
    if (this.mode !== 'play') return;
    if (this.armed) {
      if (p.x < HATCH_WIDTH - 8 && this.grid[Math.floor(p.y / TILE)]?.[Math.floor(p.x / TILE)] === false) this.deploy(this.armed, p);
      else {
        this.tweens.add({ targets: this.hatchGfx, alpha: 1, duration: 90, yoyo: true, repeat: 2 });
        this.flashHint('Impossible ici : les créatures éclosent uniquement dans la zone verte, à gauche.', 2500);
      }
      return;
    }
    const creature = this.aliveDeployed().find((c) => dist(c, p) < 20);
    if (creature) {
      this.selectOnly(creature);
      return;
    }
    const s = this.structureAt(p);
    if (s) {
      this.setPriority(s);
      return;
    }
    this.moveSelected(p);
  }

  private onPointerMove(pointer: Phaser.Input.Pointer) {
    if (this.mode === 'aim' && this.aimDragging && pointer.isDown) this.tryMark({ x: pointer.worldX, y: pointer.worldY });
  }

  private onPointerUp() {
    if (this.mode === 'aim' && this.aimDragging) {
      this.aimDragging = false;
      if (this.marked.length) this.fireSalvo();
      else this.cancelAim();
    }
  }

  private structureAt(p: Vec): Structure | undefined {
    const hits = this.structures.filter((s) => !s.destroyed
      && p.x >= s.rect.x - 3 && p.x <= s.rect.x + s.rect.w + 3 && p.y >= s.rect.y - 3 && p.y <= s.rect.y + s.rect.h + 3);
    return hits.find((s) => s.kind !== 'membrane') ?? hits[0];
  }

  private cellOf(p: Vec) {
    return {
      x: Phaser.Math.Clamp(Math.floor(p.x / TILE), 0, colonie.largeur - 1),
      y: Phaser.Math.Clamp(Math.floor(p.y / TILE), 0, colonie.hauteur - 1),
    };
  }

  private pathTo(c: Creature, goal: Vec): Vec[] {
    const start = this.cellOf(c);
    const wanted = this.cellOf(goal);
    const target = nearestFree(this.grid, wanted);
    if (!target) return [];
    const cells = findPath(this.grid, start, target);
    if (!cells) return [];
    const pts = cells.map((t) => ({ x: t.x * TILE + TILE / 2, y: t.y * TILE + TILE / 2 }));
    if (target.x === wanted.x && target.y === wanted.y) {
      if (pts.length) pts[pts.length - 1] = { ...goal };
      else pts.push({ ...goal });
    }
    return pts;
  }

  private moveSelected(p: Vec) {
    const sel = this.selected();
    if (!sel.length) return;
    sel.forEach((c, i) => {
      const off = sel.length > 1 ? { x: Math.cos((i / sel.length) * Math.PI * 2) * 26, y: Math.sin((i / sel.length) * Math.PI * 2) * 26 } : { x: 0, y: 0 };
      c.priority = null;
      c.path = this.pathTo(c, { x: p.x + off.x, y: p.y + off.y });
    });
    const m = this.add.circle(p.x, p.y, 12).setStrokeStyle(2, COLORS.glow).setDepth(8);
    this.tweens.add({ targets: m, scale: 0.3, alpha: 0, duration: 450, onComplete: () => m.destroy() });
  }

  private setPriority(s: Structure) {
    for (const c of this.selected()) {
      c.priority = s;
      c.path = this.canHit(c, s) ? [] : this.pathTo(c, closestPointOnRect(c, s.rect));
    }
  }

  /** La créature peut-elle tirer sur cette structure (portée + ligne de vue) ? */
  private canHit(c: Creature, s: Structure, range = c.def.portee * TILE, ignoreWalls = false): boolean {
    const edge = closestPointOnRect(c, s.rect);
    if (dist(c, edge) > range) return false;
    if (ignoreWalls) return true;
    return hasLineOfSight(c, this.sightPoint(s, c), this.membraneRects(s));
  }

  /**
   * Point de la structure utilisé pour la ligne de vue avec `other` : le bord le plus
   * proche, légèrement rentré. Le même point sert dans les deux sens, pour que
   * « je te vois » implique « tu me vois ».
   */
  private sightPoint(s: Structure, other: Vec): Vec {
    const edge = closestPointOnRect(other, s.rect);
    return { x: edge.x + Math.sign(s.center.x - edge.x) * 3, y: edge.y + Math.sign(s.center.y - edge.y) * 3 };
  }

  // ------------------------------------------------------------ capacité

  private caster(): Creature | undefined {
    return this.selected()[0] ?? this.aliveDeployed()[0];
  }

  private toggleAim() {
    if (this.mode === 'aim') {
      this.cancelAim();
      return;
    }
    if (this.mode !== 'play' || this.armed) return;
    const c = this.caster();
    if (!c) return;
    const ab = c.def.capacite;
    if (c.abilityCooldown > 0) return this.flashHint(`${ab.nom} se recharge encore ${Math.ceil(c.abilityCooldown)} s.`, 1800);
    if (this.influx < ab.cout) return this.flashHint(`Pas assez d'Influx : il en faut ${ab.cout}.`, 1800);
    this.selectOnly(c);
    this.mode = 'aim';
    this.marked = [];
    hud.setHint(`Maintiens le clic et glisse sur jusqu'à ${ab.cibles} structures dans le cercle, puis relâche. Clic droit ou Échap pour annuler.`);
  }

  private tryMark(p: Vec) {
    const c = this.caster();
    if (!c) return;
    const ab = c.def.capacite;
    const s = this.structureAt(p);
    if (!s || s.kind === 'membrane' || this.marked.includes(s) || this.marked.length >= ab.cibles) return;
    if (!this.canHit(c, s, ab.portee * TILE, true)) return;
    this.marked.push(s);
    this.burst(s.center.x, s.center.y, COLORS.glow, 18);
  }

  private cancelAim() {
    this.mode = 'play';
    this.marked = [];
    this.aimDragging = false;
    hud.setHint(null);
  }

  private fireSalvo() {
    const c = this.caster();
    if (!c) return this.cancelAim();
    const ab = c.def.capacite;
    this.influx -= ab.cout;
    c.abilityCooldown = ab.recharge;
    for (const s of this.marked) this.spawnProjectile(c, ab.degats, COLORS.bone, 5, { toStructure: s }, 1.4);
    this.cancelAim();
  }

  // ------------------------------------------------------------ pause et fin

  private openPause() {
    if (this.mode === 'ended' || this.mode === 'intro') return;
    if (this.mode === 'aim') this.cancelAim();
    this.scene.pause();
    hud.showPause({
      resume: () => this.closePause(),
      restart: () => {
        hud.hidePause();
        this.scene.resume();
        this.restart();
      },
      abandon: () => {
        hud.hidePause();
        this.scene.resume();
        this.endAssault('Assaut abandonné.');
      },
    });
  }

  private closePause() {
    hud.hidePause();
    this.scene.resume();
  }

  private restart() {
    hud.hideAll();
    this.scene.restart({ skipIntro: true });
  }

  private endAssault(reason: string) {
    if (this.mode === 'ended') return;
    this.mode = 'ended';
    hud.setHint(null);
    const percent = destructionPercent(this.structures);
    const nid = this.structures.find((s) => s.kind === 'nid');
    const stars = starsFor(percent, !!nid?.destroyed);
    const scored = this.structures.filter((s) => s.kind !== 'membrane');
    const s = Math.max(0, Math.ceil(this.timeLeft));
    hud.showEnd({
      victory: isVictory(stars),
      percent,
      stars,
      details: [
        reason,
        `Structures détruites : ${scored.filter((x) => x.destroyed).length} sur ${scored.length}`,
        `Nid central : ${nid?.destroyed ? 'détruit' : 'intact'}`,
        `Temps restant : ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`,
      ],
    }, () => this.restart());
  }

  // ------------------------------------------------------------ boucle

  update(_time: number, deltaMs: number) {
    const dt = Math.min(deltaMs / 1000, 0.05);
    if (this.mode === 'intro' || this.mode === 'ended') return;

    if (this.timerStarted) {
      this.timeLeft -= dt;
      hud.setTimer(this.timeLeft);
    }
    this.influx = regenInflux(this.influx, dt, INFLUX_REGEN, INFLUX_MAX);

    for (const c of this.aliveDeployed()) this.updateCreature(c, dt);
    for (const s of this.structures) if (!s.destroyed) this.updateDefense(s, dt);
    this.updateProjectiles(dt);
    this.updateBolts(dt);
    this.updateShells(dt);
    this.drawOverlay();
    this.updateHud();

    if (this.timerStarted) {
      const remaining = this.structures.some((s) => s.kind !== 'membrane' && !s.destroyed);
      const packDead = this.creatures.every((c) => c.deployed && !c.alive);
      if (this.timeLeft <= 0) this.endAssault('Le temps est écoulé.');
      else if (!remaining) this.endAssault('Toute la colonie est détruite.');
      else if (packDead) this.endAssault('Ta meute a été anéantie.');
    }
  }

  private updateCreature(c: Creature, dt: number) {
    c.cooldown -= dt;
    c.abilityCooldown = Math.max(0, c.abilityCooldown - dt);
    if (c.priority?.destroyed) c.priority = null;

    const priorityOk = c.priority && this.canHit(c, c.priority);
    if (priorityOk) c.path = [];
    else if (c.priority && !c.path.length) c.path = this.pathTo(c, closestPointOnRect(c, c.priority.rect));

    // Déplacement
    if (c.path.length) {
      const next = c.path[0];
      const step = c.def.vitesse * TILE * dt;
      const d = dist(c, next);
      c.facing = Math.atan2(next.y - c.y, next.x - c.x);
      if (d <= step) {
        c.x = next.x;
        c.y = next.y;
        c.path.shift();
      } else {
        c.x += ((next.x - c.x) / d) * step;
        c.y += ((next.y - c.y) / d) * step;
      }
    }

    // Tir : cible prioritaire, sinon la structure la plus proche à portée et en vue
    let target: Structure | undefined = priorityOk ? c.priority! : undefined;
    if (!target) {
      let best = Infinity;
      for (const s of this.structures) {
        if (s.destroyed || s.kind === 'membrane') continue;
        const d = dist(c, closestPointOnRect(c, s.rect));
        if (d < best && this.canHit(c, s)) {
          best = d;
          target = s;
        }
      }
    }
    if (target) {
      if (!c.path.length) c.facing = Math.atan2(target.center.y - c.y, target.center.x - c.x);
      if (c.cooldown <= 0) {
        c.cooldown = 1 / c.def.cadence;
        const muzzle = { x: c.x + Math.cos(c.facing) * 22, y: c.y + Math.sin(c.facing) * 22 };
        this.spawnProjectile(muzzle, c.def.degats, COLORS.glow, 3, { toStructure: target });
      }
    }

    // Absorption des débris (CU-08)
    for (const d of [...this.debris]) {
      if (dist(c, d) < 24 && c.hp < c.maxHp) {
        const healed = Math.min(DEBRIS_HEAL, c.maxHp - c.hp);
        c.hp += healed;
        this.floatText(c.x, c.y - 26, `+${Math.round(healed)}`, '#b2f06a');
        d.gfx.destroy();
        this.debris.splice(this.debris.indexOf(d), 1);
      }
    }

    // Affichage
    c.sprite!.setPosition(c.x, c.y).setRotation(c.facing);
    const ring = c.ring!;
    ring.clear();
    if (c.selected) {
      ring.lineStyle(2, COLORS.glow, 0.9).strokeEllipse(c.x, c.y + 4, 46, 36);
      ring.lineStyle(1, COLORS.glow, 0.35).strokeCircle(c.x, c.y, c.def.portee * TILE);
    }
    const bar = c.hpBar!;
    bar.clear();
    bar.fillStyle(0x000000, 0.6).fillRect(c.x - 18, c.y - 30, 36, 6);
    bar.fillStyle(0x7fb83a, 1).fillRect(c.x - 17, c.y - 29, 34 * (c.hp / c.maxHp), 4);
  }

  private updateDefense(s: Structure, dt: number) {
    if (!s.def.portee || !s.def.cadence) return;
    s.cooldown -= dt;
    const range = s.def.portee * TILE;
    const walls = this.membraneRects();
    let target: Creature | undefined;
    let best = Infinity;
    for (const c of this.aliveDeployed()) {
      const d = dist(s.center, c);
      if (d > range || d >= best) continue;
      if (s.def.tir === 'direct' && !hasLineOfSight(this.sightPoint(s, c), c, walls)) continue;
      best = d;
      target = c;
    }
    if (!target) {
      s.lock = 0;
      return;
    }
    if (s.def.tir !== 'direct' || !s.turret) {
      if (s.cooldown > 0) return;
      s.cooldown = 1 / s.def.cadence;
      this.spawnShell(s, { x: target.x, y: target.y });
      return;
    }
    // Tour à tir direct : la tourelle pivote lentement et doit rester pointée
    // sur la cible pendant le temps de visée. Se déplacer de côté la fait décrocher.
    const want = Math.atan2(target.y - s.center.y, target.x - s.center.x);
    s.turret.rotation = Phaser.Math.Angle.RotateTo(s.turret.rotation, want, (s.def.rotation ?? 3) * dt);
    const off = Math.abs(Phaser.Math.Angle.Wrap(want - s.turret.rotation));
    s.lock = off < 0.12 ? s.lock + dt : 0;
    if (s.cooldown > 0 || s.lock < (s.def.visee ?? 0)) return;
    s.cooldown = 1 / s.def.cadence;
    s.lock = 0;
    const a = s.turret.rotation;
    const speed = (s.def.vitesseTir ?? PROJECTILE_SPEED) * TILE;
    const x = s.center.x + Math.cos(a) * 26;
    const y = s.center.y + Math.sin(a) * 26;
    this.bolts.push({
      gfx: this.add.circle(x, y, 4, COLORS.bone).setStrokeStyle(1.5, COLORS.danger).setDepth(7),
      x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
      left: s.def.portee * TILE + TILE, damage: s.def.degats ?? 0,
    });
  }

  private updateBolts(dt: number) {
    const walls = this.membraneRects();
    for (const b of [...this.bolts]) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.left -= Math.hypot(b.vx, b.vy) * dt;
      b.gfx.setPosition(b.x, b.y);
      const hitWall = walls.some((r) => b.x >= r.x && b.x <= r.x + r.w && b.y >= r.y && b.y <= r.y + r.h);
      const victim = this.aliveDeployed().find((c) => dist(c, b) < 16);
      if (victim) this.damageCreature(victim, b.damage);
      if (victim || hitWall || b.left <= 0) {
        if (hitWall) this.burst(b.x, b.y, COLORS.bone, 8);
        b.gfx.destroy();
        this.bolts.splice(this.bolts.indexOf(b), 1);
      }
    }
  }

  private spawnProjectile(from: Vec, damage: number, color: number, radius: number, target: Pick<Projectile, 'toStructure' | 'toCreature'>, speedMul = 1) {
    const gfx = this.add.circle(from.x, from.y, radius, color).setDepth(7);
    this.projectiles.push({ gfx, x: from.x, y: from.y, speed: PROJECTILE_SPEED * TILE * speedMul, damage, ...target });
  }

  private updateProjectiles(dt: number) {
    for (const p of [...this.projectiles]) {
      const dest = p.toStructure ? p.toStructure.center : p.toCreature!;
      const gone = p.toStructure ? p.toStructure.destroyed : !p.toCreature!.alive;
      if (gone) {
        this.removeProjectile(p);
        continue;
      }
      const d = dist(p, dest);
      const step = p.speed * dt;
      if (d <= step + 4) {
        if (p.toStructure) this.damageStructure(p.toStructure, p.damage);
        else this.damageCreature(p.toCreature!, p.damage);
        this.removeProjectile(p);
      } else {
        p.x += ((dest.x - p.x) / d) * step;
        p.y += ((dest.y - p.y) / d) * step;
        p.gfx.setPosition(p.x, p.y);
      }
    }
  }

  private removeProjectile(p: Projectile) {
    p.gfx.destroy();
    this.projectiles.splice(this.projectiles.indexOf(p), 1);
  }

  private spawnShell(s: Structure, to: Vec) {
    const total = s.def.delai ?? 1.5;
    this.shells.push({
      from: { ...s.center }, to, total, timeLeft: total,
      radius: (s.def.rayon ?? 1) * TILE, damage: s.def.degats ?? 0,
      warn: this.add.graphics().setDepth(5),
      blob: this.add.circle(s.center.x, s.center.y, 6, COLORS.spore).setDepth(7),
    });
  }

  private updateShells(dt: number) {
    for (const sh of [...this.shells]) {
      sh.timeLeft -= dt;
      const t = 1 - Math.max(0, sh.timeLeft) / sh.total;
      sh.warn.clear();
      sh.warn.lineStyle(2, COLORS.spore, 0.9).strokeCircle(sh.to.x, sh.to.y, sh.radius);
      sh.warn.fillStyle(COLORS.spore, 0.12 + 0.25 * t).fillCircle(sh.to.x, sh.to.y, sh.radius * t);
      const x = Phaser.Math.Linear(sh.from.x, sh.to.x, t);
      const y = Phaser.Math.Linear(sh.from.y, sh.to.y, t) - Math.sin(Math.PI * t) * 90;
      sh.blob.setPosition(x, y).setScale(1 + Math.sin(Math.PI * t) * 0.6);
      if (sh.timeLeft <= 0) {
        for (const c of this.aliveDeployed()) if (dist(c, sh.to) <= sh.radius) this.damageCreature(c, sh.damage);
        this.burst(sh.to.x, sh.to.y, COLORS.spore, sh.radius);
        sh.warn.destroy();
        sh.blob.destroy();
        this.shells.splice(this.shells.indexOf(sh), 1);
      }
    }
  }

  // ------------------------------------------------------------ dégâts

  private damageStructure(s: Structure, dmg: number) {
    if (s.destroyed) return;
    s.hp -= dmg;
    this.floatText(s.center.x + Phaser.Math.Between(-8, 8), s.rect.y - 4, String(dmg), '#f2f2f2');
    if (s.hp <= 0) this.destroyStructure(s);
    else this.drawStructureHp(s);
    this.refreshDestruction();
  }

  /** Met à jour le pourcentage et les étoiles du bandeau (identiques à l'écran de fin, CU-10). */
  private refreshDestruction() {
    const percent = destructionPercent(this.structures);
    hud.setDestruction(percent, starsFor(percent, !!this.structures.find((x) => x.kind === 'nid')?.destroyed));
  }

  private destroyStructure(s: Structure) {
    s.destroyed = true;
    s.hp = 0;
    s.turret?.destroy();
    s.turret = undefined;
    this.drawStructure(s);
    this.drawStructureHp(s);
    this.rebuildGrid();
    this.computeVisions();
    this.burst(s.center.x, s.center.y, s.kind === 'membrane' ? 0xc76a8f : COLORS.danger, s.rect.w * 0.7);
    this.cameras.main.shake(120, s.kind === 'nid' ? 0.008 : 0.003);
    if (s.kind !== 'membrane') {
      const g = this.add.graphics().setDepth(4);
      g.fillStyle(COLORS.debris, 0.9).fillCircle(0, 0, 7);
      g.fillStyle(COLORS.glow, 1).fillCircle(-2, -2, 3);
      g.setPosition(s.center.x, s.center.y + s.rect.h / 2 + 6);
      this.tweens.add({ targets: g, scale: 1.25, duration: 700, yoyo: true, repeat: -1 });
      this.debris.push({ x: g.x, y: g.y, gfx: g });
    }
  }

  private damageCreature(c: Creature, dmg: number) {
    if (!c.alive) return;
    c.hp -= dmg;
    this.floatText(c.x, c.y - 28, `-${dmg}`, '#ff8a8a');
    c.sprite?.setTintFill(0xffffff);
    this.time.delayedCall(70, () => c.sprite?.clearTint());
    if (c.hp <= 0) {
      c.hp = 0;
      c.alive = false;
      c.selected = false;
      c.path = [];
      c.priority = null;
      this.time.delayedCall(80, () => c.sprite?.setTint(COLORS.husk).setAlpha(0.6));
      c.ring?.clear();
      c.hpBar?.clear();
      this.burst(c.x, c.y, COLORS.danger, 36);
      this.ensureSelection();
    }
  }

  // ------------------------------------------------------------ effets et HUD

  private burst(x: number, y: number, color: number, radius: number) {
    const c = this.add.circle(x, y, radius, color, 0.45).setDepth(7).setScale(0.3);
    this.tweens.add({ targets: c, scale: 1, alpha: 0, duration: 380, ease: 'Cubic.Out', onComplete: () => c.destroy() });
  }

  private floatText(x: number, y: number, text: string, color: string) {
    const t = this.add.text(x, y, text, { fontFamily: TEXT_FONT, fontSize: '14px', color, stroke: '#000000', strokeThickness: 3 }).setOrigin(0.5).setDepth(9);
    this.tweens.add({ targets: t, y: y - 22, alpha: 0, duration: 700, onComplete: () => t.destroy() });
  }

  private flashHint(text: string, ms: number) {
    hud.setHint(text);
    this.hintTimer?.remove();
    this.hintTimer = this.time.delayedCall(ms, () => {
      if (this.mode === 'play' && !this.armed) hud.setHint(null);
    });
  }

  private drawOverlay() {
    const g = this.overlayGfx;
    g.clear();
    // Visée des tours : un trait qui s'intensifie juste avant le tir
    for (const s of this.structures) {
      if (s.destroyed || !s.turret || s.lock <= 0) continue;
      const k = Math.min(1, s.lock / (s.def.visee || 1));
      const a = s.turret.rotation;
      const len = (s.def.portee ?? 0) * TILE;
      g.lineStyle(1 + 2 * k, COLORS.danger, 0.25 + 0.6 * k);
      g.lineBetween(s.center.x + Math.cos(a) * 26, s.center.y + Math.sin(a) * 26, s.center.x + Math.cos(a) * len, s.center.y + Math.sin(a) * len);
    }
    for (const c of this.selected()) {
      if (c.priority && !c.priority.destroyed) {
        const r = c.priority.rect;
        g.lineStyle(2, COLORS.glow, 1).strokeRect(r.x - 3, r.y - 3, r.w + 6, r.h + 6);
      }
    }
    if (this.mode === 'aim') {
      const c = this.caster();
      if (!c) return;
      g.lineStyle(2, COLORS.glow, 0.8).strokeCircle(c.x, c.y, c.def.capacite.portee * TILE);
      g.fillStyle(COLORS.glow, 0.05).fillCircle(c.x, c.y, c.def.capacite.portee * TILE);
      for (const s of this.marked) {
        g.lineStyle(1, COLORS.glow, 0.6).lineBetween(c.x, c.y, s.center.x, s.center.y);
        g.lineStyle(3, COLORS.glow, 1).strokeCircle(s.center.x, s.center.y, s.rect.w / 2 + 4);
      }
    }
  }

  private updateHud() {
    hud.setInflux(this.influx, INFLUX_MAX);
    hud.updatePack(this.creatures.map((c) => ({
      id: c.id, deployed: c.deployed, alive: c.alive, selected: c.selected, armed: this.armed === c, hpRatio: c.hp / c.maxHp,
    })));
    const c = this.caster();
    const ab = c?.def.capacite;
    hud.setAbility({
      usable: !!c && !!ab && this.mode === 'play' && !this.armed && c.abilityCooldown <= 0 && this.influx >= ab.cout,
      aiming: this.mode === 'aim',
      cooldownRatio: c && ab ? c.abilityCooldown / ab.recharge : 0,
    });
  }
}
