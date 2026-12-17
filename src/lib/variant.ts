import type { Gray } from './image';

/** Всё, что нужно, чтобы повторить панно. */
export interface Variant<S extends object> {
  settings: S;
  picture?: Gray;
}

export function saveVariant<S extends object>({ settings, picture }: Variant<S>): string {
  return JSON.stringify({
    version: 1,
    settings,
    picture: picture && {
      w: picture.w,
      h: picture.h,
      data: btoa(Array.from(picture.data, (v) => String.fromCharCode(Math.round(v * 255))).join('')),
    },
  });
}

/** Берёт из файла только известные настройки подходящего типа, остальные — из defaults. */
export function openVariant<S extends object>(text: string, defaults: S): Variant<S> {
  const file = JSON.parse(text);
  if (file?.version !== 1 || typeof file.settings !== 'object') throw new Error('не файл варианта');
  const settings = Object.fromEntries(
    Object.entries(defaults).map(([key, value]) => {
      const saved = file.settings[key];
      return [key, typeof saved === typeof value ? saved : value];
    }),
  ) as S;
  if (!file.picture) return { settings };
  const { w, h } = file.picture;
  const bytes = atob(file.picture.data);
  if (bytes.length !== w * h) throw new Error('картинка повреждена');
  return { settings, picture: { w, h, data: Float32Array.from(bytes, (c) => c.charCodeAt(0) / 255) } };
}
