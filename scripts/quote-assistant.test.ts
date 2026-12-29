import assert from "node:assert/strict";
import { test } from "node:test";
import type { CatalogItem } from "@/db/schema";
import { analyzeQuoteMessage, GEMINI_FALLBACK_MODELS, GEMINI_OPENAI_BASE, resetQuoteModelCooldown } from "@/lib/ai-provider";
import { splitRoomRequest } from "@/lib/quote-assistant-recommend";
import { namedRoomMix } from "@/lib/quote-assistant-rooms";
import { quoteAssistantInputSchema } from "@/lib/quote-assistant-schema";

for (const name of ["AI_PROVIDER", "AI_API_KEY", "OPENAI_API_KEY", "AI_BASE_URL", "AI_MODEL"]) delete process.env[name];

const item = (overrides: Partial<CatalogItem>): CatalogItem => ({ id: 1, slug: "item", category: "accommodation", nameFr: "", nameEn: "", descriptionFr: "", descriptionEn: "", image: "", price: 95000, pricingUnit: "night", capacity: 2, inventory: 8, amenitiesFr: [], amenitiesEn: [], featured: true, active: true, createdAt: new Date(), updatedAt: new Date(), ...overrides, images: [], features: overrides.features ?? [] });

const catalog = [
  item({ id: 1, slug: "chambre-deluxe", nameFr: "Chambre Standard", nameEn: "Standard Room", amenitiesFr: ["Petit-déjeuner", "Vue jardin"], amenitiesEn: ["Breakfast", "Garden view"] }),
  item({ id: 2, nameFr: "Suite Senior", nameEn: "Senior Suite", price: 160000, capacity: 3, inventory: 4, amenitiesFr: ["Salon privé", "Service en chambre"], amenitiesEn: ["Private lounge", "Room service"] }),
  item({ id: 3, nameFr: "Suite Présidentielle", nameEn: "Presidential Suite", price: 275000, capacity: 4, inventory: 2, amenitiesFr: ["Terrasse privée", "Transfert aéroport"], amenitiesEn: ["Private terrace", "Airport transfer"], features: [{ labelFr: "Terrasse", labelEn: "Terrace", value: "1" }] }),
  item({ id: 4, nameFr: "Suite Junior", nameEn: "Junior Suite", price: 75000, inventory: 6, featured: false, amenitiesFr: ["Vue jardin"], amenitiesEn: ["Garden view"] }),
  item({ id: 5, category: "restaurant", nameFr: "Bar & Restaurant", nameEn: "Bar & Restaurant", price: 0, pricingUnit: "service", capacity: 60, inventory: 1 }),
  item({ id: 6, category: "event_hall", nameFr: "Salle des Étoiles", nameEn: "Starlight Event Hall", price: 650000, pricingUnit: "day", capacity: 180, inventory: 1 }),
  item({ id: 7, category: "service", nameFr: "Spa & bien-être", nameEn: "Spa & Wellness", price: 45000, pricingUnit: "person", inventory: 10 }),
  item({ id: 8, category: "restaurant", nameFr: "La Table du Palacio", nameEn: "Palacio Dining", price: 32000, pricingUnit: "person", inventory: 40, amenitiesFr: ["Terrasse"], amenitiesEn: ["Terrace"] }),
  item({ id: 9, category: "service", nameFr: "Escapade à Yaoundé", nameEn: "Yaoundé Tour", price: 38000, pricingUnit: "person", featured: false }),
];

const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const stay = { checkIn: day(10), checkOut: day(12) };
const fullStock = async () => Object.fromEntries(catalog.map((entry) => [entry.id, entry.inventory]));
type Input = Partial<Parameters<typeof analyzeQuoteMessage>[0]> & { message: string };
const local = (input: Input) => analyzeQuoteMessage({ provider: "local", locale: "fr", catalog, ...input });
const reply = (content: unknown, status = 200) => new Response(JSON.stringify({ choices: [{ message: { content: typeof content === "string" ? content : JSON.stringify(content) } }] }), { status });

async function withFetch<T>(handler: (body: { model: string; response_format?: unknown; messages: { content: string }[] }) => Response, run: () => Promise<T>) {
  resetQuoteModelCooldown();
  const original = globalThis.fetch;
  const warn = console.warn;
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => handler(JSON.parse(String(init?.body)))) as typeof fetch;
  console.warn = () => {};
  try { return await run(); } finally { globalThis.fetch = original; console.warn = warn; }
}
const ai = { provider: "auto", baseUrl: GEMINI_OPENAI_BASE, model: "gemini-3.8-flash", apiKey: "k", locale: "fr" as const, catalog };

test("an amenity in the request selects the matching room and offers alternatives", async () => {
  const result = await local({ message: "je veux une chambre avec terrasse", people: 1, ...stay, availabilityFor: fullStock });
  assert.equal(result.canApply, true);
  assert.deepEqual(result.questions, []);
  assert.equal(result.lines.length, 1);
  assert.equal(result.lines[0].catalogItemId, 3);
  assert.equal(result.lines[0].reason, "Terrasse privée");
  assert.equal(result.lines[0].alternatives?.length, 3);
  const english = await local({ locale: "en", message: "I would like a room with a terrace" });
  assert.equal(english.lines[0].catalogItemId, 3);
});

test("a vague request gets a concrete proposal without questions", async () => {
  const result = await local({ message: "je veux une chambre pour ce week-end" });
  assert.equal(result.lines[0].catalogItemId, 1);
  assert.deepEqual(result.questions, []);
  assert.equal((await local({ message: "je veux la chambre la moins chère" })).lines[0].catalogItemId, 4);
  assert.equal((await local({ message: "je veux une chambre de luxe" })).lines[0].catalogItemId, 3);
});

test("group size, explicit counts and budget shape the proposal", async () => {
  const family = await local({ message: "Nous cherchons un hébergement pour 4 personnes" });
  assert.equal(family.lines[0].catalogItemId, 3);
  assert.equal(family.lines[0].quantity, 1);
  assert.equal(family.lines[0].alternatives?.find((entry) => entry.catalogItemId === 1)?.quantity, 2);
  const counted = await local({ message: "Il nous faut 3 chambres pour 6 personnes" });
  assert.equal(counted.lines[0].quantity, 3);
  const budget = await local({ message: "je veux une chambre pour mon séjour", budget: 80000 });
  assert.equal(budget.lines[0].catalogItemId, 4);
  const over = await local({ message: "je veux la Suite Présidentielle", budget: 100000 });
  assert.equal(over.lines[0].catalogItemId, 3);
  assert.ok(over.warnings.some((warning) => warning.includes("budget")));
  const shared = await local({ message: "une chambre et le dîner pour 4 personnes", budget: 600000, ...stay });
  assert.equal(shared.lines[0].catalogItemId, 4);
  assert.deepEqual(shared.warnings, ["Nous avons compris 4 personnes."]);
});

test("meals go to a per-cover restaurant and stay within limits", async () => {
  const lunch = await local({ message: "nous voulons un déjeuner pour 10 personnes", ...stay, availabilityFor: fullStock });
  assert.equal(lunch.lines[0].catalogItemId, 8);
  assert.equal(lunch.lines[0].quantity, 10);
  assert.deepEqual(lunch.lines[0].alternatives, [{ catalogItemId: 5, quantity: 1 }]);
  const breakfast = await local({ message: "un petit-déjeuner pour 2 personnes" });
  assert.deepEqual(breakfast.lines[0].mealTypes, ["breakfast"]);
  const large = await local({ message: "un dîner pour 80 personnes", ...stay, availabilityFor: fullStock });
  assert.ok(large.lines[0].quantity <= 50);
});

test("live availability moves the proposal away from sold-out items", async () => {
  const moved = await local({ message: "je veux une chambre avec terrasse", ...stay, availabilityFor: async () => ({ ...(await fullStock()), 3: 0 }) });
  assert.notEqual(moved.lines[0].catalogItemId, 3);
  assert.ok(moved.warnings.length > 0);
  const none = await local({ message: "une salle de fête pour un mariage", ...stay, availabilityFor: async () => ({ ...(await fullStock()), 6: 0 }) });
  assert.equal(none.canApply, false);
  assert.equal(none.questions.length, 1);
  assert.doesNotMatch(none.questions[0], /\?/);
  const broken = await local({ message: "je veux une chambre", ...stay, availabilityFor: async () => { throw new Error("db down"); } });
  assert.equal(broken.canApply, true);
});

test("services are matched by kind and unrelated ones are not invented", async () => {
  assert.equal((await local({ message: "je voudrais un massage" })).lines[0].catalogItemId, 7);
  assert.deepEqual((await local({ message: "un spa et une excursion en ville" })).lines.map((line) => line.catalogItemId).sort(), [7, 9]);
  assert.equal((await local({ message: "je veux un transfert depuis l'aéroport" })).canApply, false);
  const included = await local({ message: "je veux une chambre avec transfert aéroport" });
  assert.deepEqual(included.lines.map((line) => line.catalogItemId), [3]);
  assert.deepEqual((await local({ message: "une suite avec service en chambre" })).lines.map((line) => line.catalogItemId), [2]);
  const unknown = await local({ message: "bonjour, avez-vous des nouvelles ?" });
  assert.equal(unknown.canApply, false);
  assert.equal(unknown.questions.length, 1);
});

test("auto mode on Gemini falls back to another model and sends amenities", async () => {
  const models: string[] = [];
  let system = "";
  const result = await withFetch((body) => {
    models.push(body.model);
    system = body.messages[0].content;
    assert.deepEqual(body.response_format, { type: "json_object" });
    if (models.length === 1) return reply({}, 503);
    if (models.length === 2) return reply('{"lines": [], "questions": [oops]}');
    return reply({ lines: [{ requestedLabel: "chambre", category: "accommodation", catalogItemId: 2, quantity: 1, confidence: 90 }], questions: ["Quelles dates ?"], warnings: [], confidence: 0.9 });
  }, () => analyzeQuoteMessage({ ...ai, message: "je veux une chambre pour mon séjour", budget: 400000 }));
  assert.deepEqual(models, ["gemini-3.8-flash", ...GEMINI_FALLBACK_MODELS.slice(0, 2)]);
  assert.match(system, /Terrasse privée/);
  assert.match(system, /400000 XAF/);
  assert.equal(result.source, "ai");
  assert.equal(result.lines[0].catalogItemId, 2);
  assert.deepEqual(result.questions, []);
});

test("the server completes or corrects weak AI choices", async () => {
  const answer = (line: object) => () => reply({ lines: [line], questions: ["Quelle chambre ?"], warnings: [], confidence: 0.5 });
  const missing = await withFetch(answer({ requestedLabel: "chambre", category: "accommodation", catalogItemId: null, quantity: 1 }), () => analyzeQuoteMessage({ ...ai, message: "je veux une chambre avec terrasse" }));
  assert.equal(missing.lines[0].catalogItemId, 3);
  const wrong = await withFetch(answer({ requestedLabel: "chambre", category: "accommodation", catalogItemId: 1, quantity: 1 }), () => analyzeQuoteMessage({ ...ai, message: "je veux une chambre avec terrasse" }));
  assert.equal(wrong.lines[0].catalogItemId, 3);
  const meeting = await withFetch(answer({ requestedLabel: "réunion", category: "conference_room", quantity: 1 }), () => analyzeQuoteMessage({ ...ai, message: "une réunion pour 20 personnes" }));
  assert.equal(meeting.lines[0].catalogItemId, 6);
  const down = await withFetch(() => reply({}, 503), () => analyzeQuoteMessage({ ...ai, message: "je veux une chambre avec terrasse" }));
  assert.equal(down.source, "local");
  assert.equal(down.lines[0].catalogItemId, 3);
});

test("the assistant input keeps accepting requests without a budget", () => {
  assert.equal(quoteAssistantInputSchema.parse({ message: "je veux une chambre" }).budget, undefined);
  assert.equal(quoteAssistantInputSchema.parse({ message: "je veux une chambre", budget: 200000 }).budget, 200000);
});

const summary = (result: { lines: { catalogItemId?: number; quantity: number }[] }) => result.lines.map((line) => `${line.quantity}x${line.catalogItemId}`).join(" ");
const room = (requestedLabel: string, catalogItemId: number, quantity = 1) => ({ requestedLabel, category: "accommodation", catalogItemId, quantity, confidence: 0.9 });
const mocked = (message: string, lines: object[]) => withFetch(() => reply({ lines, questions: [], warnings: [], confidence: 0.9 }), () => analyzeQuoteMessage({ ...ai, message }));

test("several rooms with different criteria are split without the AI", async () => {
  assert.equal(summary(await local({ message: "Je veux une chambre avec terrasse et une autre chambre avec vue sur le jardin" })), "1x3 1x1");
  assert.equal(summary(await local({ message: "Il me faut 2 chambres économiques et 1 chambre de luxe avec terrasse pour le directeur" })), "2x4 1x3");
  assert.equal(summary(await local({ message: "Trois chambres : une avec terrasse, une avec service en chambre, et la moins chère possible" })), "1x3 1x2 1x4");
  assert.equal(summary(await local({ locale: "en", message: "I need one room with a terrace and two rooms with a garden view" })), "1x3 2x1");
  assert.equal(summary(await local({ message: "2 chambres standard et une suite senior" })), "2x1 1x2");
  assert.equal(summary(await local({ message: "Une chambre avec terrasse pour mon chef, une chambre pas chère pour moi et un dîner pour 2 personnes" })), "1x3 1x4 2x8");
  assert.equal(summary(await local({ message: "Deux chambres, l'une avec terrasse et l'autre la moins chère" })), "1x3 1x4");
  assert.equal(summary(await local({ message: "une chambre pas chère et un dîner pour 2 personnes" })), "1x4 2x8");
});

test("ordinary single requests are not split", () => {
  for (const message of [
    "je veux une chambre avec terrasse et vue jardin",
    "Nous sommes 4 personnes, il nous faut 2 chambres avec terrasse.",
    "2 chambres pour 4 personnes, du 10 au 12 mars, avec petit-déjeuner",
    "une chambre pour 2 personnes et un dîner",
    "I want a room with a terrace, and a dinner for two",
    "une chambre et une chambre",
    "Je voudrais une chambre, idéalement une suite avec terrasse",
    "Je voudrais une chambre, une suite avec terrasse",
    "une chambre avec terrasse ou une suite avec salon",
  ]) assert.deepEqual(splitRoomRequest(message, catalog).groups, [], message);
});

test("occupants of each room add up", async () => {
  const message = "Nous avons besoin d'une chambre pour 4 personnes avec salon, et de deux chambres simples pour 2 personnes chacune";
  const result = await local({ message });
  assert.equal(summary(result), "1x3 2x1");
  assert.equal(result.people, 8);
  assert.equal(result.lines[0].alternatives?.find((entry) => entry.catalogItemId === 2)?.quantity, 2);
  assert.deepEqual(result.warnings, ["Nous avons compris 8 personnes."]);
  const total = await local({ message: "Nous sommes 5 personnes : une chambre avec terrasse pour 3 personnes et une chambre pas chère pour 2 personnes" });
  assert.equal(total.people, 5);
});

test("AI room lines follow their own criteria and duplicates are summed", async () => {
  const cheap = await mocked("2 chambres économiques et 1 chambre de luxe avec terrasse", [room("chambre", 3), room("chambre", 1, 2)]);
  assert.equal(summary(cheap), "1x3 2x4");
  const merged = await mocked("une chambre avec terrasse et une chambre avec vue jardin", [room("chambres", 3, 2)]);
  assert.equal(summary(merged), "1x3 1x1");
  const twins = await mocked("des chambres pour notre équipe", [room("chambre A", 2, 1), room("chambre B", 2, 2)]);
  assert.equal(summary(twins), "3x2");
  assert.ok(twins.lines[0].alternatives?.every((entry) => entry.quantity === 3));
  const suite = await local({ message: "je voudrais une suite" });
  assert.equal(suite.lines[0].reason, undefined);
});

test("a saturated model is tried last on the next request", async () => {
  const models: string[] = [];
  await withFetch((body) => {
    models.push(body.model);
    return body.model === ai.model ? reply({}, 503) : reply({ lines: [room("chambre", 1)] });
  }, async () => {
    await analyzeQuoteMessage({ ...ai, message: "je veux une chambre" });
    await analyzeQuoteMessage({ ...ai, message: "je veux une chambre" });
  });
  assert.deepEqual(models, [ai.model, GEMINI_FALLBACK_MODELS[0], GEMINI_FALLBACK_MODELS[0]]);
});
test("a request for several room types is spread over distinct categories", async () => {
  const message = "je veux TROIS chambres DE TROIS TYPE avec terrasse";
  const stock = { ...stay, people: 1, availabilityFor: async () => ({ ...(await fullStock()), 3: 1 }) };
  const result = await local({ message, ...stock });
  assert.equal(result.lines.length, 3);
  assert.equal(result.lines[0].catalogItemId, 3);
  assert.ok(result.lines.every((line) => line.quantity === 1));
  assert.match(result.warnings[0], /Terrasse privée/);
  assert.deepEqual(result.roomOptions?.find((option) => option.catalogItemId === 3), { catalogItemId: 3, available: 1 });
  const fromAi = await withFetch(() => reply({ lines: [room("chambres avec terrasse", 1, 3)] }), () => analyzeQuoteMessage({ ...ai, message, ...stock }));
  assert.equal(new Set(fromAi.lines.map((line) => line.catalogItemId)).size, 3);
  assert.equal(fromAi.lines[0].catalogItemId, 3);
  const five = await local({ message: "5 chambres de 2 catégories différentes" });
  assert.deepEqual(five.lines.map((line) => line.quantity), [3, 2]);
  assert.equal((await local({ message: "une chambre de chaque catégorie" })).lines.length, 4);
  assert.equal((await local({ locale: "en", message: "three rooms of different types" })).lines.length, 3);
  assert.equal(summary(await local({ message: "3 chambres du même type" })), "3x1");
});

test("named room categories keep the quantity given for each", async () => {
  const cases: [string, string][] = [
    ["2 chambres standard, 1 suite junior et 1 suite senior", "2x1 1x4 1x2"],
    ["je veux 2 standard et 3 junior", "2x1 3x4"],
    ["chambre standard : 2, suite junior : 3", "2x1 3x4"],
    ["chambres standard x2 + suite présidentielle x1", "2x1 1x3"],
    ["3 chambres de type standard ainsi que deux chambres de catégorie senior", "3x1 2x2"],
    ["2 chambres standard 1 suite junior", "2x1 1x4"],
    ["4 chambres : chambre standard et suite junior", "2x1 2x4"],
    ["deux chambres standard ainsi qu'une suite senior", "2x1 1x2"],
  ];
  for (const [message, expected] of cases) assert.equal(summary(await local({ message })), expected, message);
  assert.equal(summary(await mocked("2 standard et 3 junior", [room("chambres", 1, 5)])), "2x1 3x4");
  assert.deepEqual(namedRoomMix("une chambre standard ou une suite junior", catalog), []);
  assert.equal(summary(await mocked("une chambre standard ou une suite junior", [room("chambre", 1)])), "1x1");
});

test("rooms that match best are kept and completed when stock is short", async () => {
  const result = await local({ message: "je veux 3 chambres avec terrasse", ...stay, availabilityFor: async () => ({ ...(await fullStock()), 3: 1 }) });
  assert.equal(summary(result), "1x3 2x1");
  assert.equal(result.warnings.length, 1);
  const big = await local({ message: "il nous faut 10 chambres", ...stay, availabilityFor: fullStock });
  assert.equal(big.lines.reduce((sum, line) => sum + line.quantity, 0), 10);
  assert.equal(big.lines.length, 2);
});
