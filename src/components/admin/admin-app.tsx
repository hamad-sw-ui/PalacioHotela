"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Activity, ArrowDownToLine, ArrowRight, ArrowUpRight, Bell, Building2, CalendarDays, Check, ChevronRight, Clock3, CreditCard, Download, ExternalLink, Eye, FileText, Globe2, LayoutDashboard, Loader2, LogOut, Mail, MapPin, Menu, Pencil, Plus, Search, Send, Settings2, Trash2, TrendingUp, Users, X } from "lucide-react";
import type { AdminData, AdminAction, Resource, Section } from "@/components/admin/types";
import { AdminEditor } from "@/components/admin/admin-editor";
import { AdminQuoteWindow } from "@/components/admin/admin-quote-window";
import { AdminBookingWindow } from "@/components/admin/admin-booking-window";
import { AdminSettings } from "@/components/admin/admin-settings";
import { itemSlides } from "@/lib/catalog-gallery";
import { formatXaf } from "@/lib/format";
import { notificationMatchesRead } from "@/lib/notification-links";
import { activityTarget } from "@/lib/activity-links";
import { requestKindLabel } from "@/lib/request-kind";
import { authFetch, setSessionToken } from "@/lib/client-session";

const nav: { section: Section; fr: string; en: string; icon: typeof LayoutDashboard }[] = [
  { section: "overview", fr: "Vue d’ensemble", en: "Overview", icon: LayoutDashboard },
  { section: "reservations", fr: "Réservations", en: "Bookings", icon: CalendarDays },
  { section: "devis", fr: "Demandes de devis", en: "Quote requests", icon: FileText },
  { section: "catalogue", fr: "Catalogue & espaces", en: "Catalog & spaces", icon: Building2 },
  { section: "pages", fr: "Pages & contenu", en: "Pages & content", icon: Globe2 },
  { section: "utilisateurs", fr: "Utilisateurs", en: "Users", icon: Users },
  { section: "messages", fr: "Messages", en: "Messages", icon: Mail },
  { section: "notifications", fr: "Notifications", en: "Notifications", icon: Bell },
  { section: "activite", fr: "Traçabilité", en: "Activity log", icon: Activity },
  { section: "parametres", fr: "Paramètres", en: "Settings", icon: Settings2 },
];
const resourceBySection: Partial<Record<Section, Resource>> = { reservations: "bookings", devis: "quotes", catalogue: "catalog", pages: "pages", utilisateurs: "users", messages: "messages" };
const bulkOptions: Record<string, { value: string; label: [string, string]; confirm?: boolean }[]> = {
  bookings: [
    { value: "set_status:confirmed", label: ["Confirmer", "Confirm"] },
    { value: "set_status:checked_in", label: ["Marquer arrivé", "Mark checked in"] },
    { value: "set_status:checked_out", label: ["Marquer terminé", "Mark completed"] },
    { value: "set_status:cancelled", label: ["Annuler", "Cancel"], confirm: true },
    { value: "set_payment_status:paid", label: ["Marquer payé", "Mark paid"] },
    { value: "delete", label: ["Supprimer", "Delete"], confirm: true },
  ],
  quotes: [
    { value: "set_status:in_review", label: ["Passer en étude", "Move to review"] },
    { value: "set_status:negotiating", label: ["Mettre en négociation", "Move to negotiation"] },
    { value: "delete", label: ["Supprimer", "Delete"], confirm: true },
  ],
  catalog: [
    { value: "set_active:true", label: ["Publier", "Publish"] },
    { value: "set_active:false", label: ["Masquer", "Hide"] },
    { value: "set_featured:true", label: ["Mettre en avant", "Feature"] },
    { value: "set_featured:false", label: ["Retirer de la une", "Unfeature"] },
    { value: "delete", label: ["Supprimer", "Delete"], confirm: true },
  ],
  pages: [
    { value: "set_published:true", label: ["Publier", "Publish"] },
    { value: "set_published:false", label: ["Mettre en brouillon", "Unpublish"] },
    { value: "delete", label: ["Supprimer", "Delete"], confirm: true },
  ],
  users: [
    { value: "set_active:true", label: ["Activer", "Activate"] },
    { value: "set_active:false", label: ["Désactiver", "Deactivate"], confirm: true },
    { value: "delete", label: ["Supprimer", "Delete"], confirm: true },
  ],
  messages: [
    { value: "set_status:read", label: ["Marquer lu", "Mark read"] },
    { value: "set_status:answered", label: ["Marquer répondu", "Mark answered"] },
    { value: "set_status:new", label: ["Marquer non lu", "Mark unread"] },
    { value: "delete", label: ["Supprimer", "Delete"], confirm: true },
  ],
  notifications: [
    { value: "read", label: ["Marquer lu", "Mark read"] },
    { value: "delete", label: ["Supprimer", "Delete"], confirm: true },
  ],
};
const statusNames: Record<string, [string, string]> = { pending: ["En attente", "Pending"], confirmed: ["Confirmée", "Confirmed"], checked_in: ["Arrivé", "Checked in"], checked_out: ["Terminé", "Completed"], cancelled: ["Annulée", "Cancelled"], new: ["Nouveau", "New"], in_review: ["En étude", "In review"], quote_sent: ["Devis envoyé", "Quote sent"], negotiating: ["Négociation", "Negotiating"], accepted: ["Accepté", "Accepted"], rejected: ["Refusé", "Rejected"], expired: ["Expiré", "Expired"], paid: ["Payé", "Paid"], refunded: ["Remboursé", "Refunded"], pay_on_site: ["Sur place", "At hotel"], awaiting_payment: ["En attente", "Awaiting"], read: ["Lu", "Read"], answered: ["Répondu", "Answered"] };

export function AdminApp({ onSignedOut }: { onSignedOut: () => void }) {
  const router = useRouter();
  const [data, setData] = useState<AdminData | null>(null);
  const [loading, setLoading] = useState(true);
  const [section, setSectionState] = useState<Section>("overview");
  const [locale, setLocale] = useState<"fr" | "en">("fr");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [monthOffset, setMonthOffset] = useState(0);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [editor, setEditor] = useState<{ resource: Resource; record: Record<string, unknown> | null } | null>(null);
  const [clientPage, setClientPage] = useState<{ token: string; reference: string } | null>(null);
  const [bookingPage, setBookingPage] = useState<{ token: string; reference: string } | null>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkChoice, setBulkChoice] = useState("");
  const T = (fr: string, en: string) => locale === "en" ? en : fr;
  const statusLabel = (s: string) => T(...(statusNames[s] || [s, s]));
  const kindLabel = (kind: string) => requestKindLabel(kind, locale);
  const fmtDate = (value: string | Date | null | undefined) => value ? new Date(value).toLocaleDateString(locale === "en" ? "en-GB" : "fr-FR", { day: "2-digit", month: "short", year: "numeric" }) : "—";
  const fetchGeneration = useRef(0);
  const fetchData = useCallback(async () => {
    const generation = ++fetchGeneration.current;
    try {
      const response = await authFetch("/api/admin/data", { cache: "no-store" });
      if (generation !== fetchGeneration.current) return;
      if (response.status === 401) { onSignedOut(); return; }
      if (!response.ok) throw new Error("Access denied");
      const json = await response.json();
      if (generation !== fetchGeneration.current) return;
      setData(json);
      setSelectedIds([]);
      setBulkChoice("");
    } catch {
      if (generation === fetchGeneration.current) setToast({ text: "Impossible de charger les données.", error: true });
    } finally {
      if (generation === fetchGeneration.current) setLoading(false);
    }
  }, [onSignedOut]);
  useEffect(() => { const key = new URLSearchParams(window.location.search).get("section") as Section; if (nav.some((item) => item.section === key)) setSectionState(key); void fetchData(); }, [fetchData]);
  useEffect(() => { if (toast) { const timeout = setTimeout(() => setToast(null), 5000); return () => clearTimeout(timeout); } }, [toast]);
  function setSection(next: Section) { setSectionState(next); setSearch(""); setStatusFilter("all"); setSelectedIds([]); setBulkChoice(""); setSidebarOpen(false); setBellOpen(false); window.history.replaceState(null, "", next === "overview" ? "/admin" : `/admin?section=${next}`); }
  useEffect(() => { setSelectedIds([]); setBulkChoice(""); }, [section, search, statusFilter]);
  const onAction: AdminAction = async (resource, action, id, payload) => {
    try {
      const response = await authFetch("/api/admin/manage", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resource, action, id, data: payload }) });
      if (response.status === 401) { onSignedOut(); return { ok: false }; }
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Une erreur est survenue.");
      const settingsUpdated = resource === "settings" && action === "update";
      if (settingsUpdated && body.result) {
        setData((current) => current ? { ...current, settings: body.result } : current);
        router.refresh();
      }
      const quietRead = (resource === "messages" && action === "read") || (resource === "notifications" && action === "read" && payload?.quiet === true);
      if (!quietRead) setToast({ text: action === "reply" && body.result?.emailSent === false ? T("Réponse enregistrée. SMTP non configuré : l’e-mail n’a pas été envoyé.", "Reply saved. SMTP is not configured: the email was not sent.") : action === "reply" ? T("Réponse envoyée.", "Reply sent.") : action === "send" && body.result?.emailSent === false ? T("Devis publié. SMTP non configuré : envoyez le lien au client manuellement.", "Quote published. SMTP not configured: share the link manually.") : action === "bulk" && typeof body.result?.count === "number" ? T(`${body.result.count} élément(s) traité(s).${body.result.emailFailures ? ` ${body.result.emailFailures} notification(s) n’ont pas pu être envoyée(s).` : ""}`, `${body.result.count} item(s) processed.${body.result.emailFailures ? ` ${body.result.emailFailures} notification(s) could not be sent.` : ""}`) : T("Modifications enregistrées avec succès.", "Changes saved successfully.") });
      if (!settingsUpdated) await fetchData();
      return { ok: true, result: body.result };
    } catch (err) { const message = err instanceof Error ? err.message : "Erreur"; setToast({ text: message, error: true }); return { ok: false, error: message }; }
  };
  const openEditor = (resource: Resource, record?: object) => setEditor({ resource, record: record ? { ...record } as Record<string, unknown> : null });
  const [sendingQuoteId, setSendingQuoteId] = useState<number | null>(null);
  const sendQuoteFromRow = async (quote: AdminData["quotes"][number]) => {
    if (!confirm(T(`Confirmer l'envoi du devis ${quote.reference || ""} au client ?`, `Send quote ${quote.reference || ""} to the guest?`))) return;
    setSendingQuoteId(quote.id);
    const response = await onAction("quotes", "send", quote.id, { adminNotes: quote.adminNotes });
    setSendingQuoteId(null);
    if (response.ok) setToast({ text: T(`Devis ${quote.reference || ""} envoyé au client.`, `Quote ${quote.reference || ""} sent to the guest.`) });
  };
  const canSendQuote = (status: string) => ["new", "in_review", "quote_sent", "negotiating"].includes(status);
  const quoteStatusTransitions: Record<string, string[]> = {
    new: ["in_review", "cancelled", "rejected", "expired"],
    in_review: ["negotiating", "rejected", "expired", "cancelled"],
    quote_sent: ["negotiating", "rejected", "expired", "cancelled"],
    negotiating: ["in_review", "accepted", "rejected", "expired", "cancelled"],
    accepted: ["negotiating", "rejected", "expired"],
    rejected: ["negotiating", "accepted", "expired"],
    expired: ["negotiating", "rejected", "accepted"],
    cancelled: [],
  };
  const quoteTransitionTargets = (status: string) => (quoteStatusTransitions[status] || []).filter((next) => next !== status);
  async function changeQuoteStatus(quote: AdminData["quotes"][number], status: string) {
    if (!status) return;
    if (status === "cancelled" && !window.confirm(T(`Confirmer l'annulation de la demande ${quote.reference || ""} ?`, `Cancel request ${quote.reference || ""}?`))) return;
    await onAction("quotes", "update", quote.id, { status });
  }
  function openMessage(message: AdminData["messages"][number]) {
    openEditor("messages", message.status === "new" ? { ...message, status: "read" } : message);
    if (message.status === "new") void onAction("messages", "read", message.id);
  }
  function openAdminNotification(href: string) {
    const url = new URL(href || "/admin", window.location.origin);
    if (url.pathname !== "/admin") return;
    const next = url.searchParams.get("section") as Section;
    if (nav.some((item) => item.section === next)) setSection(next);
    const quoteId = Number(url.searchParams.get("quote") || 0);
    const quote = data?.quotes.find((entry) => entry.id === quoteId);
    if (quote) openEditor("quotes", quote);
    const messageId = Number(url.searchParams.get("message") || 0);
    const message = data?.messages.find((entry) => entry.id === messageId);
    if (message) openMessage(message);
    const bookingId = Number(url.searchParams.get("booking") || 0);
    const booking = data?.bookings.find((entry) => entry.id === bookingId);
    if (booking) openEditor("bookings", booking);
  }
  function openActivity(entity: string, entityId: number | null) {
    const target = activityTarget(entity);
    if (!target || !entityId || !data) return;
    if (target === "bookings") { const record = data.bookings.find((entry) => entry.id === entityId); if (record) openEditor("bookings", record); }
    else if (target === "quotes") { const record = data.quotes.find((entry) => entry.id === entityId); if (record) openEditor("quotes", record); }
    else if (target === "messages") { const record = data.messages.find((entry) => entry.id === entityId); if (record) openMessage(record); }
    else if (target === "catalog") { const record = data.catalog.find((entry) => entry.id === entityId); if (record) openEditor("catalog", record); }
    else if (target === "pages") { const record = data.pages.find((entry) => entry.id === entityId); if (record) openEditor("pages", record); }
    else if (target === "users") { const record = data.users.find((entry) => entry.id === entityId); if (record) openEditor("users", record); }
  }
  async function logout() { await authFetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "logout" }) }).catch(() => undefined); setSessionToken(null); onSignedOut(); }
  function exportCsv() {
    if (!data) return;
    const records = section === "reservations" ? data.bookings : section === "devis" ? data.quotes : section === "catalogue" ? data.catalog : section === "utilisateurs" ? data.users : section === "activite" ? data.activity : section === "pages" ? data.pages : data.messages;
    const rows = records.map((entry) => Object.fromEntries(Object.entries(entry).filter(([key]) => !["publicToken", "selectedItems", "passwordHash", "googleSub"].includes(key))));
    if (!rows.length) return;
    const headers = Object.keys(rows[0]);
    const csv = "\ufeff" + [headers.join(";"), ...rows.map((row) => headers.map((key) => `"${String((row as Record<string, unknown>)[key] ?? "").replaceAll('"', '""')}"`).join(";"))].join("\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })); a.download = `palacio-${section}-${new Date().toISOString().slice(0,10)}.csv`; a.click(); URL.revokeObjectURL(a.href);
  }
  const currentNav = nav.find((entry) => entry.section === section) || nav[0];
  const query = search.toLowerCase().trim();
  const monthlyView = ["reservations", "devis"].includes(section);
  const dateFilterActive = Boolean(dateFrom || dateTo);
  const inVisiblePeriod = (value: string | Date | null | undefined) => {
    if (!value) return false;
    const iso = String(new Date(value).toISOString().slice(0, 10));
    if (dateFilterActive) {
      if (dateFrom && iso < dateFrom) return false;
      if (dateTo && iso > dateTo) return false;
      return true;
    }
    const cursor = new Date();
    cursor.setUTCDate(1);
    cursor.setUTCMonth(cursor.getUTCMonth() + monthOffset);
    const monthKey = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, "0")}`;
    return iso.startsWith(monthKey);
  };
  const monthLabel = (() => {
    const cursor = new Date();
    cursor.setUTCDate(1);
    cursor.setUTCMonth(cursor.getUTCMonth() + monthOffset);
    return cursor.toLocaleDateString(locale === "en" ? "en-GB" : "fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
  })();
  const filtered = useMemo(() => {
    if (!data) return { bookings: [], quotes: [], catalog: [], pages: [], users: [], messages: [], activity: [] } as Pick<AdminData, "bookings" | "quotes" | "catalog" | "pages" | "users" | "messages" | "activity">;
    const match = (value: unknown) => !query || JSON.stringify(value).toLowerCase().includes(query);
    const monthly = monthlyView ? inVisiblePeriod : null;
    return {
      bookings: data.bookings.filter((b) => match(b) && (statusFilter === "all" || b.status === statusFilter) && (!monthly || monthly(b.createdAt))),
      quotes: data.quotes.filter((q) => match(q) && (statusFilter === "all" || q.status === statusFilter) && (!monthly || monthly(q.createdAt))),
      catalog: data.catalog.filter(match),
      pages: data.pages.filter(match),
      users: data.users.filter(match),
      messages: data.messages.filter((m) => match(m) && (statusFilter === "all" || m.status === statusFilter)),
      activity: data.activity.filter(match),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, query, statusFilter, monthOffset, dateFrom, dateTo, monthlyView, section]);
  if (loading) return <div className="admin-loading"><Loader2 className="spin" size={34}/><span>PALACIO BACKOFFICE</span></div>;
  if (!data) return <div className="admin-loading"><p>{T("Accès non disponible.", "Access unavailable.")}</p><button className="btn btn-primary" onClick={() => fetchData()}>{T("Réessayer", "Retry")}</button></div>;
  if (data.admin.id === 0) {
    return (
      <div className="admin-shell"><div className="admin-demo-banner">{T("MODE DÉMO — Données de simulation uniquement. Ce n’est pas le compte administrateur de production.", "DEMO MODE — Simulation data only. Not the production administrator account.")} <button className="btn btn-primary" onClick={logout}>{T("Se déconnecter", "Sign out")}</button></div></div>
    );
  }
  const today = new Date().toLocaleDateString(locale === "en" ? "en-GB" : "fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const revenue = data.bookings.filter((b) => b.paymentStatus === "paid").reduce((total, b) => total + b.total, 0);
  const chart = Array.from({ length: 6 }, (_, i) => { const d = new Date(); d.setMonth(d.getMonth() - (5 - i)); const count = data.bookings.filter((b) => new Date(b.createdAt).getMonth() === d.getMonth() && new Date(b.createdAt).getFullYear() === d.getFullYear()).length; return { label: d.toLocaleDateString(locale === "en" ? "en-GB" : "fr-FR", { month: "short" }), count }; });
  const chartMax = Math.max(1, ...chart.map((m) => m.count));
  const currentResource = resourceBySection[section] || (section === "notifications" ? "notifications" : undefined);
  const visibleNotifications = data.notifications.filter((notification) => notificationMatchesRead(notification.read, statusFilter));
  const visibleIds = currentResource === "bookings" ? filtered.bookings.map((row) => row.id) : currentResource === "quotes" ? filtered.quotes.map((row) => row.id) : currentResource === "catalog" ? filtered.catalog.map((row) => row.id) : currentResource === "pages" ? filtered.pages.map((row) => row.id) : currentResource === "users" ? filtered.users.map((row) => row.id) : currentResource === "messages" ? filtered.messages.map((row) => row.id) : currentResource === "notifications" ? visibleNotifications.map((row) => row.id) : [];
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));
  const someVisibleSelected = visibleIds.some((id) => selectedIds.includes(id)) && !allVisibleSelected;
  function toggleSelection(id: number) { setSelectedIds((current) => current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]); }
  function toggleAllVisible() { setSelectedIds((current) => allVisibleSelected ? current.filter((id) => !visibleIds.includes(id)) : Array.from(new Set([...current, ...visibleIds]))); }
  async function runBulk() {
    if (!currentResource || !bulkChoice || !selectedIds.length) return;
    const option = bulkOptions[currentResource]?.find((entry) => entry.value === bulkChoice);
    if (!option) return;
    if (option.confirm && !window.confirm(T(`Confirmer cette action sur ${selectedIds.length} élément(s) ?`, `Confirm this action for ${selectedIds.length} item(s)?`))) return;
    const [operation, rawValue] = bulkChoice.split(":");
    const value = rawValue === "true" ? true : rawValue === "false" ? false : rawValue;
    const result = await onAction(currentResource, "bulk", undefined, { ids: selectedIds, operation, ...(rawValue !== undefined ? { value } : {}) });
    if (result.ok) { setSelectedIds([]); setBulkChoice(""); }
  }
  async function removeRecord(resource: Resource, id: number) {
    if (!window.confirm(T("Cette suppression est définitive. Confirmer ?", "This deletion is permanent. Confirm?"))) return;
    await onAction(resource, "delete", id);
  }
  async function changeBookingStatus(booking: AdminData["bookings"][number], status: string) {
    if (status === "cancelled") {
      const paidOnline = booking.paymentStatus === "paid" && (booking.paymentMethod === "card" || booking.paymentMethod === "paypal");
      const needsManualRefund = paidOnline && (booking.status === "checked_in" || booking.status === "checked_out");
      const message = needsManualRefund
        ? T("Ce séjour a commencé ou est terminé. Le remboursement devra être traité manuellement. Annuler quand même ?", "This stay has started or ended. The refund must be handled manually. Cancel anyway?")
        : paidOnline
          ? T("Confirmer l’annulation ? Le paiement en ligne sera remboursé.", "Confirm cancellation? The online payment will be refunded.")
          : T("Confirmer l’annulation de cette réservation ?", "Confirm cancellation of this booking?");
      if (!window.confirm(message)) return;
    }
    await onAction("bookings", "update", booking.id, { status });
  }
  return <div className="admin-shell"><aside className={`admin-sidebar ${sidebarOpen ? "open" : ""}`}><div className="admin-sidebar-brand">{data.settings.secondaryLogoUrl ? <img className="admin-brand-image" src={data.settings.secondaryLogoUrl} alt={data.settings.hotelName}/> : <><span className="admin-brand-icon">✦</span><div><strong>PALACIO</strong><small>H O T E L</small></div></>}<button className="admin-mobile-close" onClick={() => setSidebarOpen(false)}><X size={19}/></button></div><div className="admin-sidebar-label">{T("ESPACE DE TRAVAIL", "WORKSPACE")}</div><nav>{nav.map((item) => { const Icon = item.icon; const count = item.section === "reservations" ? data.stats.pendingBookings : item.section === "devis" ? data.stats.newQuotes : item.section === "messages" ? data.stats.messages : item.section === "notifications" ? data.stats.unread : 0; return <button key={item.section} onClick={() => setSection(item.section)} className={section === item.section ? "active" : ""}><Icon size={18} strokeWidth={1.75}/><span>{T(item.fr, item.en)}</span>{count > 0 && <em>{count}</em>}</button>; })}</nav><div className="admin-sidebar-bottom"><Link href="/" target="_blank"><ExternalLink size={17}/>{T("Voir le site", "View website")}</Link><div className="admin-sidebar-user"><span>{data.admin.fullName.slice(0,1).toUpperCase()}</span><div><strong>{data.admin.fullName}</strong><small>{data.admin.role === "admin" ? T("Administrateur", "Administrator") : T("Équipe", "Staff")}</small></div><button onClick={logout} title={T("Se déconnecter", "Sign out")}><LogOut size={17}/></button></div></div></aside><div className="admin-main"><header className="admin-topbar"><button className="admin-menu-toggle" onClick={() => setSidebarOpen(true)}><Menu size={21}/></button><div className="admin-topbar-breadcrumb"><span>Palacio Hotel</span><ChevronRight size={15}/><strong>{T(currentNav.fr, currentNav.en)}</strong></div><div className="admin-topbar-actions"><span className="admin-today">{today}</span><button className="admin-locale-switch" onClick={() => setLocale(locale === "fr" ? "en" : "fr")}>{locale.toUpperCase()} <span>⌄</span></button><div className="admin-bell-wrap"><button className="admin-bell" onClick={() => setBellOpen(!bellOpen)} aria-label="Notifications"><Bell size={19}/>{data.stats.unread > 0 && <i>{data.stats.unread}</i>}</button>{bellOpen && <div className="admin-bell-popover"><div><strong>{T("Notifications", "Notifications")}</strong><button onClick={() => { void onAction("notifications", "read_all"); setBellOpen(false); }}>{T("Tout marquer lu", "Mark all read")}</button></div>{data.notifications.slice(0,5).map((n) => <button key={n.id} onClick={() => { void onAction("notifications", "read", n.id); setBellOpen(false); openAdminNotification(n.href); }} className={n.read ? "read" : ""}><span className="admin-notif-dot"/><span><strong>{n.title}</strong><small>{n.message}</small></span></button>)}{data.notifications.length === 0 && <p>{T("Aucune notification.", "No notifications.")}</p>}</div>}</div><span className="admin-avatar">{data.admin.fullName.slice(0,1).toUpperCase()}</span></div></header><div className="admin-content">
    {section === "overview" && <><div className="admin-welcome"><div><span>✦ &nbsp; PALACIO HOTEL · {T("TABLEAU DE BORD", "DASHBOARD")}</span><h1>{T("Bonjour", "Good day")}, {data.admin.fullName.split(" ")[0]} <span>✦</span></h1><p>{T("Voici ce qui se passe aujourd’hui dans votre établissement.", "Here's what's happening at your hotel today.")}</p><button onClick={() => setSection("reservations")}>{T("Gérer les réservations", "Manage bookings")}<ArrowRight size={16}/></button></div><div className="admin-welcome-art">PALACIO</div></div><div className="admin-metrics"><div className="admin-metric"><div><span>{T("Réservations", "Bookings")}</span><CalendarDays size={20}/></div><strong>{data.stats.bookings.toString().padStart(2,"0")}</strong><small><i/> {data.stats.pendingBookings} {T("en attente de validation", "awaiting review")}</small></div><div className="admin-metric"><div><span>{T("Demandes de devis", "Quote requests")}</span><FileText size={20}/></div><strong>{data.stats.quotes.toString().padStart(2,"0")}</strong><small><i/> {data.stats.newQuotes} {T("nouvelles demandes", "new requests")}</small></div><div className="admin-metric"><div><span>{T("Paiements reçus", "Payments received")}</span><CreditCard size={20}/></div><strong className="admin-revenue">{formatXaf(revenue, locale)}</strong><small><TrendingUp size={13}/> {T("Montant des réservations payées", "Total of paid bookings")}</small></div><div className="admin-metric"><div><span>{T("À traiter", "Needs attention")}</span><Bell size={20}/></div><strong>{String(data.stats.unread + data.stats.messages).padStart(2,"0")}</strong><small><i/> {T("notifications et messages", "notifications and messages")}</small></div></div><div className="admin-overview-grid"><div className="admin-panel"><div className="admin-panel-heading"><div><h2>{T("Réservations récentes", "Recent bookings")}</h2><p>{T("Les dernières demandes de vos clients", "Your guests' latest requests")}</p></div><button onClick={() => setSection("reservations")}>{T("Voir tout", "View all")} <ArrowRight size={15}/></button></div>{data.bookings.slice(0,5).length ? data.bookings.slice(0,5).map((b) => <button className="admin-recent-row" key={b.id} onClick={() => openEditor("bookings", b)}><span className="admin-recent-avatar">{b.guestName.slice(0,1).toUpperCase()}</span><span><strong>{b.guestName}</strong><small>{b.itemName} · {b.reference}</small></span><span className={`status-pill ${b.status}`}>{statusLabel(b.status)}</span><ChevronRight size={16}/></button>) : <div className="admin-no-data">{T("Aucune réservation pour le moment.", "No bookings yet.")}</div>}</div><div className="admin-panel"><div className="admin-panel-heading"><div><h2>{T("Devis à suivre", "Quotes to review")}</h2><p>{T("Vos propositions en cours", "Your active proposals")}</p></div><button onClick={() => setSection("devis")}>{T("Voir tout", "View all")} <ArrowRight size={15}/></button></div>{data.quotes.slice(0,5).length ? data.quotes.slice(0,5).map((q) => <button className="admin-recent-row" key={q.id} onClick={() => openEditor("quotes", q)}><span className="admin-recent-avatar gold"><FileText size={16}/></span><span><strong>{q.guestName}</strong><small>{q.reference} · {kindLabel(q.requestKind)}</small></span><span className={`status-pill ${q.status}`}>{statusLabel(q.status)}</span><ChevronRight size={16}/></button>) : <div className="admin-no-data">{T("Aucune demande de devis pour le moment.", "No quotes yet.")}</div>}</div></div><div className="admin-overview-grid lower"><div className="admin-panel"><div className="admin-panel-heading"><div><h2>{T("Activité des réservations", "Booking activity")}</h2><p>{T("Volume sur les six derniers mois", "Volume over the last six months")}</p></div><CalendarDays size={19}/></div><div className="admin-chart">{chart.map((m, i) => <div className="admin-chart-column" key={"chart-" + i}><span>{m.count || ""}</span><div style={{ height: `${Math.max(6, m.count / chartMax * 145)}px` }}/><small>{m.label}</small></div>)}</div></div><div className="admin-panel admin-quick-panel"><div className="admin-panel-heading"><div><h2>{T("Accès rapides", "Quick actions")}</h2><p>{T("Ce dont vous avez besoin, en un clic", "What you need, one click away")}</p></div></div><button onClick={() => openEditor("bookings")}><span><CalendarDays size={18}/></span>{T("Ajouter une réservation", "Add a booking")}<ArrowUpRight size={17}/></button><button onClick={() => openEditor("quotes")}><span><FileText size={18}/></span>{T("Créer un devis", "Create a quote")}<ArrowUpRight size={17}/></button><button onClick={() => openEditor("catalog")}><span><Building2 size={18}/></span>{T("Ajouter une prestation", "Add a catalog item")}<ArrowUpRight size={17}/></button><button onClick={() => setSection("parametres")}><span><Settings2 size={18}/></span>{T("Configurer l’hôtel", "Hotel settings")}<ArrowUpRight size={17}/></button></div></div></>}
    {section !== "overview" && <><div className="admin-page-heading"><div><span className="admin-section-eyebrow">{T("PALACIO HOTEL / ADMINISTRATION", "PALACIO HOTEL / ADMINISTRATION")}</span><h1>{T(currentNav.fr, currentNav.en)}</h1><p>{section === "reservations" ? T("Consultez et gérez les séjours de vos clients.", "Review and manage your guests' stays.") : section === "devis" ? T("Transformez les demandes en propositions personnalisées.", "Turn requests into tailored proposals.") : section === "catalogue" ? T("Maîtrisez vos hébergements, salles et services.", "Manage your rooms, venues and services.") : section === "pages" ? T("Personnalisez les pages éditoriales de votre site.", "Personalize your website's content pages.") : section === "utilisateurs" ? T("Gérez les accès de l’équipe et les comptes clients.", "Manage staff access and guest accounts.") : section === "activite" ? T("L’historique de toutes les opérations importantes.", "A history of all important operations.") : section === "parametres" ? T("Votre hôtel, votre identité, vos réglages.", "Your hotel, your identity, your settings.") : section === "messages" ? T("Les conversations qui comptent.", "Conversations that matter.") : T("Ne manquez aucune nouvelle demande.", "Never miss a new request.")}</p></div>{resourceBySection[section] && <button className="btn btn-primary" onClick={() => openEditor(resourceBySection[section]!)}><Plus size={17}/>{section === "reservations" ? T("Nouvelle réservation", "New booking") : section === "devis" ? T("Nouveau devis", "New quote") : section === "catalogue" ? T("Nouvelle prestation", "New item") : section === "pages" ? T("Nouvelle page", "New page") : section === "utilisateurs" ? T("Nouvel utilisateur", "New user") : T("Nouveau message", "New message")}</button>}</div>
    {section === "parametres" && <AdminSettings settings={data.settings} integrations={data.integrations} locale={locale} onAction={onAction} onSignedOut={onSignedOut}/>}
    {!["parametres", "notifications"].includes(section) && <div className="admin-list-toolbar"><div className="admin-search"><Search size={18}/><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={T("Rechercher par nom, référence, e-mail...", "Search by name, reference, email...")}/></div>{monthlyView && <div className="admin-month-nav"><button type="button" className="admin-secondary-button" aria-label={T("Mois précédent", "Previous month")} onClick={() => setMonthOffset((offset) => offset - 1)}>◀</button><span className="admin-month-label">{dateFilterActive ? T("Période filtrée", "Filtered period") : monthOffset === 0 ? T(`Mois actuel`, `Current month`) : monthLabel}</span><button type="button" className="admin-secondary-button" aria-label={T("Mois suivant", "Next month")} onClick={() => setMonthOffset((offset) => offset + 1)}>▶</button></div>}{monthlyView && <div className="admin-date-filter"><input type="date" value={dateFrom} max={dateTo || undefined} aria-label={T("Du", "From")} onChange={(event) => setDateFrom(event.target.value)}/><span>{T("au", "to")}</span><input type="date" value={dateTo} min={dateFrom || undefined} aria-label={T("Au", "To")} onChange={(event) => setDateTo(event.target.value)}/>{dateFilterActive && <button type="button" className="admin-secondary-button" onClick={() => { setDateFrom(""); setDateTo(""); }}>{T("Effacer", "Clear")}</button>}</div>}{["reservations", "devis", "messages"].includes(section) && <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option value="all">{T("Tous les statuts", "All statuses")}</option>{(section === "reservations" ? ["pending", "confirmed", "checked_in", "checked_out", "cancelled"] : section === "messages" ? ["new", "read", "answered"] : ["new", "in_review", "quote_sent", "negotiating", "accepted", "rejected", "expired", "cancelled"]).map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</select>}{monthlyView && !dateFilterActive && <button type="button" className="admin-secondary-button" onClick={() => setMonthOffset(0)}>{T("Tout afficher", "Show all")}</button>}<button className="admin-export" onClick={exportCsv}><ArrowDownToLine size={16}/>{T("Exporter CSV", "Export CSV")}</button></div>}
    {currentResource && selectedIds.length > 0 && <div className="admin-bulk-toolbar"><div><strong>{selectedIds.length}</strong> {T("sélectionné(s)", "selected")}</div><select value={bulkChoice} onChange={(event) => setBulkChoice(event.target.value)}><option value="">{T("Choisir une action…", "Choose an action…")}</option>{(bulkOptions[currentResource] || []).map((option) => <option key={option.value} value={option.value}>{T(...option.label)}</option>)}</select><button className="btn btn-primary" disabled={!bulkChoice} onClick={() => { void runBulk(); }}>{T("Appliquer", "Apply")}</button><button className="admin-secondary-button" onClick={() => setSelectedIds([])}>{T("Annuler", "Clear")}</button></div>}
    {section === "reservations" && <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th className="admin-select-cell"><AdminCheckbox checked={allVisibleSelected} indeterminate={someVisibleSelected} onChange={toggleAllVisible} ariaLabel={T("Tout sélectionner", "Select all")}/></th><th>{T("RÉFÉRENCE / CLIENT", "REFERENCE / GUEST")}</th><th>{T("PRESTATION", "ITEM")}</th><th>{T("DATES", "DATES")}</th><th>{T("MONTANT TTC", "TOTAL")}</th><th>{T("STATUT", "STATUS")}</th><th>{T("PAIEMENT", "PAYMENT")}</th><th/></tr></thead><tbody>{filtered.bookings.map((b) => <tr key={b.id} onClick={() => openEditor("bookings", b)}><td className="admin-select-cell"><AdminCheckbox checked={selectedIds.includes(b.id)} onChange={() => toggleSelection(b.id)} ariaLabel={T(`Sélectionner ${b.reference}`, `Select ${b.reference}`)}/></td><td><strong>{b.reference}</strong><small>{b.guestName}<br/>{b.guestEmail}</small></td><td>{b.itemName}<small>{b.guests} {T("personne(s)", "guest(s)")}</small></td><td>{b.checkIn}<small>→ {b.checkOut}</small></td><td className="admin-amount">{formatXaf(b.total, locale)}</td><td><span className={`status-pill ${b.status}`}>{statusLabel(b.status)}</span><select className="admin-status-select" value="" aria-label={T(`Modifier le statut de ${b.reference}`, `Change status for ${b.reference}`)} onClick={(event) => event.stopPropagation()} onChange={(event) => { event.stopPropagation(); void changeBookingStatus(b, event.target.value); }}><option value="" disabled>{T("Modifier…", "Change…")}</option>{["pending", "confirmed", "checked_in", "checked_out", "cancelled"].filter((status) => status !== b.status).map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}</select></td><td><span className={`status-pill ${b.paymentStatus}`}>{statusLabel(b.paymentStatus)}</span><small>{b.paymentMethod}</small></td><td><div className="admin-quote-actions"><button type="button" className="admin-secondary-button" title={T("Aperçu de la réservation (page client)", "Booking preview (client page)")} onClick={(event) => { event.stopPropagation(); setBookingPage({ token: String(b.publicToken || ""), reference: String(b.reference || "") }); }}><Eye size={16}/> {T("Aperçu", "Preview")}</button><a href={`/api/admin/bookings/${b.id}/pdf`} target="_blank" rel="noopener noreferrer" className="admin-secondary-button" onClick={(event) => event.stopPropagation()}><Download size={16}/> {T("Aperçu PDF", "PDF preview")}</a><RowActions locale={locale} onEdit={() => openEditor("bookings", b)} onDelete={() => { void removeRecord("bookings", b.id); }}/></div></td></tr>)}</tbody></table>{filtered.bookings.length === 0 && <Empty locale={locale} onCreate={() => openEditor("bookings")}/>}</div>}
    {section === "devis" && <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th className="admin-select-cell"><AdminCheckbox checked={allVisibleSelected} indeterminate={someVisibleSelected} onChange={toggleAllVisible} ariaLabel={T("Tout sélectionner", "Select all")}/></th><th>{T("RÉFÉRENCE / CLIENT", "REFERENCE / GUEST")}</th><th>{T("TYPE / PRESTATIONS", "TYPE / ITEMS")}</th><th>{T("DATE", "DATE")}</th><th>{T("MONTANT TTC", "TOTAL")}</th><th>{T("STATUT", "STATUS")}</th><th/></tr></thead><tbody>{filtered.quotes.map((q) => <tr key={q.id} onClick={() => openEditor("quotes", q)}><td className="admin-select-cell"><AdminCheckbox checked={selectedIds.includes(q.id)} onChange={() => toggleSelection(q.id)} ariaLabel={T(`Sélectionner ${q.reference}`, `Select ${q.reference}`)}/></td><td><strong>{q.reference}</strong><small>{q.guestName}<br/>{q.guestEmail}</small></td><td>{kindLabel(q.requestKind)}<small>{q.selectedItems.length} {T("élément(s)", "item(s)")}</small></td><td>{fmtDate(q.createdAt)}</td><td className="admin-amount">{q.amountTtc != null ? formatXaf(q.amountTtc, locale) : "—"}</td><td><span className={`status-pill ${q.status}`}>{statusLabel(q.status)}</span>{quoteTransitionTargets(q.status).length > 0 && <select className="admin-status-select" value="" aria-label={T(`Modifier le statut de ${q.reference}`, `Change status for ${q.reference}`)} onClick={(event) => event.stopPropagation()} onChange={(event) => { event.stopPropagation(); void changeQuoteStatus(q, event.target.value); }}><option value="" disabled>{T("Modifier…", "Change…")}</option>{quoteTransitionTargets(q.status).map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}</select>}</td><td className="admin-actions-cell"><div className="admin-quote-actions"><button type="button" className="admin-secondary-button" title={T("Aperçu de la demande (page client)", "Request preview (client page)")} onClick={(event) => { event.stopPropagation(); setClientPage({ token: String(q.publicToken || ""), reference: String(q.reference || "") }); }}><Eye size={16}/> {T("Aperçu", "Preview")}</button><a href={`/api/quotes/${q.publicToken}/pdf?kind=receipt`} target="_blank" rel="noopener noreferrer" className="admin-secondary-button" onClick={(event) => event.stopPropagation()}><Download size={16}/> {T("Aperçu PDF", "PDF preview")}</a>{canSendQuote(q.status) && <button type="button" className="btn admin-send-button" disabled={sendingQuoteId === q.id} onClick={(event) => { event.stopPropagation(); void sendQuoteFromRow(q); }}>{sendingQuoteId === q.id ? <Loader2 size={16} className="spin"/> : <Send size={16}/>} {T("Envoyer le devis", "Send quote")}</button>}<RowActions locale={locale} onEdit={() => openEditor("quotes", q)} onDelete={() => { void removeRecord("quotes", q.id); }}/></div></td></tr>)}</tbody></table>{filtered.quotes.length === 0 && <Empty locale={locale} onCreate={() => openEditor("quotes")}/>}</div>}
    {section === "catalogue" && <><div className="admin-grid-selection"><AdminCheckbox checked={allVisibleSelected} indeterminate={someVisibleSelected} onChange={toggleAllVisible} ariaLabel={T("Tout sélectionner", "Select all")}/><span>{T("Sélectionner les prestations visibles", "Select visible items")}</span></div><div className="admin-catalog-grid">{filtered.catalog.map((item) => <div className="admin-catalog-card" key={item.id}><div className="admin-catalog-photo"><AdminCheckbox checked={selectedIds.includes(item.id)} onChange={() => toggleSelection(item.id)} ariaLabel={T(`Sélectionner ${item.nameFr}`, `Select ${item.nameFr}`)}/><img onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = "/images/palacio-hero.jpg"; }} src={item.image} alt={item.nameFr}/><span className={`status-pill ${item.active ? "confirmed" : "cancelled"}`}>{item.active ? T("Publié", "Published") : T("Masqué", "Hidden")}</span>{itemSlides(item).length > 1 && <span className="admin-photo-count">{itemSlides(item).length} {T("photos", "photos")}</span>}</div><div className="admin-catalog-body"><small>{item.category.replaceAll("_", " ")}</small><h3>{locale === "en" ? item.nameEn : item.nameFr}</h3><p>{formatXaf(item.price, locale)} / {item.pricingUnit === "night" ? T("nuit", "night") : item.pricingUnit === "day" ? T("jour", "day") : item.pricingUnit === "person" ? T("personne", "person") : T("service", "service")} · {item.inventory} {T("unités", "units")}</p><div>{item.active ? <Link href={`/hebergements/${item.slug}`} target="_blank">{T("Voir la page", "View page")} <ExternalLink size={14}/></Link> : <span>{T("Masquée", "Hidden")}</span>}<RowActions locale={locale} onEdit={() => openEditor("catalog", item)} onDelete={() => { void removeRecord("catalog", item.id); }}/></div></div></div>)}{filtered.catalog.length === 0 && <Empty locale={locale} onCreate={() => openEditor("catalog")}/>}</div></>}
    {section === "pages" && <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th className="admin-select-cell"><AdminCheckbox checked={allVisibleSelected} indeterminate={someVisibleSelected} onChange={toggleAllVisible} ariaLabel={T("Tout sélectionner", "Select all")}/></th><th>{T("PAGE", "PAGE")}</th><th>URL</th><th>{T("PUBLICATION", "PUBLISHED")}</th><th>{T("DERNIÈRE MODIFICATION", "LAST UPDATED")}</th><th/></tr></thead><tbody>{filtered.pages.map((p) => <tr key={p.id} onClick={() => openEditor("pages", p)}><td className="admin-select-cell"><AdminCheckbox checked={selectedIds.includes(p.id)} onChange={() => toggleSelection(p.id)} ariaLabel={T(`Sélectionner ${p.titleFr}`, `Select ${p.titleFr}`)}/></td><td><strong>{locale === "en" ? p.titleEn : p.titleFr}</strong><small>{p.titleEn} · {p.titleFr}</small></td><td>{p.published ? <Link href={`/pages/${p.slug}`} target="_blank" onClick={(event) => event.stopPropagation()}>/pages/{p.slug}</Link> : <span>{T("Brouillon", "Draft")}</span>}</td><td><span className={`status-pill ${p.published ? "confirmed" : "cancelled"}`}>{p.published ? T("En ligne", "Live") : T("Brouillon", "Draft")}</span></td><td>{fmtDate(p.updatedAt)}</td><td><RowActions locale={locale} onEdit={() => openEditor("pages", p)} onDelete={() => { void removeRecord("pages", p.id); }}/></td></tr>)}</tbody></table>{filtered.pages.length === 0 && <Empty locale={locale} onCreate={() => openEditor("pages")}/>}</div>}
    {section === "utilisateurs" && <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th className="admin-select-cell"><AdminCheckbox checked={allVisibleSelected} indeterminate={someVisibleSelected} onChange={toggleAllVisible} ariaLabel={T("Tout sélectionner", "Select all")}/></th><th>{T("UTILISATEUR", "USER")}</th><th>{T("TÉLÉPHONE", "PHONE")}</th><th>{T("RÔLE", "ROLE")}</th><th>{T("LANGUE", "LANGUAGE")}</th><th>{T("STATUT", "STATUS")}</th><th>{T("INSCRIT LE", "JOINED")}</th><th/></tr></thead><tbody>{filtered.users.map((u) => <tr key={u.id} onClick={() => openEditor("users", u)}><td className="admin-select-cell"><AdminCheckbox checked={selectedIds.includes(u.id)} onChange={() => toggleSelection(u.id)} ariaLabel={T(`Sélectionner ${u.fullName}`, `Select ${u.fullName}`)}/></td><td><div className="admin-user-cell"><span>{u.fullName.slice(0,1).toUpperCase()}</span><div><strong>{u.fullName}</strong><small>{u.email}</small></div></div></td><td>{u.phone || "—"}</td><td><span className="admin-role">{u.role}</span></td><td>{u.locale.toUpperCase()}</td><td><span className={`status-pill ${u.active ? "confirmed" : "cancelled"}`}>{u.active ? T("Actif", "Active") : T("Inactif", "Inactive")}</span></td><td>{fmtDate(u.createdAt)}</td><td><RowActions locale={locale} onEdit={() => openEditor("users", u)} onDelete={() => { void removeRecord("users", u.id); }}/></td></tr>)}</tbody></table>{filtered.users.length === 0 && <Empty locale={locale} onCreate={() => openEditor("users")}/>}</div>}
    {section === "messages" && <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th className="admin-select-cell"><AdminCheckbox checked={allVisibleSelected} indeterminate={someVisibleSelected} onChange={toggleAllVisible} ariaLabel={T("Tout sélectionner", "Select all")}/></th><th>{T("EXPÉDITEUR", "SENDER")}</th><th>{T("SUJET", "SUBJECT")}</th><th>{T("MESSAGE", "MESSAGE")}</th><th>{T("DATE", "DATE")}</th><th>{T("STATUT", "STATUS")}</th><th/></tr></thead><tbody>{filtered.messages.map((m) => <tr key={m.id} onClick={() => openMessage(m)}><td className="admin-select-cell"><AdminCheckbox checked={selectedIds.includes(m.id)} onChange={() => toggleSelection(m.id)} ariaLabel={T(`Sélectionner ${m.name}`, `Select ${m.name}`)}/></td><td><strong>{m.name}</strong><small><a href={`mailto:${m.email}`} onClick={(event) => event.stopPropagation()}>{m.email}</a></small></td><td>{m.subject}</td><td className="admin-message-preview">{m.message}</td><td>{fmtDate(m.createdAt)}</td><td><span className={`status-pill ${m.status}`}>{statusLabel(m.status)}</span></td><td><RowActions locale={locale} onEdit={() => openMessage(m)} onDelete={() => { void removeRecord("messages", m.id); }}/></td></tr>)}</tbody></table>{filtered.messages.length === 0 && <Empty locale={locale} onCreate={() => openEditor("messages")}/>}</div>}
    {section === "notifications" && <div className="admin-notifications-page"><div className="admin-notif-toolbar"><label className="admin-notif-select"><AdminCheckbox checked={allVisibleSelected} indeterminate={someVisibleSelected} onChange={toggleAllVisible} ariaLabel={T("Tout sélectionner", "Select all")}/><span>{T("Sélectionner les notifications visibles", "Select visible notifications")}</span></label><span>{data.stats.unread} {T("non lues", "unread")}</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">{T("Toutes", "All")}</option><option value="unread">{T("Non lues", "Unread")}</option><option value="read">{T("Lues", "Read")}</option></select><button className="admin-secondary-button" onClick={() => onAction("notifications", "read_all")}><Check size={15}/>{T("Tout marquer comme lu", "Mark all as read")}</button></div>{visibleNotifications.map((n) => <div className={`admin-notif-item ${!n.read ? "unread" : ""}`} key={n.id}><AdminCheckbox checked={selectedIds.includes(n.id)} onChange={() => toggleSelection(n.id)} ariaLabel={T(`Sélectionner ${n.title}`, `Select ${n.title}`)}/><span className="admin-notif-icon">{n.type === "booking" ? <CalendarDays size={19}/> : n.type === "quote" ? <FileText size={19}/> : n.type === "payment" ? <CreditCard size={19}/> : <Mail size={19}/>}</span><div role="link" onClick={() => { if (!n.read) void onAction("notifications", "read", n.id, { quiet: true }); openAdminNotification(n.href); }}><strong>{n.title}</strong><p>{n.message}</p><small>{fmtDate(n.createdAt)}</small></div>{!n.read && <button onClick={() => onAction("notifications", "read", n.id)}>{T("Marquer lu", "Mark read")}</button>}<button className="admin-notif-delete" onClick={() => { void removeRecord("notifications", n.id); }} title={T("Supprimer", "Delete")}><X size={16}/></button></div>)}{!data.notifications.length && <Empty locale={locale}/>}</div>}
    {section === "activite" && <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>{T("DATE & HEURE", "DATE & TIME")}</th><th>{T("ACTEUR", "ACTOR")}</th><th>{T("ACTION", "ACTION")}</th><th>{T("ENTITÉ", "ENTITY")}</th><th>{T("DÉTAILS", "DETAILS")}</th></tr></thead><tbody>{filtered.activity.map((a) => { const linked = Boolean(activityTarget(a.entity) && a.entityId); return <tr key={a.id} onClick={linked ? () => openActivity(a.entity, a.entityId) : undefined} style={linked ? { cursor: "pointer" } : undefined}><td>{new Date(a.createdAt).toLocaleString(locale === "en" ? "en-GB" : "fr-FR")}</td><td><strong>{a.actorName}</strong></td><td>{a.action}</td><td><span className="admin-role">{a.entity} {a.entityId ? `#${a.entityId}` : ""}</span></td><td>{a.details || "—"}</td></tr>; })}</tbody></table>{filtered.activity.length === 0 && <Empty locale={locale}/>}</div>}
    </>}
  </div></div>{editor && <AdminEditor key={`${editor.resource}-${editor.record?.id || "new"}`} resource={editor.resource} record={editor.record} catalog={data.catalog} locale={locale} onAction={onAction} onClose={() => setEditor(null)} onOpenClientPage={(token) => setClientPage({ token, reference: String(editor.record?.reference || "") })} quoteSignatureUrl={data.settings.quoteSignatureUrl} quoteSignerName={data.settings.quoteSignerName || data.admin.fullName}/>}{clientPage && <AdminQuoteWindow token={clientPage.token} reference={clientPage.reference} locale={locale} onClose={() => setClientPage(null)}/>}{bookingPage && <AdminBookingWindow token={bookingPage.token} reference={bookingPage.reference} locale={locale} onClose={() => setBookingPage(null)}/>} {toast && <div className={`admin-toast ${toast.error ? "error" : ""}`}><span>{toast.error ? <X size={16}/> : <Check size={16}/>}</span>{toast.text}<button onClick={() => setToast(null)}><X size={14}/></button></div>}</div>;
}

function AdminCheckbox({ checked, indeterminate = false, onChange, ariaLabel }: { checked: boolean; indeterminate?: boolean; onChange: (event: ChangeEvent<HTMLInputElement>) => void; ariaLabel: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = indeterminate; }, [indeterminate]);
  return <input ref={ref} className="admin-checkbox" type="checkbox" checked={checked} aria-label={ariaLabel} onChange={onChange} onClick={(event) => event.stopPropagation()}/>;
}

function RowActions({ locale, onEdit, onDelete }: { locale: "fr" | "en"; onEdit: () => void; onDelete: () => void }) {
  return <div className="admin-row-actions" onClick={(event) => event.stopPropagation()}><button type="button" className="admin-row-action" onClick={onEdit} aria-label={locale === "en" ? "Edit" : "Modifier"} title={locale === "en" ? "Edit" : "Modifier"}><Pencil size={16}/></button><button type="button" className="admin-row-action danger" onClick={onDelete} aria-label={locale === "en" ? "Delete" : "Supprimer"} title={locale === "en" ? "Delete" : "Supprimer"}><Trash2 size={16}/></button></div>;
}

function Empty({ locale, onCreate }: { locale: "fr" | "en"; onCreate?: () => void }) { return <div className="admin-empty"><span>✦</span><h3>{locale === "en" ? "Nothing here yet" : "Rien à afficher pour le moment"}</h3><p>{locale === "en" ? "New activity will appear here." : "Les nouvelles données apparaîtront ici."}</p>{onCreate && <button onClick={onCreate} className="btn btn-primary"><Plus size={16}/>{locale === "en" ? "Add new" : "Ajouter"}</button>}</div>; }
