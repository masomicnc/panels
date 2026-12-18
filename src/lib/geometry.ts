/** Вершина контура. bulge — дуга до следующей вершины, как в DXF: tan(угол / 4), + против часовой. */
export interface Vertex {
  x: number;
  y: number;
  bulge: number;
}

import { sample, type Gray } from './image';

export type Pattern = 'waves' | 'ripples' | 'interference' | 'hills' | 'dunes' | 'image';

export type Shape = 'rect' | 'ellipse' | 'arch' | 'diamond' | 'hexagon' | 'wavy';

export interface Params {
  shape: Shape; // форма панно
  pattern: Pattern;
  smooth: number; // картинка: размер самой мелкой детали, мм
  invert: boolean; // картинка: тёмное выступает
  map?: Gray; // сетка высот из картинки
  shelves: Shelf[];
  back: number; // спинка ламели за полкой, мм
  nicheRadius: number; // скругление углов ламелей над полкой
  mount: boolean; // крюки на ламелях и задняя плита
  plate: number; // толщина задней плиты
  neck: number; // высота шейки крюка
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
  waveShift: number; // сдвиг волн и дюн по высоте
  endRadius: number; // скругление передних углов на концах ламелей
}

export interface Shelf {
  x: number; // левый край ниши от левого края панно
  y: number; // верх полки от низа панно
  width: number;
  height: number; // высота ниши над полкой
}

/** Вырез в ламели под одну нишу; u — вдоль ламели от её низа. */
export interface Notch {
  u0: number; // низ полки: грань, на которой она лежит
  u1: number; // верх ниши
  tenon?: { from: number; to: number; height: number }; // from, to — от стены
}

export interface Part {
  id: number;
  x: number; // середина ламели по ширине панно
  start: number; // низ ламели над низом панно
  length: number; // по X
  depth: number; // габарит по Y
  outline: Vertex[]; // замкнутый контур, против часовой
  shelf?: number; // номер полки; тогда x — правый край доски, start — её верх
  pockets?: Vertex[][]; // глухие пазы (деталь лежит низом вверх)
  pocketDepth?: number;
  base?: number; // y тыльной кромки ламели: за ней крюки
  holes?: Vertex[][]; // сквозные прорези
  plate?: boolean; // задняя плита; тогда x — левый край, start — низ
  plateZ?: number; // задняя грань плиты от тыльной кромки ламелей
  plateT?: number;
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
      const a = k * (u - p.waveShift) + (2 * Math.PI * x) / p.waveX;
      return (1 + Math.sin(a + 0.6 * Math.sin(a))) / 2;
    }
    default: {
      const v = u - p.waveShift;
      const a = k * v + (2 * Math.PI * x) / p.waveX;
      const b = (k / 1.7) * v - (2 * Math.PI * x) / (p.waveX * 0.6) + 1;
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

export const stepFor = (p: Params) => (p.pattern === 'image' ? p.smooth : Math.min(40, p.waveY / 16));

/** Короче этого ламели по краям формы не делаем. */
export const MIN_LENGTH = 60;

/** Середина ламели по ширине; набор ламелей стоит по центру панно. */
export function slatX(p: Params, index: number): number {
  const step = p.thickness + p.gap;
  const offset = (p.width - (slatCount(p) * step - p.gap)) / 2;
  return offset + index * step + p.thickness / 2;
}

/** Низ и верх панно на расстоянии x от левого края. */
export function span(p: Params, x: number): [number, number] {
  const c = Math.abs((2 * x) / p.width - 1); // 0 в середине, 1 на краю
  const H = p.height;
  const round = Math.sqrt(Math.max(0, 1 - c * c));
  const centred = (share: number): [number, number] => [(H * (1 - share)) / 2, (H * (1 + share)) / 2];

  switch (p.shape) {
    case 'ellipse':
      return centred(round);
    case 'arch': {
      const rise = Math.min(p.width / 2, H);
      return [0, H - rise * (1 - round)];
    }
    case 'diamond':
      return centred(1 - c);
    case 'hexagon':
      return centred(Math.min(1, 2 * (1 - c)));
    case 'wavy': {
      const edge = 0.08 * H * (1 + Math.sin((4 * Math.PI * x) / p.width));
      return [edge, H - 0.16 * H + edge];
    }
    default:
      return [0, H];
  }
}

/**
 * Дуга радиуса r, касательная к волне и к прямой u = end (торец ламели или стенка ниши).
 * side: -1 — волна выше прямой, 1 — ниже.
 * Возвращает точку касания с волной, высоту касания с торцом и bulge.
 */
function fillet(p: Params, x: number, start: number, end: number, r: number, side: -1 | 1) {
  const angle = (u: number) => Math.atan(depthAt(p, x, start + u).slope);
  let lo = side < 0 ? end : end - 2 * r;
  let hi = lo + 2 * r;
  // ищем точку волны, от которой центр дуги стоит ровно в r от торца
  for (let i = 0; i < 40; i++) {
    const u = (lo + hi) / 2;
    if (u + r * Math.sin(angle(u)) < end - side * r) lo = u;
    else hi = u;
  }
  const u = (lo + hi) / 2;
  const a = angle(u);
  return {
    u,
    y: depthAt(p, x, start + u).d - r * Math.cos(a),
    bulge: Math.tan((Math.PI / 2 + side * a) / 4),
  };
}

/** Волна y = f(u) от from до to касательными дугами, слева направо. */
export function wave(
  f: (u: number) => { d: number; slope: number },
  from: number,
  to: number,
  step: number,
): Vertex[] {
  const n = Math.max(1, Math.ceil((to - from) / step));
  const nodes = Array.from({ length: n + 1 }, (_, i) => {
    const u = from + ((to - from) * i) / n;
    const { d, slope } = f(u);
    return { point: [u, d] as Vec, tangent: unit(1, slope) };
  });
  const out: Vertex[] = [];
  for (let i = 0; i < n; i++) {
    const a = nodes[i];
    const b = nodes[i + 1];
    const arc = biarc(a.point, a.tangent, b.point, b.tangent);
    out.push({ x: a.point[0], y: a.point[1], bulge: arc.bulge1 });
    out.push({ x: arc.joint[0], y: arc.joint[1], bulge: arc.bulge2 });
  }
  const last = nodes[n].point;
  out.push({ x: last[0], y: last[1], bulge: 0 });
  return out;
}

/** Тот же путь справа налево: в контуре так получается обход против часовой. */
export function reversed(path: Vertex[]): Vertex[] {
  return path.map((_, i) => {
    const j = path.length - 1 - i;
    return { x: path[j].x, y: path[j].y, bulge: j > 0 ? -path[j - 1].bulge : 0 };
  });
}

export function buildPart(
  p: Params,
  index: number,
  step = stepFor(p),
  notches: Notch[] = [],
  hooks: Vertex[] = [], // вставляются в тыльную кромку
): Part {
  const x = slatX(p, index);
  const [start, end] = span(p, x);
  const length = end - start;
  const r = Math.min(p.endRadius, 0.9 * p.minDepth, length / 4);
  const low = r > 0 ? fillet(p, x, start, 0, r, -1) : undefined;
  const high = r > 0 ? fillet(p, x, start, length, r, 1) : undefined;
  const from = low?.u ?? 0;
  const to = high?.u ?? length; // между скруглениями идёт волна
  // верх контура справа налево: куски волны, между ними вырезы под полки
  const top: Vertex[] = [];
  let right = to;
  for (const { u0, u1, tenon } of [...notches].sort((a, b) => b.u0 - a.u0)) {
    const points: Vec[] = [[u1, p.back], [u0, p.back]];
    // передний угол над полкой
    const round = Math.max(0, Math.min(p.nicheRadius, (right - u1) / 2 - 5, 0.8 * (depthAt(p, x, start + u1).d - p.back)));
    const corner = round > 0 ? fillet(p, x, start, u1, round, -1) : undefined;
    const segment = reversed(wave((u) => depthAt(p, x, start + u), corner?.u ?? u1, right, step));
    if (corner) {
      segment[segment.length - 1].bulge = corner.bulge;
      points.unshift([u1, corner.y]);
    }
    top.push(...segment);
    if (tenon) {
      const tip = u0 + tenon.height;
      points.push([u0, tenon.from], [tip, tenon.from], [tip, tenon.to], [u0, tenon.to]);
    }
    top.push(...points.map(([px, py]) => ({ x: px, y: py, bulge: 0 })));
    right = u0;
  }
  top.push(...reversed(wave((u) => depthAt(p, x, start + u), from, right, step)));

  const outline: Vertex[] = [
    { x: 0, y: 0, bulge: 0 },
    { x: length, y: 0, bulge: 0 },
    ...top,
  ];
  if (low && high) {
    outline[outline.length - 1].bulge = low.bulge;
    outline.splice(2, 0, { x: length, y: high.y, bulge: high.bulge });
    outline.push({ x: 0, y: low.y, bulge: 0 });
  }
  outline.splice(1, 0, ...hooks);

  return { id: index + 1, x, start, length, depth: maxY(outline), outline };
}

export function buildParts(p: Params): Part[] {
  return Array.from({ length: slatCount(p) }, (_, i) => buildPart(p, i))
    .filter((part) => part.length >= MIN_LENGTH)
    .map((part, i) => ({ ...part, id: i + 1 }));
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
