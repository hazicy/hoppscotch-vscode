import React from "react";
import {
  buildTimingBreakdown,
  type RawResponseTimings,
} from "@onapi/domain/requests/response-insights";

const PHASE_COLORS: Record<string, string> = {
  dns: "var(--vscode-charts-blue, #3794ff)",
  tcp: "var(--vscode-charts-purple, #b180d7)",
  tls: "var(--vscode-charts-orange, #d18616)",
  ttfb: "var(--vscode-charts-green, #89d185)",
  download: "var(--vscode-charts-yellow, #cca700)",
};

export interface ResponseTimingWaterfallProps {
  timings: RawResponseTimings;
}

export const ResponseTimingWaterfall: React.FC<ResponseTimingWaterfallProps> = ({
  timings,
}) => {
  const { totalMs, phases } = buildTimingBreakdown(timings);
  let offsetPercent = 0;

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 6,
        padding: "8px 10px",
        fontSize: 12,
        color: "var(--vscode-foreground)",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          opacity: 0.8,
          fontWeight: 500,
        }}
      >
        <span>Timing Breakdown</span>
        <span>{totalMs.toFixed(1)} ms</span>
      </div>
      {phases.map((phase) => {
        const left = offsetPercent;
        offsetPercent += phase.percent;
        return (
          <div
            key={phase.key}
            style={{
              display: "grid",
              gridTemplateColumns: "120px 1fr 64px",
              alignItems: "center",
              gap: 8,
            }}
          >
            <span style={{ opacity: 0.85 }}>{phase.label}</span>
            <div
              style={{
                position: "relative",
                height: 6,
                borderRadius: 3,
                background: "var(--vscode-editorWidget-border, rgba(128,128,128,0.2))",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  position: "absolute",
                  left: `${Math.min(left, 100)}%`,
                  width: `${Math.max(phase.percent, phase.ms > 0 ? 2 : 0)}%`,
                  height: "100%",
                  borderRadius: 3,
                  background: PHASE_COLORS[phase.key],
                }}
              />
            </div>
            <span style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
              {phase.ms.toFixed(1)} ms
            </span>
          </div>
        );
      })}
    </div>
  );
};
