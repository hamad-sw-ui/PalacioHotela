export const typographyFamilies = [
  "dm-sans",
  "cormorant-garamond",
  "inter",
  "manrope",
  "montserrat",
  "merriweather",
  "dm-serif-display",
  "fraunces",
  "source-sans-3",
  "libre-baskerville",
  "playfair-display",
  "lora",
] as const;

export type TypographyFamily = (typeof typographyFamilies)[number];

export type TypographyConfig = {
  version: 1;
  body: TypographyFamily;
  heading: TypographyFamily;
  baseSize: number;
};

export const defaultTypography: TypographyConfig = {
  version: 1,
  body: "dm-sans",
  heading: "cormorant-garamond",
  baseSize: 16,
};

export const typographyFamilyLabels: Record<TypographyFamily, { fr: string; en: string }> = {
  "dm-sans": { fr: "DM Sans", en: "DM Sans" },
  "cormorant-garamond": { fr: "Cormorant Garamond", en: "Cormorant Garamond" },
  inter: { fr: "Inter", en: "Inter" },
  manrope: { fr: "Manrope", en: "Manrope" },
  montserrat: { fr: "Montserrat", en: "Montserrat" },
  merriweather: { fr: "Merriweather", en: "Merriweather" },
  "dm-serif-display": { fr: "DM Serif Display", en: "DM Serif Display" },
  fraunces: { fr: "Fraunces", en: "Fraunces" },
  "source-sans-3": { fr: "Source Sans 3", en: "Source Sans 3" },
  "libre-baskerville": { fr: "Libre Baskerville", en: "Libre Baskerville" },
  "playfair-display": { fr: "Playfair Display", en: "Playfair Display" },
  lora: { fr: "Lora", en: "Lora" },
};

export const typographyFamilyStacks: Record<TypographyFamily, string> = {
  "dm-sans": "'DM Sans',Arial,sans-serif",
  "cormorant-garamond": "'Cormorant Garamond',Georgia,serif",
  inter: "'Inter',Arial,sans-serif",
  manrope: "'Manrope',Arial,sans-serif",
  montserrat: "'Montserrat',Arial,sans-serif",
  merriweather: "'Merriweather',Georgia,serif",
  "dm-serif-display": "'DM Serif Display',Georgia,serif",
  fraunces: "'Fraunces',Georgia,serif",
  "source-sans-3": "'Source Sans 3',Arial,sans-serif",
  "libre-baskerville": "'Libre Baskerville',Georgia,serif",
  "playfair-display": "'Playfair Display',Georgia,serif",
  lora: "'Lora',Georgia,serif",
};

export function mergeTypography(value: unknown): TypographyConfig {
  if (!value || typeof value !== "object") return { ...defaultTypography };
  const input = value as Record<string, unknown>;
  return {
    version: 1,
    body: typographyFamilies.includes(input.body as TypographyFamily) ? input.body as TypographyFamily : defaultTypography.body,
    heading: typographyFamilies.includes(input.heading as TypographyFamily) ? input.heading as TypographyFamily : defaultTypography.heading,
    baseSize: typeof input.baseSize === "number" && input.baseSize >= 14 && input.baseSize <= 18 ? input.baseSize : defaultTypography.baseSize,
  };
}

export function validateTypography(value: unknown): TypographyConfig | null {
  if (value === null) return null;
  if (!value || typeof value !== "object") throw new Error("La configuration typographique est invalide.");
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some((key) => !["version", "body", "heading", "baseSize"].includes(key))) {
    throw new Error("La configuration typographique contient une option inconnue.");
  }
  if (input.version !== 1) throw new Error("La version typographique est incompatible.");
  if (!typographyFamilies.includes(input.body as TypographyFamily) || !typographyFamilies.includes(input.heading as TypographyFamily)) {
    throw new Error("Une police typographique n’est pas autorisée.");
  }
  if (typeof input.baseSize !== "number" || input.baseSize < 14 || input.baseSize > 18) throw new Error("La taille de base doit être comprise entre 14 et 18 px.");
  return mergeTypography(value);
}

export function typographyStyle(value: unknown): Record<string, string> {
  const config = mergeTypography(value);
  return {
    "--type-body": typographyFamilyStacks[config.body],
    "--type-heading": typographyFamilyStacks[config.heading],
    "--type-body-size": `${config.baseSize}px`,
  };
}
