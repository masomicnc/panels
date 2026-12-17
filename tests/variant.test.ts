import { expect, it } from 'vitest';
import { openVariant, saveVariant } from '../src/lib/variant';

const defaults = { width: 1800, shape: 'rect', invert: false };

it('вариант с картинкой восстанавливается точно', () => {
  const data = Float32Array.from([0, 1 / 255, 128 / 255, 1]);
  const variant = { settings: { width: 900, shape: 'arch', invert: true }, picture: { w: 2, h: 2, data } };
  expect(openVariant(saveVariant(variant), defaults)).toEqual(variant);
});

it('чужие и неверные значения не берёт', () => {
  const text = JSON.stringify({ version: 1, settings: { width: 'x', extra: 1 } });
  expect(openVariant(text, defaults).settings).toEqual(defaults);
  expect(() => openVariant('{}', defaults)).toThrow();
});
