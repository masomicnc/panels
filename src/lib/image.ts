/** Яркость 0..1, строки сверху вниз. */
export interface Gray {
  w: number;
  h: number;
  data: Float32Array;
}

/**
 * Сетка высот под панель: узел (0, 0) — левый нижний угол, шаг около cell мм.
 * Картинка заполняет панель целиком, лишнее обрезается по центру.
 */
export function heightMap(img: Gray, width: number, height: number, cell: number): Gray {
  const w = Math.max(2, Math.round(width / cell) + 1);
  const h = Math.max(2, Math.round(height / cell) + 1);
  const scale = Math.min(img.w / width, img.h / height); // пикселей на мм
  const left = (img.w - width * scale) / 2;
  const top = (img.h - height * scale) / 2;
  const half = Math.max(0.5, (cell * scale) / 2);
  const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));
  const data = new Float32Array(w * h);

  for (let j = 0; j < h; j++) {
    const py = top + (height - (j * height) / (h - 1)) * scale;
    for (let i = 0; i < w; i++) {
      const px = left + ((i * width) / (w - 1)) * scale;
      // среднее по квадрату со стороной cell
      let sum = 0;
      let count = 0;
      for (let y = Math.floor(py - half); y < py + half; y++) {
        for (let x = Math.floor(px - half); x < px + half; x++) {
          sum += img.data[clamp(y, img.h - 1) * img.w + clamp(x, img.w - 1)];
          count++;
        }
      }
      data[j * w + i] = sum / count;
    }
  }
  return { w, h, data };
}

/** Кубический B-сплайн по сетке: без изломов, заодно сглаживает. gx, gy — в узлах. */
export function sample(map: Gray, gx: number, gy: number): number {
  const weights = (t: number) => [
    (1 - t) ** 3 / 6,
    (3 * t ** 3 - 6 * t ** 2 + 4) / 6,
    (-3 * t ** 3 + 3 * t ** 2 + 3 * t + 1) / 6,
    t ** 3 / 6,
  ];
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const wx = weights(gx - x0);
  const wy = weights(gy - y0);
  let value = 0;
  for (let j = 0; j < 4; j++) {
    const y = Math.min(map.h - 1, Math.max(0, y0 + j - 1));
    for (let i = 0; i < 4; i++) {
      const x = Math.min(map.w - 1, Math.max(0, x0 + i - 1));
      value += wx[i] * wy[j] * map.data[y * map.w + x];
    }
  }
  return value;
}

/** Читает файл в браузере, уменьшая до maxSide пикселей. Прозрачное считается белым. */
export async function loadGray(file: File, maxSide = 600): Promise<Gray> {
  const bitmap = await createImageBitmap(file);
  const k = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * k));
  canvas.height = Math.max(1, Math.round(bitmap.height * k));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const data = new Float32Array(canvas.width * canvas.height);
  for (let i = 0; i < data.length; i++) {
    data[i] = Math.round(0.299 * rgba[4 * i] + 0.587 * rgba[4 * i + 1] + 0.114 * rgba[4 * i + 2]) / 255;
  }
  return { w: canvas.width, h: canvas.height, data };
}
