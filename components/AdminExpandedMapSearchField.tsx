"use client";

/**
 * Admin MapLibre expanded search field — local input state so keystrokes do not
 * re-render app/page.tsx. Suggest uses idle debounce; recent list stays immediate.
 */
import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  AdminMapSearchSuggest,
  type SuggestFetchResult,
} from "@/components/AdminMapSearchSuggest";
import type { OurHit } from "@/lib/adminMapSearch";
import { buildTypingTimingMeta } from "@/lib/adminMapSearchTyping";
import { trackTypingTiming } from "@/lib/mapSurface/mapGlTelemetry";

export type AdminExpandedMapSearchFieldHandle = {
  getQuery: () => string;
  setQuery: (q: string) => void;
  clear: () => void;
};

type Props = {
  inputRef?: RefObject<HTMLInputElement | null>;
  hasMapResults: boolean;
  /** Parent: focused && (!sheetOpen || query short) — query length checked locally. */
  focused: boolean;
  sheetOpen: boolean;
  recent: string[];
  fetchHits: (
    q: string,
    limit: number,
    signal: AbortSignal,
  ) => Promise<SuggestFetchResult | OurHit[] | null>;
  onFocusedChange: (focused: boolean) => void;
  onSearch: (q: string) => void;
  onClear: () => void;
  onPickHit: (hit: OurHit, query: string) => void;
  onPickRecent: (q: string) => void;
  onClearRecent: () => void;
};

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

export const AdminExpandedMapSearchField = forwardRef<
  AdminExpandedMapSearchFieldHandle,
  Props
>(function AdminExpandedMapSearchField(
  {
    inputRef: externalInputRef,
    hasMapResults,
    focused,
    sheetOpen,
    recent,
    fetchHits,
    onFocusedChange,
    onSearch,
    onClear,
    onPickHit,
    onPickRecent,
    onClearRecent,
  },
  ref,
) {
  const [query, setQuery] = useState("");
  const [composing, setComposing] = useState(false);
  const queryRef = useRef(query);
  queryRef.current = query;
  const composingRef = useRef(composing);
  composingRef.current = composing;
  const inputAtRef = useRef(0);
  const localInputRef = useRef<HTMLInputElement | null>(null);

  const setInputNode = useCallback(
    (node: HTMLInputElement | null) => {
      localInputRef.current = node;
      if (externalInputRef) {
        (externalInputRef as { current: HTMLInputElement | null }).current = node;
      }
    },
    [externalInputRef],
  );

  useImperativeHandle(
    ref,
    () => ({
      getQuery: () => queryRef.current,
      setQuery: (q: string) => {
        queryRef.current = q;
        setQuery(q);
      },
      clear: () => {
        queryRef.current = "";
        setQuery("");
      },
    }),
    [],
  );

  const recordTypingPaint = useCallback((nextQ: string) => {
    const tInput = inputAtRef.current || nowMs();
    const composingNow = composingRef.current;
    const qLen = nextQ.length;
    const paint = () => {
      const meta = buildTypingTimingMeta({
        tInput,
        tPaint: nowMs(),
        qLen,
        composing: composingNow,
      });
      trackTypingTiming(meta);
    };
    if (typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(paint);
    } else {
      paint();
    }
  }, []);

  const applyLocalQuery = useCallback(
    (next: string) => {
      inputAtRef.current = nowMs();
      queryRef.current = next;
      setQuery(next);
      recordTypingPaint(next);
    },
    [recordTypingPaint],
  );

  const showClear = query.trim().length > 0 || hasMapResults;
  const suggestActive = focused && (!sheetOpen || query.trim().length < 2);

  return (
    <>
      <div className="expandedMapLibreSearchPill">
        <input
          ref={setInputNode}
          className="expandedMapLibreSearchInput"
          placeholder="장소 검색"
          value={query}
          data-testid="expanded-maplibre-search-input"
          onChange={(e) => applyLocalQuery(e.target.value)}
          onCompositionStart={() => setComposing(true)}
          onCompositionUpdate={(e) => {
            setComposing(true);
            const liveVal = (e.target as HTMLInputElement).value;
            if (typeof liveVal === "string") applyLocalQuery(liveVal);
          }}
          onCompositionEnd={(e) => {
            setComposing(false);
            const finalVal = (e.target as HTMLInputElement).value;
            if (typeof finalVal === "string") applyLocalQuery(finalVal);
          }}
          onFocus={() => onFocusedChange(true)}
          onBlur={() => {
            setComposing(false);
            onFocusedChange(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              // DOM value is source of truth (Playwright fill / IME edge cases).
              const domVal = (e.target as HTMLInputElement).value;
              queryRef.current = domVal;
              setQuery(domVal);
              onSearch(domVal);
            }
          }}
        />
        {showClear && (
          <button
            type="button"
            className="expandedMapLibreSearchClear"
            aria-label="검색 지우기"
            onClick={() => {
              queryRef.current = "";
              setQuery("");
              onClear();
            }}
          >
            ×
          </button>
        )}
        <button
          type="button"
          className="expandedMapLibreSearchIcon"
          aria-label="검색"
          onClick={() => {
            const domVal = localInputRef.current?.value ?? queryRef.current;
            queryRef.current = domVal;
            setQuery(domVal);
            onSearch(domVal);
          }}
        >
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden>
            <circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth="1.5" />
            <path
              d="M12.2 12.2L15.5 15.5"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>
      <AdminMapSearchSuggest
        query={query}
        active={suggestActive}
        composing={composing}
        inputAtMs={inputAtRef.current}
        recent={recent}
        fetchHits={fetchHits}
        onPickHit={(hit, q) => {
          queryRef.current = "";
          setQuery("");
          onPickHit(hit, q);
        }}
        onPickRecent={(q) => {
          queryRef.current = q;
          setQuery(q);
          onPickRecent(q);
        }}
        onClearRecent={onClearRecent}
      />
    </>
  );
});
