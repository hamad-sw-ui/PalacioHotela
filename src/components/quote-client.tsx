"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  BedDouble,
  CalendarDays,
  Check,
  Download,
  Heart,
  Loader2,
  Minus,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserRound,
  UtensilsCrossed,
} from "lucide-react";
import type { CatalogItem, SelectedItem } from "@/db/schema";
import { daysBetween, formatXaf, validDateRange } from "@/lib/format";
import {
  normalizeDates,
  normalizeMealTypes,
  quoteLineTotal,
  restaurantLineIdentity,
} from "@/lib/quote-pricing";
import type { QuoteAssistantProposalLine, QuoteAssistantResult } from "@/lib/quote-assistant-schema";
import { QuoteRoomMixer } from "@/components/quote-room-mixer";
import { authFetch } from "@/lib/client-session";
import {
  getQuoteDraft,
  saveQuoteContact,
  setQuoteDraft,
  markSentQuoteDraft,
  quoteWasSent,
  releaseSentQuoteDraft,
  clearQuoteDraft,
  type QuoteDraftRestaurantLine,
} from "@/lib/quote-draft";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { PageBack } from "@/components/page-back";
import { tr, useSite, whatsappUrl } from "@/components/site-shell";
import { signInHref } from "@/lib/member-gate";
import { WhatsAppMark } from "@/components/whatsapp-mark";
import { siteImage } from "@/lib/site-image";

type CartLine = {
  lineId: string;
  property_id: number;
  quantity: number;
  order_dates?: string[];
  order_time?: string;
  meal_types?: string[];
  parent_item_name?: string;
};
type Initial = { itemId?: string; kind?: string };
/** Links a proposal line to the cart line it filled. `owned` is false when that cart line pre-existed. */
type AssistantLink = { lineId: string; owned: boolean; category: string };
type Me = {
  user: {
    fullName: string;
    email: string;
    phone?: string | null;
    role?: string;
  } | null;
};

const categories = [
  {
    key: "accommodation",
    fr: "Hébergements",
    en: "Accommodation",
    icon: BedDouble,
  },
  {
    key: "event_hall",
    fr: "Salles de fête",
    en: "Event halls",
    icon: CalendarDays,
  },
  {
    key: "service",
    fr: "Services & loisirs",
    en: "Services & leisure",
    icon: Sparkles,
  },
  {
    key: "restaurant",
    fr: "Restauration",
    en: "Dining",
    icon: UtensilsCrossed,
  },
];
const meals: [string, string, string][] = [
  ["breakfast", "Petit-déjeuner", "Breakfast"],
  ["lunch", "Déjeuner", "Lunch"],
  ["dinner", "Dîner", "Dinner"],
  ["snacks", "Collation", "Snacks"],
  ["other", "Autre", "Other"],
];

function id() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;
}
function lineFor(
  item: CatalogItem,
  line: CartLine,
  checkIn?: string,
  checkOut?: string,
): SelectedItem {
  return {
    property_id: item.id,
    type: item.category as SelectedItem["type"],
    name_fr: item.nameFr,
    name_en: item.nameEn,
    price: item.price,
    quantity: line.quantity,
    check_in: checkIn,
    check_out: checkOut,
    dates: line.order_dates,
    order_dates: line.order_dates,
    order_time: line.order_time,
    meal_types: line.meal_types,
    parent_item_name: line.parent_item_name,
  };
}
function stayDates(checkIn: string, checkOut: string) {
  if (!validDateRange(checkIn, checkOut)) return [];
  return Array.from({ length: daysBetween(checkIn, checkOut) }, (_, index) => {
    const date = new Date(`${checkIn}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + index);
    return date.toISOString().slice(0, 10);
  });
}

export function QuoteClient({
  items,
  initial,
}: {
  items: CatalogItem[];
  initial: Initial;
}) {
  const { locale, settings, member } = useSite();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const projectDescriptionRef = useRef<HTMLTextAreaElement>(null);
  const initialItem = items.find((item) => item.id === Number(initial.itemId));
  const [category, setCategory] = useState(
    initialItem?.category ||
      (categories.some((x) => x.key === initial.kind)
        ? initial.kind!
        : "accommodation"),
  );
  const [cart, setCart] = useState<CartLine[]>(
    initialItem
      ? [{ lineId: id(), property_id: initialItem.id, quantity: 1 }]
      : [],
  );
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [people, setPeople] = useState<number | "">("");
  const [mealTypes, setMealTypes] = useState<string[]>(["dinner"]);
  const [orderDates, setOrderDates] = useState<string[]>([]);
  const [orderTime, setOrderTime] = useState("");
  const [parentItemName, setParentItemName] = useState("");
  const [activeRestaurantLine, setActiveRestaurantLine] = useState<
    string | null
  >(null);
  const [draftReady, setDraftReady] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [me, setMe] = useState<Me["user"]>(null);
  const signedIn = Boolean(me);
  const [company, setCompany] = useState("");
  const [budget, setBudget] = useState("");
  const [message, setMessage] = useState("");
  const [consent, setConsent] = useState(false);
  const [remaining, setRemaining] = useState<Record<number, number>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [method, setMethod] = useState<"manual" | "assistant">("assistant");
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [assistantResult, setAssistantResult] =
    useState<QuoteAssistantResult | null>(null);
  const [assistantApplied, setAssistantApplied] = useState(false);
  const assistantLinks = useRef<Map<number, AssistantLink>>(new Map());
  const assistantOwned = useRef<Map<string, string>>(new Map());
  const [result, setResult] = useState<{
    reference: string;
    token: string;
    pdfUrl: string;
  } | null>(null);
  function chooseMethod(next: "manual" | "assistant") {
    setMethod(next);
    setError("");
    if (next === "assistant") {
      requestAnimationFrame(() => projectDescriptionRef.current?.focus());
    }
  }
  const today = new Date().toISOString().slice(0, 10);
  const shown = items.filter((item) => item.category === category);
  const reservationDays = useMemo(
    () => stayDates(checkIn, checkOut),
    [checkIn, checkOut],
  );
  const cartItems = useMemo(
    () =>
      cart
        .map((line) => ({
          line,
          item: items.find((item) => item.id === line.property_id),
        }))
        .filter((entry) => entry.item) as {
        line: CartLine;
        item: CatalogItem;
      }[],
    [cart, items],
  );
  const estimate = cartItems.reduce(
    (sum, { line, item }) =>
      sum + quoteLineTotal(lineFor(item, line, checkIn, checkOut)),
    0,
  );
  const peopleMax = cartItems.reduce(
    (sum, { line, item }) =>
      sum +
      (["accommodation", "event_hall"].includes(
        item.category,
      )
        ? item.capacity * line.quantity
        : 0),
    0,
  );
  const clearSentSelection = useCallback(() => {
    setCart([]);
    setCheckIn("");
    setCheckOut("");
    setPeople("");
    setBudget("");
    setMessage("");
    setMealTypes(["dinner"]);
    setOrderDates([]);
    setOrderTime("");
    setParentItemName("");
    setActiveRestaurantLine(null);
    setAssistantResult(null);
    setAssistantApplied(false);
    assistantLinks.current = new Map();
    assistantOwned.current = new Map();
    setConsent(false);
    setError("");
  }, []);
  const showSentQuote = useCallback(() => {
    if (initialItem) {
      clearSentSelection();
      setCart([{ lineId: id(), property_id: initialItem.id, quantity: 1 }]);
      releaseSentQuoteDraft();
      return;
    }
    clearSentSelection();
  }, [clearSentSelection, initialItem]);
  const showSentQuoteRef = useRef(showSentQuote);
  showSentQuoteRef.current = showSentQuote;

  useEffect(() => {
    if (quoteWasSent()) showSentQuoteRef.current();
    else {
      const draft = getQuoteDraft();
      const draftLines = [
        ...draft.accommodationLines,
        ...draft.roomLines,
        ...draft.serviceLines,
        ...draft.restaurantLines,
      ].map((line) => ({
        lineId: line.id || id(),
        property_id: line.property_id,
        quantity: line.quantity,
        order_dates: line.order_dates || line.dates,
        order_time: line.order_time,
        meal_types: line.meal_types,
        parent_item_name: line.parent_item_name,
      }));
      if (draftLines.length) setCart(draftLines);
      if (draft.formSnapshot) {
        setName(draft.formSnapshot.name || "");
        setEmail(draft.formSnapshot.email || "");
        setPhone(draft.formSnapshot.phone || "");
        setCompany(draft.formSnapshot.company || "");
        setBudget(draft.formSnapshot.budget || "");
        setMessage(draft.formSnapshot.message || "");
        if (draft.formSnapshot.people) setPeople(draft.formSnapshot.people);
        if (draft.formSnapshot.checkIn) setCheckIn(draft.formSnapshot.checkIn);
        if (draft.formSnapshot.checkOut) setCheckOut(draft.formSnapshot.checkOut);
      }
    }
    setDraftReady(true);
    const onPageShow = () => {
      if (quoteWasSent()) showSentQuoteRef.current();
    };
    window.addEventListener("pageshow", onPageShow);
    authFetch("/api/auth", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const user = (d as Me)?.user;
        if (!user) return;
        setMe(user);
        setName(user.fullName);
        setEmail(user.email);
        setPhone(user.phone || "");
      })
      .catch(() => {});
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  useEffect(() => {
    if (people !== "" && peopleMax > 0 && people > peopleMax) setPeople(peopleMax);
  }, [peopleMax, people]);
  useEffect(() => {
    if (!draftReady) return;
    if (quoteWasSent()) {
      clearQuoteDraft();
      return;
    }
    const accommodationLines = cart
      .filter(
        (line) =>
          items.find((item) => item.id === line.property_id)?.category ===
          "accommodation",
      )
      .map((line) => ({
        ...line,
        id: line.lineId,
        type: "accommodation" as const,
      }));
    const roomLines = cart
      .filter((line) =>
        ["event_hall"].includes(
          items.find((item) => item.id === line.property_id)?.category || "",
        ),
      )
      .map((line) => ({ ...line, id: line.lineId, type: "room" as const }));
    const serviceLines = cart
      .filter(
        (line) =>
          items.find((item) => item.id === line.property_id)?.category ===
          "service",
      )
      .map((line) => ({ ...line, id: line.lineId, type: "service" as const }));
    const restaurantLines = cart
      .filter(
        (line) =>
          items.find((item) => item.id === line.property_id)?.category ===
          "restaurant",
      )
      .map((line) => ({
        ...line,
        id: line.lineId,
        type: "restaurant" as const,
        meal_types: line.meal_types || ["dinner"],
        order_dates: line.order_dates || [],
      }));
    setQuoteDraft({
      accommodationLines,
      roomLines,
      serviceLines,
      restaurantLines: restaurantLines as QuoteDraftRestaurantLine[],
      formSnapshot: {
        name,
        email,
        phone,
        company,
        budget,
        message,
        ...(people === "" ? {} : { people }),
        checkIn,
        checkOut,
      },
    });
  }, [
    cart,
    name,
    email,
    phone,
    company,
    budget,
    message,
    people,
    checkIn,
    checkOut,
    items,
    draftReady,
  ]);
  useEffect(() => {
    if (!validDateRange(checkIn, checkOut) || category !== "restaurant") return;
    setOrderDates((current) => {
      const next = current.filter((date) => reservationDays.includes(date));
      return next.length === current.length ? current : next;
    });
  }, [checkIn, checkOut, category, reservationDays]);
  useEffect(() => {
    if (!validDateRange(checkIn, checkOut)) {
      setRemaining({});
      return;
    }
    const controller = new AbortController();
    fetch(`/api/availability?checkIn=${checkIn}&checkOut=${checkOut}`, {
      signal: controller.signal,
    })
      .then((r) => r.json())
      .then((data) => {
        const next: Record<number, number> = {};
        for (const a of data.availability || []) next[a.itemId] = a.remaining;
        setRemaining(next);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [checkIn, checkOut]);

  function stockLeft(lines: CartLine[], propertyId: number, exceptLineId?: string) {
    const available = remaining[propertyId];
    if (available === undefined) return 50;
    const used = lines
      .filter((line) => line.property_id === propertyId && line.lineId !== exceptLineId)
      .reduce((sum, line) => sum + line.quantity, 0);
    return Math.max(0, available - used);
  }
  function resumeQuoteDraft() {
    releaseSentQuoteDraft();
  }
  function add(item: CatalogItem) {
    if (stockLeft(cart, item.id) < 1) return;
    resumeQuoteDraft();
    if (item.category === "restaurant") {
      const dates = normalizeDates(
        orderDates.length ? orderDates : undefined,
        checkIn || undefined,
      );
      const mealsSelected = normalizeMealTypes(
        mealTypes.length ? mealTypes : ["dinner"],
      );
      const identity = restaurantLineIdentity({
        property_id: item.id,
        meal_types: mealsSelected,
        order_dates: dates,
        order_time: orderTime,
        parent_item_name: parentItemName,
      });
      const same = cart.find(
        (line) => restaurantLineIdentity(line) === identity,
      );
      if (same)
        setCart((old) =>
          old.map((line) =>
            line.lineId === same.lineId && stockLeft(old, item.id, line.lineId) >= 1
              ? { ...line, quantity: line.quantity + 1 }
              : line,
          ),
        );
      else {
        const next = {
          lineId: id(),
          property_id: item.id,
          quantity: 1,
          order_dates: dates,
          order_time: orderTime,
          meal_types: mealsSelected,
          parent_item_name: parentItemName,
        };
        setCart((old) => [...old, next]);
        setActiveRestaurantLine(next.lineId);
      }
      return;
    }
    setCart((old) =>
      old.some((line) => line.property_id === item.id)
        ? old
        : [...old, { lineId: id(), property_id: item.id, quantity: 1 }],
    );
  }
  function changeQty(lineId: string, direction: number) {
    resumeQuoteDraft();
    setCart((old) =>
      old.map((line) => {
        if (line.lineId !== lineId) return line;
        const next = line.quantity + direction;
        if (next < 1) return line;
        if (next > stockLeft(old, line.property_id, line.lineId)) return line;
        return { ...line, quantity: next };
      }),
    );
  }
  function toggleMeal(meal: string) {
    setMealTypes((old) =>
      old.includes(meal) ? old.filter((m) => m !== meal) : [...old, meal],
    );
  }
  function toggleOrderDate(date: string) {
    setOrderDates((old) =>
      old.includes(date)
        ? old.filter((value) => value !== date)
        : [...old, date].sort(),
    );
  }
  function loadRestaurantLine(line: CartLine) {
    setActiveRestaurantLine(line.lineId);
    setMealTypes(line.meal_types || ["dinner"]);
    setOrderDates(line.order_dates || []);
    setOrderTime(line.order_time || "");
    setParentItemName(line.parent_item_name || "");
  }
  function clearRestaurantStaging() {
    setActiveRestaurantLine(null);
    setMealTypes(["dinner"]);
    setOrderDates([]);
    setOrderTime("");
    setParentItemName("");
  }
  function removeLine(lineId: string) {
    resumeQuoteDraft();
    setCart((old) => old.filter((line) => line.lineId !== lineId));
    if (activeRestaurantLine === lineId) clearRestaurantStaging();
  }
  function updateActiveRestaurantLine() {
    if (!activeRestaurantLine) return;
    resumeQuoteDraft();
    setCart((old) => {
      const active = old.find((line) => line.lineId === activeRestaurantLine);
      if (!active) return old;
      const updated = {
        ...active,
        meal_types: normalizeMealTypes(
          mealTypes.length ? mealTypes : ["dinner"],
        ),
        order_dates: normalizeDates(orderDates),
        order_time: orderTime,
        parent_item_name: parentItemName,
      };
      const collision = old.find(
        (line) =>
          line.lineId !== activeRestaurantLine &&
          restaurantLineIdentity(line) === restaurantLineIdentity(updated),
      );
      if (collision) {
        setActiveRestaurantLine(collision.lineId);
        return old
          .filter((line) => line.lineId !== activeRestaurantLine)
          .map((line) =>
            line.lineId === collision.lineId
              ? { ...line, quantity: line.quantity + updated.quantity }
              : line,
          );
      }
      return old.map((line) =>
        line.lineId === activeRestaurantLine ? updated : line,
      );
    });
  }
  function assistantLineKey(line: {
    property_id: number;
    meal_types?: string[];
    order_dates?: string[];
    order_time?: string;
    parent_item_name?: string;
  }) {
    return restaurantLineIdentity(line);
  }
  async function analyzeProject() {
    if (message.trim().length < 10) {
      setError(
        tr(
          locale,
          "Décrivez votre besoin en quelques mots avant de lancer l’analyse.",
          "Describe your plans before starting the analysis.",
        ),
      );
      return;
    }
    setAssistantBusy(true);
    setError("");
    setAssistantApplied(false);
    const budgetValue = Math.round(Number(budget));
    try {
      const response = await fetch("/api/quote-assistant/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locale,
          message,
          checkIn: checkIn || null,
          checkOut: checkOut || null,
          ...(people === "" ? {} : { people }),
          ...(budgetValue > 0 && budgetValue <= 1000000000 ? { budget: budgetValue } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(
          data.error ||
            tr(locale, "Analyse indisponible.", "Analysis unavailable."),
        );
      const result = data as QuoteAssistantResult;
      setAssistantResult(result);
      if (result.canApply) applyAssistantSelection(result);
    } catch (err) {
      setAssistantResult(null);
      setError(
        err instanceof Error
          ? err.message
          : tr(locale, "Analyse indisponible.", "Analysis unavailable."),
      );
    } finally {
      setAssistantBusy(false);
    }
  }
  function assistantPrice(item: CatalogItem) {
    if (item.price <= 0) return tr(locale, "Tarif sur demande", "Price on request");
    const unit = item.pricingUnit === "night"
      ? tr(locale, "nuit", "night")
      : item.pricingUnit === "day"
        ? tr(locale, "jour", "day")
        : tr(locale, "pers.", "person");
    return `${formatXaf(item.price, locale)} / ${unit}`;
  }
  function assistantCartLine(line: QuoteAssistantProposalLine, item: CatalogItem, lineId = id()): CartLine {
    return {
      lineId,
      property_id: item.id,
      quantity: line.quantity,
      order_dates: line.dates,
      order_time: line.orderTime,
      meal_types: line.mealTypes,
      parent_item_name: line.parentItemName,
    };
  }
  function mergeAssistantLine(next: CartLine[], line: CartLine): AssistantLink {
    const category = items.find((entry) => entry.id === line.property_id)?.category || "";
    const existingIndex = next.findIndex(
      (current) =>
        assistantLineKey(current) === assistantLineKey(line) &&
        (items.find((entry) => entry.id === current.property_id)
          ?.category === "restaurant" ||
          current.property_id === line.property_id),
    );
    if (existingIndex >= 0) {
      next[existingIndex] = {
        ...next[existingIndex],
        quantity: line.quantity,
        order_dates: line.order_dates || next[existingIndex].order_dates,
        order_time: line.order_time || next[existingIndex].order_time,
        meal_types: line.meal_types || next[existingIndex].meal_types,
      };
      return { lineId: next[existingIndex].lineId, owned: false, category };
    }
    next.push(line);
    return { lineId: line.lineId, owned: true, category };
  }
  function applyAssistantSelection(result: QuoteAssistantResult) {
    resumeQuoteDraft();
    if (result.people != null) setPeople(result.people);
    if (!checkIn && !checkOut && result.checkIn && result.checkOut && validDateRange(result.checkIn, result.checkOut)) {
      setCheckIn(result.checkIn);
      setCheckOut(result.checkOut);
    }
    const indexes: number[] = [];
    const incoming = result.lines
      .map((line, index) => {
        const item = items.find((entry) => entry.id === line.catalogItemId);
        if (!item) return null;
        indexes.push(index);
        return assistantCartLine(line, item);
      })
      .filter(Boolean) as CartLine[];
    const previous = new Map(assistantOwned.current);
    const refreshed = new Set(incoming.map((line) => items.find((entry) => entry.id === line.property_id)?.category));
    setCart((old) => {
      // A new proposal replaces what the assistant added earlier in the same categories.
      const next = old.filter((line) => !(previous.has(line.lineId) && refreshed.has(previous.get(line.lineId))));
      const owned = new Map([...previous].filter(([lineId]) => next.some((line) => line.lineId === lineId)));
      const links = new Map<number, AssistantLink>();
      const filled = new Set<string>();
      incoming.forEach((line, position) => {
        const twin = next.find((current) => filled.has(current.lineId) && assistantLineKey(current) === assistantLineKey(line));
        const link = mergeAssistantLine(next, twin ? { ...line, quantity: Math.min(50, twin.quantity + line.quantity) } : line);
        filled.add(link.lineId);
        if (link.owned) owned.set(link.lineId, link.category);
        links.set(indexes[position], link);
      });
      assistantOwned.current = owned;
      assistantLinks.current = links;
      return next;
    });
    if (incoming[0])
      setCategory(
        items.find((item) => item.id === incoming[0].property_id)?.category ||
          category,
      );
    setAssistantApplied(true);
  }
  function applyAssistantResult() {
    if (!assistantResult) return;
    applyAssistantSelection(assistantResult);
  }
  const roomMixer = (assistantApplied || assistantBusy) && assistantResult?.roomOptions?.length ? assistantResult.roomOptions : null;
  function roomsInCart(itemId: number) {
    return cart.filter((line) => line.property_id === itemId).reduce((sum, line) => sum + line.quantity, 0);
  }
  function roomLimit(option: { catalogItemId: number; available: number }) {
    return Math.max(0, Math.min(50, remaining[option.catalogItemId] ?? option.available));
  }
  /** Sets how many rooms of each given category the selection holds. */
  function setAssistantRooms(changes: { id: number; quantity: number }[]) {
    if (!assistantResult) return;
    resumeQuoteDraft();
    const ownedBefore = new Map(assistantOwned.current);
    const fresh = new Map(changes.map((change) => [change.id, id()]));
    setCart((old) => {
      let next = [...old];
      const owned = new Map(ownedBefore);
      for (const change of changes) {
        const current = next.filter((line) => line.property_id === change.id);
        if (!current.length) {
          if (change.quantity > 0) {
            const lineId = fresh.get(change.id)!;
            next.push({ lineId, property_id: change.id, quantity: change.quantity });
            owned.set(lineId, "accommodation");
          }
          continue;
        }
        for (const line of current) if (line !== current[0] || change.quantity < 1) owned.delete(line.lineId);
        next = next.flatMap((line) => line.property_id !== change.id ? [line] : line === current[0] && change.quantity > 0 ? [{ ...line, quantity: change.quantity }] : []);
      }
      assistantOwned.current = owned;
      return next;
    });
    // Keep the proposal lines (and their reasons) aligned without shifting other lines' indexes.
    const lines = assistantResult.lines.map((line) => {
      const change = changes.find((entry) => entry.id === line.catalogItemId);
      return change ? { ...line, quantity: change.quantity } : line;
    });
    for (const change of changes) {
      if (change.quantity > 0 && !lines.some((line) => line.catalogItemId === change.id)) {
        lines.push({ requestedLabel: items.find((item) => item.id === change.id)?.nameFr || "chambre", category: "accommodation", catalogItemId: change.id, quantity: change.quantity, confidence: 1 });
      }
    }
    setAssistantResult({ ...assistantResult, lines, warnings: [] });
  }
  function swapAssistantLine(index: number, catalogItemId: number) {
    const current = assistantResult?.lines[index];
    const target = current?.alternatives?.find((entry) => entry.catalogItemId === catalogItemId);
    const item = items.find((entry) => entry.id === catalogItemId);
    if (!assistantResult || !current?.catalogItemId || !target || !item) return;
    resumeQuoteDraft();
    const swapped: QuoteAssistantProposalLine = {
      ...current,
      catalogItemId: target.catalogItemId,
      quantity: target.quantity,
      reason: undefined,
      alternatives: (current.alternatives || []).map((entry) =>
        entry.catalogItemId === catalogItemId
          ? { catalogItemId: current.catalogItemId!, quantity: current.quantity }
          : entry,
      ),
    };
    setAssistantResult({
      ...assistantResult,
      // Warnings described the initial proposal.
      warnings: [],
      lines: assistantResult.lines.map((line, position) => (position === index ? swapped : line)),
    });
    if (!assistantApplied) return;
    const link = assistantLinks.current.get(index);
    const links = new Map(assistantLinks.current);
    const ownedBefore = new Map(assistantOwned.current);
    const replacement = assistantCartLine(swapped, item, link?.owned ? link.lineId : id());
    setCart((old) => {
      const next = [...old];
      const owned = new Map(ownedBefore);
      const nextLinks = new Map(links);
      const position = link ? next.findIndex((line) => line.lineId === link.lineId) : -1;
      const collision = next.some((line) => line.lineId !== replacement.lineId && assistantLineKey(line) === assistantLineKey(replacement));
      if (position >= 0 && !collision) {
        next[position] = replacement;
        nextLinks.set(index, { lineId: replacement.lineId, owned: true, category: item.category });
        owned.set(replacement.lineId, item.category);
      } else {
        if (position >= 0) {
          next.splice(position, 1);
          owned.delete(link!.lineId);
        }
        const merged = mergeAssistantLine(next, replacement);
        if (merged.owned) owned.set(merged.lineId, merged.category);
        nextLinks.set(index, merged);
      }
      assistantLinks.current = nextLinks;
      assistantOwned.current = owned;
      return next;
    });
    if (link && activeRestaurantLine === link.lineId) clearRestaurantStaging();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (checkIn && checkOut && !validDateRange(checkIn, checkOut)) {
      setError(
        tr(locale, "Sélectionnez des dates valides.", "Select valid dates."),
      );
      return;
    }
    if (phone.trim().length < 6) {
      setError(
        tr(
          locale,
          "Renseignez un numéro de téléphone valide.",
          "Enter a valid phone number.",
        ),
      );
      return;
    }
    if (!consent) {
      setError(
        tr(
          locale,
          "Veuillez accepter la politique de confidentialité.",
          "Please accept the privacy policy.",
        ),
      );
      return;
    }
    const demanded = new Map<number, { nameFr: string; nameEn: string; quantity: number }>();
    for (const { item, line } of cartItems) {
      const current = demanded.get(item.id);
      demanded.set(item.id, {
        nameFr: item.nameFr,
        nameEn: item.nameEn,
        quantity: (current?.quantity || 0) + line.quantity,
      });
    }
    for (const [itemId, demand] of demanded)
      if (remaining[itemId] !== undefined && remaining[itemId] < demand.quantity) {
        setError(
          tr(
            locale,
            `${demand.nameFr} n'est pas disponible à ces dates.`,
            `${demand.nameEn} is unavailable on these dates.`,
          ),
        );
        return;
      }
    setLoading(true);
    try {
      const kinds = [...new Set(cartItems.map(({ item }) => item.category))];
      const requestKind = kinds.length > 1 ? "mixed" : kinds[0] || category;
      const selectedItems = cartItems.map(({ line, item }) => ({
        property_id: line.property_id,
        quantity: line.quantity,
        ...(checkIn ? { check_in: checkIn } : {}),
        ...(checkOut ? { check_out: checkOut } : {}),
        ...(item.category === "restaurant"
          ? {
              dates: line.order_dates?.length ? line.order_dates : checkIn ? [checkIn] : undefined,
              order_dates: line.order_dates?.length
                ? line.order_dates
                : checkIn
                  ? [checkIn]
                  : undefined,
              order_time: line.order_time || undefined,
              meal_types: line.meal_types?.length
                ? line.meal_types
                : ["dinner"],
              parent_item_name: line.parent_item_name || undefined,
            }
          : {}),
      }));
      const response = await authFetch("/api/v1/quote-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          guestName: name,
          guestEmail: email,
          guestPhone: phone,
          company,
          locale,
          requestKind,
          selectedItems,
          checkIn: checkIn || null,
          checkOut: checkOut || null,
          people: people === "" ? null : people,
          message,
          budget: budget ? Number(budget) : null,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Erreur d'envoi.");
      saveQuoteContact({ name, email, phone, company });
      markSentQuoteDraft();
      clearSentSelection();
      setResult(data);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Une erreur est survenue.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (member !== false) return;
    const next = `${pathname}${search.toString() ? `?${search}` : ""}`;
    router.replace(signInHref(next));
  }, [member, pathname, search, router]);

  if (member !== true && !result) return <div className="loading-center"><Loader2 className="spin" size={30}/></div>;

  if (result)
    return (
      <main>
        <section className="page-content">
          <div className="container">
            <PageBack tone="ink" />
            <div className="success-box">
              <div className="success-icon">
                <Check size={33} />
              </div>
              <h1>{tr(locale, "Demande bien reçue !", "Request received!")}</h1>
              <p>
                {tr(
                  locale,
                  "Notre équipe étudie votre demande avec attention. Un devis personnalisé en XAF TTC vous sera envoyé prochainement par e-mail.",
                  "Our team is carefully reviewing your plans. A personalized quote in XAF, tax included, will be sent by email shortly.",
                )}
              </p>
              <div className="success-reference">{result.reference}</div>
              <div className="success-actions">
                <a
                  href={result.pdfUrl}
                  className="btn btn-primary"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Download size={17} />
                  {tr(
                    locale,
                    "Télécharger l’accusé PDF",
                    "Download PDF acknowledgment",
                  )}
                </a>
                <Link
                  href={`/devis/suivi?token=${result.token}`}
                  className="btn btn-outline"
                >
                  {tr(locale, "Suivre mon devis", "Track my quote")}
                  <ArrowRight size={16} />
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>
    );

  return (
    <main>
      <section className="page-content">
        <div className="container">
          <PageBack tone="ink" />
          <div className="page-intro">
            <div className="eyebrow">
              <span className="eyebrow-line" />
              {tr(
                locale,
                "DEMANDE DE DEVIS PERSONNALISÉ",
                "PERSONALIZED QUOTE REQUEST",
              )}
            </div>
            <h2>
              {tr(locale, "À chaque demande, ", "For every vision, ")}
              <em>{tr(locale, "sa proposition.", "a unique proposal.")}</em>
            </h2>
            <p>
              {tr(
                locale,
                "Composez votre sélection vous-même, ou décrivez votre besoin pour qu’il soit préparé automatiquement. C’est sans engagement.",
                "Build your selection yourself, or describe your project and have it prepared automatically. There's no obligation.",
              )}
            </p>
          </div>
          <div
            className="quote-method-switch"
            role="group"
            aria-label={tr(locale, "Choisissez votre parcours", "Choose your path")}
          >
            <button
              type="button"
              className={`quote-method-option quote-method-assistant ${method === "assistant" ? "active" : ""}`}
              aria-pressed={method === "assistant"}
              onClick={() => chooseMethod("assistant")}
            >
              <Sparkles size={16} />
              <span>
                <strong>{tr(locale, "Décrire mon besoin avec l’IA", "Describe my project with AI")}</strong>
                <small>{tr(locale, "Recevez une sélection à vérifier et modifier avant l’envoi.", "Get a suggested selection to review and edit before sending.")}</small>
              </span>
              <span className="quote-method-badge">{tr(locale, "RECOMMANDÉ", "SUGGESTED")}</span>
            </button>
            <button
              type="button"
              className={`quote-method-option quote-method-manual ${method === "manual" ? "active" : ""}`}
              aria-pressed={method === "manual"}
              onClick={() => chooseMethod("manual")}
            >
              <Check size={19} />
              <span>
                <strong>{tr(locale, "Composer manuellement", "Build it manually")}</strong>
                <small>{tr(locale, "Choisissez vous-même les prestations à inclure.", "Choose the services to include yourself.")}</small>
              </span>
            </button>
          </div>
          <div className="form-layout quote-form-layout">
            <form onSubmit={submit}>
              <div className="form-card">
                <div className="form-step">
                  <b>01</b>
                  <span>{tr(locale, "VOTRE OBJET", "YOUR PLANS")}</span>
                </div>
                <h2>
                  {method === "assistant"
                    ? tr(
                        locale,
                        "Décrivez, nous préparons la sélection",
                        "Describe it, we prepare the selection",
                      )
                    : tr(
                        locale,
                        "Qu’avez-vous imaginé ?",
                        "What do you have in mind?",
                      )}
                </h2>
                <p className="form-card-subtitle">
                  {method === "assistant"
                    ? tr(
                        locale,
                        "Précisez l’objet de votre demande à l’étape suivante, lancez l’analyse, puis ajoutez la proposition à votre sélection. Vous pourrez encore la modifier.",
                        "Write your project in the next step, run the understanding, then add the proposal to your selection. You can still edit it.",
                      )
                    : tr(
                        locale,
                        "Ajoutez autant de prestations que vous le souhaitez à votre demande.",
                        "Add as many items as you like to your request.",
                      )}
                </p>
                {method === "manual" && (
                  <>
                    <div className="quote-category-tabs">
                      {categories.map((cat) => (
                        <button
                          type="button"
                          key={cat.key}
                          onClick={() => setCategory(cat.key)}
                          className={`quote-category ${category === cat.key ? "active" : ""}`}
                        >
                          <cat.icon size={17} />
                          <span>{tr(locale, cat.fr, cat.en)}</span>
                        </button>
                      ))}
                    </div>
                    <div className="quote-options">
                      {shown.map((item) => {
                        const added = cart.some(
                          (entry) => entry.property_id === item.id,
                        );
                        const available = remaining[item.id];
                        return (
                          <div
                            key={item.id}
                            className={`quote-option ${added ? "selected" : ""}`}
                          >
                            <img
                              onError={(event) => {
                                event.currentTarget.onerror = null;
                                event.currentTarget.src =
                                  siteImage(settings.fallbackImage, "/images/palacio-hero.jpg");
                              }}
                              src={item.image}
                              alt={item.nameFr}
                            />
                            <div>
                              <strong>
                                {locale === "en" ? item.nameEn : item.nameFr}
                              </strong>
                              <small>
                                {formatXaf(item.price, locale)} /{" "}
                                {tr(
                                  locale,
                                  item.pricingUnit === "night"
                                    ? "nuit"
                                    : item.pricingUnit === "day"
                                      ? "jour"
                                      : "pers.",
                                  item.pricingUnit === "night"
                                    ? "night"
                                    : item.pricingUnit === "day"
                                      ? "day"
                                      : "person",
                                )}
                              </small>
                              {validDateRange(checkIn, checkOut) && (
                                <span
                                  className={`option-availability ${available === 0 ? "no" : ""}`}
                                >
                                  {available === 0
                                    ? tr(locale, "Complet", "Unavailable")
                                    : available !== undefined
                                      ? tr(locale, "Disponible", "Available")
                                      : ""}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              disabled={available === 0 || stockLeft(cart, item.id) < 1}
                              onClick={() => add(item)}
                              aria-label="Ajouter"
                            >
                              {added ? <Plus size={16} /> : <Plus size={17} />}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                    {category === "restaurant" && (
                      <div className="meal-choices">
                        <span>
                          {tr(locale, "REPAS SOUHAITÉS", "PREFERRED MEALS")}
                        </span>
                        {meals.map(([key, fr, en]) => (
                          <label key={key}>
                            <input
                              type="checkbox"
                              checked={mealTypes.includes(key)}
                              onChange={() => toggleMeal(key)}
                            />
                            {tr(locale, fr, en)}
                          </label>
                        ))}
                        <label className="field quote-inline-time">
                          <span>{tr(locale, "HEURE", "TIME")}</span>
                          <input
                            type="time"
                            value={orderTime}
                            onChange={(e) => setOrderTime(e.target.value)}
                          />
                        </label>
                        <label className="field quote-inline-parent">
                          <span>
                            {tr(locale, "POUR / PARENT", "FOR / PARENT")}
                          </span>
                          <input
                            value={parentItemName}
                            onChange={(e) => setParentItemName(e.target.value)}
                            placeholder={tr(
                              locale,
                              "Ex. groupe de conférence",
                              "E.g. conference group",
                            )}
                          />
                        </label>
                        {reservationDays.length ? (
                          <div className="quote-date-choices">
                            <span>
                              {tr(
                                locale,
                                "JOUR(S) DE COMMANDE (OPTIONNEL)",
                                "ORDER DAY(S) (OPTIONAL)",
                              )}
                            </span>
                            {reservationDays.map((date) => (
                              <label key={date}>
                                <input
                                  type="checkbox"
                                  checked={orderDates.includes(date)}
                                  onChange={() => toggleOrderDate(date)}
                                />
                                {date}
                              </label>
                            ))}
                          </div>
                        ) : (
                          <label className="field quote-inline-time">
                            <span>
                              {tr(locale, "DATE DE COMMANDE (OPTIONNEL)", "ORDER DATE (OPTIONAL)")}
                            </span>
                            <input
                              type="date"
                              min={today}
                              value={orderDates[0] || ""}
                              onChange={(e) =>
                                setOrderDates(
                                  e.target.value ? [e.target.value] : [],
                                )
                              }
                            />
                          </label>
                        )}
                        {activeRestaurantLine && (
                          <>
                            <button
                              type="button"
                              className="btn btn-outline quote-config-action"
                              onClick={updateActiveRestaurantLine}
                            >
                              {tr(
                                locale,
                                "Mettre à jour la configuration",
                                "Update configuration",
                              )}
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline quote-config-action"
                              onClick={clearRestaurantStaging}
                            >
                              {tr(
                                locale,
                                "Autre jour / heure",
                                "Another day / time",
                              )}
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
              <div className="form-card">
                <div className="form-step">
                  <b>02</b>
                  <span>
                    {tr(locale, "DATES & PRÉFÉRENCES", "DATES & PREFERENCES")}
                  </span>
                </div>
                <h2>
                  {tr(locale, "Parlons des détails", "Let's talk details")}
                </h2>
                <div className="form-grid">
                  <label className="field">
                    <span>
                      {tr(
                        locale,
                        "DATE DE DÉBUT / ARRIVÉE (OPTIONNEL)",
                        "START / CHECK-IN DATE (OPTIONAL)",
                      )}
                    </span>
                    <input
                      type="date"
                      min={today}
                      value={checkIn}
                      onChange={(e) => {
                        resumeQuoteDraft();
                        setCheckIn(e.target.value);
                        if (checkOut && checkOut <= e.target.value)
                          setCheckOut("");
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>
                      {tr(
                        locale,
                        "DATE DE FIN / DÉPART (OPTIONNEL)",
                        "END / CHECK-OUT DATE (OPTIONAL)",
                      )}
                    </span>
                    <input
                      type="date"
                      min={checkIn || today}
                      value={checkOut}
                      onChange={(e) => {
                        resumeQuoteDraft();
                        setCheckOut(e.target.value);
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>
                      {tr(locale, "NOMBRE DE PERSONNES (OPTIONNEL)", "NUMBER OF GUESTS (OPTIONAL)")}
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={peopleMax > 0 ? peopleMax : 1000}
                      value={people}
                      onChange={(e) => {
                        resumeQuoteDraft();
                        if (e.target.value === "") {
                          setPeople("");
                          return;
                        }
                        setPeople(
                          Math.min(
                            peopleMax > 0 ? peopleMax : 1000,
                            Number(e.target.value),
                          ),
                        );
                      }}
                    />
                    {peopleMax > 0 && (
                      <small className="field-hint">
                        {tr(
                          locale,
                          `Maximum ${peopleMax} avec les espaces sélectionnés.`,
                          `Up to ${peopleMax} with the selected spaces.`,
                        )}
                      </small>
                    )}
                  </label>
                  <label className="field">
                    <span>
                      {tr(
                        locale,
                        "BUDGET INDICATIF XAF (OPTIONNEL)",
                        "APPROX. BUDGET XAF (OPTIONAL)",
                      )}
                    </span>
                    <input
                      type="number"
                      min={0}
                      placeholder="Ex : 500000"
                      value={budget}
                      onChange={(e) => {
                        resumeQuoteDraft();
                        setBudget(e.target.value);
                      }}
                    />
                  </label>
                  <div className="field full">
                    <label className="quote-message-label" htmlFor="quote-message">
                      {tr(
                        locale,
                        "PRÉCISEZ L’OBJET DE VOTRE DEMANDE (OPTIONNEL)",
                        "TELL US ABOUT YOUR PLANS (OPTIONAL)",
                      )}
                    </label>
                    <textarea
                      id="quote-message"
                      ref={projectDescriptionRef}
                      maxLength={4000}
                      value={message}
                      onChange={(e) => {
                        resumeQuoteDraft();
                        setMessage(e.target.value);
                        setAssistantResult(null);
                        setAssistantApplied(false);
                      }}
                      placeholder={tr(
                        locale,
                        "Occasion, préférences, besoins techniques, demandes spéciales... Plus vous nous en dites, mieux nous pourrons vous accompagner.",
                        "Occasion, preferences, technical requests, special needs... Tell us as much as you can.",
                      )}
                    />
                    {method === "assistant" && (
                      <div className="quote-assistant-actions">
                        <button
                          type="button"
                          className="btn btn-outline"
                          onClick={analyzeProject}
                          disabled={assistantBusy}
                        >
                          {assistantBusy ? (
                            <Loader2 size={15} className="spin" />
                          ) : (
                            <Sparkles size={15} />
                          )}{" "}
                          {assistantBusy
                            ? tr(
                                locale,
                                "Compréhension en cours...",
                                "Understanding...",
                              )
                            : tr(
                                locale,
                                "Préparer ma sélection avec l’IA",
                                "Prepare my selection with AI",
                              )}
                        </button>
                        {assistantApplied && (
                          <span className="assistant-success">
                            <Check size={14} />
                            {tr(
                              locale,
                              "Proposition ajoutée à votre sélection",
                              "Proposal added to your selection",
                            )}
                          </span>
                        )}
                      </div>
                    )}
                    {method === "assistant" && assistantResult && (
                      <div className="quote-assistant-result" aria-live="polite">
                        <strong>
                          {assistantResult.canApply
                            ? tr(locale, "Notre proposition", "Our proposal")
                            : tr(locale, "Aucune proposition pour le moment", "No proposal yet")}
                        </strong>
                        {roomMixer && (() => {
                          const rows = roomMixer.flatMap((option) => {
                            const item = items.find((entry) => entry.id === option.catalogItemId);
                            if (!item) return [];
                            const reason = assistantResult.lines.find((line) => line.catalogItemId === item.id)?.reason;
                            const max = roomLimit(option);
                            const details = [
                              assistantPrice(item),
                              tr(locale, `${item.capacity} pers. max`, `up to ${item.capacity} guests`),
                              reason,
                              max > 0 && max < 50 ? tr(locale, `${max} dispo.`, `${max} left`) : "",
                            ].filter(Boolean).join(" · ");
                            return [{ id: item.id, name: (locale === "en" ? item.nameEn : item.nameFr).trim(), details, quantity: roomsInCart(item.id), max, capacity: Math.max(1, item.capacity) }];
                          });
                          const chosen = rows.filter((row) => row.quantity > 0);
                          const only = chosen.length === 1 ? chosen[0] : null;
                          return (
                            <QuoteRoomMixer
                              rows={rows}
                              locale={locale}
                              disabled={assistantBusy}
                              onChange={(itemId, quantity) => setAssistantRooms([{ id: itemId, quantity }])}
                              onReplace={only ? (itemId) => {
                                const target = rows.find((row) => row.id === itemId)!;
                                const elsewhere = Math.max(0, peopleMax - only.capacity * only.quantity);
                                const guests = typeof people === "number" ? Math.ceil(Math.max(0, people - elsewhere) / target.capacity) : 0;
                                setAssistantRooms([
                                  { id: only.id, quantity: 0 },
                                  { id: itemId, quantity: Math.min(target.max, Math.max(only.quantity, guests)) },
                                ]);
                              } : undefined}
                            />
                          );
                        })()}
                        {assistantResult.lines.some((line) => !(roomMixer && line.category === "accommodation")) && <ul>
                          {assistantResult.lines.map((line, index) => {
                            if (roomMixer && line.category === "accommodation") return null;
                            const item = items.find((entry) => entry.id === line.catalogItemId);
                            const mealLabels = line.mealTypes?.map((meal) => meals.find((entry) => entry[0] === meal)?.[locale === "en" ? 2 : 1] || meal).join(" · ");
                            const alternatives = (line.alternatives || []).flatMap((entry) => {
                              const other = items.find((candidate) => candidate.id === entry.catalogItemId);
                              return other ? [{ ...entry, item: other }] : [];
                            });
                            return (
                            <li key={`${line.requestedLabel}-${index}`}>
                              <span className="assistant-line-title">
                              {line.quantity} × {item ? (locale === "en" ? item.nameEn : item.nameFr) : line.requestedLabel}
                              {line.dates?.length
                                ? ` · ${line.dates.join(", ")}`
                                : ""}
                              {mealLabels ? ` · ${mealLabels}` : ""}
                              {line.orderTime ? ` · ${line.orderTime}` : ""}
                              </span>
                              {item && (
                                <span className="assistant-line-meta">
                                  {assistantPrice(item)}
                                  {line.reason ? ` · ${line.reason}` : ""}
                                </span>
                              )}
                              {item && alternatives.length > 0 && (
                                <div className="assistant-alternatives" role="group" aria-label={tr(locale, "Autres choix possibles", "Other options")}>
                                  <span>{tr(locale, "Autres choix possibles :", "Other options:")}</span>
                                  {alternatives.map((entry) => (
                                    <button
                                      type="button"
                                      key={entry.catalogItemId}
                                      className="assistant-alternative"
                                      disabled={assistantBusy || remaining[entry.catalogItemId] === 0}
                                      onClick={() => swapAssistantLine(index, entry.catalogItemId)}
                                    >
                                      <b>{entry.quantity} × {locale === "en" ? entry.item.nameEn : entry.item.nameFr}</b>
                                      <small>{assistantPrice(entry.item)}</small>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </li>
                            );
                          })}
                        </ul>}
                        {assistantResult.questions.length > 0 && (
                          <div className="assistant-questions">
                            <strong>
                              {tr(locale, "Bon à savoir", "Good to know")}
                            </strong>
                            {assistantResult.questions.map((question) => (
                              <p key={question}>{question}</p>
                            ))}
                          </div>
                        )}
                        {assistantResult.warnings.map((warning) => (
                          <p className="assistant-warning" key={warning}>
                            {warning}
                          </p>
                        ))}
                        {assistantResult.canApply && (
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={applyAssistantResult}
                            disabled={assistantApplied}
                          >
                            {tr(
                              locale,
                              assistantApplied
                                ? "Proposition utilisée"
                                : "Utiliser cette proposition",
                              assistantApplied
                                ? "Proposal used"
                                : "Use this proposal",
                            )}
                          </button>
                        )}
                        {!assistantResult.canApply && (
                          <button
                            type="button"
                            className="btn btn-outline"
                            onClick={() => {
                              chooseMethod("manual");
                              document.querySelector(".quote-form-layout")?.scrollIntoView({ behavior: "smooth", block: "start" });
                            }}
                          >
                            {tr(locale, "Parcourir le catalogue", "Browse the catalog")}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <div className="form-card">
                <div className="form-step">
                  <b>03</b>
                  <span>
                    {tr(locale, "COMMENT VOUS RECONTACTER", "HOW TO REACH YOU")}
                  </span>
                </div>
                <h2>
                  {tr(locale, "Restons en contact", "Let's stay in touch")}
                </h2>
                {signedIn && me ? (
                  <div className="form-grid">
                    <div className="account-welcome signed-contact-card">
                      <div>
                        <span className="eyebrow">
                          <span className="eyebrow-line" />
                          {tr(
                            locale,
                            "DEVIS À VOTRE NOM",
                            "QUOTE UNDER YOUR NAME",
                          )}
                        </span>
                        <h3>
                          <UserRound size={18} />
                          {me.fullName}
                        </h3>
                        <p>
                          {me.email}
                          {me.phone ? ` · ${me.phone}` : ""}
                        </p>
                      </div>
                      <Link className="btn btn-outline" href="/compte">
                        <ShieldCheck size={15} />
                        {tr(locale, "Mon compte", "My account")}
                      </Link>
                    </div>
                    {!me.phone && (
                      <label className="field full">
                        <span>
                          {tr(
                            locale,
                            "TÉLÉPHONE À AJOUTER AU DEVIS",
                            "PHONE NUMBER FOR THE QUOTE",
                          )}{" "}
                          *
                        </span>
                        <input
                          type="tel"
                          required
                          minLength={6}
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="+237 6..."
                        />
                        <small className="field-hint">
                          {tr(
                            locale,
                            "Votre compte ne contient pas encore de téléphone.",
                            "Your account does not have a phone number yet.",
                          )}
                        </small>
                      </label>
                    )}
                    <label className="field full">
                      <span>
                        {tr(
                          locale,
                          "ENTREPRISE / ORGANISATION (OPTIONNEL)",
                          "COMPANY / ORGANIZATION (OPTIONAL)",
                        )}
                      </span>
                      <input
                        value={company}
                        onChange={(e) => setCompany(e.target.value)}
                        placeholder={tr(
                          locale,
                          "Nom de votre entreprise",
                          "Your company name",
                        )}
                      />
                    </label>
                  </div>
                ) : (
                  <div className="form-grid">
                    <label className="field full">
                      <span>{tr(locale, "NOM COMPLET", "FULL NAME")} *</span>
                      <input
                        required
                        minLength={2}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder={tr(
                          locale,
                          "Votre nom et prénom",
                          "Your first and last name",
                        )}
                      />
                    </label>
                    <label className="field">
                      <span>E-MAIL *</span>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="vous@exemple.com"
                      />
                    </label>
                    <label className="field">
                      <span>{tr(locale, "TÉLÉPHONE", "PHONE")} *</span>
                      <input
                        type="tel"
                        required
                        minLength={6}
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+237 6..."
                      />
                    </label>
                    <label className="field full">
                      <span>
                        {tr(
                          locale,
                          "ENTREPRISE / ORGANISATION (OPTIONNEL)",
                          "COMPANY / ORGANIZATION (OPTIONAL)",
                        )}
                      </span>
                      <input
                        value={company}
                        onChange={(e) => setCompany(e.target.value)}
                        placeholder={tr(
                          locale,
                          "Nom de votre entreprise",
                          "Your company name",
                        )}
                      />
                    </label>
                  </div>
                )}
                <label className="consent-line">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(e) => setConsent(e.target.checked)}
                  />
                  <span>
                    {tr(
                      locale,
                      "J’accepte l’utilisation de mes données pour le traitement de ma demande conformément à la ",
                      "I agree to the use of my data to process your request under the ",
                    )}
                    <Link href="/pages/confidentialite" target="_blank">
                      {tr(
                        locale,
                        "politique de confidentialité",
                        "privacy policy",
                      )}
                    </Link>
                    .
                  </span>
                </label>
                {error && (
                  <div className="notice notice-error" role="alert">
                    {error}
                  </div>
                )}
                <button
                  className="btn btn-primary form-submit"
                  type="submit"
                  disabled={loading}
                >
                  {loading ? (
                    <Loader2 size={17} className="spin" />
                  ) : (
                    <Heart size={17} />
                  )}{" "}
                  {loading
                    ? tr(locale, "Envoi en cours...", "Sending...")
                    : tr(
                        locale,
                        "Envoyer ma demande de devis",
                        "Send my quote request",
                      )}
                  <ArrowRight size={16} />
                </button>
                <p className="form-note">
                  {tr(
                    locale,
                    "Gratuit et sans engagement. Notre équipe vous répondra personnellement.",
                    "Free and with no obligation. Our team will reply personally.",
                  )}
                </p>
              </div>
            </form>
            <aside>
              <div className="summary-card">
                <span className="eyebrow eyebrow-light">
                  <span className="eyebrow-line" />
                  {tr(locale, "VOTRE OBJET", "YOUR PLANS")}
                </span>
                <h3 className="quote-summary-title">
                  {tr(locale, "Votre sélection", "Your selection")}
                </h3>
                {cartItems.length ? (
                  <div className="cart-list">
                    {cartItems.map(({ item, line }) => (
                      <div key={line.lineId} className="cart-line">
                        <div className="cart-line-name">
                          <strong>
                            {locale === "en" ? item.nameEn : item.nameFr}
                          </strong>
                          <button
                            type="button"
                            onClick={() => removeLine(line.lineId)}
                            aria-label="Supprimer"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                        <span>
                          {formatXaf(item.price, locale)} /{" "}
                          {item.pricingUnit === "night"
                            ? tr(locale, "nuit", "night")
                            : item.pricingUnit === "day"
                              ? tr(locale, "jour", "day")
                              : tr(locale, "pers.", "person")}
                        </span>
                        {item.category === "restaurant" && (
                          <button
                            type="button"
                            className="quote-config-chip"
                            onClick={() => loadRestaurantLine(line)}
                          >
                            {line.meal_types?.map((meal) => meals.find((entry) => entry[0] === meal)?.[locale === "en" ? 2 : 1] || meal).join(" · ") ||
                              tr(locale, "Configurer", "Configure")}{" "}
                            {line.order_dates?.length
                              ? ` · ${line.order_dates.join(", ")}`
                              : ""}
                            {line.order_time ? ` · ${line.order_time}` : ""}
                          </button>
                        )}
                        <div className="cart-quantity">
                          <button
                            type="button"
                            onClick={() => changeQty(line.lineId, -1)}
                            disabled={line.quantity <= 1}
                          >
                            <Minus size={12} />
                          </button>
                          <b>{line.quantity}</b>
                          <button
                            type="button"
                            onClick={() => changeQty(line.lineId, 1)}
                            disabled={line.quantity >= stockLeft(cart, line.property_id, line.lineId)}
                          >
                            <Plus size={12} />
                          </button>
                        </div>
                        <small className="cart-line-total">
                          {formatXaf(
                            quoteLineTotal(
                              lineFor(item, line, checkIn, checkOut),
                            ),
                            locale,
                          )}
                        </small>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="cart-empty">
                    <Sparkles size={28} />
                    <p>
                      {tr(
                        locale,
                        "Sélectionnez des prestations à gauche, ou décrivez simplement votre besoin.",
                        "Add items on the left, or simply describe what you have in mind.",
                      )}
                    </p>
                  </div>
                )}
                <div className="summary-row">
                  <span>{tr(locale, "Dates", "Dates")}</span>
                  <strong>
                    {checkIn && checkOut ? `${checkIn} → ${checkOut}` : "—"}
                  </strong>
                </div>
                <div className="summary-row">
                  <span>{tr(locale, "Personnes", "Guests")}</span>
                  <strong>{people}</strong>
                </div>
                <div className="summary-total">
                  <span>
                    {tr(locale, "Estimation indicative", "Indicative estimate")}
                  </span>
                  <strong>
                    {cartItems.length ? formatXaf(estimate, locale) : "—"}
                  </strong>
                </div>
                <p className="summary-caption">
                  {tr(
                    locale,
                    "Ce calcul est indicatif. Le montant global final en XAF TTC sera défini par notre équipe et envoyé dans votre devis PDF. Aucun paiement à cette étape.",
                    "This is only an estimate. Our team will set the final total in XAF incl. tax and email your PDF quote. No payment is due now.",
                  )}
                </p>
              </div>
              <div className="summary-help">
                <strong>
                  {tr(locale, "Besoin d’un conseil ?", "Need a little help?")}
                </strong>
                <p>
                  {tr(
                    locale,
                    "Notre équipe est aussi disponible sur WhatsApp pour étudier votre objet avec vous.",
                    "Our team is also available on WhatsApp to help plan your project.",
                  )}
                </p>
                <a
                  href={whatsappUrl(
                    settings.whatsapp,
                    tr(
                      locale,
                      "Bonjour Palacio Hotel, j'aimerais demander un devis personnalisé.",
                      "Hello Palacio Hotel, I'd like a tailored quote.",
                    ),
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <WhatsAppMark size={21} />
                  {tr(locale, "Échanger sur WhatsApp", "Chat on WhatsApp")}
                  <ArrowUpRight size={16} />
                </a>
              </div>
            </aside>
          </div>
        </div>
      </section>
    </main>
  );
}
