"use client";

import { Minus, Plus } from "lucide-react";

export type RoomMixerRow = { id: number; name: string; details: string; quantity: number; max: number };

/** Lets the visitor combine several room categories and set how many of each. */
export function QuoteRoomMixer({ rows, locale, disabled, onChange, onReplace }: {
  rows: RoomMixerRow[];
  locale: string;
  disabled?: boolean;
  onChange: (id: number, quantity: number) => void;
  onReplace?: (id: number) => void;
}) {
  const t = (fr: string, en: string) => (locale === "en" ? en : fr);
  const total = rows.reduce((sum, row) => sum + row.quantity, 0);
  const kinds = rows.filter((row) => row.quantity > 0).length;
  return (
    <div className="room-mixer" role="group" aria-label={t("Répartition des chambres", "Room mix")}>
      <p className="room-mixer-hint">
        {t("Combinez plusieurs catégories et ajustez le nombre de chambres.", "Combine several categories and adjust the number of rooms.")}
      </p>
      {rows.map((row) => (
        <div key={row.id} className={`room-mixer-row${row.quantity > 0 ? " selected" : ""}`}>
          <div className="room-mixer-info">
            <b>{row.name}</b>
            <small>{row.details}</small>
            {onReplace && row.quantity === 0 && row.max > 0 && (
              <button type="button" className="room-mixer-replace" disabled={disabled} onClick={() => onReplace(row.id)}>
                {t("Choisir à la place", "Choose instead")}
              </button>
            )}
          </div>
          {row.max === 0 && row.quantity === 0 ? (
            <span className="room-mixer-full">{t("Complet", "Full")}</span>
          ) : (
            <div className="room-mixer-stepper">
              <button type="button" disabled={disabled || row.quantity === 0} onClick={() => onChange(row.id, row.quantity - 1)} aria-label={t(`Retirer une chambre : ${row.name}`, `Remove one room: ${row.name}`)}>
                <Minus size={13} />
              </button>
              <output aria-label={t(`Nombre de chambres : ${row.name}`, `Number of rooms: ${row.name}`)}>{row.quantity}</output>
              <button type="button" disabled={disabled || row.quantity >= row.max} onClick={() => onChange(row.id, row.quantity + 1)} aria-label={t(`Ajouter une chambre : ${row.name}`, `Add one room: ${row.name}`)}>
                <Plus size={13} />
              </button>
            </div>
          )}
        </div>
      ))}
      <p className="room-mixer-total">
        {total} {t(total > 1 ? "chambres" : "chambre", total === 1 ? "room" : "rooms")}
        {kinds > 1 ? ` · ${kinds} ${t("catégories", "categories")}` : ""}
      </p>
    </div>
  );
}
