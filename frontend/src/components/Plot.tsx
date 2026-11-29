import React, { useEffect, useRef } from "react";
import Plotly from "plotly.js-dist-min";

const AXIS_STYLE = {
  gridcolor: "#e8edf3",
  zerolinecolor: "#e8edf3",
  tickfont: { family: "Inter, system-ui, sans-serif", size: 12, color: "#5b6b7f" },
};

export default function Plot({
  data,
  layout = {},
  height = 320,
}: {
  data: any[];
  layout?: any;
  height?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);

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
    Plotly.react(ref.current, data, merged, { displayModeBar: false, responsive: true });
  }, [JSON.stringify(data), JSON.stringify(layout), height]);

  return <div ref={ref} style={{ width: "100%", minHeight: height }} />;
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
