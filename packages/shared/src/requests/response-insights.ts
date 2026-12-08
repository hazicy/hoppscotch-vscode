export interface RawResponseTimings {
  dns?: number;
  tcp?: number;
  tls?: number;
  ttfb?: number;
  download?: number;
  total?: number;
}

export interface TimingPhase {
  key: "dns" | "tcp" | "tls" | "ttfb" | "download";
  label: string;
  ms: number;
  percent: number;
}

export interface TimingBreakdown {
  totalMs: number;
  phases: TimingPhase[];
}

export function buildTimingBreakdown(
  timings: RawResponseTimings,
): TimingBreakdown {
  const entries: Array<{
    key: TimingPhase["key"];
    label: string;
    ms: number;
  }> = [
    { key: "dns", label: "DNS Lookup", ms: Math.max(0, timings.dns ?? 0) },
    { key: "tcp", label: "TCP Connect", ms: Math.max(0, timings.tcp ?? 0) },
    { key: "tls", label: "TLS Handshake", ms: Math.max(0, timings.tls ?? 0) },
    { key: "ttfb", label: "Waiting (TTFB)", ms: Math.max(0, timings.ttfb ?? 0) },
    {
      key: "download",
      label: "Content Download",
      ms: Math.max(0, timings.download ?? 0),
    },
  ];
  const sum = entries.reduce((acc, item) => acc + item.ms, 0);
  const totalMs = Math.max(sum, timings.total ?? 0);
  const phases: TimingPhase[] = entries.map((item) => ({
    ...item,
    percent: totalMs > 0 ? Math.round((item.ms / totalMs) * 1000) / 10 : 0,
  }));
  return { totalMs, phases };
}

export interface ResponseDiffLine {
  type: "same" | "added" | "removed";
  line: string;
}

export function diffResponseLines(
  previousText: string,
  currentText: string,
): ResponseDiffLine[] {
  const prevLines = previousText === "" ? [] : previousText.split(/\r?\n/);
  const nextLines = currentText === "" ? [] : currentText.split(/\r?\n/);
  const result: ResponseDiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < prevLines.length && j < nextLines.length) {
    if (prevLines[i] === nextLines[j]) {
      result.push({ type: "same", line: prevLines[i] });
      i += 1;
      j += 1;
    } else if (
      j + 1 < nextLines.length &&
      prevLines[i] === nextLines[j + 1]
    ) {
      result.push({ type: "added", line: nextLines[j] });
      j += 1;
    } else if (
      i + 1 < prevLines.length &&
      prevLines[i + 1] === nextLines[j]
    ) {
      result.push({ type: "removed", line: prevLines[i] });
      i += 1;
    } else {
      result.push({ type: "removed", line: prevLines[i] });
      result.push({ type: "added", line: nextLines[j] });
      i += 1;
      j += 1;
    }
  }
  while (i < prevLines.length) {
    result.push({ type: "removed", line: prevLines[i++] });
  }
  while (j < nextLines.length) {
    result.push({ type: "added", line: nextLines[j++] });
  }
  return result;
}
