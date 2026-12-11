"use client";

import { useCallback, useEffect, useLayoutEffect, useState, createContext, useContext, ReactNode } from "react";

type ToastType = "success" | "error" | "info";

type Toast = {
  id: number;
  message: string;
  type: ToastType;
};

type ToastContextType = {
  showToast: (message: string, type?: ToastType) => void;
};

const ToastContext = createContext<ToastContextType | null>(null);

/** Provider 밖(ensure 등)에서도 호출 가능 — Provider 없으면 no-op */
let globalShowToast: ((message: string, type?: ToastType) => void) | null = null;

export function notifyToast(message: string, type: ToastType = "info") {
  globalShowToast?.(message, type);
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}

const colors = {
  success: { bg: "#1a1a1a", text: "#fff", icon: "✓" },
  error: { bg: "#e07070", text: "#fff", icon: "✕" },
  info: { bg: "#666", text: "#fff", icon: "ℹ" },
};

function ToastItem({
  id,
  message,
  type,
  onDismiss,
}: {
  id: number;
  message: string;
  type: ToastType;
  onDismiss: (id: number) => void;
}) {
  useEffect(() => {
    const duration = type === "error" ? 5000 : 3000;
    const t = window.setTimeout(() => onDismiss(id), duration);
    return () => window.clearTimeout(t);
  }, [id, type, onDismiss]);

  const c = colors[type];
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onDismiss(id)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onDismiss(id);
        }
      }}
      style={{
        background: c.bg,
        color: c.text,
        padding: "12px 20px",
        borderRadius: "10px",
        fontSize: "13px",
        boxShadow: "0 4px 20px rgba(0,0,0,0.15)",
        display: "flex",
        alignItems: "center",
        gap: "10px",
        animation: "toastSlide 0.3s ease-out",
        maxWidth: "320px",
        pointerEvents: "auto",
        cursor: "pointer",
      }}
    >
      <span style={{ fontSize: "14px" }}>{c.icon}</span>
      <span>{message}</span>
    </div>
  );
}

const TOAST_BELOW_SEARCH_GAP_PX = 8;

function measureSearchChromeBottomPx(): number | null {
  if (typeof document === "undefined") return null;
  const selectors = [
    ".expandedMapLibreTopChromeFlow",
    ".expandedMapLibreSearchPill",
    '[data-testid="expanded-maplibre-search-input"]',
  ];
  for (const sel of selectors) {
    const el = document.querySelector<HTMLElement>(sel);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.height > 0 && r.bottom > 0 && r.top < window.innerHeight) {
      return Math.round(r.bottom + TOAST_BELOW_SEARCH_GAP_PX);
    }
  }
  return null;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [dynamicTopPx, setDynamicTopPx] = useState<number | null>(null);

  useLayoutEffect(() => {
    if (toasts.length === 0) {
      setDynamicTopPx(null);
      return;
    }
    const update = () => setDynamicTopPx(measureSearchChromeBottomPx());
    update();
    const target =
      document.querySelector<HTMLElement>(".expandedMapLibreTopChromeFlow") ??
      document.querySelector<HTMLElement>(".expandedMapLibreSearchPill");
    const ro =
      target && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(update)
        : null;
    if (target && ro) ro.observe(target);
    window.addEventListener("resize", update);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [toasts.length]);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback((message: string, type: ToastType = "info") => {
    setToasts((prev) => {
      // 같은 문구가 이미 보이면 추가하지 않음 (반복 호출 스팸 방지)
      if (prev.some((t) => t.message === message)) {
        return prev;
      }
      const id = Date.now() + Math.floor(Math.random() * 1000);
      // 동시에 너무 많이 쌓이지 않도록 상한
      const next = [...prev, { id, message, type }];
      return next.length > 4 ? next.slice(next.length - 4) : next;
    });
  }, []);

  useEffect(() => {
    globalShowToast = showToast;
    return () => {
      if (globalShowToast === showToast) globalShowToast = null;
    };
  }, [showToast]);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        data-testid="app-toast-container"
        style={{
        position: "fixed",
        top: dynamicTopPx != null ? `${dynamicTopPx}px` : "calc(env(safe-area-inset-top, 0px) + 24px)",
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 999999,
        display: "flex",
        flexDirection: "column",
        gap: "8px",
        pointerEvents: "none",
      }}>
        {toasts.map((toast) => (
          <ToastItem
            key={toast.id}
            id={toast.id}
            message={toast.message}
            type={toast.type}
            onDismiss={dismissToast}
          />
        ))}
      </div>
      <style jsx global>{`
        @keyframes toastSlide {
          from { opacity: 0; transform: translateY(-20px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </ToastContext.Provider>
  );
}
