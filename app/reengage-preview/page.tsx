"use client";

import { useState } from "react";
import { ShareGuideCard } from "@/components/ShareGuideCard";

/**
 * Visual QA only — share guide card at phone viewport (e2e/artifacts/reengage).
 */
export default function ReengagePreviewPage() {
  const [open, setOpen] = useState(true);

  return (
    <main
      data-testid="reengage-preview"
      style={{
        minHeight: "100dvh",
        background:
          "linear-gradient(180deg, #dfe6f5 0%, #f4f6fb 45%, #eef1f8 100%)",
        fontFamily:
          'ui-sans-serif, system-ui, -apple-system, "Apple SD Gothic Neo", sans-serif',
      }}
    >
      <div style={{ padding: 24, color: "#1a2a7a", fontWeight: 700 }}>
        핀맵 · 저장 탭
      </div>
      <div style={{ padding: "0 24px", color: "#6b7390", fontSize: 14 }}>
        {open ? "안내 카드 표시 중" : "안내 카드를 닫았습니다"}
      </div>
      {open ? <ShareGuideCard onDismiss={() => setOpen(false)} /> : null}
    </main>
  );
}
