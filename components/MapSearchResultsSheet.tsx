"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { sortOrdersIdentical, sortRowsByDistance, type SortMode } from "@/lib/adminMapCategory";

export type MapSearchPlaceResult = {
  id: string;
  place_name: string;
  category_name?: string;
  road_address_name?: string;
  address_name?: string;
  y?: string | number;
  x?: string | number;
  /** PinMap saver count for list badge. */
  pinSaveCount?: number | null;
};

type Props = {
  open: boolean;
  queryLabel: string;
  results: MapSearchPlaceResult[];
  userLocation?: { lat: number; lng: number } | null;
  onSelect: (place: MapSearchPlaceResult) => void;
  /**
   * Admin MapLibre: highlight the list row that matches the selected search pin
   * (`search:${id}` / `search-N` pin id → place.id). Scrolls into view on change.
   */
  highlightedPlaceId?: string | null;
  /**
   * Admin MapLibre: first tap selects (list↔pin); calling onSelect again on the
   * already-highlighted row opens the place card.
   */
  onHighlight?: (place: MapSearchPlaceResult) => void;
  onClose: () => void;
  keyboardHeight?: number;
  /**
   * Admin MapLibre expanded only: select on pointerup so iOS keyboard dismiss
   * does not swallow the first tap. Kakao expanded keeps click-only.
   */
  preferPointerSelect?: boolean;
  /** Admin MapLibre: rows without an address omit the line (no "주소 없음"). */
  hideEmptyAddress?: boolean;
  /** Admin MapLibre: "거리순 / 정확도순" toggle (shown only with a change handler). */
  sortMode?: SortMode;
  onSortModeChange?: (mode: SortMode) => void;
  /** Re-order the given rows here by distance (else the caller already sorted them). */
  sortDistanceOnClient?: boolean;
  /** Origin for the client distance order (defaults to the user location). */
  sortOrigin?: { lat: number; lng: number } | null;
  /** `results` are in 정확도 order: the toggle hides when the distance order is the same list. */
  resultsInAccuracyOrder?: boolean;
  /** Search still running: open right away with a "검색 중" line under any rows so far. */
  loading?: boolean;
  /**
   * Typo correction tip: "'스타벅스'(으)로 검색한 결과예요 · '스타벅수'로 검색"
   * Button re-runs the original query without correction.
   */
  typoCorrection?: { original: string; corrected: string } | null;
  onSearchOriginalQuery?: (original: string) => void;
};

function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDistanceMeters(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)}m`;
  return `${(meters / 1000).toFixed(1)}km`;
}

function formatCategoryPath(category?: string): string | null {
  if (!category?.trim()) return null;
  const parts = category
    .split(">")
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length <= 1) return category.trim();
  return parts.join(" > ");
}

export function MapSearchResultsSheet({
  open,
  queryLabel,
  results,
  userLocation,
  onSelect,
  highlightedPlaceId = null,
  onHighlight,
  onClose,
  keyboardHeight = 0,
  preferPointerSelect = false,
  hideEmptyAddress = false,
  sortMode,
  onSortModeChange,
  sortDistanceOnClient = false,
  sortOrigin,
  resultsInAccuracyOrder = false,
  loading = false,
  typoCorrection = null,
  onSearchOriginalQuery,
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const shownResults = useMemo(
    () =>
      sortDistanceOnClient && sortMode === "distance"
        ? sortRowsByDistance(results, sortOrigin ?? userLocation ?? null)
        : results,
    [results, sortDistanceOnClient, sortMode, sortOrigin, userLocation],
  );
  const sortHidden = useMemo(
    () => resultsInAccuracyOrder && sortOrdersIdentical(results, sortOrigin ?? userLocation ?? null),
    [results, resultsInAccuracyOrder, sortOrigin, userLocation],
  );
  const [dragDelta, setDragDelta] = useState(0);
  const dragStartRef = useRef<{ y: number; wasExpanded: boolean } | null>(null);
  const lastSelectAtRef = useRef(0);
  const rowRefs = useRef<Map<string, HTMLLIElement>>(new Map());

  const selectPlace = useCallback(
    (place: MapSearchPlaceResult) => {
      const now = Date.now();
      if (now - lastSelectAtRef.current < 400) return;
      lastSelectAtRef.current = now;
      if (onHighlight) {
        const placeKey = place.id != null ? String(place.id) : "";
        if (highlightedPlaceId && placeKey && placeKey === highlightedPlaceId) {
          onSelect(place);
          return;
        }
        onHighlight(place);
        return;
      }
      onSelect(place);
    },
    [onSelect, onHighlight, highlightedPlaceId],
  );

  useEffect(() => {
    if (!highlightedPlaceId) return;
    const el = rowRefs.current.get(highlightedPlaceId);
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [highlightedPlaceId, shownResults]);

  useEffect(() => {
    if (open) {
      setExpanded(false);
      setDragDelta(0);
    }
  }, [open, queryLabel, results.length]);

  // Keep map attribution / locate button just above this sheet (not mid-map).
  useEffect(() => {
    if (!open) return;
    const el = sheetRef.current;
    if (!el || typeof document === "undefined") return;
    const sync = () => {
      const h = el.getBoundingClientRect().height;
      if (h > 40) {
        document.documentElement.style.setProperty(
          "--pindmap-expanded-card-h",
          `${Math.round(h)}px`,
        );
      }
    };
    sync();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [open, expanded, shownResults.length, keyboardHeight, dragDelta]);

  const finishDrag = useCallback(() => {
    if (!dragStartRef.current) return;
    const delta = dragDelta;
    dragStartRef.current = null;
    setDragDelta(0);

    if (delta > 48) {
      setExpanded(true);
      return;
    }
    if (delta < -48) {
      if (expanded) {
        setExpanded(false);
      } else {
        onClose();
      }
    }
  }, [dragDelta, expanded, onClose]);

  const onHandlePointerDown = (e: React.PointerEvent) => {
    dragStartRef.current = { y: e.clientY, wasExpanded: expanded };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onHandlePointerMove = (e: React.PointerEvent) => {
    if (!dragStartRef.current) return;
    setDragDelta(dragStartRef.current.y - e.clientY);
  };

  const onHandlePointerUp = (e: React.PointerEvent) => {
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* noop */
    }
    finishDrag();
  };

  if (!open || (results.length === 0 && !loading)) return null;

  /* Native searchResultsSheetHeight = 260pt; expanded keeps prior 70vh affordance */
  const sheetHeight = expanded ? "70vh" : "260px";
  const sheetBottom = keyboardHeight > 0 ? keyboardHeight : 0;
  const dragStyle =
    dragDelta !== 0
      ? {
          transform: `translateY(${-dragDelta}px)`,
          transition: "none",
        }
      : undefined;

  return (
    <div
      ref={sheetRef}
      className="mapSearchResultsSheet"
      style={{
        height: sheetHeight,
        bottom: sheetBottom,
        transition: dragDelta !== 0 ? "none" : "height 0.22s ease, transform 0.22s ease, bottom 0.25s ease",
        ...dragStyle,
      }}
      aria-label="검색 결과"
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="mapSearchResultsSheetHeader"
        onPointerDown={onHandlePointerDown}
        onPointerMove={onHandlePointerMove}
        onPointerUp={onHandlePointerUp}
        onPointerCancel={onHandlePointerUp}
      >
        <h2 className="mapSearchResultsSheetTitle">
          <span className="mapSearchResultsSheetQuery">{queryLabel}</span>
          <span className="mapSearchResultsSheetCount">
            {loading && results.length === 0 ? (
              "검색 중…"
            ) : (
              <>
                검색 결과 <span className="mapSearchResultsSheetCountNum">{results.length}개</span>
              </>
            )}
          </span>
        </h2>
        {onSortModeChange && sortMode && !sortHidden ? (
          <div
            className="mapSearchResultsSheetSort"
            role="group"
            aria-label="정렬"
            data-testid="map-search-sort"
            onPointerDown={(e) => e.stopPropagation()}
          >
            {(["distance", "accuracy"] as const).map((m) => (
              <button
                key={m}
                type="button"
                className={`mapSearchResultsSheetSortBtn${sortMode === m ? " is-on" : ""}`}
                aria-pressed={sortMode === m}
                onClick={() => sortMode !== m && onSortModeChange(m)}
              >
                {m === "distance" ? "거리순" : "정확도순"}
              </button>
            ))}
          </div>
        ) : null}
        <button type="button" className="mapSearchResultsSheetCloseBtn" aria-label="닫기" onClick={onClose}>
          ✕
        </button>
      </div>
      {typoCorrection && onSearchOriginalQuery ? (
        <p className="mapSearchResultsSheetTypoTip" data-testid="map-search-typo-tip" role="status">
          <span>
            &apos;{typoCorrection.corrected}&apos;(으)로 검색한 결과예요
          </span>
          <span className="mapSearchResultsSheetTypoSep" aria-hidden>
            ·
          </span>
          <button
            type="button"
            className="mapSearchResultsSheetTypoBtn"
            onClick={() => onSearchOriginalQuery(typoCorrection.original)}
          >
            &apos;{typoCorrection.original}&apos;로 검색
          </button>
        </p>
      ) : null}

      <ul className="mapSearchResultsSheetList">
        {shownResults.map((place) => {
          const lat = parseFloat(String(place.y ?? ""));
          const lng = parseFloat(String(place.x ?? ""));
          let distanceLabel: string | null = null;
          if (userLocation && Number.isFinite(lat) && Number.isFinite(lng)) {
            distanceLabel = formatDistanceMeters(distanceMeters(userLocation.lat, userLocation.lng, lat, lng));
          }
          const categoryPath = formatCategoryPath(place.category_name);
          const address =
            place.road_address_name || place.address_name || (hideEmptyAddress ? "" : "주소 없음");

          const placeKey = place.id != null ? String(place.id) : "";
          const isHighlighted = !!highlightedPlaceId && placeKey === highlightedPlaceId;
          return (
            <li
              key={place.id || `${place.place_name}-${place.y}-${place.x}`}
              ref={(node) => {
                if (!placeKey) return;
                if (node) rowRefs.current.set(placeKey, node);
                else rowRefs.current.delete(placeKey);
              }}
              data-search-place-id={placeKey || undefined}
            >
              <button
                type="button"
                className={`mapSearchResultsSheetItem${isHighlighted ? " is-highlighted" : ""}`}
                aria-current={isHighlighted ? "true" : undefined}
                onPointerUp={
                  preferPointerSelect
                    ? (e) => {
                        if (e.pointerType === "mouse" && e.button !== 0) return;
                        selectPlace(place);
                      }
                    : undefined
                }
                onClick={() => selectPlace(place)}
              >
                <div className="mapSearchResultsSheetItemMain">
                  <p className="mapSearchResultsSheetItemName">{place.place_name}</p>
                  {address ? <p className="mapSearchResultsSheetItemAddress">{address}</p> : null}
                  {categoryPath && <p className="mapSearchResultsSheetItemCategory">{categoryPath}</p>}
                  {typeof place.pinSaveCount === "number" && place.pinSaveCount > 0 ? (
                    <p className="mapSearchResultsSheetItemBadge" data-testid="map-search-pin-saves">
                      핀맵 {place.pinSaveCount}명 저장
                    </p>
                  ) : null}
                </div>
                {distanceLabel && <span className="mapSearchResultsSheetItemDistance">{distanceLabel}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {loading ? (
        <p className="mapSearchResultsSheetLoading" role="status" data-testid="map-search-loading">
          검색 중…
        </p>
      ) : null}
    </div>
  );
}
