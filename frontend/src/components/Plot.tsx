import React, { useEffect, useRef, useState } from "react";
import Plotly from "plotly.js-dist-min";
import { downloadChartPng } from "./chartExport";

const AXIS_STYLE = {
  gridcolor: "#e8edf3",
  zerolinecolor: "#e8edf3",
  tickfont: { family: "Inter, system-ui, sans-serif", size: 12, color: "#5b6b7f" },
};

export default function Plot({
  data,
  layout = {},
  height = 320,
  pngExport,
}: {
  data: any[];
  layout?: any;
  height?: number;
  pngExport?: { title: string; note?: string };
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);

  useEffect(() => {
    if (!ref.current) return;
    const { xaxis, yaxis, legend, ...rest } = layout;
    const merged = {
      autosize: true,
      height,
      margin: { l: 56, r: 24, t: 32, b: 44 },
      paper_bgcolor: "rgba(0,0,0,0)",
      plot_bgcolor: "rgba(0,0,0,0)",
      font: { family: "Inter, system-ui, sans-serif", color: "#1c2b3a" },
      ...rest,
      xaxis: { ...AXIS_STYLE, ...(xaxis || {}) },
      yaxis: { ...AXIS_STYLE, ...(yaxis || {}) },
      showlegend: layout.showlegend ?? true,
      legend: { orientation: "h", y: -0.22, ...(legend || {}) },
    };
    const graph = ref.current;
    let active = true;
    setReady(false);
    Promise.resolve(Plotly.react(graph, data, merged, { displayModeBar: false, responsive: true }))
      .then(() => { if (active) setReady(true); })
      .catch(() => { if (active) setReady(false); });
    return () => { active = false; };
  }, [JSON.stringify(data), JSON.stringify(layout), height]);

  async function exportPng() {
    if (!ref.current || !pngExport || !ready || exporting) return;
    setExporting(true);
    setExportError(false);
    try {
      await downloadChartPng(ref.current, pngExport.title, pngExport.note);
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  }

  return <>
    {pngExport && <div className="chart-export">
      <button type="button" className="btn btn-secondary" aria-label={`Download chart PNG: ${pngExport.title}`} disabled={!ready || exporting} onClick={exportPng}>
        {exporting ? "Preparing PNG..." : "Download chart PNG"}
      </button>
      {exportError && <span role="alert">Couldn't create the PNG. Try again.</span>}
    </div>}
    <div ref={ref} style={{ width: "100%", minHeight: height }} />
  </>;
}

export const TRACE_COLORS = {
  primary: "#0e7c7b",
  secondary: "#1b4965",
  accent: "#e07a5f",
  danger: "#c44536",
  warning: "#e9b44c",
  muted: "#9fb3c8",
  series: ["#0e7c7b", "#1b4965", "#e07a5f", "#e9b44c", "#5f6caf", "#82a6b1", "#c44536", "#9fb3c8"],
};
