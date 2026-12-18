import { describe, expect, it } from 'vitest';
import { defaultConfig, nearest, parseConfig } from '../src/lib/config';

describe('config.json', () => {
  it('нормальный файл читается как есть, значения сортируются', () => {
    const { config, problems } = parseConfig({
      thicknesses: [18, 10],
      cutters: [6, 12],
      sheets: [{ name: 'МДФ 2800×1220', length: 2800, width: 1220 }, { length: 2800, width: 2070 }],
    });
    expect(problems).toEqual([]);
    expect(config.thicknesses).toEqual([10, 18]);
    expect(config.sheets.map((s) => s.name)).toEqual(['МДФ 2800×1220', '2800×2070']);
  });

  it('мусор заменяется значениями по умолчанию и объясняется', () => {
    for (const raw of [null, 'x', [], {}, { thicknesses: [], cutters: 'a', sheets: [{ length: -1 }] }]) {
      const { config, problems } = parseConfig(raw);
      expect(config.thicknesses).toEqual(defaultConfig.thicknesses);
      expect(config.cutters).toEqual(defaultConfig.cutters);
      expect(config.sheets).toEqual(defaultConfig.sheets);
      expect(problems.length).toBeGreaterThan(0);
    }
  });

  it('неверные числа пропускаются, верные остаются', () => {
    const { config, problems } = parseConfig({ thicknesses: [10, 0, 'x', 18], cutters: [6], sheets: [] });
    expect(config.thicknesses).toEqual([10, 18]);
    expect(problems.some((p) => p.includes('thicknesses'))).toBe(true);
  });

  it('nearest возвращает допустимое значение', () => {
    expect(nearest([10, 12, 18], 18)).toBe(18);
    expect(nearest([10, 12, 18], 16)).toBe(18);
    expect(nearest([8, 12], 6)).toBe(8);
  });
});
