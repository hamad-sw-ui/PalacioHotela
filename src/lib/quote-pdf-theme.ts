export type QuotePdfPalette = {
  primary: string;
  dark: string;
  accent: string;
  accentLight: string;
  ink: string;
  muted: string;
  paper: string;
  soft: string;
  border: string;
  footer: string;
  white: string;
};

const palettes: Record<string, QuotePdfPalette> = {
  forest: { primary: "#18382e", dark: "#102d26", accent: "#c09a63", accentLight: "#e0bd83", ink: "#20392f", muted: "#6e786f", paper: "#faf9f5", soft: "#f3f2ed", border: "#dfe6dd", footer: "#f0eee8", white: "#ffffff" },
  midnight: { primary: "#1b303c", dark: "#11242e", accent: "#bf9a68", accentLight: "#dfbe89", ink: "#203744", muted: "#5d6879", paper: "#f7f8f8", soft: "#f0f3f3", border: "#d9e0e0", footer: "#e5e8ee", white: "#ffffff" },
  terracotta: { primary: "#6d3f31", dark: "#512c23", accent: "#c88860", accentLight: "#e2b184", ink: "#533d32", muted: "#76615a", paper: "#fbf8f5", soft: "#f7f0e9", border: "#eaded5", footer: "#f0e3dc", white: "#ffffff" },
};

export function getQuotePdfPalette(theme: string) {
  return palettes[theme] || palettes.forest;
}

export const paletteRoles = ["primary", "dark", "accent", "accentLight", "ink", "muted", "paper", "soft", "border", "footer", "white"] as const;

export function hexColor(raw: unknown) {
  const text = String(raw ?? "").trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{3}$|^[0-9a-fA-F]{6}$/.test(text)) return null;
  const full = text.length === 3 ? text.split("").map((part) => part + part).join("") : text;
  return `#${full.toLowerCase()}`;
}

export function mergePalette(theme: string | null | undefined, custom: unknown): QuotePdfPalette {
  const base = { ...getQuotePdfPalette(theme || "forest") };
  if (!custom || typeof custom !== "object") return base;
  for (const key of paletteRoles) {
    const value = hexColor((custom as Record<string, unknown>)[key]);
    if (value) base[key] = value;
  }
  return base;
}

export function paletteIsCustom(theme: string | null | undefined, custom: unknown) {
  const base = getQuotePdfPalette(theme || "forest");
  const merged = mergePalette(theme, custom);
  return paletteRoles.some((key) => merged[key] !== base[key]);
}

const contrastPairs = [
  { foreground: "white", background: "primary", minimum: 4.5 },
  { foreground: "white", background: "dark", minimum: 4.5 },
  { foreground: "white", background: "accent", minimum: 4.5 },
  { foreground: "ink", background: "white", minimum: 4.5 },
  { foreground: "muted", background: "white", minimum: 4.5 },
  { foreground: "ink", background: "paper", minimum: 4.5 },
  { foreground: "muted", background: "paper", minimum: 4.5 },
  { foreground: "accent", background: "paper", minimum: 4.5 },
  { foreground: "accent", background: "soft", minimum: 4.5 },
  { foreground: "dark", background: "accentLight", minimum: 4.5 },
  { foreground: "accentLight", background: "primary", minimum: 4.5 },
  { foreground: "accentLight", background: "dark", minimum: 4.5 },
  { foreground: "ink", background: "soft", minimum: 4.5 },
  { foreground: "muted", background: "soft", minimum: 4.5 },
  { foreground: "muted", background: "footer", minimum: 4.5 },
  { foreground: "border", background: "paper", minimum: 3 },
  { foreground: "border", background: "soft", minimum: 3 },
  { foreground: "border", background: "white", minimum: 3 },
] as const satisfies readonly { foreground: (typeof paletteRoles)[number]; background: (typeof paletteRoles)[number]; minimum: number }[];

function luminance(color: string) {
  const value = hexColor(color);
  if (!value) return null;
  const channels = value.slice(1).match(/.{2}/g)?.map((part) => {
    const channel = parseInt(part, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  if (!channels || channels.length !== 3) return null;
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

export function contrastRatio(first: string, second: string) {
  const firstLuminance = luminance(first);
  const secondLuminance = luminance(second);
  if (firstLuminance === null || secondLuminance === null) return null;
  return (Math.max(firstLuminance, secondLuminance) + 0.05) / (Math.min(firstLuminance, secondLuminance) + 0.05);
}

export type PaletteContrastIssue = {
  foreground: (typeof paletteRoles)[number];
  background: (typeof paletteRoles)[number];
  ratio: number;
  minimum: number;
};

export function paletteContrastIssues(theme: string | null | undefined, custom: unknown): PaletteContrastIssue[] {
  const palette = mergePalette(theme, custom);
  return contrastPairs.flatMap(({ foreground, background, minimum }) => {
    const ratio = contrastRatio(palette[foreground], palette[background]);
    if (ratio === null || ratio >= minimum) return [];
    return [{ foreground, background, ratio, minimum }];
  });
}

export function validateThemePalette(theme: string | null | undefined, custom: Record<string, string> | null): QuotePdfPalette | null {
  if (!custom) return null;
  const knownRoles = new Set<string>(paletteRoles);
  if (Object.keys(custom).some((role) => !knownRoles.has(role))) {
    throw new Error("La palette contient un rôle de couleur inconnu.");
  }
  for (const role of paletteRoles) {
    const value = custom[role];
    if (typeof value === "string" && value.trim() && !hexColor(value)) {
      throw new Error("Une couleur du thème est invalide.");
    }
  }
  if (!paletteIsCustom(theme, custom)) return null;
  return mergePalette(theme, custom);
}

const quoteThemes = new Set(["forest", "midnight", "terracotta"]);

export function resolveQuoteTheme(quote: { themeSnapshot?: string | null }, settings: { theme?: string | null }) {
  if (quote.themeSnapshot && quoteThemes.has(quote.themeSnapshot)) return quote.themeSnapshot;
  if (settings.theme && quoteThemes.has(settings.theme)) return settings.theme;
  return "forest";
}

export function resolveQuotePalette(quote: { themeSnapshot?: string | null; themePaletteSnapshot?: unknown }, settings: { theme?: string | null; themeColors?: unknown }) {
  if (quote.themePaletteSnapshot && typeof quote.themePaletteSnapshot === "object") return mergePalette(quote.themeSnapshot || settings.theme, quote.themePaletteSnapshot);
  if (quote.themeSnapshot) return getQuotePdfPalette(resolveQuoteTheme(quote, settings));
  return mergePalette(settings.theme, settings.themeColors);
}
