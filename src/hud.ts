// Interface en HTML par-dessus le canevas : bandeaux, cartes de créatures, écrans.

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export interface PackEntry {
  id: string;
  name: string;
  sprite: string;
  key: string;
}

export interface CreatureStatus {
  id: string;
  deployed: boolean;
  alive: boolean;
  selected: boolean;
  armed: boolean;
  hpRatio: number;
}

export interface EndSummary {
  victory: boolean;
  percent: number;
  stars: [boolean, boolean, boolean];
  details: string[];
}

export const hud = {
  showIntro(title: string, onAttack: () => void) {
    $('intro-title').textContent = title;
    $('hud-colony').textContent = title;
    $('overlay-intro').hidden = false;
    const btn = $('btn-attack');
    btn.onclick = () => {
      $('overlay-intro').hidden = true;
      onAttack();
    };
    btn.focus();
  },

  showCombatHud() {
    $('hud-top').hidden = false;
    $('hud-bottom').hidden = false;
  },

  hideAll() {
    for (const id of ['hud-top', 'hud-bottom', 'hud-hint', 'overlay-pause', 'overlay-end']) $(id).hidden = true;
  },

  buildPack(entries: PackEntry[], onClick: (id: string) => void) {
    const pack = $('hud-pack');
    pack.innerHTML = '';
    for (const e of entries) {
      const b = document.createElement('button');
      b.className = 'creature-card waiting';
      b.dataset.id = e.id;
      b.innerHTML = `<img src="${e.sprite}" alt="" /><span class="name">${e.name} <span class="mono" style="color:var(--muted);font-size:12px">[${e.key}]</span></span><span class="hp"><div></div></span>`;
      b.onclick = () => onClick(e.id);
      pack.appendChild(b);
    }
  },

  updatePack(statuses: CreatureStatus[]) {
    for (const s of statuses) {
      const el = document.querySelector<HTMLElement>(`.creature-card[data-id="${s.id}"]`);
      if (!el) continue;
      el.classList.toggle('waiting', !s.deployed);
      el.classList.toggle('armed', s.armed);
      el.classList.toggle('selected', s.selected && s.alive && s.deployed);
      el.classList.toggle('dead', s.deployed && !s.alive);
      const fill = el.querySelector<HTMLElement>('.hp > div');
      if (fill) fill.style.width = `${Math.max(0, s.hpRatio) * 100}%`;
    }
  },

  setHint(text: string | null) {
    const el = $('hud-hint');
    el.hidden = !text;
    if (text) el.textContent = text;
  },

  setTimer(seconds: number) {
    const s = Math.max(0, Math.ceil(seconds));
    const el = $('hud-timer');
    el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    el.classList.toggle('urgent', s <= 30);
  },

  setDestruction(percent: number, stars: [boolean, boolean, boolean]) {
    $('hud-destruction').textContent = `${percent} %`;
    $('hud-destruction-fill').style.width = `${percent}%`;
    document.querySelectorAll<HTMLElement>('[data-star]').forEach((el) => {
      el.classList.toggle('on', stars[Number(el.dataset.star)]);
    });
  },

  setInflux(value: number, max: number) {
    $('hud-influx').textContent = String(Math.floor(value));
    $('hud-influx-fill').style.width = `${(value / max) * 100}%`;
  },

  setAbility(opts: { usable: boolean; aiming: boolean; cooldownRatio: number }) {
    const b = $<HTMLButtonElement>('btn-ability');
    b.disabled = !opts.usable && !opts.aiming;
    b.classList.toggle('aiming', opts.aiming);
    $('ability-cooldown').style.width = `${opts.cooldownRatio * 100}%`;
  },

  onAbility(cb: () => void) {
    $('btn-ability').onclick = cb;
  },

  onPause(cb: () => void) {
    $('btn-pause').onclick = cb;
  },

  showPause(handlers: { resume: () => void; restart: () => void; abandon: () => void }) {
    $('overlay-pause').hidden = false;
    $('btn-resume').onclick = handlers.resume;
    $('btn-restart').onclick = handlers.restart;
    $('btn-abandon').onclick = handlers.abandon;
    $('btn-resume').focus();
  },

  hidePause() {
    $('overlay-pause').hidden = true;
  },

  isPauseOpen() {
    return !$('overlay-pause').hidden;
  },

  showEnd(summary: EndSummary, onAgain: () => void) {
    const title = $('end-title');
    title.textContent = summary.victory ? 'Victoire' : 'Défaite';
    title.classList.toggle('defeat', !summary.victory);
    $('end-percent').textContent = `${summary.percent} %`;
    document.querySelectorAll<HTMLElement>('[data-end-star]').forEach((el) => {
      el.classList.toggle('on', summary.stars[Number(el.dataset.endStar)]);
    });
    const list = $('end-details');
    list.innerHTML = '';
    for (const d of summary.details) {
      const li = document.createElement('li');
      li.textContent = d;
      list.appendChild(li);
    }
    $('overlay-end').hidden = false;
    $('btn-again').onclick = onAgain;
    $('btn-again').focus();
  },
};
