/**
 * Procedural placeholder art.
 *
 * We ship no assets, so without this the game would render as nothing at all
 * until a player supplied their own copy of the original — which would make the
 * engine effectively undevelopable for anyone who does not own it.
 *
 * These are deliberately crude: flat isometric solids with a player-coloured
 * banner, distinguishable at a glance and obviously not the real thing. Nobody
 * should mistake a placeholder for finished art, and nobody should be tempted
 * to polish them instead of wiring up the real loader.
 *
 * Each shape is drawn once into an offscreen canvas and cached, so this costs
 * nothing per frame.
 */

import type { Sprite } from './atlas.js';

export type PlaceholderKind = 'unit' | 'building' | 'resource' | 'projectile';

export interface PlaceholderRequest {
  readonly kind: PlaceholderKind;
  /** Stable string used to derive a consistent silhouette per unit type. */
  readonly seed: string;
  readonly footprint: number;
  readonly colour: string;
}

const TILE_WIDTH = 64;
const TILE_HEIGHT = 32;

export function buildPlaceholder(request: PlaceholderRequest): Sprite {
  switch (request.kind) {
    case 'building':
      return buildBuilding(request);
    case 'resource':
      return buildResource(request);
    case 'projectile':
      return buildProjectile(request);
    default:
      return buildUnit(request);
  }
}

function buildUnit(request: PlaceholderRequest): Sprite {
  const width = 28;
  const height = 40;
  const { canvas, context } = createCanvas(width, height);

  const variation = hash(request.seed);
  const bodyHeight = 16 + (variation % 8);
  const shade = shadeOf(request.colour, -0.25);

  // Ground shadow, so units read as standing on the tile rather than floating.
  context.fillStyle = 'rgba(0, 0, 0, 0.28)';
  context.beginPath();
  context.ellipse(width / 2, height - 5, 9, 4, 0, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = shade;
  context.fillRect(width / 2 - 5, height - 6 - bodyHeight, 10, bodyHeight);

  context.fillStyle = request.colour;
  context.fillRect(width / 2 - 5, height - 6 - bodyHeight, 10, 5);

  // Head, offset by the variation so different unit types are distinguishable
  // even in a placeholder.
  context.fillStyle = '#e8dcc0';
  context.beginPath();
  context.arc(width / 2, height - 8 - bodyHeight, 4, 0, Math.PI * 2);
  context.fill();

  context.strokeStyle = 'rgba(0, 0, 0, 0.45)';
  context.lineWidth = 1;
  context.strokeRect(width / 2 - 5.5, height - 6.5 - bodyHeight, 11, bodyHeight + 1);

  return { image: canvas, width, height, anchorX: width / 2, anchorY: height - 4, directions: 1, framesPerDirection: 1 };
}

function buildBuilding(request: PlaceholderRequest): Sprite {
  const footprint = Math.max(1, request.footprint);
  const width = TILE_WIDTH * footprint;
  const wallHeight = 22 + footprint * 10;
  const height = TILE_HEIGHT * footprint + wallHeight;
  const { canvas, context } = createCanvas(width, height);

  const baseY = height - TILE_HEIGHT * footprint / 2;
  const halfW = width / 2;
  const halfH = (TILE_HEIGHT * footprint) / 2;

  // Isometric box: a diamond footprint with two visible walls and a lid.
  const roofColour = request.colour;
  const leftWall = shadeOf(request.colour, -0.4);
  const rightWall = shadeOf(request.colour, -0.2);

  context.fillStyle = leftWall;
  context.beginPath();
  context.moveTo(0, baseY - halfH);
  context.lineTo(halfW, baseY);
  context.lineTo(halfW, baseY - wallHeight);
  context.lineTo(0, baseY - halfH - wallHeight);
  context.closePath();
  context.fill();

  context.fillStyle = rightWall;
  context.beginPath();
  context.moveTo(width, baseY - halfH);
  context.lineTo(halfW, baseY);
  context.lineTo(halfW, baseY - wallHeight);
  context.lineTo(width, baseY - halfH - wallHeight);
  context.closePath();
  context.fill();

  context.fillStyle = roofColour;
  context.beginPath();
  context.moveTo(halfW, baseY - halfH * 2 - wallHeight);
  context.lineTo(width, baseY - halfH - wallHeight);
  context.lineTo(halfW, baseY - wallHeight);
  context.lineTo(0, baseY - halfH - wallHeight);
  context.closePath();
  context.fill();

  context.strokeStyle = 'rgba(0, 0, 0, 0.4)';
  context.lineWidth = 1;
  context.stroke();

  return { image: canvas, width, height, anchorX: halfW, anchorY: baseY, directions: 1, framesPerDirection: 1 };
}

function buildResource(request: PlaceholderRequest): Sprite {
  const width = 40;
  const height = 46;
  const { canvas, context } = createCanvas(width, height);

  context.fillStyle = 'rgba(0, 0, 0, 0.25)';
  context.beginPath();
  context.ellipse(width / 2, height - 6, 12, 5, 0, 0, Math.PI * 2);
  context.fill();

  if (request.seed.includes('forest')) {
    context.fillStyle = '#5a3a22';
    context.fillRect(width / 2 - 3, height - 18, 6, 14);
    context.fillStyle = '#2f6b34';
    context.beginPath();
    context.moveTo(width / 2, 4);
    context.lineTo(width - 6, height - 16);
    context.lineTo(6, height - 16);
    context.closePath();
    context.fill();
  } else {
    context.fillStyle = request.colour;
    context.beginPath();
    context.moveTo(width / 2, height - 34);
    context.lineTo(width - 6, height - 14);
    context.lineTo(width / 2, height - 4);
    context.lineTo(6, height - 14);
    context.closePath();
    context.fill();
    context.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    context.stroke();
  }

  return { image: canvas, width, height, anchorX: width / 2, anchorY: height - 6, directions: 1, framesPerDirection: 1 };
}

function buildProjectile(request: PlaceholderRequest): Sprite {
  const size = request.seed === 'boulder' || request.seed === 'cannonball' ? 10 : 6;
  const { canvas, context } = createCanvas(size, size);

  context.fillStyle = request.seed === 'magic-bolt' ? '#9d7bff' : '#e8e0c8';
  context.beginPath();
  context.arc(size / 2, size / 2, size / 2 - 0.5, 0, Math.PI * 2);
  context.fill();

  return { image: canvas, width: size, height: size, anchorX: size / 2, anchorY: size / 2, directions: 1, framesPerDirection: 1 };
}

function createCanvas(width: number, height: number): {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(width));
  canvas.height = Math.max(1, Math.ceil(height));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('2d canvas context unavailable');
  return { canvas, context };
}

/** Lighten (positive) or darken (negative) a hex colour. */
function shadeOf(hex: string, amount: number): string {
  const value = hex.replace('#', '');
  const full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value;
  const r = Number.parseInt(full.slice(0, 2), 16);
  const g = Number.parseInt(full.slice(2, 4), 16);
  const b = Number.parseInt(full.slice(4, 6), 16);

  const adjust = (channel: number): number =>
    Math.max(0, Math.min(255, Math.round(channel + 255 * amount)));

  return `rgb(${adjust(r)}, ${adjust(g)}, ${adjust(b)})`;
}

function hash(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h = Math.imul(h ^ value.charCodeAt(i), 16777619);
  }
  return Math.abs(h);
}
