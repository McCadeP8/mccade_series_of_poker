/**
 * Phone mode: a phone held sideways (landscape, under 500px tall).
 *
 * The same query is used in styles.css, where the phone layout lives; the
 * table's geometry reads it here so seats and bets are placed for the
 * smaller plates and cards.
 */
import { useEffect, useState } from "react";

export const PHONE_QUERY = "(orientation: landscape) and (max-height: 500px)";

const query = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(PHONE_QUERY) : null);

/** True while the window is a phone held sideways; follows turns and resizes. */
export function usePhone(): boolean {
  const [phone, setPhone] = useState(() => query()?.matches ?? false);
  useEffect(() => {
    const list = query();
    if (!list) return;
    const update = () => setPhone(list.matches);
    update();
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, []);
  return phone;
}
