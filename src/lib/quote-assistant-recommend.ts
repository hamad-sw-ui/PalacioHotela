import type { CatalogItem } from "@/db/schema";
import { normalizeCatalogFeatures } from "@/lib/catalog-features";
import { formatXaf } from "@/lib/format";
import { quoteLineTotal } from "@/lib/quote-pricing";
import { namedRoomMix, roomVariety } from "@/lib/quote-assistant-rooms";
import type { QuoteAssistantLine, QuoteAssistantProposalLine, QuoteAssistantResult } from "@/lib/quote-assistant-schema";

type Category = QuoteAssistantLine["category"];
type Locale = "fr" | "en";

/** Same ceiling as the public quote API. */
export const MAX_QUOTE_QUANTITY = 50;
const MAX_ALTERNATIVES = 3;

export function foldText(value: string) {
  return (value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/œ/g, "oe").replace(/æ/g, "ae").replace(/wi[\s-]?fi/g, "wifi");
}

function phrase(value: string) {
  return foldText(value).replace(/[^a-z0-9]+/g, " ").trim();
}

function stem(token: string) {
  return token.length > 3 && /[sx]$/.test(token) ? token.slice(0, -1) : token;
}

// Words that describe the same need, in French and English, share one concept.
const conceptGroups: Record<string, string[]> = {
  terrace: ["terrasse", "terrace", "patio", "rooftop"],
  balcony: ["balcon", "balcony", "veranda"],
  garden: ["jardin", "garden", "verdure", "greenery"],
  view: ["vue", "view"],
  pool: ["piscine", "pool"],
  lounge: ["salon", "lounge", "living"],
  aircon: ["climatisation", "climatise", "climatisee", "clim", "conditioning", "conditioned"],
  bath: ["baignoire", "bathtub", "bath", "jacuzzi"],
  bathroom: ["bain", "bathroom"],
  spacious: ["spacieux", "spacieuse", "spacious", "genereux", "genereuse", "grand", "grande", "large"],
  quiet: ["calme", "calm", "quiet", "tranquille", "paisible"],
  presidential: ["presidentiel", "presidentielle", "presidential"],
  family: ["famille", "familial", "familiale", "family"],
  breakfast: ["breakfast"],
  wellness: ["spa", "massage", "wellness", "bienetre", "soin", "treatment", "detente", "detendre", "relaxer", "relaxation", "relax", "sauna", "hammam", "massotherapie"],
  tour: ["escapade", "excursion", "visite", "visiter", "tour", "tourisme", "touristique", "sightseeing", "discover", "decouverte", "decouvrir", "balade", "guided", "guidee"],
  transfer: ["transfert", "transfer", "navette", "shuttle", "chauffeur", "driver", "taxi"],
  concierge: ["conciergerie", "concierge"],
  projector: ["projecteur", "videoprojecteur", "projector", "ecran", "screen"],
  sound: ["sonorisation", "sono", "sound"],
  decor: ["decoration", "decor"],
  catering: ["traiteur", "catering"],
  tasting: ["degustation", "tasting"],
  local: ["local", "locale", "camerounais", "camerounaise", "cameroonian", "africain", "africaine", "african"],
  laundry: ["blanchisserie", "pressing", "laundry"],
  gym: ["gym", "fitness", "musculation"],
};
const concepts = new Map<string, string>();
for (const [concept, words] of Object.entries(conceptGroups)) for (const word of words) concepts.set(stem(word), concept);

const stopWords = new Set(`
a au aux avec ce ces cet cette chez d dans de des du elle en et il ils je j l la le les leur leurs ma mais me mes moi mon ne nos notre nous on ou par pas pour qu que qui sa sans se ses son sur ta te tes toi ton tu un une vos votre vous y
ai as avons avez ont est sont sera serons serait etre avoir fait faire faut faudrait veux veut voulons veulent voudrais voudrions voudriez aimerais aimerions aime souhaite souhaitons souhaiterais souhaiterions desire desirons cherche cherchons recherche recherchons besoin besoin prevoir prevois prevoyons organiser organise organisons reserver reserve reservation reserver proposez proposer proposition propose offre offres devis demande prix tarif budget cout coute environ maximum max minimum possible svp merci bonjour bonsoir salut plait plaît aussi ainsi puis ensuite tres plus moins bien tout tous toute toutes quelque quelques autre autres comme entre vers pendant durant chaque
the an and or of for to in on at by from with without is are be was we i my our me us you your it this that these those would like want need looking look please hello hi thanks thank book booking reserve get have has some any can could should will also then about around quote request offer best good nice
chambre room bedroom hebergement accommodation lodging logement loger sejour stay nuit nuitee night hotel palacio dormir sleep
salle hall venue lieu place espace space area lieu evenement event fete reception
restaurant restauration dining repas meal manger eat dejeuner lunch diner dinner table couvert couverts
service prestation loisir leisure activite activity option
personne participant invite guest people pax adulte adult couple groupe group
deux trois quatre cinq six sept huit neuf dix one two three four five six seven eight nine ten
janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre january february march april may june july august september october november december
lundi mardi mercredi jeudi vendredi samedi dimanche monday tuesday wednesday thursday friday saturday sunday semaine week weekend end prochain prochaine next demain tomorrow jour day soir soiree evening matin morning midi
xaf fcfa cfa franc euro prive privee private inclus incluse included mesure sur
cher chere cheap cheapest affordable economique abordable luxe luxueux luxueuse luxury luxurious meilleur meilleure gamme haut
`.split(/\s+/).filter(Boolean).map(stem));

function prepare(value: string) {
  return phrase(value)
    .replace(/\bpetit dejeuners?\b/g, "breakfast")
    .replace(/\bbien etre\b/g, "bienetre")
    .replace(/\b(room service|service en chambre|service de chambre)\b/g, "roomservice")
    .replace(/\bweek end\b/g, "weekend")
    .replace(/\b(sans|without|no|pas de|pas d)\s+(?:de |d |la |le |les |a |the )?[a-z0-9]+/g, " ");
}

function tokens(value: string) {
  const out = new Set<string>();
  for (const word of prepare(value).split(" ")) {
    if (word.length < 3 || /^\d+$/.test(word)) continue;
    const stemmed = stem(word);
    if (stopWords.has(stemmed)) continue;
    out.add(concepts.get(stemmed) || stemmed);
  }
  return out;
}

function amenities(item: CatalogItem) {
  const list = (value: unknown) => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "") : []);
  return { fr: list(item.amenitiesFr), en: list(item.amenitiesEn) };
}

/** Amenities and characteristics sent to the model. */
export function catalogHighlights(item: CatalogItem, locale: Locale) {
  const { fr, en } = amenities(item);
  const features = normalizeCatalogFeatures(item.features);
  return {
    amenities: (locale === "en" && en.length ? en : fr).slice(0, 12),
    features: features.map((feature) => `${locale === "en" ? feature.labelEn : feature.labelFr}: ${feature.value}`),
  };
}

type Profile = { name: Set<string>; perks: Set<string>; text: Set<string>; phrases: string[] };

function profile(item: CatalogItem): Profile {
  const { fr, en } = amenities(item);
  const features = normalizeCatalogFeatures(item.features).map((feature) => `${feature.labelFr} ${feature.labelEn} ${feature.value}`);
  return {
    name: tokens(`${item.nameFr} ${item.nameEn}`),
    perks: tokens([...fr, ...en, ...features].join(" ")),
    text: tokens(`${item.descriptionFr || ""} ${item.descriptionEn || ""}`),
    phrases: [...new Set([phrase(item.nameFr), phrase(item.nameEn)].filter((name) => name.length >= 4))],
  };
}

function stemmedPhrase(value: string) {
  return phrase(value).split(" ").map(stem).join(" ");
}

export function mentionsItem(message: string, item: CatalogItem) {
  const haystack = ` ${stemmedPhrase(message)} `;
  return profile(item).phrases.some((name) => haystack.includes(` ${stemmedPhrase(name)} `));
}

const categoryCues: Record<Category, RegExp> = {
  accommodation: /\b(chambres?|suites?|heberg\w*|rooms?|bedrooms?|stay|sejour\w*|nuits?|nuitees?|nights?|logements?|loger|dormir|sleep|accommodation|lodging)\b/,
  event_hall: /\b(salles?|mariage|wedding|hall|venue|reception|celebr\w*|confer\w*|semin\w*|meeting|reunion|evenement|event|fete|gala|anniversaire|birthday|cocktail|banquet)\b/,
  conference_room: /\b(salles?|confer\w*|semin\w*|meeting|reunion|atelier|workshop|formation)\b/,
  restaurant: /\b(restaur\w*|repas|meals?|dejeuner|lunch|diner|dinner|breakfast|collation|snacks?|menus?|buffet|brunch|manger|dining|couverts?|cafe)\b/,
  service: /\b(spa|massage\w*|wellness|bien etre|loisirs?|activit\w*|services?|concierg\w*|transfer\w*|navette|shuttle|excursions?|escapades?|visites?|tours?|soins?|detente)\b/,
};

/** The part of the request that talks about this category, so "room with terrace, and dinner" stays scoped. */
function scopedText(message: string, category: Category, catalog: CatalogItem[]) {
  const clauses = foldText(message).split(/[,;.!?\n]+|\s(?:et|and|puis|ainsi que|plus|mais|but)\s/).map((clause) => clause.trim()).filter(Boolean);
  if (clauses.length < 2) return message;
  const same = (a: string, b: string) => a === b || (["event_hall", "conference_room"].includes(a) && ["event_hall", "conference_room"].includes(b));
  const kept: string[] = [];
  let current: string | null = null;
  let found = false;
  for (const clause of clauses) {
    const named = catalog.find((item) => mentionsItem(clause, item));
    const cleaned = phrase(clause).replace(/\bsalles? de bains?\b/g, "bain").replace(/\b(meeting|conference|event|dining) rooms?\b/g, "$1 hall");
    const cued = named?.category || (Object.keys(categoryCues) as Category[]).find((key) => categoryCues[key].test(cleaned));
    if (cued) current = cued;
    if (current && same(current, category)) { kept.push(clause); found = true; }
  }
  return found ? kept.join(", ") : message;
}

const countWords: Record<string, number> = { un: 1, une: 1, one: 1, deux: 2, two: 2, trois: 3, three: 3, quatre: 4, four: 4, cinq: 5, five: 5, six: 6, sept: 7, seven: 7, huit: 8, eight: 8, neuf: 9, nine: 9, dix: 10, ten: 10 };

/** A room count the visitor stated on purpose. "une chambre" alone stays flexible. */
export function explicitRoomCount(text: string) {
  const match = phrase(text).match(/\b(\d{1,3}|deux|two|trois|three|quatre|four|cinq|five|six|sept|seven|huit|eight|neuf|nine|dix|ten)\s+(?:[a-z]+\s+)?(?:chambres?|suites?|rooms?|bedrooms?)\b/);
  if (!match) return undefined;
  if (/\b(?:personnes?|guests?|people|nuits?|nights?|jours?|days?|de|for|pour|and|et)\s+(?:chambres?|suites?|rooms?|bedrooms?)$/.test(match[0])) return undefined;
  return Number(match[1]) || countWords[match[1]];
}

export function countBeforeItem(text: string, item: CatalogItem) {
  const haystack = stemmedPhrase(text);
  for (const name of profile(item).phrases) {
    const index = haystack.indexOf(stemmedPhrase(name));
    if (index < 0) continue;
    const before = haystack.slice(0, index).trim().split(" ").pop() || "";
    const count = Number(before) || countWords[before];
    if (count) return count;
  }
  return undefined;
}

/** `itemId` pins the category; `fixed` marks a computed share of a larger request. */
export type RoomGroup = { text: string; count: number; perRoom?: number; occupants?: number; itemId?: number; fixed?: boolean };

const COUNT = "(\\d{1,2}|une?|an?|another|one|deux|two|trois|three|quatre|four|cinq|five|six|sept|seven|huit|eight|neuf|nine|dix|ten)";
const GUESTS = "(?:personnes?|pers|participants?|invites?|adultes?|adults?|guests?|people|persons?|pax)";
const countOf = (word: string) => Number(word) || countWords[word] || 1;
const roomHead = new RegExp(`\\b${COUNT}\\s+(?:(?:autres?|other|more)\\s+)?(?:(?!(?:de|d|of|for|pour|with|avec|en|in|et|and|meeting|conference|event|dining|function|banquet|nuits?|nights?|jours?|days?|${GUESTS.slice(3, -1)})\\b)[a-z]+\\s+)?(?:chambres?|suites?|rooms?|bedrooms?|studios?|bungalows?)\\b`);
const otherHead = /\b(?:(?:l|les|the)\s+)?(?:autres?|others?|another|secondes?|deuxiemes?|second|premieres?|first)\s+(?:(?:chambres?|suites?|rooms?|ones?)\s+)?(?=(?:avec|with|pour|for|sans|without|moins|pas|plus|en|a|de|la|le|the|is|est|soit|being|ayant)\b)/;
const bareHead = new RegExp(`^(?:(?:et|and|puis|then|dont|including)\\s+)?(?:l\\s+)?${COUNT}\\s+(?:(?:autres?|other|more|ones?)\\s+)*(?=(?:avec|with|pour|for|sans|without|moins|pas|plus|en|ayant|disposant|that|qui|overlooking)\\b)`);
const cheapestHead = /^(?:(?:et|and|puis|then)\s+)?(?:la|the)\s+(?:moins|plus|cheapest|most|least)\b/;

function occupantsIn(text: string) {
  const match = phrase(text).match(new RegExp(`\\b${COUNT}\\s+${GUESTS}\\b`));
  return match ? countOf(match[1]) : undefined;
}

function withOccupants(group: RoomGroup): RoomGroup {
  const stated = occupantsIn(group.text);
  if (!stated) return group;
  const folded = phrase(group.text);
  const each = /\b(chacune?s?|each|apiece|par chambre|per room|a piece)\b/.test(folded);
  // "2 chambres pour 2 personnes" reads per room; "3 chambres pour 6 personnes" reads as a total.
  const perRoom = group.count === 1 || each || stated < group.count || stated <= 2 ? stated : Math.ceil(stated / group.count);
  const occupants = group.count > 1 && !each && stated > 2 && stated >= group.count ? stated : perRoom * group.count;
  return { ...group, perRoom, occupants };
}

function criteriaKey(text: string, rooms: CatalogItem[]) {
  const named = rooms.find((item) => mentionsItem(text, item));
  const known = [...tokens(text)].filter((token) => rooms.some((item) => itemOffers(item, token))).sort();
  return `${named?.id || ""}|${priceIntent(text) || ""}|${known.join(",")}|${occupantsIn(text) || ""}`;
}

/**
 * Splits "une chambre avec terrasse et deux chambres économiques" into one group per kind of room.
 * Returns no groups unless at least two groups ask for different things.
 */
export function splitRoomRequest(message: string, catalog: CatalogItem[]): { groups: RoomGroup[]; outsidePeople?: number } {
  const none = { groups: [] as RoomGroup[] };
  const rooms = catalog.filter((item) => item.category === "accommodation");
  if (!rooms.length) return none;
  const segments = message
    .split(/[,;:.!?\n+&]+|\s+ainsi qu['’]|\s+(?:et|and|puis|ainsi que|as well as|plus|dont|including|of which)\s+/i)
    .map((segment) => segment?.trim())
    .filter((segment): segment is string => Boolean(segment));
  if (segments.length < 2) return none;
  const groups: RoomGroup[] = [];
  let outside = "";
  let open = false;
  let additive = false;
  const whole = foldText(message);
  for (const segment of segments) {
    const at = whole.indexOf(foldText(segment));
    const joined = at > 0 && /(?:\b(?:et|and|puis|ainsi que|as well as|plus|dont|including|of which)|ainsi qu['’]|[;:\n+&])\s*$/.test(whole.slice(0, at));
    const folded = phrase(segment).replace(/\b(meeting|conference|event|dining|function|banquet) rooms?\b/g, "$1 hall").replace(/\bsalles? de bains?\b/g, "bain").replace(/\b(room service|service en chambre|service de chambre)\b/g, "roomservice");
    const named = catalog.find((item) => mentionsItem(segment, item));
    const head = folded.match(roomHead);
    let count: number | undefined;
    let lead = "";
    if (head) {
      count = countOf(head[1]);
      const index = segment.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").search(new RegExp(`\\b${head[1]}\\b`));
      if (index > 0) lead = segment.slice(0, index);
    } else if (named?.category === "accommodation") {
      count = countBeforeItem(segment, named) || 1;
    } else if (groups.length && open && !named) {
      const bare = folded.match(bareHead);
      const other = folded.match(otherHead);
      if (bare) count = countOf(bare[1]);
      else if (other && (other.index || 0) < 12) count = 1;
      else if (cheapestHead.test(folded) && priceIntent(folded)) count = 1;
      else {
        const adjective = folded.match(new RegExp(`^${COUNT}\\s+([a-z]+)`));
        if (adjective && (priceIntent(folded) || [...tokens(adjective[1])].some((token) => rooms.some((item) => itemOffers(item, token)))) && !new RegExp(`^${COUNT}\\s+${GUESTS}\\b`).test(folded)) count = countOf(adjective[1]);
      }
    }
    if (count && groups.length && /\b(idealement|ideally|preference|preferably|plutot|rather|ou|or|sinon|voire|soit|c est a dire|i e|par exemple|for example|si possible|if possible|eventuellement|maybe|peut etre)\b/.test(phrase(lead || ""))) return none;
    if (count) {
      if (groups.length && (joined || !head || /\b(autres?|other|another|second|deuxieme|seconde)\b/.test(head[0]))) additive = true;
      if (lead) outside += ` ${lead}`;
      groups.push({ text: lead ? segment.slice(lead.length) : segment, count });
      open = true;
      continue;
    }
    const elsewhere = named ? named.category !== "accommodation" : (["event_hall", "conference_room", "restaurant", "service"] as Category[]).some((key) => categoryCues[key].test(folded));
    if (elsewhere) open = false;
    if (open) groups[groups.length - 1].text += `, ${segment}`;
    else outside += ` ${segment}`;
  }
  // "Trois chambres : une avec terrasse, ..." announces the total before detailing it.
  if (groups.length > 2 && groups[0].count > 1) {
    const rest = groups.slice(1);
    const restCount = rest.reduce((sum, group) => sum + group.count, 0);
    const header = criteriaKey(groups[0].text, rooms).split("|").slice(0, 3).join("") === "";
    if (header && restCount === groups[0].count) outside += ` ${groups.shift()!.text}`;
  }
  if (groups.length > 1 && groups[0].count > 1 && /\s(?:dont|including|of which)\s/i.test(message)) {
    const restCount = groups.slice(1).reduce((sum, group) => sum + group.count, 0);
    if (restCount < groups[0].count) groups[0] = { ...groups[0], count: groups[0].count - restCount };
  }
  // "une chambre, une suite avec terrasse" restates one wish; lists use "et" somewhere.
  if (!additive && groups.length > 1 && /\s(?:et|and)\s/.test(whole.slice(whole.indexOf(foldText(groups[1].text.split(", ")[0]))))) additive = true;
  if (!additive || groups.length < 2 || groups.length > 10) return none;
  const keys = groups.map((group) => criteriaKey(group.text, rooms));
  if (new Set(keys).size < 2) return none;
  return { groups: groups.map(withOccupants), outsidePeople: occupantsIn(outside) };
}

/** Total guests across room groups, when every group states its occupants. */
export function roomGroupsPeople(split: { groups: RoomGroup[]; outsidePeople?: number }) {
  if (split.outsidePeople || split.groups.length < 2 || split.groups.some((group) => !group.occupants)) return undefined;
  return Math.min(1000, split.groups.reduce((sum, group) => sum + (group.occupants || 0), 0));
}

const specificServices = ["wellness", "tour", "transfer", "concierge", "laundry", "gym"];

export function serviceConcepts(text: string) {
  return [...tokens(text)].filter((token) => specificServices.includes(token));
}

export function itemOffers(item: CatalogItem, concept: string) {
  const p = profile(item);
  return p.name.has(concept) || p.perks.has(concept) || p.text.has(concept);
}

function priceIntent(text: string): "low" | "high" | null {
  const folded = phrase(text);
  if (/\b(moins chere?s?|pas chere?s?|bon marche|economiques?|abordables?|petit budget|cheap\w*|affordable|inexpensive|budget friendly|lowest price)\b/.test(folded)) return "low";
  if (/\b(luxe|luxueu\w*|luxur\w*|haut de gamme|prestigi\w*|meilleure?s?|best|vip|plus belle|plus chere?s?|premium)\b/.test(folded)) return "high";
  return null;
}

const isSpace = (category: string) => category === "accommodation" || category === "event_hall" || category === "conference_room";
/** A restaurant sold as a single venue rather than per cover. */
const isVenueDining = (item: CatalogItem) => item.category === "restaurant" && item.pricingUnit !== "person" && item.inventory <= 1;

type Context = {
  message: string;
  locale: Locale;
  catalog: CatalogItem[];
  people?: number | null;
  budget?: number | null;
  checkIn?: string | null;
  checkOut?: string | null;
  /** Live remaining units for the requested window, when known. */
  availability?: Record<number, number> | null;
  source: "local" | "ai";
  /** True when the visitor typed the guest count in the form. */
  peopleFromForm?: boolean;
};

/** Pairs each room line with the part of the request that describes it. */
function pairRoomGroups(lines: QuoteAssistantLine[], groups: RoomGroup[], catalog: CatalogItem[]) {
  const pairs = new Map<number, RoomGroup>();
  const rooms = catalog.filter((item) => item.category === "accommodation");
  const indexes = lines.flatMap((line, index) => (line.category === "accommodation" ? [index] : []));
  if (!groups.length || indexes.length !== groups.length) return pairs;
  const scored = indexes.flatMap((index, order) => groups.map((group, slot) => {
    const line = lines[index];
    const label = tokens(line.requestedLabel);
    const shared = [...tokens(group.text)].filter((token) => label.has(token)).length;
    const intent = priceIntent(group.text);
    const item = rooms.find((entry) => entry.id === line.catalogItemId);
    const score = shared * 3 + (intent && intent === priceIntent(line.requestedLabel) ? 4 : 0) + (item && mentionsItem(group.text, item) ? 6 : 0) + (line.quantity === group.count ? 2 : 0) + (order === slot ? 1 : 0);
    return { index, slot, score };
  })).sort((a, b) => b.score - a.score);
  const taken = new Set<number>();
  for (const { index, slot } of scored) {
    if (pairs.has(index) || taken.has(slot)) continue;
    pairs.set(index, groups[slot]);
    taken.add(slot);
  }
  return pairs;
}

const limitOf = (candidate: { stock: number }) => Math.min(MAX_QUOTE_QUANTITY, candidate.stock);

/** Spreads `total` rooms over the given categories, one at a time, within stock. */
function spread(candidates: Candidate[], total: number) {
  const shares = candidates.map(() => 0);
  let left = total;
  while (left > 0) {
    let moved = false;
    candidates.forEach((candidate, index) => {
      if (left > 0 && shares[index] < limitOf(candidate)) { shares[index] += 1; left -= 1; moved = true; }
    });
    if (!moved) break;
  }
  return shares;
}

type Candidate = { item: CatalogItem; named: boolean; relevance: number; strong: number; quantity: number; wanted: number; stock: number; fits: boolean; cost: number; inBudget: boolean; roomy: boolean; matched: string[]; guests?: number };

function stockOf(item: CatalogItem, context: Context, used: Map<number, number>) {
  const live = context.availability?.[item.id];
  const base = live ?? (Number.isFinite(item.inventory) ? item.inventory : MAX_QUOTE_QUANTITY);
  return Math.max(0, base - (used.get(item.id) || 0));
}

function lineCost(item: CatalogItem, line: QuoteAssistantLine, quantity: number, context: Context) {
  return quoteLineTotal({ type: item.category as Category, price: item.price, quantity, check_in: context.checkIn || undefined, check_out: context.checkOut || undefined, dates: line.dates, order_dates: line.dates, meal_types: line.mealTypes });
}

function reasonFor(item: CatalogItem, candidates: string[], locale: Locale) {
  // The kind of room itself ("suite") explains nothing to the visitor.
  const own = tokens(`${item.nameFr} ${item.nameEn}`);
  const matched = candidates.filter((token) => token !== "suite" && !own.has(token));
  if (!matched.length) return undefined;
  const { fr, en } = amenities(item);
  const hits = (value: string) => [...tokens(value)].some((token) => matched.includes(token));
  const labels: string[] = [];
  const count = Math.max(fr.length, en.length);
  for (let index = 0; index < count; index += 1) {
    if (hits(`${fr[index] || ""} ${en[index] || ""}`)) labels.push((locale === "en" ? en[index] || fr[index] : fr[index] || en[index]).trim());
  }
  if (!labels.length) for (const feature of normalizeCatalogFeatures(item.features)) if (hits(`${feature.labelFr} ${feature.labelEn}`)) labels.push(locale === "en" ? feature.labelEn : feature.labelFr);
  return labels.length ? [...new Set(labels)].slice(0, 2).join(", ") : undefined;
}

type Intent = "low" | "high" | null;

function rank(line: QuoteAssistantLine, pool: CatalogItem[], text: string, context: Context, options: { used: Map<number, number>; sizeRooms: boolean; budgetLeft?: number; intent: Intent; perRoom?: number; ignorePeople?: boolean }): Candidate[] {
  const wantedTokens = [...tokens(text)];
  const profiles = pool.map(profile);
  const weight = (p: Profile, token: string) => (p.name.has(token) ? 8 : p.perks.has(token) ? 5 : p.text.has(token) ? 1.5 : 0);
  // A feature every candidate shares cannot tell them apart.
  const useful = wantedTokens.filter((token) => {
    // Wi-Fi and similar basics say nothing about where to eat.
    if (line.category === "restaurant" && ["wifi", "aircon"].includes(token)) return false;
    const holders = profiles.filter((p) => weight(p, token) > 0).length;
    return holders > 0 && (pool.length === 1 || holders < pool.length);
  });
  const { intent } = options;
  const live = Boolean(context.availability);
  const ranked = pool.map((item, index): Candidate => {
    const p = profiles[index];
    const matched = useful.filter((token) => weight(p, token) > 0);
    const relevance = matched.reduce((sum, token) => sum + weight(p, token), 0);
    const strong = matched.reduce((sum, token) => sum + (weight(p, token) >= 5 ? weight(p, token) : 0), 0);
    const capacity = Math.max(1, item.capacity || 1);
    let wanted = Math.max(1, line.quantity);
    if (isVenueDining(item)) wanted = 1;
    else if (item.category === "restaurant" && line.quantity === 1 && context.people) wanted = context.people;
    else if (item.category === "accommodation" && options.sizeRooms && context.people) wanted = Math.ceil(context.people / capacity);
    const stock = stockOf(item, context, options.used);
    const ceiling = live && stock > 0 ? Math.min(MAX_QUOTE_QUANTITY, stock) : MAX_QUOTE_QUANTITY;
    const quantity = Math.min(wanted, ceiling);
    const cost = lineCost(item, line, quantity, context);
    const roomy = options.perRoom ? capacity >= options.perRoom : options.ignorePeople || !context.people || !isSpace(item.category) || (item.category === "accommodation" ? capacity * Math.max(1, options.sizeRooms ? 1 : wanted) >= context.people : capacity * wanted >= context.people);
    return { item, named: mentionsItem(text, item), relevance, strong, quantity, wanted, stock, fits: stock >= Math.min(wanted, MAX_QUOTE_QUANTITY), cost, inBudget: options.budgetLeft === undefined || cost <= options.budgetLeft, roomy, matched, guests: options.perRoom ? options.perRoom * wanted : undefined };
  });
  const flag = (value: boolean) => (value ? 1 : 0);
  return ranked.sort((a, b) =>
    flag(b.stock > 0) - flag(a.stock > 0)
    || flag(b.named) - flag(a.named)
    || flag(b.fits) - flag(a.fits)
    || (options.perRoom ? flag(b.roomy) - flag(a.roomy) : 0)
    || (intent === "low" ? flag(b.item.price > 0) - flag(a.item.price > 0) : 0)
    || (intent === "low" && !b.strong && !a.strong ? flag(b.roomy) - flag(a.roomy) || a.cost - b.cost : 0)
    || b.relevance - a.relevance
    || flag(b.inBudget) - flag(a.inBudget)
    || (intent === "high" ? b.item.price - a.item.price : intent === "low" ? a.cost - b.cost : 0)
    || flag(b.item.price > 0) - flag(a.item.price > 0)
    || (!a.inBudget && !b.inBudget ? a.cost - b.cost : 0)
    || flag(b.roomy) - flag(a.roomy)
    || flag(Boolean(b.item.featured)) - flag(Boolean(a.item.featured))
    || a.cost - b.cost
    || a.item.id - b.item.id);
}

const categoryNames: Record<Category, [string, string]> = {
  accommodation: ["hébergement", "accommodation"],
  conference_room: ["salle de réunion", "meeting room"],
  event_hall: ["salle de réception", "event venue"],
  service: ["service", "service"],
  restaurant: ["restauration", "dining"],
};

function itemName(item: CatalogItem, locale: Locale) {
  return ((locale === "en" ? item.nameEn : item.nameFr) || item.nameFr).trim();
}

/** Conference rooms are hidden on the public site: fall back to the other kind of venue. */
export function resolveCategory(category: Category, catalog: CatalogItem[]): Category {
  if (catalog.some((item) => item.category === category)) return category;
  const sibling = category === "conference_room" ? "event_hall" : category === "event_hall" ? "conference_room" : null;
  return sibling && catalog.some((item) => item.category === sibling) ? sibling : category;
}

export function unrecognizedRequestMessage(locale: Locale) {
  return locale === "en"
    ? "We could not prepare a proposal from this description. Mention a room, a venue, a meal or a service, or browse the catalog."
    : "Nous n’avons pas pu préparer de proposition à partir de cette description. Indiquez une chambre, une salle, un repas ou un service, ou parcourez le catalogue.";
}

/** Turns every recognized need into a concrete catalog proposal with swap-in alternatives. */
export function recommendQuoteLines(result: QuoteAssistantResult, input: Context): QuoteAssistantResult {
  const { locale, catalog, message } = input;
  const split = splitRoomRequest(message, catalog);
  const groupPeople = roomGroupsPeople(split);
  const context: Context = groupPeople ? { ...input, people: groupPeople } : input;
  const say = (fr: string, en: string) => (locale === "en" ? en : fr);
  const notes: string[] = [];
  const warnings: string[] = [];
  const used = new Map<number, number>();
  const lines: QuoteAssistantProposalLine[] = [];
  const budget = context.budget && context.budget > 0 ? context.budget : undefined;
  let spent = 0;

  let prepared = result.lines.map((line) => {
    const chosen = line.catalogItemId ? catalog.find((item) => item.id === line.catalogItemId) : undefined;
    const category = resolveCategory(line.category, catalog);
    // A valid id from another category is trusted only when nothing exists in the stated one.
    if (chosen && chosen.category !== category && !catalog.some((item) => item.category === category) && chosen.category in categoryNames) return { ...line, category: chosen.category as Category };
    return { ...line, category, catalogItemId: chosen && chosen.category === category ? chosen.id : undefined };
  });
  const roomLines = prepared.filter((line) => line.category === "accommodation");
  const rooms = catalog.filter((item) => item.category === "accommodation");
  const replaceRooms = (plan: RoomGroup[]) => {
    const base: QuoteAssistantLine = roomLines[0] || { requestedLabel: "chambres", category: "accommodation", quantity: 1, confidence: 0.8 };
    const expanded = plan.map((group): QuoteAssistantLine => ({ ...base, requestedLabel: group.text.slice(0, 200) || "chambre", quantity: group.count, catalogItemId: group.itemId }));
    prepared = roomLines.length ? prepared.flatMap((line) => (line === roomLines[0] ? expanded : line.category === "accommodation" ? [] : [line])) : [...expanded, ...prepared];
  };
  const roomText = scopedText(message, "accommodation", catalog);
  const mix = namedRoomMix(message, catalog);
  // A split that also holds unnamed rooms ("2 standard et une chambre avec terrasse") stays in charge.
  const detailed = split.groups.filter((group, index) => !(index === 0 && split.groups.length > 2 && criteriaKey(group.text, rooms).startsWith("|||")));
  const mixCovers = mix.length >= 2 && mix.length >= detailed.length;
  const variety = !mix.length && !split.groups.length && rooms.length > 1 ? roomVariety(roomText) : null;
  let plan: RoomGroup[] | null = null;

  if (mixCovers) {
    plan = mix.map(({ item, count, text }) => {
      const known = split.groups.find((group) => mentionsItem(group.text, item));
      const detail = known ? { ...known } : withOccupants({ text, count });
      // The category name alone is the criterion; its words must not pull toward another room.
      return { ...detail, text: item.nameFr, count, itemId: item.id, fixed: true };
    });
  } else if (variety && roomLines.length) {
    const base: QuoteAssistantLine = { ...roomLines[0], quantity: 1 };
    const preferred = new Set(roomLines.map((line) => line.catalogItemId));
    const ranked = rank(base, rooms, roomText, context, { used, sizeRooms: false, intent: priceIntent(roomText), ignorePeople: true, budgetLeft: budget })
      .filter((candidate) => candidate.stock > 0);
    const order = [...ranked].sort((a, b) => Number(b.strong > 0) - Number(a.strong > 0) || (priceIntent(roomText) ? 0 : Number(preferred.has(b.item.id)) - Number(preferred.has(a.item.id))));
    const chosen = order.slice(0, Math.min(variety.kinds, variety.perKind ? 10 : variety.total));
    if (chosen.length) {
      const proposed = chosen.map((candidate) => roomLines.filter((line) => line.catalogItemId === candidate.item.id).reduce((sum, line) => sum + line.quantity, 0));
      const keepProposed = context.source === "ai" && proposed.every((share, index) => share > 0 && share <= limitOf(chosen[index])) && proposed.reduce((sum, share) => sum + share, 0) === variety.total;
      const shares = variety.perKind ? chosen.map((candidate) => Math.min(variety.perKind!, limitOf(candidate))) : keepProposed ? proposed : spread(chosen, variety.total);
      let left = variety.perKind ? 0 : variety.total - shares.reduce((sum, share) => sum + share, 0);
      const extra = order.slice(chosen.length);
      const extraShares = spread(extra, left);
      left -= extraShares.reduce((sum, share) => sum + share, 0);
      plan = [...chosen, ...extra].map((candidate, index) => ({ text: roomText, count: [...shares, ...extraShares][index], itemId: candidate.item.id, fixed: true })).filter((group) => group.count > 0);
      if (variety.explicitKinds && chosen.length < variety.kinds) warnings.push(say(`Seules ${chosen.length} catégories de chambres sont disponibles sur les ${variety.kinds} demandées.`, `Only ${chosen.length} of the ${variety.kinds} requested room categories are available.`));
      if (left > 0) warnings.push(say(`Il manque ${left} chambre${left > 1 ? "s" : ""} pour atteindre le nombre demandé.`, `${left} more room${left > 1 ? "s are" : " is"} needed to reach the requested number.`));
      const partial = chosen[0].strong > 0 ? chosen.filter((candidate) => candidate.strong === 0) : [];
      const wish = partial.length ? reasonFor(chosen[0].item, chosen[0].matched, locale) : undefined;
      if (wish) {
        const matching = chosen.filter((candidate) => candidate.strong > 0).map((candidate) => itemName(candidate.item, locale)).join(", ");
        warnings.push(say(`« ${wish} » : ${matching} uniquement. Nous avons complété avec d’autres catégories.`, `“${wish}”: ${matching} only. We completed the selection with other categories.`));
      }
    }
  }

  let groups: Map<number, RoomGroup>;
  if (plan) {
    replaceRooms(plan);
    const planned = plan;
    groups = new Map(prepared.flatMap((line, index) => (line.category === "accommodation" ? [index] : [])).map((index, slot) => [index, planned[slot]]));
  } else {
    if (split.groups.length && roomLines.length && roomLines.length !== split.groups.length) {
      // The request details several kinds of rooms but a different number of lines came back.
      replaceRooms(split.groups.map((group) => {
        const same = roomLines.find((line) => rooms.some((item) => item.id === line.catalogItemId && mentionsItem(group.text, item)));
        return { ...group, itemId: roomLines.length > 1 ? same?.catalogItemId : undefined };
      }));
    }
    groups = pairRoomGroups(prepared, split.groups, catalog);
  }
  const perCategory = (category: Category) => prepared.filter((line) => line.category === category).length;
  const hasVenue = prepared.some((line) => line.category === "event_hall" || line.category === "conference_room");
  const claimed = new Set(prepared.map((line) => line.catalogItemId).filter((id): id is number => Boolean(id)));
  const pending: { index: number; ranked: Candidate[] }[] = [];

  // Keep enough budget aside for the needs still to be covered.
  const floorCost = prepared.map((line) => {
    if (budget === undefined) return 0;
    const costs = catalog.filter((item) => item.category === line.category && item.price > 0).map((item) => {
      const units = item.category === "accommodation" && context.people && perCategory("accommodation") === 1 && !hasVenue && !explicitRoomCount(message) ? Math.ceil(context.people / Math.max(1, item.capacity || 1)) : line.quantity;
      return lineCost(item, line, units, context);
    });
    return costs.length ? Math.min(...costs) : 0;
  });

  const overflow = new Map<number, RoomGroup>();
  const queue = [...prepared];
  const planned: number[] = prepared.map((_, index) => index);
  for (let step = 0; step < queue.length; step += 1) {
    const original = queue[step];
    const position = planned[step];
    const group = overflow.get(step) || groups.get(position);
    let line = group ? { ...original, quantity: group.count } : original;
    if (groupPeople && line.category === "restaurant" && !occupantsIn(scopedText(message, "restaurant", catalog)) && (line.quantity === 1 || line.quantity === input.people)) line = { ...line, quantity: groupPeople };
    const reserved = floorCost.slice(position + 1).reduce((sum, cost) => sum + cost, 0);
    const pool = catalog.filter((item) => item.category === line.category);
    const [frName, enName] = categoryNames[line.category];
    const unresolved = (note: string) => {
      notes.push(note);
      lines.push({ ...line, catalogItemId: undefined, ambiguity: note });
    };
    if (!pool.length) {
      unresolved(say(`Notre catalogue en ligne ne propose pas de prestation « ${frName} » pour le moment. Votre message sera transmis à notre équipe.`, `Our online catalog has no ${enName} at the moment. Your message will still reach our team.`));
      continue;
    }
    const several = perCategory(line.category) > 1 || Boolean(group?.fixed);
    const scope = scopedText(message, line.category, catalog);
    const text = group ? group.text : several ? line.requestedLabel : `${scope} ${context.source === "ai" ? "" : line.requestedLabel}`;
    const isRoom = line.category === "accommodation";
    // A price wish belongs to the rooms it was written for.
    const intent = priceIntent(text) || (isRoom && !several ? priceIntent(message) : null);
    const perRoom = group ? group.perRoom : isRoom && several ? withOccupants({ text: line.requestedLabel, count: line.quantity }).perRoom : undefined;
    const sizeRooms = line.category === "accommodation" && !several && !hasVenue && Boolean(context.people) && !explicitRoomCount(message)
      && !(context.source === "ai" && line.quantity > 1 && explicitRoomCount(line.requestedLabel));
    const ranked = rank(line, pool, text, context, { used, sizeRooms, intent, perRoom, ignorePeople: isRoom && several, budgetLeft: budget === undefined ? undefined : budget - spent - reserved });
    const free = ranked.filter((candidate) => !used.has(candidate.item.id) && (!claimed.has(candidate.item.id) || candidate.item.id === line.catalogItemId));
    // Distinct wishes may still land on the same room when it is the only one that fits them.
    const top = ranked[0];
    const keepShared = Boolean(group) && (top.named || intent === "low" || (top.strong > 0 && !free.some((candidate) => candidate.strong >= top.strong && candidate.fits)));
    const choices = several && free.length && !keepShared ? free : ranked;
    const best = choices[0];
    const picked = line.catalogItemId ? ranked.find((candidate) => candidate.item.id === line.catalogItemId) : undefined;

    if (line.category === "service" && !picked && pool.length > 1) {
      const asked = serviceConcepts(text);
      if (asked.length && !ranked.some((candidate) => candidate.named || asked.some((concept) => itemOffers(candidate.item, concept)))) {
        const host = lines.map((entry) => catalog.find((item) => item.id === entry.catalogItemId)).find((item) => item && asked.some((concept) => itemOffers(item, concept)));
        if (host) warnings.push(say(`Ce service figure parmi les prestations de ${itemName(host, locale)}.`, `This service is listed among the amenities of ${itemName(host, locale)}.`));
        else unresolved(say("Ce service n’apparaît pas dans notre catalogue en ligne. Votre message sera transmis à notre équipe.", "This service is not listed in our online catalog. Your message will still reach our team."));
        continue;
      }
    }

    let choice = best;
    if (picked) {
      const blocked = (picked.stock === 0 && best.stock > 0) || (!picked.fits && best.fits && !picked.named);
      const outranked = (best.named && !picked.named) || (!picked.named && picked.strong === 0 && best.strong >= 5 && best.fits);
      const overBudget = context.source === "ai" && !picked.named && !picked.inBudget && (best.inBudget || best.cost < picked.cost) && best.strong >= picked.strong && best.fits;
      const unpriced = !picked.named && picked.item.price <= 0 && picked.strong === 0 && best.item.price > 0 && best.fits;
      const comparable = context.source === "ai" && !picked.named && best.fits && best.item.price > 0;
      const cheaper = comparable && intent === "low" && best.cost < picked.cost && best.strong >= picked.strong && (best.roomy || !picked.roomy);
      const cramped = comparable && Boolean(perRoom) && !picked.roomy && best.roomy;
      choice = blocked || outranked || overBudget || unpriced || cheaper || cramped ? best : picked;
      if (group?.fixed && picked.stock > 0) choice = picked;
    }

    // Keep the rooms that match best and complete the rest with other categories.
    let completed = false;
    if (isRoom && !group?.fixed && !choice.named && choice.wanted > 1 && pool.length > 1) {
      const others = (first: Candidate) => ranked.filter((candidate) => candidate.item.id !== first.item.id && candidate.stock > 0 && (!perRoom || candidate.roomy || !first.roomy));
      const partial = sizeRooms ? undefined : ranked
        .filter((candidate) => candidate.stock > 0 && !candidate.fits && candidate.strong >= 5 && candidate.strong > choice.strong && candidate.inBudget && (!perRoom || candidate.roomy))
        .sort((a, b) => b.strong - a.strong)[0];
      const first = partial || (!choice.fits && choice.stock > 0 ? choice : undefined);
      if (first && others(first).length) {
        const taken = limitOf(first);
        let missing = first.wanted - taken;
        let guestsLeft = sizeRooms && context.people ? context.people - taken * Math.max(1, first.item.capacity || 1) : 0;
        const fills: RoomGroup[] = [];
        const covers = (other: Candidate) => Number(limitOf(other) >= (sizeRooms ? Math.ceil(guestsLeft / Math.max(1, other.item.capacity || 1)) : missing));
        for (const other of others(first).sort((a, b) => b.strong - a.strong || covers(b) - covers(a))) {
          const capacity = Math.max(1, other.item.capacity || 1);
          const need = sizeRooms ? Math.ceil(guestsLeft / capacity) : missing;
          if (need <= 0) break;
          const count = Math.min(need, limitOf(other));
          fills.push({ text, count, itemId: other.item.id, fixed: true, perRoom });
          missing -= count;
          guestsLeft -= count * capacity;
        }
        choice = { ...first, quantity: taken, wanted: taken, fits: true, cost: lineCost(first.item, line, taken, context), guests: perRoom ? perRoom * taken : undefined };
        completed = true;
        queue.splice(step + 1, 0, ...fills.map((fill) => ({ ...line, quantity: fill.count, catalogItemId: fill.itemId })));
        planned.splice(step + 1, 0, ...fills.map(() => position));
        fills.forEach((fill, offset) => overflow.set(step + 1 + offset, fill));
        const name = itemName(first.item, locale);
        warnings.push(say(`${name} : ${taken} disponible${taken > 1 ? "s" : ""}. Nous avons complété avec une autre catégorie.`, `${name}: ${taken} available. We completed the selection with another category.`));
        const short = sizeRooms ? guestsLeft > 0 : missing > 0;
        if (short) warnings.push(say("Toutes les chambres disponibles ont été proposées, sans couvrir la totalité de la demande.", "Every available room was proposed, but this does not cover the whole request."));
      }
    }

    if (context.availability && choice.stock === 0) {
      unresolved(say(`Aucune prestation « ${frName} » n’est disponible à ces dates. Essayez d’autres dates ou envoyez votre message à notre équipe.`, `No ${enName} is available on these dates. Try other dates or send your message to our team.`));
      continue;
    }
    const missed = completed || (group?.fixed && choice === picked) ? undefined : ranked.find((candidate) => candidate.item.id !== choice.item.id && !candidate.fits && (candidate.named || (candidate.strong > choice.strong && candidate.stock === 0)));
    if (missed && (context.availability || missed.stock === 0)) warnings.push(say(`${itemName(missed.item, locale)} n’est pas disponible en quantité suffisante : nous vous proposons ${itemName(choice.item, locale)}.`, `${itemName(missed.item, locale)} does not have enough availability, so we suggest ${itemName(choice.item, locale)}.`));
    if (choice.quantity < choice.wanted) warnings.push(say(`${itemName(choice.item, locale)} : quantité ajustée à ${choice.quantity}, le maximum possible pour cette demande.`, `${itemName(choice.item, locale)}: quantity adjusted to ${choice.quantity}, the maximum for this request.`));

    used.set(choice.item.id, (used.get(choice.item.id) || 0) + choice.quantity);
    spent += choice.cost;
    const reason = choice.named ? undefined : reasonFor(choice.item, choice.matched, locale);
    const twin = isRoom ? pending.find((entry) => lines[entry.index].catalogItemId === choice.item.id) : undefined;
    if (twin) {
      const first = lines[twin.index];
      const reasons = [...new Set([first.reason, reason].filter(Boolean).join(", ").split(", ").filter(Boolean))].slice(0, 3).join(", ");
      lines[twin.index] = { ...first, quantity: Math.min(MAX_QUOTE_QUANTITY, first.quantity + choice.quantity), ...(reasons ? { reason: reasons } : {}) };
      twin.ranked = twin.ranked.map((candidate) => {
        const other = ranked.find((entry) => entry.item.id === candidate.item.id);
        return { ...candidate, quantity: Math.min(MAX_QUOTE_QUANTITY, candidate.quantity + (other?.quantity || 0)), guests: (candidate.guests || 0) + (other?.guests || 0) };
      });
      continue;
    }
    pending.push({ index: lines.length, ranked });
    const proposal: QuoteAssistantProposalLine = {
      ...line,
      catalogItemId: choice.item.id,
      quantity: choice.quantity,
      confidence: picked && choice === picked ? line.confidence : Math.max(line.confidence, choice.named || choice.relevance > 0 || pool.length === 1 ? 0.8 : 0.6),
      ...(reason ? { reason } : {}),
    };
    delete proposal.ambiguity;
    if (proposal.category === "accommodation") delete proposal.dates;
    lines.push(proposal);
  }

  for (const { index, ranked } of pending) {
    const alternatives = ranked.filter((candidate) => !used.has(candidate.item.id) && candidate.stock > 0).slice(0, MAX_ALTERNATIVES).map((candidate) => {
      // Keep the group housed when the visitor swaps to a smaller room.
      const needed = candidate.guests ? Math.ceil(candidate.guests / Math.max(1, candidate.item.capacity || 1)) : 0;
      const quantity = Math.max(candidate.quantity, Math.min(needed, MAX_QUOTE_QUANTITY, context.availability ? candidate.stock : MAX_QUOTE_QUANTITY));
      return { catalogItemId: candidate.item.id, quantity };
    });
    if (alternatives.length) lines[index] = { ...lines[index], alternatives };
  }

  const capacity = lines.reduce((sum, line) => {
    const item = catalog.find((entry) => entry.id === line.catalogItemId);
    return sum + (item && isSpace(item.category) ? (item.capacity || 0) * line.quantity : 0);
  }, 0);
  if (context.people && capacity > 0 && context.people > capacity) warnings.push(say(`Cette sélection accueille ${capacity} personne${capacity > 1 ? "s" : ""} sur ${context.people}. Ajoutez des espaces si besoin.`, `This selection hosts ${capacity} of ${context.people} guests. Add more spaces if needed.`));
  if (budget !== undefined && spent > budget) warnings.push(say(`Cette proposition dépasse votre budget indicatif de ${formatXaf(budget, locale)}.`, `This proposal is above your approximate budget of ${formatXaf(budget, locale)}.`));

  const canApply = lines.some((line) => line.catalogItemId);
  const questions = lines.length ? [...new Set(notes)] : [unrecognizedRequestMessage(locale)];
  const understood = /^(Nous avons compris \d+ personnes|We understood \d+ guests)\.$/;
  // Once the server has composed and explained the room mix, the model's remarks may contradict it.
  const composed = context.source === "ai" && (Boolean(plan) || overflow.size > 0);
  const modelWarnings = (result.warnings || [])
    .filter((warning) => !/\?\s*$/.test(warning))
    .filter((warning) => !composed || understood.test(warning))
    .filter((warning) => !groupPeople || !understood.test(warning))
    .filter((warning) => context.people || !/^(Nous avons compris \d+ personnes|We understood \d+ guests)\.$/.test(warning))
    .map((warning) => warning.replace("Nous avons compris 1 personnes.", "Nous avons compris 1 personne.").replace("We understood 1 guests.", "We understood 1 guest."));
  if (groupPeople && !context.peopleFromForm) modelWarnings.push(say(`Nous avons compris ${groupPeople} personnes.`, `We understood ${groupPeople} guests.`));
  const roomRanking = pending.find((entry) => lines[entry.index].category === "accommodation")?.ranked;
  // Every room category, so the visitor can combine them and set each quantity.
  const roomOptions = canApply && roomRanking && rooms.length > 1
    ? [...roomRanking].sort((a, b) => Number(used.has(b.item.id)) - Number(used.has(a.item.id))).slice(0, 12).map(({ item }) => ({ catalogItemId: item.id, available: Math.min(MAX_QUOTE_QUANTITY, stockOf(item, context, new Map())) }))
    : undefined;
  return {
    ...result,
    ...(roomOptions ? { roomOptions } : {}),
    people: context.people || null,
    lines,
    questions: questions.slice(0, 5),
    warnings: [...new Set([...warnings, ...modelWarnings])].slice(0, 5),
    canApply,
  };
}
