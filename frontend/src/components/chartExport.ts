import Plotly from "plotly.js-dist-min";

export async function downloadChartPng(graph: HTMLDivElement, title: string, note?: string) {
  const width = 1200;
  const chartHeight = 480;
  const source: string = await Plotly.toImage(graph, { format: "png", width, height: chartHeight });
  const image = new Image();
  image.src = source;
  await image.decode();

  const canvas = document.createElement("canvas");
  canvas.width = width;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Chart export unavailable");
  function wrap(value: string, font: string) {
    ctx!.font = font;
    const lines: string[] = [];
    let current = "";
    for (const word of value.trim().split(/\s+/)) {
      const next = current ? `${current} ${word}` : word;
      if (current && ctx!.measureText(next).width > width - 72) {
        lines.push(current);
        current = word;
      } else current = next;
    }
    if (current) lines.push(current);
    return lines;
  }
  const titleFont = "bold 34px system-ui";
  const noteFont = "21px system-ui";
  const titles = wrap(title, titleFont);
  const notes = wrap(note ?? "", noteFont);
  const chartTop = 90 + 44 * titles.length;
  canvas.height = chartTop + chartHeight + 28 * notes.length + 36;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#0a5f5e";
  ctx.font = "bold 21px system-ui";
  ctx.fillText("CLAIMQUEST  /  SYNTHETIC DATA", 36, 44);
  ctx.fillStyle = "#1c2b3a";
  ctx.font = titleFont;
  titles.forEach((line, i) => ctx.fillText(line, 36, 89 + 44 * i));
  ctx.drawImage(image, 0, chartTop, width, chartHeight);
  ctx.fillStyle = "#42556a";
  ctx.font = noteFont;
  notes.forEach((line, i) => ctx.fillText(line, 36, chartTop + chartHeight + 25 + i * 28));

  const png = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PNG encoding failed")), "image/png");
  });
  const url = URL.createObjectURL(png);
  const link = document.createElement("a");
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 96);
  link.href = url;
  link.download = `claimquest-${slug}.png`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
