<script lang="ts">
  import { flatten, minConcaveRadius, type Params, type Pattern, type Shape } from './lib/geometry';
  import { buildPanel } from './lib/shelves';
  import { nest, type Sheet } from './lib/nesting';
  import { toDxf } from './lib/dxf';
  import { openVariant, saveVariant } from './lib/variant';
  import { heightMap, loadGray, type Gray } from './lib/image';
  import { defaultConfig, loadConfig, nearest } from './lib/config';
  import Preview3D from './lib/Preview3D.svelte';
  import { onMount } from 'svelte';

  // толщины, фрезы и листы лежат в config.json, их можно менять без пересборки
  let config = $state(defaultConfig);
  let configProblems: string[] = $state([]);
  let sheetIndex = $state(0);
  const cutters = $derived(config.cutters);
  const thicknesses = $derived(config.thicknesses);
  const size = $derived(config.sheets[sheetIndex] ?? config.sheets[0]);

  let params: Params = $state({
    shape: 'rect',
    pattern: 'waves',
    smooth: 30,
    invert: false,
    centerX: 35,
    centerY: 50,
    width: 1800,
    height: 770,
    thickness: 18,
    gap: 18,
    minDepth: 50,
    maxDepth: 150,
    waveY: 600,
    waveX: 900,
    waveShift: 0,
    endRadius: 0,
    shelves: [],
    back: 30,
    nicheRadius: 20,
    mount: true,
    plate: 12,
    neck: 20,
  });
  let equal = $state(false); // ширина = высота: круг, квадрат
  function keepEqual(changed: string) {
    if (!equal) return;
    if (changed === 'width') params.height = params.width = Math.min(params.width, 2750);
    if (changed === 'height') params.width = params.height;
  }
  function toggleEqual() {
    if (equal) params.width = params.height = Math.min(params.width, params.height);
  }

  let cutter = $state(6);
  let margin = $state(10);
  let clearance = $state(3);
  let tab: '3d' | 'sheets' = $state('3d');
  let show = $state({ wall: true, plate: true, slats: true, shelves: true });

  const shapes: [Shape, string][] = [
    ['rect', 'Прямоугольник'],
    ['ellipse', 'Овал / круг'],
    ['arch', 'Арка'],
    ['diamond', 'Ромб'],
    ['hexagon', 'Шестиугольник'],
    ['wavy', 'Волнистые края'],
  ];
  const patterns: [Pattern, string][] = [
    ['waves', 'Волны'],
    ['ripples', 'Круги'],
    ['interference', 'Два источника'],
    ['hills', 'Холм и впадина'],
    ['dunes', 'Дюны'],
    ['image', 'Картинка'],
  ];
  const slanted = $derived(params.pattern === 'waves' || params.pattern === 'dunes');

  // подходящая длина волны для каждого рисунка
  const wavelength: Record<Pattern, number> = {
    waves: 600,
    ripples: 320,
    interference: 380,
    hills: 700,
    dunes: 500,
    image: 600,
  };

  function surprise() {
    const random = (min: number, max: number) => Math.round(min + Math.random() * (max - min));
    params.pattern = patterns[random(0, patterns.length - 2)][0] // без картинки;
    params.centerX = random(10, 90);
    params.centerY = random(10, 90);
    params.waveY = Math.round(wavelength[params.pattern] * (0.8 + Math.random() * 0.5));
    params.waveX = random(400, 2000);
  }

  const sliders: [Exclude<keyof Params, 'shape' | 'pattern' | 'invert' | 'map' | 'mount'>, string, number, number][] = [
    ['width', 'Ширина панели', 100, 2800],
    ['height', 'Высота панели', 200, 2750],
    ['gap', 'Промежуток', 5, 60],
    ['minDepth', 'Мин. глубина', 20, 200],
    ['maxDepth', 'Макс. глубина', 40, 400],
    ['waveY', 'Длина волны / размер', 250, 2000],
    ['waveX', 'Наклон волн', 250, 3000],
    ['waveShift', 'Сдвиг волны', -1000, 1000],
    ['centerX', 'Центр по ширине, %', -100, 200],
    ['centerY', 'Центр по высоте, %', -100, 200],
    ['smooth', 'Сглаживание', 15, 100],
    ['endRadius', 'Скругление концов', 0, 60],
  ];

  const sheet: Sheet = $derived({
    length: size.length,
    width: size.width,
    margin,
    spacing: cutter + clearance,
  });
  let picture: Gray | undefined = $state.raw();
  let pictureError = $state('');
  const panel: Params = $derived({
    ...params,
    map: picture && heightMap(picture, params.width, params.height, params.smooth),
  });

  async function openPicture(event: Event) {
    const file = (event.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      picture = await loadGray(file);
      pictureError = '';
    } catch {
      pictureError = 'Не удалось прочитать картинку';
    }
  }

  // какие ползунки нужны выбранному рисунку
  const visible = (key: string) => {
    if (key === 'smooth') return params.pattern === 'image';
    if (key === 'waveY') return params.pattern !== 'image';
    if (key === 'waveX' || key === 'waveShift') return slanted;
    if (key.startsWith('center')) return !slanted && params.pattern !== 'image';
    return true;
  };

  function addShelf() {
    const even = params.shelves.length % 2;
    params.shelves.push({
      x: Math.round(params.width * (even ? 0.12 : 0.55)),
      y: Math.round(params.height * (even ? 0.55 : 0.35)),
      width: Math.round(Math.min(500, params.width * 0.33)),
      height: 180,
    });
  }
  const shelfFields = $derived(
    [
      ['x', 'Слева', 0, params.width - 100],
      ['y', 'Верх полки от низа', 0, params.height],
      ['width', 'Ширина', 60, params.width],
      ['height', 'Высота ниши', 50, params.height],
    ] as const,
  );

  const built = $derived(buildPanel(panel, cutter));
  const parts = $derived(built.parts);
  const layout = $derived(nest(parts, sheet));
  const radius = $derived(minConcaveRadius(parts));

  const points = (outline: (typeof parts)[number]['outline'], x: number, y: number) =>
    flatten(outline)
      .map(([px, py]) => `${(px + x).toFixed(1)},${(sheet.width - py - y).toFixed(1)}`)
      .join(' ');

  const fileName = () => `panel_${params.shape}_${params.width}x${params.height}_${params.thickness}mm`;

  function saveFile(text: string, name: string) {
    const url = URL.createObjectURL(new Blob([text]));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    URL.revokeObjectURL(url);
  }

  const download = () => saveFile(toDxf(layout.sheets, sheet), `${fileName()}.dxf`);

  let variantError = $state('');

  onMount(async () => {
    const loaded = await loadConfig(`${import.meta.env.BASE_URL}config.json`);
    config = loaded.config;
    configProblems = loaded.problems;
    sheetIndex = 0;
    params.thickness = nearest(config.thicknesses, params.thickness);
    params.plate = nearest(config.thicknesses, params.plate);
    cutter = nearest(config.cutters, cutter);
  });

  function save() {
    const settings = { ...params, cutter, margin, clearance, equal };
    saveFile(saveVariant({ settings, picture }), `${fileName()}.json`);
  }

  async function open(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const defaults = { ...params, waveShift: 0, endRadius: 0, shelves: [], back: 30, nicheRadius: 0, mount: false, plate: 12, neck: 20, cutter, margin, clearance, equal };
      const variant = openVariant(await file.text(), defaults);
      ({ cutter, margin, clearance, equal, ...params } = variant.settings);
      picture = variant.picture;
      variantError = '';
    } catch {
      variantError = 'Не удалось открыть вариант';
    }
    input.value = ''; // чтобы тот же файл можно было открыть ещё раз
  }
</script>

<main>
  <aside>
    <div class="files">
      <button onclick={save}>Сохранить вариант</button>
      <label class="open">Открыть вариант<input type="file" accept=".json" onchange={open} hidden /></label>
    </div>
    {#if variantError}<p class="warn">{variantError}</p>{/if}
    <label>
      Форма
      <select bind:value={params.shape}>
        {#each shapes as [value, name]}<option {value}>{name}</option>{/each}
      </select>
    </label>
    <label class="check">
      <input type="checkbox" bind:checked={equal} onchange={toggleEqual} /> Ширина = высота (круг, квадрат)
    </label>
    <label>
      Рисунок
      <select bind:value={params.pattern} onchange={() => (params.waveY = wavelength[params.pattern])}>
        {#each patterns as [value, name]}<option {value}>{name}</option>{/each}
      </select>
    </label>
    <button onclick={surprise}>Удиви меня</button>
    {#if params.pattern === 'image'}
      <input type="file" accept="image/*" onchange={openPicture} />
      <label class="check"><input type="checkbox" bind:checked={params.invert} /> Тёмное выступает</label>
      {#if pictureError}<p class="warn">{pictureError}</p>{/if}
    {/if}
    {#each sliders.filter(([key]) => visible(key)) as [key, label, min, max] (key)}
      <label>
        {label}{key.startsWith('center') ? '' : ', мм'}
        <input type="number" bind:value={params[key]} onchange={() => keepEqual(key)} {min} {max} />
        <input type="range" bind:value={params[key]} oninput={() => keepEqual(key)} {min} {max} />
      </label>
    {/each}
    {#each params.shelves as shelf, n}
      <fieldset>
        <legend>Полка {n + 1}, мм</legend>
        {#each shelfFields as [key, label, min, max]}
          <label>
            {label}
            <input type="number" bind:value={shelf[key]} {min} {max} />
            <input type="range" bind:value={shelf[key]} {min} {max} />
          </label>
        {/each}
        <button onclick={() => params.shelves.splice(n, 1)}>Удалить</button>
      </fieldset>
    {/each}
    <button onclick={addShelf}>Добавить полку</button>
    {#if params.shelves.length}
      <label>Спинка за полкой, мм <input type="number" min="20" max="80" bind:value={params.back} /></label>
      <label>
        Скругление над полкой, мм
        <input type="number" bind:value={params.nicheRadius} min="0" max="60" />
        <input type="range" bind:value={params.nicheRadius} min="0" max="60" />
      </label>
    {/if}
    <label class="check"><input type="checkbox" bind:checked={params.mount} /> Крюки и задняя плита</label>
    {#if params.mount}
      <label>
        Толщина плиты
        <select bind:value={params.plate}>
          {#each thicknesses as t}<option value={t}>{t}</option>{/each}
        </select>
      </label>
      <label>
        Шейка крюка, мм
        <input type="number" bind:value={params.neck} min="20" max="40" />
        <input type="range" bind:value={params.neck} min="20" max="40" />
      </label>
      <p class="hint">За плитой нужен зазор от стены не меньше 17 мм: там стоят головки крюков (15 мм).</p>
    {/if}
    <label>
      Толщина МДФ
      <select bind:value={params.thickness}>
        {#each thicknesses as t}<option value={t}>{t}</option>{/each}
      </select>
    </label>
    <label>
      Фреза, Ø
      <select bind:value={cutter}>
        {#each cutters as c}<option value={c}>{c}</option>{/each}
      </select>
    </label>
    <label>
      Лист
      <select bind:value={sheetIndex}>
        {#each config.sheets as s, i}<option value={i}>{s.name}</option>{/each}
      </select>
    </label>
    <label>Запас между деталями <input type="number" bind:value={clearance} min="0" /></label>
    <label>Отступ от края листа <input type="number" bind:value={margin} min="0" /></label>
    <button onclick={download} disabled={!layout.sheets.length}>Скачать DXF</button>
  </aside>

  <section>
    <nav>
      <button disabled={tab === '3d'} onclick={() => (tab = '3d')}>3D-вид</button>
      <button disabled={tab === 'sheets'} onclick={() => (tab = 'sheets')}>Раскрой</button>
      {#if tab === '3d'}
        <label class="check"><input type="checkbox" bind:checked={show.wall} /> Стена</label>
        {#if params.mount}<label class="check"><input type="checkbox" bind:checked={show.plate} /> Плита</label>{/if}
        <label class="check"><input type="checkbox" bind:checked={show.slats} /> Ламели</label>
        {#if params.shelves.length}<label class="check"><input type="checkbox" bind:checked={show.shelves} /> Полки</label>{/if}
      {/if}
    </nav>
    <p>
      Ламелей: {parts.filter((part) => !part.shelf && !part.plate).length}{#if params.shelves.length}, полок:
        {parts.filter((part) => part.shelf).length}{/if}{#if parts.some((part) => part.plate)}, плита 1{/if}, листов {size.length}×{size.width}: {layout.sheets.length}
    </p>
    {#each configProblems as problem}<p class="warn">{problem}</p>{/each}
    {#each built.problems as problem}<p class="warn">{problem}</p>{/each}
    {#if radius < cutter / 2 - 0.01}
      <p class="warn">
        Есть вогнутый участок R{radius.toFixed(1)}: фреза Ø{cutter} туда не зайдёт.
      </p>
    {/if}
    {#if layout.skipped.length}
      <p class="warn">Не помещаются на лист: {layout.skipped.length} шт.</p>
    {/if}
    {#if tab === '3d'}
      <Preview3D {parts} params={panel} {show} />
    {:else}
    {#each layout.sheets as placed}
      <svg viewBox="0 0 {sheet.length} {sheet.width}">
        <rect width={sheet.length} height={sheet.width} />
        {#each placed as { part, x, y }}
          <polygon points={points(part.outline, x, y)} />
          {#each part.pockets ?? [] as pocket}
            <polygon class="pocket" points={points(pocket, x, y)} />
          {/each}
          {#each part.holes ?? [] as hole}
            <polygon class="hole" points={points(hole, x, y)} />
          {/each}
          <text x={x + 20} y={sheet.width - y - 10}>{part.id}</text>
        {/each}
      </svg>
    {/each}
    {/if}
  </section>
</main>

<style>
  :global(body) { margin: 0; }
  main { display: flex; gap: 24px; height: 100dvh; padding: 8px; box-sizing: border-box; font-family: system-ui, sans-serif; }
  aside { width: 260px; flex-shrink: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; }
  label { display: flex; flex-direction: column; font-size: 14px; }
  section { flex: 1; min-width: 0; display: flex; flex-direction: column; overflow-y: auto; }
  p { margin: 0 0 8px; }
  nav { display: flex; gap: 6px; margin-bottom: 8px; align-items: center; flex-wrap: wrap; }
  nav .check { margin-left: 8px; }
  svg { display: block; width: 100%; max-height: calc(100dvh - 90px); margin-bottom: 16px; }
  rect { fill: #f4efe6; stroke: #555; stroke-width: 4; }
  polygon { fill: #d8b98a; stroke: #3d2b16; stroke-width: 2; }
  text { font-size: 40px; }
  .pocket { fill: #9a7446; }
  .hole { fill: #f4efe6; stroke-width: 1; }
  .hint { font-size: 12px; margin: 0; color: #555; }
  fieldset { display: flex; flex-direction: column; gap: 4px; margin: 0; min-width: 0; }
  fieldset input { width: 100%; box-sizing: border-box; }
  .check { flex-direction: row; gap: 6px; }
  aside > button:last-child { position: sticky; bottom: 0; flex-shrink: 0; padding: 6px; }
  .files { display: flex; gap: 6px; }
  .files > * { flex: 1; }
  .open { border: 1px solid #888; border-radius: 3px; align-items: center; justify-content: center; cursor: pointer; }
  .warn { color: #b00020; }

  /* телефон: вид сверху всегда на экране, настройки прокручиваются под ним */
  @media (max-width: 800px) {
    main { flex-direction: column; gap: 8px; }
    section { order: -1; flex: none; height: 45dvh; }
    aside { width: auto; flex: 1; min-height: 0; gap: 10px; }
    aside > * { flex-shrink: 0; }
    svg { flex-shrink: 0; }
    button, select, input[type='number'] { font-size: 16px; min-height: 40px; }
    input[type='range'] { height: 32px; }
    .open { display: flex; }
  }
</style>
