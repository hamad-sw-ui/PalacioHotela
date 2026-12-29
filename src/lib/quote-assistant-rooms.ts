import type { CatalogItem } from "@/db/schema";

/** Reads requests that combine several room categories. */

const words: Record<string, number> = { un: 1, une: 1, one: 1, deux: 2, two: 2, trois: 3, three: 3, quatre: 4, four: 4, cinq: 5, five: 5, six: 6, sept: 7, seven: 7, huit: 8, eight: 8, neuf: 9, nine: 9, dix: 10, ten: 10, onze: 11, eleven: 11, douze: 12, twelve: 12, quinze: 15, fifteen: 15, vingt: 20, twenty: 20 };
const NUM = `(\\d{1,2}|${Object.keys(words).join("|")})`;
const toNumber = (value: string | undefined) => (value ? Number(value) || words[value] || 0 : 0);

function fold(value: string) {
  return (value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/œ/g, "oe").replace(/[’']/g, " ");
}
const stem = (word: string) => (word.length > 3 && /[sx]$/.test(word) ? word.slice(0, -1) : word);
const norm = (value: string) => fold(value).replace(/[^a-z0-9]+/g, " ").trim();
const ROOM = "(?:chambres?|suites?|rooms?|bedrooms?|studios?|bungalows?|appartements?|apartments?|villas?|lodges?)";
const KIND = "(?:types?|categories?|categorie|gammes?|classes?|standings?|niveaux|kinds?|sortes?|sorts?|modeles?|formules?)";
const VARIED = "(?:different\\w*|distinct\\w*|varie\\w*|divers\\w*|various|assorted)";
const NOT_ROOMS = "(?:personnes?|pers|participants?|invites?|adultes?|adults?|enfants?|children|kids|guests?|people|persons?|pax|nuits?|nuitees?|nights?|jours?|days?|lits?|beds?|semaines?|weeks?|janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre|january|february|march|april|may|june|july|august|september|october|november|december|h|heures?)";
const generic = new Set(["chambre", "suite", "room", "bedroom", "hotel", "palacio", "avec", "with", "pour", "the", "des", "les", "vue", "view", "grand", "grande", "petit", "petite"]);

export type NamedRoom = { item: CatalogItem; count: number; text: string };

function aliases(rooms: CatalogItem[]) {
  const perRoom = rooms.map((item) => {
    const full = [...new Set([norm(item.nameFr), norm(item.nameEn)].filter(Boolean))].map((name) => name.split(" ").map(stem).join(" "));
    const short = new Set<string>();
    for (const name of full) {
      const core = name.split(" ").filter((word) => word.length > 2 && !generic.has(word));
      if (core.length) short.add(core.join(" "));
    }
    return { item, full, short: [...short] };
  });
  const list: { item: CatalogItem; alias: string; full: boolean }[] = [];
  for (const entry of perRoom) {
    for (const alias of entry.full) list.push({ item: entry.item, alias, full: true });
    for (const alias of entry.short) {
      if (entry.full.includes(alias)) continue;
      const shared = perRoom.some((other) => other !== entry && (other.full.some((name) => ` ${name} `.includes(` ${alias} `))
        || [...(other.item.amenitiesFr || []), ...(other.item.amenitiesEn || [])].some((amenity) => ` ${norm(amenity).split(" ").map(stem).join(" ")} `.includes(` ${alias} `))));
      if (!shared) list.push({ item: entry.item, alias, full: false });
    }
  }
  return list.sort((a, b) => b.alias.length - a.alias.length);
}

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "2 standard, une junior et suite présidentielle x1" → one entry per named category. */
export function namedRoomMix(message: string, catalog: CatalogItem[]): NamedRoom[] {
  const rooms = catalog.filter((item) => item.category === "accommodation");
  if (rooms.length < 2) return [];
  // Keep clause boundaries as "|" so a count never jumps to the next category.
  let text = ` ${fold(message)
    .replace(/×/g, " x ")
    .replace(/(\d)\s*x\b/g, "$1 x ")
    .replace(/\bx\s*(\d)/g, " x $1")
    .replace(/(\d)[/.](\d)/g, "$1m$2")
    .replace(new RegExp(`:(?!\\s*${NUM}\\s*(?:x\\s*)?(?:$|[,;\\n.)]|et\\b|and\\b|pour\\b|for\\b|avec\\b|with\\b))`, "g"), " | ")
    .replace(/[,;.!?\n+&/]+/g, " | ")
    .replace(/[^a-z0-9|]+/g, " ")
    .replace(/\b(?:et|and|puis|ainsi qu(?:e)?|as well as|plus)\b/g, " | ")} `
    .replace(/\s+/g, " ");
  const stemmed = text.split(" ").map((word) => (word === "|" ? word : stem(word))).join(" ");
  // Stemming keeps word positions, so work on the stemmed copy with counts restored.
  const original = text.split(" ");
  text = stemmed.split(" ").map((word, index) => (words[original[index]] ? original[index] : word)).join(" ");

  type Hit = { item: CatalogItem; start: number; end: number; full: boolean };
  const hits: Hit[] = [];
  for (const { item, alias, full } of aliases(rooms)) {
    for (const match of text.matchAll(new RegExp(`(?<= )${escape(alias)}(?= )`, "g"))) {
      const start = match.index!;
      const end = start + alias.length;
      if (hits.some((hit) => start < hit.end && end > hit.start)) continue;
      hits.push({ item, start, end, full });
    }
  }
  hits.sort((a, b) => a.start - b.start);
  if (new Set(hits.map((hit) => hit.item.id)).size < 2) return [];

  const filler = `(?:(?:x|de|d|en|du|des|of|the|la|le|les|autre|other|more|type|categorie|category|kind|gamme|classe|class|${ROOM})\\s+)*`;
  const before = new RegExp(`(?:^|\\s)${NUM}\\s+${filler}$`);
  const after = new RegExp(`^\\s*(?:${ROOM}\\s+)?(?:x\\s*|nombre\\s*|quantite\\s*|qty\\s*)?${NUM}(?:\\s+x)?(?:\\s+${ROOM})?(?!\\s*${NOT_ROOMS}\\b)(?=\\s*(?:\\||$|${ROOM}|pour|for|avec|with|x))`);
  const clauseStart = (index: number) => Math.max(text.lastIndexOf("|", index) + 1, 0);
  const clauseEnd = (index: number) => { const at = text.indexOf("|", index); return at < 0 ? text.length : at; };

  const prefix = hits.map((hit, index) => {
    const from = Math.max(clauseStart(hit.start), index ? hits[index - 1].end : 0);
    const match = text.slice(from, hit.start).match(before);
    return match ? { count: toNumber(match[1]), at: from + match.index! } : undefined;
  });
  const suffix = hits.map((hit, index) => {
    const to = Math.min(clauseEnd(hit.end), hits[index + 1]?.start ?? text.length);
    return toNumber(text.slice(hit.end, to).match(after)?.[1]);
  });
  const usePrefix = Boolean(prefix[0]) || (!suffix[0] && prefix.some(Boolean));
  const counts = hits.map((_, index) => (usePrefix ? prefix[index]?.count || 0 : suffix[index]));

  const between = text.slice(hits[0].end, hits[hits.length - 1].start);
  if (/\b(?:ou|or|soit|either|plutot|rather|instead|au lieu|sinon|voire|idealement|ideally)\b/.test(between)) return [];
  if (hits.some((hit) => /\b(?:pas de|pas la|pas le|sans|sauf|except|without|no|ni)\s+(?:\w+\s+)?$/.test(text.slice(Math.max(0, hit.start - 24), hit.start)))) return [];
  const roomCue = new RegExp(`\\b${ROOM}\\b`).test(text);
  const allCounted = counts.every(Boolean);
  if (!hits.every((hit) => hit.full) && !allCounted && !roomCue) return [];
  if (!allCounted && !between.includes("|")) return [];

  const lead = text.slice(0, prefix[0]?.at ?? hits[0].start);
  const each = text.match(new RegExp(`${NUM}\\s+(?:${ROOM}\\s+)?(?:de |dans |pour |in |of )?(?:chaque|chacun\\w*|each)\\b`)) || text.match(new RegExp(`${NUM}\\s+(?:${ROOM}\\s+)?(?:chacun\\w*|each)\\b`));
  const total = toNumber(lead.match(new RegExp(`\\b${NUM}\\s+(?:\\w+\\s+)?${ROOM}\\b`))?.[1]);

  const merged = new Map<number, NamedRoom>();
  hits.forEach((hit, index) => {
    const from = Math.max(clauseStart(hit.start), index ? hits[index - 1].end : 0);
    const to = Math.min(clauseEnd(hit.end), hits[index + 1]?.start ?? text.length);
    const existing = merged.get(hit.item.id);
    if (existing) existing.count += counts[index];
    else merged.set(hit.item.id, { item: hit.item, count: counts[index], text: text.slice(from, to).trim() });
  });
  const mix = [...merged.values()];
  if (mix.every((entry) => !entry.count)) {
    if (each) for (const entry of mix) entry.count = toNumber(each[1]);
    else if (total >= mix.length) mix.forEach((entry, index) => { entry.count = Math.floor(total / mix.length) + (index < total % mix.length ? 1 : 0); });
  }
  return mix.map((entry) => ({ ...entry, count: Math.min(1000, entry.count || 1) }));
}

/** `kinds` is Infinity for "one of each"; `perKind` then fixes the count per category. */
export type RoomVariety = { kinds: number; total: number; perKind?: number; explicitKinds: boolean };

/** "trois chambres de trois types", "des chambres de catégories différentes", "one room of each type". */
export function roomVariety(message: string): RoomVariety | null {
  const text = norm(message);
  if (!new RegExp(`\\b${ROOM}\\b`).test(text) && !/\bhebergement/.test(text)) return null;
  if (/\b(?:meme|same)\s+(?:type|categorie|category|kind)\b/.test(text)) return null;
  const link = "(?:de |d |en |dans |sur |in |of |from |parmi )?";
  const each = text.match(new RegExp(`(?:\\b${NUM}\\s+)?(?:${ROOM}\\s+)?(?:de |dans |pour |par |in |of |from )(?:chaque|each|every|tou(?:s|tes) les|all(?: the)?)\\s+(?:${KIND})`)) || text.match(new RegExp(`\\b${NUM}\\s+(?:${ROOM}\\s+)?(?:par|per)\\s+${KIND}`));
  if (each) return { kinds: Infinity, total: 0, perKind: toNumber(each[1]) || 1, explicitKinds: false };

  const counted = text.match(new RegExp(`\\b${NUM}\\s+(?:${VARIED}\\s+)?(?:types?|categories?|gammes?|kinds?|classes?|standings?|modeles?)\\b`));
  const varied = new RegExp(`\\b${KIND}\\s+(?:de\\s+${ROOM}\\s+)?${VARIED}\\b|\\b${VARIED}\\s+(?:${KIND}|${ROOM})\\b|\\b${ROOM}\\s+(?:toutes?\\s+|tous\\s+|all\\s+)?${VARIED}\\b|\\b(?:plusieurs|several|multiple|mix de|melange de|mix of|panachage)\\s+(?:de\\s+)?${KIND}\\b|\\b${ROOM}\\s+${link}${KIND}\\s+${VARIED}`).test(text);
  const kinds = counted ? toNumber(counted[1]) : 0;
  if (kinds < 2 && !varied) return null;
  const roomsMatch = text.match(new RegExp(`\\b${NUM}\\s+(?:${VARIED}\\s+)?${ROOM}\\b`));
  const total = toNumber(roomsMatch?.[1]);
  if (kinds < 2 && total === 1) return null;
  const wantedKinds = kinds >= 2 ? kinds : total || 3;
  return { kinds: wantedKinds, total: Math.max(total, wantedKinds), explicitKinds: kinds >= 2 };
}
