"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";

type Props = {
  onDismiss: () => void;
};

function StepPlane() {
  return (
    <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden>
      <rect width="40" height="40" rx="12" fill="#E8EEF9" />
      <path
        d="M10 20 L30 12 L24 20 L30 28 Z"
        fill="#1a2a7a"
        stroke="#1a2a7a"
        strokeLinejoin="round"
      />
      <path d="M24 20 L14 22" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function StepShare() {
  return (
    <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden>
      <rect width="40" height="40" rx="12" fill="#F3E9FF" />
      <circle cx="20" cy="14" r="3" fill="#6B4EFF" />
      <circle cx="12" cy="26" r="3" fill="#6B4EFF" />
      <circle cx="28" cy="26" r="3" fill="#6B4EFF" />
      <path d="M17.5 15.5 L14 24" stroke="#6B4EFF" strokeWidth="1.8" />
      <path d="M22.5 15.5 L26 24" stroke="#6B4EFF" strokeWidth="1.8" />
    </svg>
  );
}

function StepPind() {
  return (
    <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden>
      <rect width="40" height="40" rx="12" fill="#1a2a7a" />
      <path
        d="M20 30s7-4.2 7-10a7 7 0 1 0-14 0c0 5.8 7 10 7 10z"
        fill="#fff"
      />
      <circle cx="20" cy="19" r="2.4" fill="#1a2a7a" />
    </svg>
  );
}

const STEPS = [
  { label: "공유", Icon: StepPlane },
  { label: "공유…", Icon: StepShare },
  { label: "핀맵", Icon: StepPind },
] as const;

export function ShareGuideCard({ onDismiss }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onDismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDismiss]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="shareGuideRoot"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-guide-title"
      data-testid="share-guide-card"
    >
      <button
        type="button"
        className="shareGuideBackdrop"
        aria-label="닫기"
        onClick={onDismiss}
      />
      <div className="shareGuideCard">
        <h2 id="share-guide-title" className="shareGuideTitle">
          첫 장소를 저장했어요!
        </h2>
        <p className="shareGuideBody">
          다음부터는 인스타에서 릴스를 보다가 공유 버튼 → 핀맵만 누르면 바로 저장돼요
        </p>
        <ol className="shareGuideSteps">
          {STEPS.map(({ label, Icon }, i) => (
            <li key={label} className="shareGuideStep">
              <Icon />
              <span className="shareGuideStepLabel">{label}</span>
              {i < STEPS.length - 1 ? (
                <span className="shareGuideArrow" aria-hidden>
                  →
                </span>
              ) : null}
            </li>
          ))}
        </ol>
        <button
          type="button"
          className="shareGuideCta"
          data-testid="share-guide-dismiss"
          onClick={onDismiss}
        >
          알겠어요
        </button>
      </div>
    </div>,
    document.body,
  );
}
