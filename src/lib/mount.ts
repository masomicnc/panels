import type { Params, Part, Vertex } from './geometry';

type Vec = [number, number];

const OVERLAP = 13; // плечо: насколько головка заходит за плиту, когда ламель повисла
const FOOT = 5; // от низа ламели до низа головки
const EDGE = 8; // от прорези до верха ламели и до края плиты
const SIDE = 6; // от прорези до края плиты сбоку
const SLOT_PLAY_X = 0.2; // прорезь шире ламели
const SLOT_PLAY_Y = 0.2; // окно выше головки на столько же, на сколько шире ламели
const HEAD_LENGTH = 15; // головка по y, за плитой
const TIP_ROUND = 3; // скругление дальних углов головки, чтобы легче заходила в окно
const QUARTER = Math.tan(Math.PI / 8); // bulge дуги в 90°
const DOG = 0.3; // кость заходит за угол на столько

/** Размеры крюка и прорези. Ось y: от стены, ось u вдоль ламели вверх. */
export interface Mount {
  plate: number; // толщина плиты
  neck: number; // высота шейки
  head: number; // высота головки
  neckLength: number; // шейка по y: толщина плиты и допуск
  headLength: number; // головка по y: сидит за плитой
  slotW: number;
  slotH: number;
  window: number; // от низа головки до верха прорези
  radius: number; // радиус фрезы
}

export interface SlatInfo {
  x: number; // середина ламели по ширине панно
  start: number; // низ ламели над низом панно
  length: number;
  starts: number[]; // низ головок вдоль ламели
}

/**
 * Кость в вогнутом углу: фреза заходит в угол по диагонали. Дуга радиуса фрезы,
 * в CAM она сворачивается в точку. v — угол, d1 — направление прихода, d2 — ухода,
 * поворот направо, пустота справа (материал слева, обход против часовой).
 */
export function dogbone(v: Vec, d1: Vec, d2: Vec, radius: number): Vertex[] {
  const c = (radius - DOG) / Math.SQRT2; // центр дуги от угла по каждой оси
  const s = Math.sqrt(radius * radius - c * c);
  const reach = c + s;
  const ccw = (Math.atan2(s, -c) - Math.atan2(-c, s) + 2 * Math.PI) % (2 * Math.PI);
  return [
    { x: v[0] - reach * d1[0], y: v[1] - reach * d1[1], bulge: -Math.tan((2 * Math.PI - ccw) / 4) },
    { x: v[0] + reach * d2[0], y: v[1] + reach * d2[1], bulge: 0 },
  ];
}

/** Расстояние от угла до начала дуги кости. */
export function boneReach(radius: number): number {
  const c = (radius - DOG) / Math.SQRT2;
  return c + Math.sqrt(radius * radius - c * c);
}

export function mountSpec(p: Params, cutter: number): Mount | string {
  const radius = cutter / 2;
  const neckLength = p.plate;
  if (neckLength < 2 * boneReach(radius))
    return `крюк не получается фрезой Ø${cutter}: нужна плита от ${Math.ceil(2 * boneReach(radius))} мм или фреза меньше`;
  if (p.thickness + SLOT_PLAY_X < cutter)
    return `окно ${p.thickness + SLOT_PLAY_X} мм уже фрезы Ø${cutter}`;
  const neck = Math.max(20, p.neck);
  const head = neck + OVERLAP;
  return {
    plate: p.plate,
    neck,
    head,
    neckLength,
    headLength: HEAD_LENGTH,
    slotW: p.thickness + SLOT_PLAY_X,
    slotH: head + SLOT_PLAY_Y,
    window: head + OVERLAP + SLOT_PLAY_Y,
    radius,
  };
}

/** Короче этого ламель крюк не берёт. */
export const minSlatLength = (m: Mount) => m.window + FOOT + EDGE;

/** Низ каждой головки вдоль ламели длиной length: до 500 мм два крюка, до 750 три и т. д. */
export function hookStarts(m: Mount, length: number): number[] {
  if (length < minSlatLength(m)) return [];
  const n = length < 2 * m.window + FOOT + EDGE + 10 ? 1 : Math.max(2, Math.ceil(length / 250));
  return Array.from({ length: n }, (_, i) =>
    Math.min(length - EDGE - m.window, Math.max(FOOT, (length * (i + 0.5)) / n - m.window / 2)),
  );
}

/** Крюк на тыльной кромке ламели (y = 0), в обходе слева направо. Шейка наверху головки. */
export function hookVertices(m: Mount, a: number): Vertex[] {
  const low = a + m.head - m.neck;
  const top = a + m.head;
  const back = -(m.neckLength + m.headLength);
  const sharp = (x: number, y: number): Vertex => ({ x, y, bulge: 0 });
  return [
    ...dogbone([low, 0], [1, 0], [0, -1], m.radius),
    ...dogbone([low, -m.neckLength], [0, -1], [-1, 0], m.radius),
    { x: a + TIP_ROUND, y: -m.neckLength, bulge: QUARTER }, // скруглённое плечо
    { x: a, y: -m.neckLength - TIP_ROUND, bulge: 0 },
    { x: a, y: back + TIP_ROUND, bulge: QUARTER },
    sharp(a + TIP_ROUND, back),
    { x: top - TIP_ROUND, y: back, bulge: QUARTER },
    sharp(top, back + TIP_ROUND),
    ...dogbone([top, 0], [0, 1], [1, 0], m.radius),
  ];
}

/**
 * Окно в плите. В каждом углу фреза заходит центром на кромку: круг радиуса фрезы
 * касается боковой стенки и выходит за верх или низ на R, остаётся под ламелью.
 * Обход по часовой, bulge отрицательный. Нижняя половина — верхняя, повёрнутая на 180°.
 */
export function slot(x: number, y: number, w: number, h: number, radius: number): Vertex[] {
  const x1 = x + w;
  const y1 = y + h;
  const d = w - 2 * radius; // расстояние между центрами кругов
  let top: Vertex[];
  if (d >= 2 * radius) {
    top = [
      { x, y: y1, bulge: -1 },
      { x: x + 2 * radius, y: y1, bulge: 0 },
      { x: x1 - 2 * radius, y: y1, bulge: -1 },
    ];
  } else {
    // круги пересекаются: две дуги сходятся над серединой окна
    const rise = Math.sqrt(radius * radius - (d / 2) * (d / 2));
    const sweep = Math.PI - Math.atan2(rise, d / 2);
    const bulge = -Math.tan(sweep / 4);
    top = [
      { x, y: y1, bulge },
      { x: x + w / 2, y: y1 + rise, bulge },
    ];
  }
  const turned = top.map((v) => ({ x: x + x1 - v.x, y: y + y1 - v.y, bulge: v.bulge }));
  return [...top, { x: x1, y: y1, bulge: 0 }, ...turned, { x, y, bulge: 0 }];
}

/** Задняя плита по контуру ламелей, в ней прорези под все крюки. */
export function buildPlate(p: Params, m: Mount, slats: SlatInfo[]): Omit<Part, 'id'> {
  const pitch = p.thickness + p.gap;
  const left = slats[0].x - m.slotW / 2 - SIDE;
  const right = slats[slats.length - 1].x + m.slotW / 2 + SIDE;
  const bottom = Math.min(...slats.map((s) => s.start));
  const topMax = Math.max(...slats.map((s) => s.start + s.length));

  const edge = (level: (s: SlatInfo) => number): Vec[] =>
    slats.flatMap((s): Vec[] => [
      [Math.max(left, s.x - pitch / 2), level(s)],
      [Math.min(right, s.x + pitch / 2), level(s)],
    ]);
  const loop = [...edge((s) => s.start), ...edge((s) => s.start + s.length).reverse()];
  const clean = loop.filter(([x, y], i) => {
    const [px, py] = loop[(i + loop.length - 1) % loop.length];
    const [nx, ny] = loop[(i + 1) % loop.length];
    const same = (px === x && py === y) || (nx === x && ny === y);
    const straight = Math.abs((x - px) * (ny - y) - (y - py) * (nx - x)) < 1e-9;
    return !same && !straight;
  });

  const holes = slats.flatMap((s) =>
    s.starts.map((a) =>
      slot(s.x - m.slotW / 2 - left, s.start + a + m.head - m.neck - bottom, m.slotW, m.slotH, m.radius),
    ),
  );
  return {
    x: left,
    start: bottom,
    length: right - left,
    depth: topMax - bottom,
    outline: clean.map(([x, y]) => ({ x: x - left, y: y - bottom, bulge: 0 })),
    holes,
    plate: true,
    plateZ: -(m.plate + (m.neckLength - m.plate) / 2),
    plateT: m.plate,
  };
}
