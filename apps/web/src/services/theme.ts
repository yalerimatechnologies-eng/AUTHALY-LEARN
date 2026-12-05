// Owner-published design settings, applied as CSS variables. Values are validated
// before use, so stored data can never inject arbitrary CSS.
export interface Theme {
  accent: string;
  highlight: string;
  surface: string;
  radius: number;
  fontSize: number;
  font: 'system' | 'serif' | 'rounded';
}

export const DEFAULT_THEME: Theme = {
  accent: '#0055FF', highlight: '#00C8FF', surface: '#F2F4F8', radius: 24, fontSize: 16, font: 'system',
};

export const FONTS: Record<Theme['font'], string> = {
  system: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  serif: 'Georgia, "Noto Serif", "Times New Roman", serif',
  rounded: 'ui-rounded, "SF Pro Rounded", Nunito, "Segoe UI", Roboto, sans-serif',
};

const HEX = /^#[0-9a-f]{6}$/i;
const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

export function themeErrors(t: Theme): string[] {
  const errors: string[] = [];
  const colours = [t.accent, t.highlight, t.surface].every((c) => HEX.test(c));
  if (!colours) errors.push('Colours must be six-digit hex values such as #0055FF.');
  if (colours && contrast(t.accent, '#FFFFFF') < 4.5) errors.push('Accent colour is too light to read on white. Choose a darker one.');
  if (colours && contrast(t.surface, '#06080C') < 12) errors.push('Page background is too dark for the dark text used across the app.');
  if (!(t.radius >= 0 && t.radius <= 36)) errors.push('Card radius must be between 0 and 36.');
  if (!(t.fontSize >= 14 && t.fontSize <= 19)) errors.push('Text size must be between 14 and 19.');
  if (!(t.font in FONTS)) errors.push('Choose one of the listed fonts.');
  return errors;
}

export function themeVars(t: Theme): Record<string, string> {
  return {
    '--au-accent': channels(t.accent).join(' '),
    '--au-highlight': channels(t.highlight).join(' '),
    '--au-surface': channels(t.surface).join(' '),
    '--au-radius': `${t.radius}px`,
    '--au-font': FONTS[t.font],
  };
}

export function applyTheme(value: unknown): void {
  const theme = value as Theme | null;
  if (!theme || themeErrors(theme).length) return;
  const root = document.documentElement;
  Object.entries(themeVars(theme)).forEach(([k, v]) => root.style.setProperty(k, v));
  root.style.fontSize = `${theme.fontSize}px`;
}
