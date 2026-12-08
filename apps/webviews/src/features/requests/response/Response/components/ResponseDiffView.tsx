import React from "react";
import { diffResponseLines } from "@onapi/domain/requests/response-insights";

export interface ResponseDiffViewProps {
  previousText: string;
  currentText: string;
}

export const ResponseDiffView: React.FC<ResponseDiffViewProps> = ({
  previousText,
  currentText,
}) => {
  const lines = diffResponseLines(previousText, currentText);

  return (
    <pre
      style={{
        margin: 0,
        padding: "8px 0",
        fontFamily: "var(--vscode-editor-font-family, monospace)",
        fontSize: "var(--vscode-editor-font-size, 12px)",
        lineHeight: 1.5,
        overflow: "auto",
      }}
    >
      {lines.map((entry, idx) => {
        const prefix =
          entry.type === "added" ? "+" : entry.type === "removed" ? "-" : " ";
        const background =
          entry.type === "added"
            ? "var(--vscode-diffEditor-insertedTextBackground, rgba(155, 185, 85, 0.2))"
            : entry.type === "removed"
              ? "var(--vscode-diffEditor-removedTextBackground, rgba(255, 0, 0, 0.2))"
              : "transparent";
        return (
          <div
            key={idx}
            style={{
              padding: "0 10px",
              background,
              whiteSpace: "pre",
            }}
          >
            <span style={{ opacity: 0.65, userSelect: "none", marginRight: 8 }}>
              {prefix}
            </span>
            {entry.line}
          </div>
        );
      })}
    </pre>
  );
};
