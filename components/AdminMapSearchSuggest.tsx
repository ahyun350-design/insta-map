"use client";

/**
 * Admin expanded MapLibre search: autocomplete after 150ms idle (IME composition
 * resets the timer; abort stale requests) + this device's recent queries immediately
 * on focus while the field is empty. List updates use startTransition so typing stays
 * high priority. Items keep input focus on pointerdown so the first tap selects (iOS).
 */
import { startTransition, useEffect, useRef, useState } from "react";
import {
  SUGGEST_DEBOUNCE_MS,
  SUGGEST_LIMIT,
  hitSubtitle,
  placeDisplayName,
  type OurHit,
} from "@/lib/adminMapSearch";
import { shouldFetchSuggest } from "@/lib/adminMapSearchTyping";
import { trackSuggestTiming } from "@/lib/mapSurface/mapGlTelemetry";

export type SuggestFetchResult = {
  hits: OurHit[];
  path: "client" | "server";
};

type Props = {
  query: string;
  active: boolean;
  composing?: boolean;
  inputAtMs?: number;
  recent: string[];
  fetchHits: (
    q: string,
    limit: number,
    signal: AbortSignal,
  ) => Promise<SuggestFetchResult | OurHit[] | null>;
  onPickHit: (hit: OurHit, query: string) => void;
  onPickRecent: (q: string) => void;
  onClearRecent: () => void;
};

export function AdminMapSearchSuggest({
  query,
  active,
  composing = false,
  inputAtMs,
  recent,
  fetchHits,
  onPickHit,
  onPickRecent,
  onClearRecent,
}: Props) {
  const [hits, setHits] = useState<OurHit[]>([]);
  const [hitsQuery, setHitsQuery] = useState("");
  const fetchRef = useRef(fetchHits);
  fetchRef.current = fetchHits;
  const reqSeqRef = useRef(0);
  const composingRef = useRef(composing);
  composingRef.current = composing;
  const inputAtRef = useRef(inputAtMs);
  inputAtRef.current = inputAtMs;
  const q = query.trim();

  useEffect(() => {
    if (!shouldFetchSuggest(active, q.length)) {
      reqSeqRef.current += 1;
      setHits([]);
      setHitsQuery("");
      return;
    }
    const seq = ++reqSeqRef.current;
    const ctrl = new AbortController();
    const tInput =
      typeof inputAtRef.current === "number" && inputAtRef.current > 0
        ? inputAtRef.current
        : typeof performance !== "undefined"
          ? performance.now()
          : Date.now();
    const isComposingNow = composingRef.current;

    const tid = window.setTimeout(() => {
      void fetchRef.current(q, SUGGEST_LIMIT, ctrl.signal).then((raw) => {
        if (ctrl.signal.aborted || seq !== reqSeqRef.current || raw == null) return;
        const normalized: SuggestFetchResult = Array.isArray(raw)
          ? { hits: raw, path: "server" }
          : raw;
        const next = normalized.hits.slice(0, SUGGEST_LIMIT);
        // Low priority: keep keystrokes / IME composition responsive.
        startTransition(() => {
          setHits(next);
          setHitsQuery(q);
        });
        // Measure input -> list rendered on the next paint frame.
        const recordPaint = () => {
          const now = typeof performance !== "undefined" ? performance.now() : Date.now();
          trackSuggestTiming({
            ms: Math.max(0, Math.round(now - tInput)),
            path: normalized.path,
            composing: isComposingNow ? 1 : 0,
            hits: next.length,
            q_len: q.length,
          });
        };
        if (typeof window.requestAnimationFrame === "function") {
          window.requestAnimationFrame(recordPaint);
        } else {
          recordPaint();
        }
      });
    }, SUGGEST_DEBOUNCE_MS);
    return () => {
      ctrl.abort();
      window.clearTimeout(tid);
    };
  }, [active, q]);

  if (!active) return null;
  const keepFocus = (e: React.PointerEvent | React.MouseEvent) => e.preventDefault();

  if (q.length < 2) {
    if (!recent.length) return null;
    return (
      <div className="adminMapSuggest" data-testid="admin-map-recent" onPointerDown={keepFocus} onMouseDown={keepFocus}>
        <div className="adminMapSuggestHeader">
          <span>최근 검색</span>
          <button type="button" className="adminMapSuggestClear" onClick={onClearRecent}>
            지우기
          </button>
        </div>
        <ul className="adminMapSuggestList">
          {recent.map((r) => (
            <li key={r}>
              <button type="button" className="adminMapSuggestItem" onClick={() => onPickRecent(r)}>
                <span className="adminMapSuggestName">{r}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  if (!hits.length) return null;
  return (
    <div className="adminMapSuggest" data-testid="admin-map-suggest" onPointerDown={keepFocus} onMouseDown={keepFocus}>
      <ul className="adminMapSuggestList">
        {hits.map((h) => (
          <li key={h.id}>
            <button
              type="button"
              className="adminMapSuggestItem"
              data-testid="admin-map-suggest-item"
              onClick={() => onPickHit(h, hitsQuery || q)}
            >
              <span className="adminMapSuggestName">{h.kind === "address" ? h.roadAddr : placeDisplayName(h)}</span>
              <span className="adminMapSuggestSub">{hitSubtitle(h)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
