import { describe, expect, it } from 'vitest';
import { buildParts, depthAt, flatten, minConcaveRadius, slatX, span, type Params } from '../src/lib/geometry';
import { heightMap } from '../src/lib/image';
import { nest } from '../src/lib/nesting';
import { buildPanel } from '../src/lib/shelves';
import { hookStarts, hookVertices, minSlatLength, mountSpec, slot, type Mount } from '../src/lib/mount';

const base: Params = {
  shape: 'rect', pattern: 'waves', smooth: 30, invert: false, centerX: 35, centerY: 50,
  width: 1800, height: 770, thickness: 18, gap: 18,
  minDepth: 50, maxDepth: 150, waveY: 600, waveX: 900, waveShift: 0, endRadius: 0, shelves: [], back: 30, nicheRadius: 0, mount: false, plate: 12, neck: 20,
};
const sheet = { length: 2800, width: 2100, margin: 10, spacing: 15 };

describe('геометрия', () => {
  const parts = buildParts(base);

  it('считает ламели', () => expect(parts).toHaveLength(50));

  it('дуги отклоняются от волны меньше чем на 0.1 мм', () => {
    let worst = 0;
    parts.forEach((part, i) => {
      const x = slatX(base, i);
      for (const [u, y] of flatten(part.outline, 32)) {
        if (y < 1 || u < 0.01 || u > base.height - 0.01) continue;
        worst = Math.max(worst, Math.abs(y - depthAt(base, x, u).d));
      }
    });
    expect(worst).toBeLessThan(0.1);
  });
});

describe('все рисунки', () => {
  for (const pattern of ['ripples', 'interference', 'hills', 'dunes'] as const) {
    it(`${pattern}: дуги повторяют рельеф, глубина в пределах`, () => {
      const p = { ...base, pattern, waveY: 350 };
      let worst = 0;
      buildParts(p).forEach((part, i) => {
        const x = slatX(p, i);
        for (const [u, y] of flatten(part.outline, 32)) {
          if (y < 1 || u < 0.01 || u > p.height - 0.01) continue;
          worst = Math.max(worst, Math.abs(y - depthAt(p, x, u).d));
        }
        expect(part.depth).toBeLessThanOrEqual(p.maxDepth + 0.5);
      });
      expect(worst).toBeLessThan(0.5);
    });
  }
});

describe('картинка', () => {
  // белый квадрат в левом верхнем углу на чёрном
  const data = new Float32Array(100 * 100);
  for (let y = 0; y < 50; y++) for (let x = 0; x < 50; x++) data[y * 100 + x] = 1;
  const p: Params = { ...base, pattern: 'image', width: 800, height: 800 };
  p.map = heightMap({ w: 100, h: 100, data }, p.width, p.height, p.smooth);

  it('светлое выступает там же, где на картинке', () => {
    expect(depthAt(p, 200, 600).d).toBeCloseTo(p.maxDepth);
    expect(depthAt(p, 600, 600).d).toBeCloseTo(p.minDepth);
    expect(depthAt(p, 200, 200).d).toBeCloseTo(p.minDepth);
  });

  it('дуги повторяют рельеф', () => {
    let worst = 0;
    buildParts(p).forEach((part, i) => {
      const x = slatX(p, i);
      for (const [u, y] of flatten(part.outline, 32)) {
        if (y < 1 || u < 0.01 || u > p.height - 0.01) continue;
        worst = Math.max(worst, Math.abs(y - depthAt(p, x, u).d));
      }
    });
    expect(worst).toBeLessThan(0.5);
  });
});

describe('формы панно', () => {
  for (const shape of ['ellipse', 'arch', 'diamond', 'hexagon', 'wavy'] as const) {
    it(`${shape}: ламели внутри формы, край повторяет рельеф`, () => {
      const p: Params = { ...base, shape };
      const parts = buildParts(p);
      expect(parts.length).toBeGreaterThan(30);
      let worst = 0;
      for (const part of parts) {
        const [bottom, top] = span(p, part.x);
        expect(part.start).toBeCloseTo(bottom);
        expect(part.start + part.length).toBeCloseTo(top);
        expect(part.start).toBeGreaterThanOrEqual(0);
        expect(top).toBeLessThanOrEqual(p.height + 1e-6);
        for (const [u, y] of flatten(part.outline, 32)) {
          if (y < 1 || u < 0.01 || u > part.length - 0.01) continue;
          worst = Math.max(worst, Math.abs(y - depthAt(p, part.x, part.start + u).d));
        }
      }
      expect(worst).toBeLessThan(0.5);
    });
  }
});

describe('нестинг', () => {
  const { sheets, skipped } = nest(buildParts(base), sheet);

  it('размещает все детали в пределах листа и без наложений', () => {
    expect(skipped).toHaveLength(0);
    expect(sheets.flat()).toHaveLength(50);
    for (const placed of sheets) {
      placed.forEach((a, i) => {
        expect(a.x + a.part.length).toBeLessThanOrEqual(sheet.length - sheet.margin);
        expect(a.y + a.part.depth).toBeLessThanOrEqual(sheet.width - sheet.margin);
        for (const b of placed.slice(i + 1)) {
          const apart =
            a.x + a.part.length + sheet.spacing <= b.x + 1e-6 ||
            b.x + b.part.length + sheet.spacing <= a.x + 1e-6 ||
            a.y + a.part.depth + sheet.spacing <= b.y + 1e-6 ||
            b.y + b.part.depth + sheet.spacing <= a.y + 1e-6;
          expect(apart).toBe(true);
        }
      });
    }
  });
});

it('сдвиг переносит волны по высоте', () => {
  for (const pattern of ['waves', 'dunes'] as const) {
    const p = { ...base, pattern };
    expect(depthAt({ ...p, waveShift: 130 }, 200, 500).d).toBeCloseTo(depthAt(p, 200, 370).d, 6);
  }
});

it('скругление концов: дуги касаются торца и волны', () => {
  const r = 30;
  for (const pattern of ['waves', 'dunes', 'ripples'] as const) {
    const p = { ...base, pattern, endRadius: r };
    for (const part of buildParts(p)) {
      const pts = flatten(part.outline, 64);
      for (const [u, y] of pts) {
        expect(u).toBeGreaterThan(-1e-6);
        expect(u).toBeLessThan(part.length + 1e-6);
        expect(y).toBeGreaterThan(-1e-6);
      }
      // радиус дуги на верхнем торце
      const a = part.outline[2];
      const b = part.outline[3];
      const chord = Math.hypot(b.x - a.x, b.y - a.y);
      expect((chord * (1 + a.bulge ** 2)) / (4 * a.bulge)).toBeCloseTo(r, 3);
      // без излома: касательная в конце дуги продолжается следующим участком
      const heading = (v: typeof a, w: typeof a) => Math.atan2(w.y - v.y, w.x - v.x);
      const out = heading(a, b) + 2 * Math.atan(a.bulge);
      const next = heading(b, part.outline[4]) - 2 * Math.atan(b.bulge);
      expect(Math.cos(out - next)).toBeCloseTo(1, 5);
    }
  }
});

describe('полки', () => {
  const p: Params = {
    ...base, minDepth: 100, maxDepth: 200,
    shelves: [{ x: 900, y: 300, width: 500, height: 180 }],
  };
  const { parts, problems } = buildPanel(p, 12);
  const board = parts.find((part) => part.shelf)!;
  const slats = parts.filter((part) => !part.shelf);

  it('доска и вырезы', () => {
    expect(problems).toEqual([]);
    expect(slats.length).toBe(buildPanel({ ...p, shelves: [] }, 12).parts.length);
    expect(board.pockets!.length).toBeGreaterThan(5);
    expect(board.pocketDepth).toBe(10);
  });

  it('каждый паз накрывает свой шип и не выходит за доску', () => {
    for (const pocket of board.pockets!) {
      const x = board.x - (pocket[0].x + pocket[1].x) / 2; // обратно из зеркального вида
      const slat = slats.find((s) => Math.abs(s.x - x) < 0.01)!;
      const u0 = board.start - p.thickness - slat.start;
      const tip = slat.outline.filter((v) => Math.abs(v.x - (u0 + 9)) < 1e-6).map((v) => v.y);
      expect(tip).toHaveLength(2);
      const rear = p.back + 6;
      expect(pocket[0].y + rear).toBeCloseTo(Math.min(...tip) - 6);
      expect(pocket[2].y + rear).toBeCloseTo(Math.max(...tip) + 6);
      for (const c of pocket) {
        expect(c.y).toBeGreaterThan(3);
        expect(c.x).toBeGreaterThan(0);
        expect(c.x).toBeLessThan(board.length);
      }
      expect(pocket[2].y).toBeLessThan(depthAt(p, x, board.start - p.thickness / 2).d - rear - 3);
    }
  });

  it('скругление над полкой не сдвигает вырез', () => {
    const rounded = buildPanel({ ...p, nicheRadius: 25 }, 12);
    expect(rounded.problems).toEqual([]);
    let count = 0;
    rounded.parts.forEach((part, i) => {
      if (part.shelf || part.outline.length === parts[i].outline.length && part.outline.every((v, j) => v.x === parts[i].outline[j].x)) return;
      count++;
      const u1 = 300 + 180 - part.start;
      // стенка ниши: от конца дуги вниз до спинки
      const k = part.outline.findIndex((v, j) => v.x === u1 && part.outline[j + 1].x === u1 && part.outline[j + 1].y === p.back);
      const a = part.outline[k - 1];
      const b = part.outline[k];
      const chord = Math.hypot(b.x - a.x, b.y - a.y);
      expect((chord * (1 + a.bulge ** 2)) / (4 * a.bulge)).toBeCloseTo(25, 3);
      for (const [u, y] of flatten(part.outline, 64)) if (u > u1 - 1e-6 && u < part.length - 1) expect(y).toBeGreaterThan(p.back - 1e-6);
    });
    expect(count).toBeGreaterThan(5);
  });

  it('невозможные полки объясняются и не портят ламели', () => {
    const bad = buildPanel({ ...p, shelves: [{ x: 900, y: 30, width: 500, height: 180 }, p.shelves[0], p.shelves[0]] }, 12);
    expect(bad.problems).toHaveLength(2);
    expect(bad.parts.filter((part) => part.shelf)).toHaveLength(1);
  });
});

describe('крюки и плита', () => {
  const p: Params = { ...base, mount: true, plate: 12, neck: 20 };
  const R = 3;
  const inside = (pt: [number, number], poly: [number, number][]) => {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  const area = (poly: [number, number][]) =>
    poly.reduce((s, [x, y], i) => s + (x * poly[(i + 1) % poly.length][1] - poly[(i + 1) % poly.length][0] * y), 0) / 2;

  it('число крюков по длине ламели', () => {
    const m = mountSpec(p, 6) as Mount;
    expect(hookStarts(m, 60)).toHaveLength(1);
    expect(hookStarts(m, 58)).toHaveLength(0);
    for (const [length, n] of [[200, 2], [500, 2], [501, 3], [750, 3], [770, 4], [1000, 4], [1001, 5]])
      expect(hookStarts(m, length)).toHaveLength(n);
  });

  it('фреза 12 мм с плитой 12 мм: понятное объяснение', () => {
    expect(typeof mountSpec(p, 12)).toBe('string');
    expect(typeof mountSpec({ ...p, plate: 18 }, 12)).toBe('object');
  });

  const { parts, problems } = buildPanel(p, 6);
  const plate = parts.find((part) => part.plate)!;
  const slats = parts.filter((part) => !part.plate);
  const m = mountSpec(p, 6) as Mount;

  it('ламели: контур по часовой не идёт, начало в нуле, крюки сзади', () => {
    expect(problems).toEqual([]);
    for (const part of slats) {
      const pts = flatten(part.outline, 16);
      expect(area(pts)).toBeGreaterThan(0);
      expect(Math.min(...pts.map(([, y]) => y))).toBeCloseTo(0, 6);
      expect(part.base).toBeCloseTo(m.neckLength + m.headLength, 6);
      for (const [u] of pts) {
        expect(u).toBeGreaterThan(-1e-6);
        expect(u).toBeLessThan(part.length + 1e-6);
      }
    }
  });

  it('вогнутые дуги крюков и прорезей: радиус фрезы', () => {
    const radii = [...slats.flatMap((s) => s.outline), ...plate.holes!.flat()]
      .map((v, i, all) => ({ v, next: all[(i + 1) % all.length] }));
    expect(minConcaveRadius(slats)).toBeGreaterThanOrEqual(R - 1e-6);
    const arc = plate.holes![0].find((v) => v.bulge !== 0)!;
    const next = plate.holes![0][plate.holes![0].indexOf(arc) + 1];
    const chord = Math.hypot(next.x - arc.x, next.y - arc.y);
    expect((chord * (1 + arc.bulge ** 2)) / (4 * Math.abs(arc.bulge))).toBeCloseTo(R, 6);
    expect(radii.length).toBeGreaterThan(0);
  });

  it('число прорезей равно числу крюков, ширина на 0,2 больше ламели', () => {
    const hooks = slats.reduce((n, s) => n + hookStarts(m, s.length).length, 0);
    expect(plate.holes).toHaveLength(hooks);
    expect(m.slotW).toBeCloseTo(p.thickness + 0.2, 9);
    const w = plate.holes!.map((h) => {
      const xs = flatten(h, 4).map(([x]) => x);
      return Math.max(...xs) - Math.min(...xs);
    });
    // кости чуть выходят за прямоугольник, но не больше радиуса
    for (const width of w) expect(width - m.slotW).toBeLessThan(2 * R);
  });

  it('головка с острыми углами проходит в прорезь, шейка висит на её дне', () => {
    let index = 0;
    const ov = m.head - m.neck;
    for (const s of slats) {
      for (const a of hookStarts(m, s.length)) {
        const hole = flatten(plate.holes![index++], 48);
        const hx = s.x - plate.x;
        const sb = s.start + a + ov - plate.start; // дно прорези
        const half = p.thickness / 2;
        for (const side of [-half, half]) {
          // вставка: ламель поднята, головка целиком в окне
          expect(inside([hx + side, sb + 0.05], hole)).toBe(true);
          expect(inside([hx + side, sb + m.head - 0.05], hole)).toBe(true);
          // висит: шейка стоит на дне, головка нижней частью за плитой
          expect(inside([hx + side, sb + 0.01], hole)).toBe(true);
          expect(inside([hx + side, sb + m.neck], hole)).toBe(true);
        }
        expect(inside([hx, sb - ov + 0.5], hole)).toBe(false);
        expect(inside([hx, sb - 0.5], hole)).toBe(false);
      }
    }
    expect(index).toBe(plate.holes!.length);
  });

  it('плита: прорези внутри контура, помещается на лист', () => {
    const outline = flatten(plate.outline, 4);
    expect(area(outline)).toBeGreaterThan(0);
    for (const hole of plate.holes!)
      for (const pt of flatten(hole, 8)) expect(inside(pt, outline)).toBe(true);
    expect(nest(parts, sheet).skipped).toHaveLength(0);
  });

  it('форма овал: плита идёт по контуру, ламели короче минимума без крюков не остаются', () => {
    const oval = buildPanel({ ...p, shape: 'ellipse' }, 6);
    expect(oval.problems).toEqual([]);
    const outline = flatten(oval.parts.find((x) => x.plate)!.outline, 4);
    expect(new Set(outline.map(([, y]) => Math.round(y))).size).toBeGreaterThan(10);
    for (const part of oval.parts.filter((x) => !x.plate)) expect(part.length).toBeGreaterThanOrEqual(minSlatLength(m));
  });
});

describe('окно с ушками', () => {
  it('узкая ламель: две дуги сходятся, узкие окна не уже фрезы', () => {
    const p: Params = { ...base, thickness: 12, mount: true, plate: 12, neck: 20 };
    const m = mountSpec(p, 6) as Mount;
    const hole = flatten(slot(0, 0, m.slotW, m.slotH, 3), 32);
    const xs = hole.map(([x]) => x);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(-1e-6);
    expect(Math.max(...xs)).toBeLessThanOrEqual(m.slotW + 1e-6);
    const ys = hole.map(([, y]) => y);
    expect(Math.max(...ys)).toBeGreaterThan(m.slotH);
    expect(typeof mountSpec({ ...p, thickness: 10 }, 12)).toBe('string');
  });
});

describe('скругление головки', () => {
  it('плечо и дальние углы головки скруглены R3', () => {
    const m = mountSpec({ ...base, mount: true, plate: 18, neck: 20 }, 6) as Mount;
    const v = hookVertices(m, 0);
    const arcs = v.filter((q) => q.bulge > 0);
    expect(arcs).toHaveLength(3);
    const back = -(m.neckLength + m.headLength);
    expect(Math.min(...v.map((q) => q.y))).toBeCloseTo(back, 9);
    // скругление не заходит глубже радиуса от торца
    for (const q of v.filter((q) => q.y < back + 3 - 1e-9 && q.bulge === 0)) expect(q.y).toBeCloseTo(back, 9);
  });
});
