import { buildPlate, hookStarts, hookVertices, minSlatLength, mountSpec, type Mount, type SlatInfo } from './mount';
import {
  MIN_LENGTH, buildPart, depthAt, reversed, slatCount, slatX, span, stepFor, wave,
  type Notch, type Params, type Part, type Shelf, type Vertex,
} from './geometry';

const CLEARANCE = 0.2; // паз шире ламели
const MIN_TENON = 15;
const MIN_BOARD = 15; // самое узкое место полки

interface Plan {
  notches: Map<number, Notch>;
  board: Omit<Part, 'id'>;
}

/** Считает одну нишу или объясняет, почему её сделать нельзя. */
function plan(p: Params, shelf: Shelf, cutter: number, taken: Map<number, Notch[]>): Plan | string {
  const t = p.thickness;
  const r = cutter / 2;
  const u0 = shelf.y - t;
  const u1 = shelf.y + shelf.height;
  const inside = Array.from({ length: slatCount(p) }, (_, i) => i).filter((i) => {
    const x = slatX(p, i);
    const [start, end] = span(p, x);
    return end - start >= MIN_LENGTH && x - t / 2 >= shelf.x && x + t / 2 <= shelf.x + shelf.width;
  });
  if (inside.length < 2) return 'в ширину ниши должно попадать хотя бы две ламели';

  // соседние ниши на одной высоте должна разделять хотя бы одна целая ламель
  const near = [inside[0] - 1, ...inside, inside[inside.length - 1] + 1];
  if (near.some((i) => taken.get(i)?.some((n) => {
    const [start] = span(p, slatX(p, i));
    return start + n.u0 < u1 + 20 && start + n.u1 > u0 - 20;
  }))) return 'пересекается с другой полкой';

  // доска встаёт между целыми соседними ламелями
  const left = slatX(p, inside[0]) - t / 2 - p.gap;
  const rightEdge = slatX(p, inside[inside.length - 1]) + t / 2 + p.gap;
  const width = rightEdge - left;
  const rear = p.back + r; // в углу выреза остаётся радиус фрезы
  const front = (x: number) => depthAt(p, x, shelf.y - t / 2).d;

  const notches = new Map<number, Notch>();
  const pockets: Vertex[][] = [];
  const height = Math.floor(t / 2);
  const margin = Math.max(40, 2 * p.endRadius + 10);
  for (const i of inside) {
    const x = slatX(p, i);
    const [start, end] = span(p, x);
    if (u0 - start < margin || end - u1 < margin) return 'ниша слишком близко к краю панно';
    if (Math.min(depthAt(p, x, u0).d, depthAt(p, x, u1).d) < p.back + 5)
      return 'спинка глубже волны: уменьшите спинку или увеличьте мин. глубину';
    const depth = Math.min(depthAt(p, x, u0).d, front(x - t / 2), front(x + t / 2));
    const from = rear + r + 4;
    const to = depth - r - 6;
    const notch: Notch = { u0: u0 - start, u1: u1 - start };
    if (to - from >= MIN_TENON) {
      notch.tenon = { from, to, height };
      // паз длиннее шипа на радиус фрезы с каждой стороны; вид на доску снизу — зеркально
      const x1 = rightEdge - x - (t + CLEARANCE) / 2;
      const x2 = x1 + t + CLEARANCE;
      const y1 = from - r - rear;
      const y2 = to + r - rear;
      pockets.push([[x1, y1], [x2, y1], [x2, y2], [x1, y2]].map(([px, py]) => ({ x: px, y: py, bulge: 0 })));
    }
    notches.set(i, notch);
  }
  if (pockets.length < 2) return 'волна слишком мелкая для шипов: увеличьте мин. глубину';

  const edge = wave(
    (X) => {
      const x = rightEdge - X;
      return { d: front(x) - rear, slope: -(front(x + 0.01) - front(x - 0.01)) / 0.02 };
    },
    0,
    width,
    Math.min(stepFor(p), 40),
  );
  if (edge.some((v) => v.y < MIN_BOARD)) return 'полка местами слишком узкая: увеличьте мин. глубину';

  const outline: Vertex[] = [{ x: 0, y: 0, bulge: 0 }, { x: width, y: 0, bulge: 0 }, ...reversed(edge)];
  return {
    notches,
    board: {
      x: rightEdge,
      start: shelf.y,
      length: width,
      depth: Math.max(...edge.map((v) => v.y)) + 1,
      outline,
      pockets,
      pocketDepth: height + 1,
    },
  };
}

/** Все детали панно: ламели с вырезами и доски полок. */
export function buildPanel(p: Params, cutter: number): { parts: Part[]; problems: string[] } {
  const notches = new Map<number, Notch[]>();
  const boards: Omit<Part, 'id'>[] = [];
  const problems: string[] = [];
  p.shelves.forEach((shelf, n) => {
    const result = plan(p, shelf, cutter, notches);
    if (typeof result === 'string') {
      problems.push(`Полка ${n + 1}: ${result}`);
      return;
    }
    for (const [i, notch] of result.notches) notches.set(i, [...(notches.get(i) ?? []), notch]);
    boards.push({ ...result.board, shelf: n + 1 });
  });
  let mount: Mount | undefined;
  if (p.mount) {
    const spec = mountSpec(p, cutter);
    if (typeof spec === 'string') problems.push(`Крепление: ${spec}`);
    else mount = spec;
  }
  const minLength = mount ? Math.max(MIN_LENGTH, minSlatLength(mount)) : MIN_LENGTH;
  const base = mount ? mount.neckLength + mount.headLength : 0;
  const hung: SlatInfo[] = [];
  const slats: Omit<Part, 'id'>[] = [];
  for (let i = 0; i < slatCount(p); i++) {
    const x = slatX(p, i);
    const [start, end] = span(p, x);
    if (end - start < minLength) continue;
    const starts = mount ? hookStarts(mount, end - start) : [];
    const hooks = mount ? starts.flatMap((a) => hookVertices(mount, a)) : [];
    const part = buildPart(p, i, undefined, notches.get(i), hooks);
    if (!mount) {
      slats.push(part);
      continue;
    }
    hung.push({ x, start, length: end - start, starts });
    // тыльная кромка ламели на y = base, чтобы раскрой считал от кончиков головок
    slats.push({
      ...part,
      base,
      depth: part.depth + base,
      outline: part.outline.map((v) => ({ ...v, y: v.y + base })),
    });
  }
  const plate = mount && hung.length ? [buildPlate(p, mount, hung)] : [];
  return { parts: [...slats, ...boards, ...plate].map((part, i) => ({ ...part, id: i + 1 })), problems };
}
