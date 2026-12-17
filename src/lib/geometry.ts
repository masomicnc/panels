/** Вершина контура. bulge — дуга до следующей вершины, как в DXF: tan(угол / 4), + против часовой. */
export interface Vertex {
  x: number;
  y: number;
  bulge: number;
}

import { sample, type Gray } from './image';

export type Pattern = 'waves' | 'ripples' | 'interference' | 'hills' | 'dunes' | 'image';

export interface Params {
  pattern: Pattern;
  smooth: number; // картинка: размер самой мелкой детали, мм
  invert: boolean; // картинка: тёмное выступает
  map?: Gray; // сетка высот из картинки
  centerX: number; // центр рисунка, % ширины
  centerY: number; // центр рисунка, % высоты
  width: number; // ширина панели
  height: number; // высота панели (длина ламели)
  thickness: number; // толщина МДФ
  gap: number; // промежуток между ламелями
  minDepth: number;
  maxDepth: number;
  waveY: number; // длина волны (для холмов — их размер)
  waveX: number; // наклон волн и дюн
}

export interface Part {
  id: number;
  length: number; // по X
  depth: number; // габарит по Y
  outline: Vertex[]; // замкнутый контур, против часовой
}

export function slatCount(p: Params): number {
  return Math.max(0, Math.floor((p.width + p.gap) / (p.thickness + p.gap)));
}

/** Рельеф от 0 до 1 в точке панели: x — по ширине, u — по высоте. */
function relief(p: Params, x: number, u: number): number {
  const k = (2 * Math.PI) / p.waveY;
  const cx = (p.width * p.centerX) / 100;
  const cy = (p.height * p.centerY) / 100;
  // круги от точки, затухающие с расстоянием
  const ripple = (px: number, py: number) => {
    const r = Math.hypot(x - px, u - py);
    return Math.cos(k * r) / (1 + (r / (2.5 * p.waveY)) ** 2);
  };
  const hill = (px: number, py: number) =>
    Math.exp(-((x - px) ** 2 + (u - py) ** 2) / (p.waveY / 2) ** 2);

  switch (p.pattern) {
    case 'image': {
      if (!p.map) return 0;
      const v = sample(p.map, (x / p.width) * (p.map.w - 1), (u / p.height) * (p.map.h - 1));
      return p.invert ? 1 - v : v;
    }
    case 'ripples':
      return (1 + ripple(cx, cy)) / 2;
    case 'interference':
      return (2 + ripple(cx, cy) + ripple(p.width - cx, p.height - cy)) / 4;
    case 'hills':
      return 0.5 + (hill(cx, cy) - hill(p.width - cx, p.height - cy)) / 2;
    case 'dunes': {
      // несимметричная волна по диагонали: пологий подъём, крутой спуск
      const a = k * u + (2 * Math.PI * x) / p.waveX;
      return (1 + Math.sin(a + 0.6 * Math.sin(a))) / 2;
    }
    default: {
      const a = k * u + (2 * Math.PI * x) / p.waveX;
      const b = (k / 1.7) * u - (2 * Math.PI * x) / (p.waveX * 0.6) + 1;
      return (2 + Math.sin(a) + Math.sin(b)) / 4;
    }
  }
}

/** Глубина ламели в точке u по высоте и её производная. x — положение ламели по ширине. */
export function depthAt(p: Params, x: number, u: number): { d: number; slope: number } {
  const range = p.maxDepth - p.minDepth;
  const h = 0.01;
  return {
    d: p.minDepth + range * relief(p, x, u),
    slope: (range * (relief(p, x, u + h) - relief(p, x, u - h))) / (2 * h),
  };
}

type Vec = [number, number];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1];
const cross = (a: Vec, b: Vec) => a[0] * b[1] - a[1] * b[0];
const unit = (x: number, y: number): Vec => [x / Math.hypot(x, y), y / Math.hypot(x, y)];

/** Две касательные дуги от p1 (касательная t1) до p2 (касательная t2). */
export function biarc(p1: Vec, t1: Vec, p2: Vec, t2: Vec) {
  const v: Vec = [p2[0] - p1[0], p2[1] - p1[1]];
  const t: Vec = [t1[0] + t2[0], t1[1] + t2[1]];
  const denom = 2 * (1 - dot(t1, t2));
  const vt = dot(v, t);
  const d =
    denom < 1e-9
      ? dot(v, v) / (4 * dot(v, t2))
      : (-vt + Math.sqrt(vt * vt + denom * dot(v, v))) / denom;
  const joint: Vec = [
    (p1[0] + p2[0] + d * (t1[0] - t2[0])) / 2,
    (p1[1] + p2[1] + d * (t1[1] - t2[1])) / 2,
  ];
  const c1: Vec = [joint[0] - p1[0], joint[1] - p1[1]];
  const c2: Vec = [p2[0] - joint[0], p2[1] - joint[1]];
  return {
    joint,
    bulge1: Math.tan(Math.atan2(cross(t1, c1), dot(t1, c1)) / 2),
    bulge2: Math.tan(Math.atan2(cross(c2, t2), dot(c2, t2)) / 2),
  };
}

const stepFor = (p: Params) => (p.pattern === 'image' ? p.smooth : Math.min(40, p.waveY / 16));

export function buildPart(p: Params, index: number, step = stepFor(p)): Part {
  const x = index * (p.thickness + p.gap) + p.thickness / 2;
  const n = Math.max(1, Math.ceil(p.height / step));
  const nodes = Array.from({ length: n + 1 }, (_, i) => {
    const u = (p.height * i) / n;
    const { d, slope } = depthAt(p, x, u);
    return { point: [u, d] as Vec, tangent: unit(1, slope) };
  });

  // Волнистый край строим слева направо ...
  const wave: Vertex[] = [];
  for (let i = 0; i < n; i++) {
    const a = nodes[i];
    const b = nodes[i + 1];
    const arc = biarc(a.point, a.tangent, b.point, b.tangent);
    wave.push({ x: a.point[0], y: a.point[1], bulge: arc.bulge1 });
    wave.push({ x: arc.joint[0], y: arc.joint[1], bulge: arc.bulge2 });
  }
  const last = nodes[n].point;
  wave.push({ x: last[0], y: last[1], bulge: 0 });

  // ... а в контур кладём справа налево, чтобы обход был против часовой.
  const back: Vertex[] = wave
    .map((_, i) => {
      const j = wave.length - 1 - i;
      return { x: wave[j].x, y: wave[j].y, bulge: j > 0 ? -wave[j - 1].bulge : 0 };
    });

  const outline: Vertex[] = [
    { x: 0, y: 0, bulge: 0 },
    { x: p.height, y: 0, bulge: 0 },
    ...back,
  ];

  return { id: index + 1, length: p.height, depth: maxY(outline), outline };
}

export function buildParts(p: Params): Part[] {
  return Array.from({ length: slatCount(p) }, (_, i) => buildPart(p, i));
}

/** Точки вдоль контура, дуги разбиты на отрезки. */
export function flatten(outline: Vertex[], perArc = 8): [number, number][] {
  const out: [number, number][] = [];
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length];
    out.push([a.x, a.y]);
    if (Math.abs(a.bulge) < 1e-9) return;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const k = (1 / a.bulge - a.bulge) / 4;
    const cx = (a.x + b.x) / 2 - k * dy;
    const cy = (a.y + b.y) / 2 + k * dx;
    const r = Math.hypot(a.x - cx, a.y - cy);
    const start = Math.atan2(a.y - cy, a.x - cx);
    const sweep = 4 * Math.atan(a.bulge);
    for (let s = 1; s < perArc; s++) {
      const angle = start + (sweep * s) / perArc;
      out.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)]);
    }
  });
  return out;
}

function maxY(outline: Vertex[]): number {
  return Math.max(...flatten(outline).map(([, y]) => y));
}

/** Наименьший радиус вогнутого участка: фреза большего радиуса туда не зайдёт. */
export function minConcaveRadius(parts: Part[]): number {
  let min = Infinity;
  for (const { outline } of parts) {
    outline.forEach((a, i) => {
      if (a.bulge >= -1e-9) return;
      const b = outline[(i + 1) % outline.length];
      const chord = Math.hypot(b.x - a.x, b.y - a.y);
      min = Math.min(min, (chord * (1 + a.bulge * a.bulge)) / (4 * -a.bulge));
    });
  }
  return min;
}
