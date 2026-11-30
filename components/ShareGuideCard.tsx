"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { StepsCarousel } from "@/components/StepsCarousel";
import { SHARE_GUIDE_MORE_TIP } from "@/lib/shareGuide";
import { WHATS_NEW_PACK_V1 } from "@/lib/whatsNew";

type Props = {
  onDismiss: () => void;
};

const SHARE_SLIDE =
  WHATS_NEW_PACK_V1.slides.find((s) => s.id === "share_extension")!;

/**
 * Thin wrapper: reuses Whats New share_extension title/body/steps + StepsCarousel.
 * Shown once after first successful save (see lib/shareGuide).
 */
export function ShareGuideCard({ onDismiss }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onDismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDismiss]);

  if (typeof document === "undefined") return null;

  const steps = SHARE_SLIDE.steps ?? [];

  return createPortal(
    <div
      className="whatsNewRoot shareGuideRoot"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-guide-title"
      data-testid="share-guide-card"
    >
      <button
        type="button"
        className="whatsNewBackdrop"
        aria-label="닫기"
        onClick={onDismiss}
      />
      <div className="whatsNewCard">
        <div className="whatsNewBody">
          <h2 id="share-guide-title" className="whatsNewTitle shareGuideTitleKeep">
            {SHARE_SLIDE.title}
          </h2>
          <p className="whatsNewDescription shareGuideBodyKeep">{SHARE_SLIDE.body}</p>
          <p className="shareGuideMoreTip">{SHARE_GUIDE_MORE_TIP}</p>
          {steps.length > 0 ? (
            <StepsCarousel steps={steps} ariaLabel="공유 저장 단계" />
          ) : null}
        </div>
        <footer className="whatsNewFooter">
          <button
            type="button"
            className="whatsNewPrimary"
            data-testid="share-guide-dismiss"
            onClick={onDismiss}
          >
            알겠어요
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
