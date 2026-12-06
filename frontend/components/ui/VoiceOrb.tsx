"use client";

import React from "react";

export type VoiceOrbState = "idle" | "listening" | "thinking" | "speaking" | "error" | "offline";

const STATE_STYLES: Record<
  VoiceOrbState,
  { ring: string; bar: string; dot: string; label: string }
> = {
  idle: {
    ring: "border-[#263243] bg-[#1C2533]",
    bar: "bg-[#2DD4BF]",
    dot: "bg-[#34D399]",
    label: "Ready",
  },
  listening: {
    ring: "border-[#2DD4BF]/60 bg-[#2DD4BF]/12",
    bar: "bg-[#2DD4BF]",
    dot: "bg-[#2DD4BF]",
    label: "Listening...",
  },
  thinking: {
    ring: "border-[#818CF8]/50 bg-[#818CF8]/12",
    bar: "bg-[#818CF8]",
    dot: "bg-[#818CF8]",
    label: "Thinking...",
  },
  speaking: {
    ring: "border-[#34D399]/50 bg-[#34D399]/12",
    bar: "bg-[#34D399]",
    dot: "bg-[#34D399]",
    label: "Speaking...",
  },
  error: {
    ring: "border-[#FB7185]/50 bg-[#FB7185]/12",
    bar: "bg-[#FB7185]",
    dot: "bg-[#FB7185]",
    label: "Error",
  },
  offline: {
    ring: "border-[#FBBF24]/40 bg-[#FBBF24]/10",
    bar: "bg-[#FBBF24]",
    dot: "bg-[#FBBF24]",
    label: "Offline demo",
  },
};

export function AudioWaveform({
  bars,
  state,
  compact = false,
}: {
  bars: number[];
  state: VoiceOrbState;
  compact?: boolean;
}) {
  const palette = STATE_STYLES[state];
  const slice = compact ? bars.slice(0, 5) : bars;
  return (
    <div
      className={`flex items-center justify-center ${compact ? "gap-[2px] h-4" : "gap-[3px] h-9"}`}
      aria-hidden="true"
    >
      {slice.map((val, idx) => {
        const clamped = Math.max(0.2, Math.min(1, val));
        return (
          <span
            key={idx}
            className={`${compact ? "w-[2px]" : "w-[3px]"} rounded-full transition-all duration-100 ${palette.bar}`}
            style={{
              height: `${Math.round(clamped * 100)}%`,
              opacity: state === "idle" || state === "offline" ? 0.55 : 0.95,
            }}
          />
        );
      })}
    </div>
  );
}

export function VoiceOrb({
  state,
  bars,
  size = "sm",
}: {
  state: VoiceOrbState;
  bars: number[];
  size?: "sm" | "md";
}) {
  const palette = STATE_STYLES[state];
  const isActive = state === "listening" || state === "speaking" || state === "thinking";

  if (size === "sm") {
    return (
      <div
        className={`relative h-9 w-9 rounded-full border flex items-center justify-center shrink-0 transition-colors ${palette.ring} ${
          isActive ? "sentinel-orb-breathe" : ""
        }`}
        title={palette.label}
      >
        <AudioWaveform bars={bars} state={state} compact />
      </div>
    );
  }

  return (
    <div
      className={`relative h-24 w-24 rounded-full border flex items-center justify-center shrink-0 transition-colors ${palette.ring} ${
        isActive ? "sentinel-orb-breathe" : ""
      }`}
    >
      <AudioWaveform bars={bars} state={state} />
    </div>
  );
}
