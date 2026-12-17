import type { Part } from './geometry';

export interface Sheet {
  length: number; // по X
  width: number; // по Y
  margin: number; // отступ от края листа
  spacing: number; // расстояние между деталями (не меньше диаметра фрезы)
}

export interface Placed {
  part: Part;
  x: number;
  y: number;
}

interface Row {
  y: number;
  height: number;
  nextX: number;
}

/** Укладка рядами: самые широкие детали первыми, в первый ряд, где они помещаются. */
export function nest(parts: Part[], s: Sheet): { sheets: Placed[][]; skipped: Part[] } {
  const maxX = s.length - s.margin;
  const maxY = s.width - s.margin;
  const sheets: { rows: Row[]; placed: Placed[] }[] = [];
  const skipped: Part[] = [];

  for (const part of [...parts].sort((a, b) => b.depth - a.depth)) {
    if (s.margin + part.length > maxX || s.margin + part.depth > maxY) {
      skipped.push(part);
      continue;
    }
    let sheet = sheets[0];
    let row: Row | undefined;
    for (const candidate of sheets) {
      row = candidate.rows.find((r) => r.nextX + part.length <= maxX && part.depth <= r.height);
      if (!row) {
        const top = candidate.rows.at(-1);
        const y = top ? top.y + top.height + s.spacing : s.margin;
        if (y + part.depth <= maxY) {
          row = { y, height: part.depth, nextX: s.margin };
          candidate.rows.push(row);
        }
      }
      if (row) {
        sheet = candidate;
        break;
      }
    }
    if (!row) {
      row = { y: s.margin, height: part.depth, nextX: s.margin };
      sheet = { rows: [row], placed: [] };
      sheets.push(sheet);
    }
    sheet.placed.push({ part, x: row.nextX, y: row.y });
    row.nextX += part.length + s.spacing;
  }

  return { sheets: sheets.map((sh) => sh.placed), skipped };
}
