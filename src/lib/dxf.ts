import type { Placed, Sheet } from './nesting';
import type { Vertex } from './geometry';

const num = (v: number) => v.toFixed(6);

function polyline(layer: string, vertices: Vertex[]): (string | number)[] {
  return [
    0, 'POLYLINE', 8, layer, 66, 1, 70, 1,
    ...vertices.flatMap((v) => [
      0, 'VERTEX', 8, layer, 10, num(v.x), 20, num(v.y), 42, num(v.bulge),
    ]),
    0, 'SEQEND', 8, layer,
  ];
}

/** DXF R12, миллиметры. Листы стоят в ряд по X. Слои: PARTS, SHEET, LABEL, POCKET_<глубина>, HOLES (сквозные прорези). */
export function toDxf(sheets: Placed[][], s: Sheet): string {
  const entities = sheets.flatMap((placed, i) => {
    const offset = i * (s.length + 200);
    const corner = (x: number, y: number): Vertex => ({ x: offset + x, y, bulge: 0 });
    return [
      ...polyline('SHEET', [
        corner(0, 0),
        corner(s.length, 0),
        corner(s.length, s.width),
        corner(0, s.width),
      ]),
      ...placed.flatMap(({ part, x, y }) => [
        ...polyline(
          'PARTS',
          part.outline.map((v) => ({ x: v.x + x + offset, y: v.y + y, bulge: v.bulge })),
        ),
        ...(part.holes ?? []).flatMap((hole) =>
          polyline('HOLES', hole.map((v) => ({ x: v.x + x + offset, y: v.y + y, bulge: v.bulge }))),
        ),
        ...(part.pockets ?? []).flatMap((pocket) =>
          polyline(
            `POCKET_${part.pocketDepth}`,
            pocket.map((v) => ({ x: v.x + x + offset, y: v.y + y, bulge: v.bulge })),
          ),
        ),
        0, 'TEXT', 8, 'LABEL', 10, num(offset + x + 20), 20, num(y + 10), 40, 20, 1, part.id,
      ]),
    ];
  });
  return [0, 'SECTION', 2, 'ENTITIES', ...entities, 0, 'ENDSEC', 0, 'EOF'].join('\n') + '\n';
}
