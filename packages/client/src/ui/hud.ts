/**
 * The heads-up display.
 *
 * Plain DOM over the canvas rather than drawn into it. The HUD is text, buttons
 * and tooltips — all things the browser already does well, accessibly and at no
 * cost per frame — and keeping it out of the canvas means the renderer only has
 * to think about the world.
 *
 * Updated once per frame from the world, but only where something changed:
 * rewriting `textContent` unconditionally forces a layout pass sixty times a
 * second for numbers that move once a second.
 */

import { RESOURCE_KINDS } from '@tzar/content';
import type { ResourceKind, UnitDef } from '@tzar/content';
import { effectivePopulationCap, isUnitAvailable, isBuildingAvailable, UnitState } from '@tzar/sim';
import type { Building } from '@tzar/sim';
import type { Game } from '../game.js';
import { PLAYER_COLOURS } from '../render/renderer.js';

export class Hud {
  private readonly root: HTMLElement;
  private readonly game: Game;

  private readonly resourceValues = new Map<ResourceKind, HTMLElement>();
  private readonly populationValue: HTMLElement;
  private readonly selectionPanel: HTMLElement;
  private readonly commandPanel: HTMLElement;
  private readonly statusLine: HTMLElement;

  private lastSelectionSignature = '';
  private lastResourceSignature = '';

  constructor(root: HTMLElement, game: Game) {
    this.root = root;
    this.game = game;

    root.innerHTML = '';
    root.append(this.buildResourceBar());

    this.populationValue = must(root.querySelector('[data-population]'));
    for (const kind of RESOURCE_KINDS) {
      this.resourceValues.set(kind, must(root.querySelector(`[data-resource="${kind}"]`)));
    }

    this.selectionPanel = element('div', 'hud-selection');
    this.commandPanel = element('div', 'hud-commands');
    this.statusLine = element('div', 'hud-status');

    const bottom = element('div', 'hud-bottom');
    bottom.append(this.selectionPanel, this.commandPanel);
    root.append(bottom, this.statusLine);
  }

  private buildResourceBar(): HTMLElement {
    const bar = element('div', 'hud-resources');

    for (const kind of RESOURCE_KINDS) {
      const item = element('div', 'hud-resource');
      item.append(element('span', `hud-icon hud-icon-${kind}`));

      const value = element('span', 'hud-value');
      value.dataset['resource'] = kind;
      value.textContent = '0';
      item.append(value);
      bar.append(item);
    }

    const population = element('div', 'hud-resource');
    population.append(element('span', 'hud-icon hud-icon-population'));
    const populationValue = element('span', 'hud-value');
    populationValue.dataset['population'] = 'true';
    populationValue.textContent = '0/0';
    population.append(populationValue);
    bar.append(population);

    return bar;
  }

  /** Refresh from the world. Called once per rendered frame. */
  update(): void {
    const world = this.game.world;
    const player = world.players[this.game.localPlayer];
    if (!player) return;

    const signature = RESOURCE_KINDS.map((kind) => player.resources[kind]).join(',') +
      `|${player.population}/${effectivePopulationCap(player)}`;

    if (signature !== this.lastResourceSignature) {
      this.lastResourceSignature = signature;
      for (const kind of RESOURCE_KINDS) {
        const node = this.resourceValues.get(kind);
        if (node) node.textContent = String(player.resources[kind]);
      }
      this.populationValue.textContent = `${player.population}/${effectivePopulationCap(player)}`;
      // Turn the population counter red when it is the thing blocking
      // production. It is the most commonly missed constraint in any RTS.
      this.populationValue.classList.toggle(
        'is-capped',
        player.population >= effectivePopulationCap(player),
      );
    }

    this.updateSelection();
    this.updateStatus();
  }

  private updateSelection(): void {
    const selection = [...this.game.input.selection];
    const signature = selection.join(',');
    if (signature === this.lastSelectionSignature) return;
    this.lastSelectionSignature = signature;

    this.selectionPanel.innerHTML = '';
    this.commandPanel.innerHTML = '';

    if (selection.length === 0) {
      this.selectionPanel.append(element('div', 'hud-hint', 'Select units or a building.'));
      return;
    }

    const world = this.game.world;
    const registry = this.game.registry;

    const selectedBuilding = world.buildings.get(selection[0]!);
    if (selection.length === 1 && selectedBuilding) {
      this.showBuilding(selectedBuilding);
      return;
    }

    // Group the selection by unit type so forty archers are one entry with a
    // count, not forty identical portraits.
    const counts = new Map<number, { def: UnitDef; count: number; level: number }>();
    for (const id of selection) {
      const unit = world.units.get(id);
      if (!unit || unit.state === UnitState.Dead) continue;
      const def = registry.unit(unit.type);
      const existing = counts.get(unit.type);
      if (existing) {
        existing.count++;
        existing.level = Math.max(existing.level, unit.level);
      } else {
        counts.set(unit.type, { def, count: 1, level: unit.level });
      }
    }

    for (const entry of counts.values()) {
      const card = element('div', 'hud-card');
      card.append(element('div', 'hud-card-name', entry.def.name));
      card.append(element('div', 'hud-card-count', `x${entry.count}`));
      if (entry.level > 1) {
        const level = element('div', 'hud-card-level', `Lv ${entry.level}`);
        if (entry.level >= 12) level.classList.add('is-hero');
        card.append(level);
      }
      this.selectionPanel.append(card);
    }

    if ([...counts.values()].some((entry) => entry.def.gather?.canBuild)) {
      this.showBuildMenu();
    }
  }

  /** Buttons for what a selected building can produce right now. */
  private showBuilding(building: Building): void {
    const registry = this.game.registry;
    const world = this.game.world;
    const def = registry.building(building.type);
    const player = world.players[this.game.localPlayer];
    if (!player) return;

    const card = element('div', 'hud-card');
    card.append(element('div', 'hud-card-name', def.name));
    this.selectionPanel.append(card);

    if (building.owner !== this.game.localPlayer) return;

    if (!building.complete) {
      this.selectionPanel.append(element('div', 'hud-hint', 'Under construction'));
      return;
    }

    for (const unit of registry.unitsForRace(player.race)) {
      if (!unit.trainedAt.includes(def.id)) continue;
      const handle = registry.unitHandle(unit.id);
      const available = isUnitAvailable(world, player.id, handle);
      this.commandPanel.append(
        this.actionButton(unit.name, costLabel(unit), available, () => {
          this.game.sendCommand({ kind: 'train', building: building.id, unit: handle });
        }),
      );
    }

    for (const tech of registry.technologiesForRace(player.race)) {
      if (!tech.researchedAt.includes(def.id)) continue;
      const handle = registry.techHandle(tech.id);
      if (player.researched.has(handle)) continue;
      this.commandPanel.append(
        this.actionButton(tech.name, costLabel(tech), true, () => {
          this.game.sendCommand({ kind: 'research', building: building.id, tech: handle });
        }),
      );
    }
  }

  private showBuildMenu(): void {
    const registry = this.game.registry;
    const world = this.game.world;
    const player = world.players[this.game.localPlayer];
    if (!player) return;

    for (const building of registry.buildingsForRace(player.race)) {
      const handle = registry.buildingHandle(building.id);
      const available = isBuildingAvailable(world, player.id, handle);
      if (!available) continue;

      this.commandPanel.append(
        this.actionButton(building.name, costLabel(building), true, () => {
          // Placement is a client-side mode, not a command. The command is only
          // sent once the player confirms a tile.
          this.game.input.placingBuilding = handle;
        }),
      );
    }
  }

  private actionButton(
    label: string,
    detail: string,
    enabled: boolean,
    onClick: () => void,
  ): HTMLElement {
    const button = document.createElement('button');
    button.className = 'hud-action';
    button.disabled = !enabled;
    button.append(element('span', 'hud-action-label', label));
    button.append(element('span', 'hud-action-cost', detail));
    button.addEventListener('click', () => {
      this.game.audio.unlock();
      onClick();
    });
    return button;
  }

  private updateStatus(): void {
    const parts: string[] = [];
    if (this.game.stalledOnNetwork) parts.push('waiting for other players…');

    const player = this.game.world.players[this.game.localPlayer];
    if (player?.elitePath) parts.push(`path: ${player.elitePath}`);
    else parts.push('no elite path chosen');

    if (player?.defeated) parts.push('defeated');

    const text = parts.join('  ·  ');
    if (this.statusLine.textContent !== text) this.statusLine.textContent = text;

    const colour = PLAYER_COLOURS[this.game.localPlayer] ?? '#b0b0b0';
    this.root.style.setProperty('--player-colour', colour);
  }
}

function costLabel(def: { cost: Partial<Record<ResourceKind, number>> }): string {
  return RESOURCE_KINDS.filter((kind) => (def.cost[kind] ?? 0) > 0)
    .map((kind) => `${def.cost[kind]}${kind[0]}`)
    .join(' ');
}

function element(tag: string, className: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function must<T>(value: T | null): T {
  if (value === null) throw new Error('expected element to exist');
  return value;
}
