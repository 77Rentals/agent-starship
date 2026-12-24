import type { CSSProperties } from "react";
import type { StationView } from "../types";
import Station from "./Station";

type Props = { stations: StationView[]; onOpen: (key: string) => void };

type Seat = { row: number; col: number; lift: number };

// Desktop seating on a 14 column grid, each seat two columns wide. The back
// row of six sits between the seats of the front row of seven, and the lift
// (px, scaled in CSS) bends both rows into an arc around the Captain's chair.
// The two stations still coming online take the wing ends of the front arc. Below the arc,
// two straight rows of six: the Ops center, then its last two desks and the server deck's crew.
const SEATS: Record<string, Seat> = {
  blog: { row: 1, col: 2, lift: 0 },
  newsletter: { row: 1, col: 4, lift: 14 },
  "seo-audit": { row: 1, col: 6, lift: 22 },
  listings: { row: 1, col: 8, lift: 22 },
  social: { row: 1, col: 10, lift: 14 },
  "daily-social": { row: 1, col: 12, lift: 0 },
  "chat-bot": { row: 2, col: 1, lift: 0 },
  outreach: { row: 2, col: 3, lift: 26 },
  "away-team": { row: 2, col: 5, lift: 44 },
  captain: { row: 2, col: 7, lift: 54 },
  "pricing-north": { row: 2, col: 9, lift: 44 },
  "pricing-south": { row: 2, col: 11, lift: 26 },
  lookout: { row: 2, col: 13, lift: 0 },
  "ops-lead": { row: 3, col: 2, lift: 0 },
  revenue: { row: 3, col: 4, lift: 0 },
  marketplace: { row: 3, col: 6, lift: 0 },
  orders: { row: 3, col: 8, lift: 0 },
  partners: { row: 3, col: 10, lift: 0 },
  "data-sync": { row: 3, col: 12, lift: 0 },
  customers: { row: 4, col: 2, lift: 0 },
  channels: { row: 4, col: 4, lift: 0 },
  "home-server": { row: 4, col: 6, lift: 0 },
  "ai-scout": { row: 4, col: 8, lift: 0 },
  clips: { row: 4, col: 10, lift: 0 },
  portrait: { row: 4, col: 12, lift: 0 },
};

/** Rows under the arc start below the lifted front row. */
const ARC_ROWS = 2;

const rank = (v: StationView) => (v.key === "captain" ? 0 : v.comingSoon ? 2 : 1);

/**
 * The stations in phone order (Captain first, coming soon last); on desktop
 * CSS places each one at its seat.
 */
export default function Deck({ stations, onOpen }: Props) {
  const ordered = stations
    .map((v, i) => ({ v, i }))
    .sort((a, b) => rank(a.v) - rank(b.v) || a.i - b.i)
    .map(({ v }) => v);

  return (
    <section className="deck" aria-label="Stations">
      <ul className="deck-seats">
        {ordered.map((v) => {
          const seat = SEATS[v.key];
          const style = seat
            ? ({ "--row": seat.row, "--col": seat.col, "--lift": seat.lift } as CSSProperties)
            : undefined;
          return (
            <li
              key={v.key}
              className={`seat${seat ? " seat-placed" : ""}${seat?.row === 1 ? " seat-back" : ""}${
                seat?.row === ARC_ROWS + 1 ? " seat-gap" : ""
              }`}
              style={style}
            >
              <Station view={v} onOpen={onOpen} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
