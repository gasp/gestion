import churchBell from '../assets/sounds/church.mp3?url';
import { buildError, demolish, placeBuilding, placementError, setSlots } from './game/actions';
import { botTurn } from './game/bot';
import { TICK } from './game/constants';
import { BUILDINGS, buildingRect, objectSpriteKeys, rectCenterX, rectCenterY } from './game/defs';
import type { Game } from './game/game';
import { tileX, tileY, worldX, worldY } from './game/iso';
import { deserialize, newGame, serialize } from './game/save';
import { computeShapes, scenerySpriteKeys, type SceneryShapes } from './game/scenery';
import { step } from './game/sim';
import { buildingIssue } from './game/status';
import type { BuildingKind, GameEvent } from './game/types';
import { Camera } from './render/camera';
import { Renderer, type Ghost, type Selection } from './render/renderer';
import { loadSprites, type SpriteSet } from './render/sprites';
import './style.css';
import { el } from './ui/dom';
import { Hud } from './ui/hud';

const SAVE_KEY = 'perche-pixel:partie';
const DRAG_THRESHOLD = 5;
const PAN_KEYS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  KeyA: [-1, 0],
  ArrowRight: [1, 0],
  KeyD: [1, 0],
  ArrowUp: [0, -1],
  KeyW: [0, -1],
  ArrowDown: [0, 1],
  KeyS: [0, 1],
};

class App {
  private game: Game;
  private readonly camera = new Camera();
  private readonly renderer: Renderer;
  private readonly hud: Hud;

  private tool: { kind: BuildingKind; variant: number } | null = null;
  private selection: Selection = null;
  /** Mouse position over the canvas, in device pixels; null when it is elsewhere. */
  private pointer: { x: number; y: number } | null = null;
  private drag: { id: number; x: number; y: number; moved: boolean } | null = null;
  private readonly held = new Set<string>();
  private wheel = 0;

  private speed = 1;
  private lastSpeed = 1;
  private pending = 0;
  private ticks = 0;
  private lastFrame = performance.now();
  private lastSave = performance.now();
  /** The bot plays instead of the player (?demo): nothing is saved. */
  private readonly demo: boolean;
  private readonly debug: boolean;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    root: HTMLElement,
    sprites: SpriteSet,
    private readonly shapes: SceneryShapes,
  ) {
    const params = new URLSearchParams(location.search);
    this.demo = params.has('demo');
    this.debug = params.has('debug');
    const seed = Number(params.get('seed')) || Math.floor(Math.random() * 1e9);

    const saved = this.demo || params.has('seed') ? null : this.load();
    this.game = saved ?? newGame(seed, shapes);
    this.renderer = new Renderer(canvas, sprites);
    this.renderer.setGame(this.game);
    this.hud = new Hud(root, sprites, {
      pickTool: (kind) => this.pickTool(kind),
      setSpeed: (speed) => this.setSpeed(speed),
      zoom: (direction) => this.camera.zoomBy(direction),
      setSlots: (id, slots) => setSlots(this.game, id, slots),
      demolish: (id) => {
        if (demolish(this.game, id)) this.selection = null;
      },
      deselect: () => (this.selection = null),
      newGame: () => this.restart(Math.floor(Math.random() * 1e9)),
      resume: () => this.hud.closeModal(),
      openMenu: () => this.hud.showMenu(true, false),
    });

    this.resize();
    this.focusOn('mairie');
    this.bind();

    if (this.demo) {
      // Fast-forward a bot-played game: a ready-made village to look at.
      const seconds = Number(params.get('demo')) || 0;
      for (let i = 0; i < seconds / TICK && this.game.state.status === 'playing'; i++) this.tick();
      this.game.events.length = 0;
    } else {
      this.hud.showMenu(saved !== null, true);
    }
    // Framing helpers for screenshots: ?zoom=<CSS px per art px>&at=<world x>,<world y>.
    const zoom = Number(params.get('zoom'));
    if (zoom > 0) this.camera.zoomTo(zoom * (window.devicePixelRatio || 1));
    const at = params.get('at')?.split(',').map(Number);
    if (at?.length === 2 && at.every(Number.isFinite)) this.camera.centreOn(at[0]!, at[1]!);

    // Development only: lets a script drive the game from the browser console.
    if (import.meta.env.DEV) Object.assign(window, { perche: { app: this, placeBuilding, demolish, step } });

    requestAnimationFrame((now) => this.frame(now));
  }

  // --- Game lifecycle -----------------------------------------------------------------------------

  /** The saved game, unless there is none or it ended in a dead village. */
  private load(): Game | null {
    try {
      const text = localStorage.getItem(SAVE_KEY);
      const game = text ? deserialize(text, this.shapes) : null;
      return game && game.state.status !== 'lost' ? game : null;
    } catch {
      return null;
    }
  }

  private save(): void {
    if (this.demo) return;
    try {
      localStorage.setItem(SAVE_KEY, serialize(this.game.state));
    } catch {
      // Private browsing or a full disk: the game simply is not saved.
    }
  }

  private restart(seed: number): void {
    this.game = newGame(seed, this.shapes);
    this.renderer.setGame(this.game);
    this.tool = null;
    this.selection = null;
    this.pending = 0;
    this.setSpeed(1);
    this.focusOn('mairie');
    this.hud.closeModal();
    this.save();
  }

  private focusOn(kind: BuildingKind): void {
    const building = this.game.state.buildings.find((b) => b.kind === kind);
    if (!building) return;
    const r = buildingRect(building);
    this.camera.centreOn(worldX(rectCenterX(r), rectCenterY(r)), worldY(rectCenterX(r), rectCenterY(r)));
  }

  private setSpeed(speed: number): void {
    if (speed > 0) this.lastSpeed = speed;
    this.speed = speed;
  }

  private tick(): void {
    if (this.demo && this.ticks % Math.round(1 / TICK) === 0) botTurn(this.game);
    step(this.game);
    this.ticks++;
  }

  // --- Tools ---------------------------------------------------------------------------------------

  private pickTool(kind: BuildingKind | null): void {
    if (!kind || buildError(this.game.state, kind)) {
      if (kind) this.hud.toast(this.refusal(kind), 'bad');
      this.tool = null;
      return;
    }
    // Picking the same tool again cycles through the models, which is also how touch screens do it.
    if (this.tool?.kind === kind) return this.nextVariant();
    this.tool = { kind, variant: Math.floor(Math.random() * BUILDINGS[kind].variants.length) };
    this.selection = null;
  }

  private nextVariant(): void {
    if (!this.tool) return;
    this.tool.variant = (this.tool.variant + 1) % BUILDINGS[this.tool.kind].variants.length;
  }

  private refusal(kind: BuildingKind): string {
    const def = BUILDINGS[kind];
    switch (buildError(this.game.state, kind)) {
      case 'locked':
        return `${def.name} : il faut ${def.minPop} habitants.`;
      case 'unique':
        return `${def.name} : le village en a déjà une.`;
      case 'wood':
        return `${def.name} : il faut ${def.cost} bois.`;
      default:
        return `${def.name} : impossible pour l’instant.`;
    }
  }

  /** The building being placed, centred under the pointer. */
  private ghost(): Ghost | null {
    if (!this.tool || !this.pointer || this.hud.modalOpen) return null;
    const { kind, variant } = this.tool;
    const v = BUILDINGS[kind].variants[variant]!;
    const wx = this.camera.worldX(this.pointer.x);
    const wy = this.camera.worldY(this.pointer.y);
    const x = Math.round(tileX(wx, wy) - v.w / 2);
    const y = Math.round(tileY(wx, wy) - v.h / 2);
    return { kind, variant, x, y, ok: placementError(this.game, kind, variant, x, y) === null };
  }

  private click(): void {
    if (!this.pointer) return;
    const ghost = this.ghost();
    if (!ghost) {
      this.selection = this.renderer.pick(this.game, this.camera.worldX(this.pointer.x), this.camera.worldY(this.pointer.y));
      return;
    }
    const result = placeBuilding(this.game, ghost.kind, ghost.variant, ghost.x, ghost.y);
    if (typeof result !== 'object') {
      this.hud.toast(result === 'ground' ? 'Impossible de bâtir ici : le terrain est occupé.' : this.refusal(ghost.kind), 'bad');
      return;
    }
    // A sawmill without forest or a field without farm will never work: say so now, not once it is built.
    // (A farm without fields is the normal order of things: its fields come next.)
    const issue = result.kind === 'ferme' ? null : buildingIssue(this.game, { ...result, built: true });
    if (issue?.urgent) this.hud.toast(issue.text, 'bad');
    // Keep building the same thing while it can be afforded, with a fresh model each time.
    if (buildError(this.game.state, ghost.kind)) this.tool = null;
    else this.tool = { kind: ghost.kind, variant: Math.floor(Math.random() * BUILDINGS[ghost.kind].variants.length) };
  }

  // --- Input ---------------------------------------------------------------------------------------

  private bind(): void {
    const canvas = this.canvas;
    const local = (event: PointerEvent | WheelEvent): { x: number; y: number } => {
      const box = canvas.getBoundingClientRect();
      const ratio = canvas.width / box.width;
      return { x: (event.clientX - box.left) * ratio, y: (event.clientY - box.top) * ratio };
    };

    canvas.addEventListener('pointerdown', (event) => {
      canvas.setPointerCapture(event.pointerId);
      this.pointer = local(event);
      this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    });
    canvas.addEventListener('pointermove', (event) => {
      this.pointer = local(event);
      const drag = this.drag;
      if (!drag || drag.id !== event.pointerId) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      drag.moved = true;
      drag.x = event.clientX;
      drag.y = event.clientY;
      const ratio = canvas.width / canvas.getBoundingClientRect().width;
      this.camera.pan(dx * ratio, dy * ratio);
    });
    canvas.addEventListener('pointerup', (event) => {
      const drag = this.drag;
      this.drag = null;
      if (!drag || drag.moved) return;
      if (event.button === 2) this.cancel();
      else if (event.button === 0) this.click();
    });
    canvas.addEventListener('pointercancel', () => (this.drag = null));
    canvas.addEventListener('pointerleave', () => {
      if (!this.drag) this.pointer = null;
    });
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    canvas.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        // Trackpads send a stream of small deltas: one zoom step per notch-worth of scrolling.
        this.wheel += event.deltaY;
        if (Math.abs(this.wheel) < 40) return;
        const at = local(event);
        this.camera.zoomBy(this.wheel < 0 ? 1 : -1, at.x, at.y);
        this.wheel = 0;
      },
      { passive: false },
    );

    window.addEventListener('keydown', (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      // A button reached with Tab keeps Space and Enter for itself.
      if (document.activeElement instanceof HTMLButtonElement && (event.code === 'Space' || event.code === 'Enter')) return;
      if (this.hud.modalOpen) {
        if (event.code === 'Escape' && this.game.state.villagers.length > 0) this.hud.closeModal();
        return;
      }
      if (event.code in PAN_KEYS) {
        this.held.add(event.code);
        event.preventDefault();
      } else if (event.code === 'Escape') this.cancel();
      else if (event.code === 'Space') {
        this.setSpeed(this.speed === 0 ? this.lastSpeed : 0);
        event.preventDefault();
      } else if (event.code === 'Digit1') this.setSpeed(1);
      else if (event.code === 'Digit2') this.setSpeed(2);
      else if (event.code === 'Digit3') this.setSpeed(4);
      else if (event.code === 'KeyR') this.nextVariant();
      else if (event.key === '+' || event.key === '=') this.camera.zoomBy(1);
      else if (event.key === '-') this.camera.zoomBy(-1);
    });
    window.addEventListener('keyup', (event) => this.held.delete(event.code));
    window.addEventListener('blur', () => this.held.clear());
    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.save();
    });
    window.addEventListener('pagehide', () => this.save());
  }

  private cancel(): void {
    if (this.tool) this.tool = null;
    else this.selection = null;
  }

  private resize(): void {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(this.canvas.clientWidth * ratio);
    const height = Math.round(this.canvas.clientHeight * ratio);
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    this.camera.resize(width, height, ratio);
  }

  // --- Frame ---------------------------------------------------------------------------------------

  private frame(now: number): void {
    const elapsed = Math.min(0.25, (now - this.lastFrame) / 1000);
    this.lastFrame = now;

    if (!this.hud.modalOpen) {
      this.pending += elapsed * this.speed;
      let budget = 60;
      while (this.pending >= TICK && budget-- > 0) {
        this.tick();
        this.pending -= TICK;
      }
      if (budget <= 0) this.pending = 0;
    }
    for (const event of this.game.events.splice(0)) this.announce(event);

    let panX = 0;
    let panY = 0;
    for (const code of this.held) {
      panX += PAN_KEYS[code]![0];
      panY += PAN_KEYS[code]![1];
    }
    if (panX || panY) this.camera.pan(-panX * elapsed * 900, -panY * elapsed * 900);

    this.renderer.draw(this.game, this.camera, { selection: this.selection, ghost: this.ghost(), debug: this.debug }, now / 1000);
    this.hud.update({ game: this.game, tool: this.tool?.kind ?? null, selection: this.selection, speed: this.speed });

    if (now - this.lastSave > 10000) {
      this.lastSave = now;
      this.save();
    }
    requestAnimationFrame((next) => this.frame(next));
  }

  private announce(event: GameEvent): void {
    switch (event.type) {
      case 'arrival':
        this.hud.toast(`Un nouvel habitant s’installe : vous êtes ${event.population}.`, 'good');
        break;
      case 'death':
        this.hud.toast(`Un habitant est mort de faim. Il en reste ${event.population}.`, 'bad');
        break;
      case 'famine':
        this.hud.toast('Les greniers sont vides : la famine commence.', 'bad');
        break;
      case 'built':
        if (event.kind !== 'eglise') this.hud.toast(`${BUILDINGS[event.kind].name} : chantier terminé.`);
        break;
      case 'won':
        this.save();
        this.tool = null;
        this.focusOn('eglise');
        void new Audio(churchBell).play().catch(() => undefined);
        this.hud.showVictory(this.game);
        break;
      case 'lost':
        this.save();
        this.hud.showDefeat(this.game);
        break;
    }
  }
}

async function start(): Promise<void> {
  const root = document.getElementById('app')!;
  const canvas = el('canvas', 'map');
  const loading = el('p', 'loading', 'Chargement du Perche…');
  root.append(canvas, loading);
  try {
    const sprites = await loadSprites([...objectSpriteKeys(), ...scenerySpriteKeys()]);
    const shapes = computeShapes((key) => sprites.rgba(key));
    sprites.forgetPixels();
    loading.remove();
    new App(canvas, root, sprites, shapes);
  } catch (error) {
    loading.textContent = `Le jeu n’a pas pu démarrer : ${error instanceof Error ? error.message : String(error)}`;
    throw error;
  }
}

void start();
