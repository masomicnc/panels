export interface SheetSize {
  name: string;
  length: number;
  width: number;
}

/** Настройки производства: читаются из config.json при запуске, пересборка не нужна. */
export interface Config {
  thicknesses: number[];
  cutters: number[];
  sheets: SheetSize[];
}

export const defaultConfig: Config = {
  thicknesses: [10, 12, 16, 18, 22],
  cutters: [6, 8, 12],
  sheets: [{ name: 'МДФ 2800×2100', length: 2800, width: 2100 }],
};

const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

function numbers(raw: unknown, key: string, problems: string[]): number[] {
  const list = Array.isArray(raw) ? raw.filter(positive) : [];
  if (!list.length) {
    problems.push(`config.json: «${key}» пусто или неверно, взяты значения по умолчанию`);
    return defaultConfig[key as 'thicknesses' | 'cutters'];
  }
  if (list.length !== (raw as unknown[]).length) problems.push(`config.json: в «${key}» есть неверные значения, они пропущены`);
  return [...new Set(list)].sort((a, b) => a - b);
}

export function parseConfig(raw: unknown): { config: Config; problems: string[] } {
  const problems: string[] = [];
  const file = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  if (file !== raw) problems.push('config.json: не объект, взяты значения по умолчанию');

  const sheets: SheetSize[] = [];
  if (Array.isArray(file.sheets))
    for (const item of file.sheets) {
      const s = (item ?? {}) as Record<string, unknown>;
      if (positive(s.length) && positive(s.width))
        sheets.push({ name: typeof s.name === 'string' && s.name ? s.name : `${s.length}×${s.width}`, length: s.length, width: s.width });
      else problems.push('config.json: лист без length или width пропущен');
    }
  if (!sheets.length) {
    if (file === raw) problems.push('config.json: «sheets» пусто, взят лист по умолчанию');
    sheets.push(...defaultConfig.sheets);
  }

  return {
    config: {
      thicknesses: numbers(file.thicknesses, 'thicknesses', problems),
      cutters: numbers(file.cutters, 'cutters', problems),
      sheets,
    },
    problems,
  };
}

export async function loadConfig(url: string): Promise<{ config: Config; problems: string[] }> {
  try {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) throw new Error(String(response.status));
    return parseConfig(await response.json());
  } catch {
    return { config: defaultConfig, problems: ['config.json не загрузился, взяты значения по умолчанию'] };
  }
}

/** Ближайшее значение из списка: чтобы выбранное осталось допустимым после смены настроек. */
export const nearest = (list: number[], value: number) =>
  list.includes(value) ? value : list.reduce((best, v) => (Math.abs(v - value) < Math.abs(best - value) ? v : best));
