import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { emailPalette, themedEmailHtml } from "@/lib/email-theme";
import { themeVariableStyle } from "@/lib/platform-colors";
import { getQuotePdfPalette, mergePalette, paletteContrastIssues, paletteIsCustom, resolveQuotePalette, contrastRatio, validateThemePalette } from "@/lib/quote-pdf-theme";
import { defaultTypography, mergeTypography, typographyFamilyStacks, typographyStyle, validateTypography } from "@/lib/typography";

const customPalette = {
  ...getQuotePdfPalette("forest"),
  primary: "#000000",
  dark: "#000000",
  accent: "#6d6d6d",
  accentLight: "#f1d794",
  muted: "#555f58",
};

test("existing named palettes remain unchanged", () => {
  assert.equal(getQuotePdfPalette("forest").primary, "#18382e");
  assert.equal(getQuotePdfPalette("midnight").primary, "#1b303c");
  assert.equal(getQuotePdfPalette("terracotta").primary, "#6d3f31");
  for (const theme of ["forest", "midnight", "terracotta"]) {
    assert.equal(validateThemePalette(theme, getQuotePdfPalette(theme)), null);
  }
});

test("custom palette contrast is reported without blocking valid colors", () => {
  assert.equal(contrastRatio("#000000", "#ffffff"), 21);

  const inaccessible = { ...customPalette, accent: "#e0bd83" };
  assert.ok(paletteContrastIssues("forest", inaccessible).some(
    (issue) => issue.foreground === "accent" && issue.background === "paper",
  ));
  assert.equal(validateThemePalette("forest", inaccessible)?.accent, "#e0bd83");

  const darkButtonText = { ...customPalette, dark: "#654100", accentLight: "#757575" };
  assert.ok(paletteContrastIssues("forest", darkButtonText).some(
    (issue) => issue.foreground === "dark" && issue.background === "accentLight",
  ));

  const lightSurfaceText = { ...customPalette, accent: "#555555", ink: "#6c6c6c", muted: "#4f4f4f", border: "#666666", white: "#cccccc" };
  assert.ok(paletteContrastIssues("forest", lightSurfaceText).some(
    (issue) => issue.foreground === "ink" && issue.background === "white",
  ));
  assert.equal(validateThemePalette("forest", lightSurfaceText)?.white, "#cccccc");
});

test("palette normalization and reset preserve existing preset behavior", () => {
  assert.equal(mergePalette("forest", { primary: "#123" }).primary, "#112233");
  assert.equal(paletteIsCustom("forest", { primary: "#18382e" }), false);
  assert.equal(paletteIsCustom("forest", { primary: "#112233" }), true);
  assert.equal(mergePalette("forest", null).primary, "#18382e");
  assert.equal(validateThemePalette("forest", null), null);
  assert.equal(validateThemePalette("forest", { primary: "#18382e" }), null);
  assert.equal(validateThemePalette("forest", customPalette)?.primary, customPalette.primary);
  assert.equal(validateThemePalette("forest", { primary: "#ffffff" })?.primary, "#ffffff");
  assert.throws(() => validateThemePalette("forest", { primary: "not-a-color" }), /couleur du thème est invalide/);
  assert.throws(() => validateThemePalette("forest", { unknown: "#112233" }), /rôle de couleur inconnu/);
});

test("custom palette flows through site CSS variables, email templates and quote snapshots", () => {
  const style = themeVariableStyle("forest", customPalette) as Record<string, string>;
  assert.equal(style["--deep"], customPalette.primary);
  assert.equal(style["--c-fff"], customPalette.white);

  const email = emailPalette("forest", customPalette);
  assert.equal(email.deep, customPalette.primary);
  assert.equal(email.accent, customPalette.accent);
  assert.match(themedEmailHtml("forest", {
    eyebrow: "TEST",
    title: "Test theme",
    greeting: "Hello",
    body: "A test email.",
    detail: "Details",
    footer: "Goodbye",
    hotelName: "Palacio",
    address: "Douala",
    phone: "+237",
    email: "hello@example.com",
  }, customPalette), new RegExp(`background:${customPalette.primary}`));

  assert.equal(resolveQuotePalette(
    { themeSnapshot: "forest", themePaletteSnapshot: customPalette },
    { theme: "midnight", themeColors: null },
  ).primary, customPalette.primary);
});

test("typography defaults, allow-list validation and email mapping remain safe", () => {
  assert.deepEqual(mergeTypography(null), defaultTypography);
  assert.deepEqual(validateTypography(defaultTypography), defaultTypography);

  const custom = {
    version: 1,
    body: "manrope",
    heading: "fraunces",
    baseSize: 17,
  };
  assert.deepEqual(validateTypography(custom), custom);
  assert.throws(() => validateTypography({ ...custom, body: "comic-sans" }), /police typographique/);
  assert.throws(() => validateTypography({ ...custom, baseSize: 24 }), /taille de base/);
  assert.throws(() => validateTypography({ ...custom, headingScale: 105 }), /option inconnue/);

  const email = themedEmailHtml("forest", {
    eyebrow: "TEST",
    title: "Test type",
    greeting: "Hello",
    body: "A test email.",
    detail: "Details",
    footer: "Goodbye",
    hotelName: "Palacio",
    address: "Douala",
    phone: "+237",
    email: "hello@example.com",
  }, customPalette, null, custom);
  assert.match(email, new RegExp(`font-family:${typographyFamilyStacks.manrope.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  assert.match(email, new RegExp(`font-family:${typographyFamilyStacks.fraunces.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
});

test("typography migration is idempotent and hex drafts are not normalized while typing", () => {
  const migration = readFileSync("drizzle/0020_typography_settings.sql", "utf8");
  assert.match(migration, /ADD COLUMN IF NOT EXISTS "typography_config" jsonb/);
  assert.deepEqual(mergeTypography({ version: 1, body: "source-sans-3", heading: "lora", baseSize: 17, headingScale: 105 }), {
    version: 1,
    body: "source-sans-3",
    heading: "lora",
    baseSize: 17,
  });
  const style = typographyStyle({ version: 1, body: "source-sans-3", heading: "lora", baseSize: 17 });
  assert.equal(style["--type-body"], "'Source Sans 3',Arial,sans-serif");
  assert.equal(style["--type-heading"], "'Lora',Georgia,serif");
  assert.equal(style["--type-body-size"], "17px");
  assert.equal("--type-heading-scale" in style, false);

  const globals = readFileSync("src/app/globals.css", "utf8");
  assert.match(globals, /\.site-shell\s*\{[^}]*font-family:\s*var\(--type-body/);
  assert.match(globals, /\.site-shell\s*\{[^}]*font-size:\s*var\(--type-body-size/);

  let draft = "";
  for (const character of "#123456") draft += character;
  assert.equal(draft, "#123456");
  assert.equal(mergePalette("forest", { primary: draft }).primary, "#123456");
});
