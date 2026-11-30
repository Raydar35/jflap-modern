// Export the canvas as a standalone SVG or PNG. CSS variables don't survive
// outside the page, so computed styles are copied inline onto a clone.

const PROPS = ["fill", "stroke", "stroke-width", "stroke-dasharray", "font-family", "font-size", "font-weight", "opacity", "paint-order", "stroke-linejoin"];

export function serializeCanvas(svg: SVGSVGElement): { text: string; width: number; height: number } {
  const content = svg.querySelector(":scope > g") as SVGGElement;
  const bbox = content.getBBox();
  const pad = 30;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  // Copy computed styles element-by-element (same traversal order in both trees).
  const src = [svg, ...Array.from(svg.querySelectorAll("*"))];
  const dst = [clone, ...Array.from(clone.querySelectorAll("*"))];
  src.forEach((el, i) => {
    const cs = getComputedStyle(el);
    const style = PROPS.map((p) => `${p}:${cs.getPropertyValue(p)}`).join(";");
    (dst[i] as SVGElement).setAttribute("style", style);
  });
  clone.querySelector(".grid-bg")?.remove();
  clone.querySelectorAll(".state-ring, .edge-hit").forEach((e) => e.remove());
  const g = clone.querySelector(":scope > g") as SVGGElement;
  g.removeAttribute("transform");
  const width = Math.ceil(bbox.width + pad * 2);
  const height = Math.ceil(bbox.height + pad * 2);
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("viewBox", `${bbox.x - pad} ${bbox.y - pad} ${width} ${height}`);
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  const bg = getComputedStyle(document.body).backgroundColor;
  const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  rect.setAttribute("x", String(bbox.x - pad));
  rect.setAttribute("y", String(bbox.y - pad));
  rect.setAttribute("width", String(width));
  rect.setAttribute("height", String(height));
  rect.setAttribute("fill", bg);
  clone.insertBefore(rect, g);
  return { text: new XMLSerializer().serializeToString(clone), width, height };
}

export function download(name: string, data: Blob | string, type = "text/plain") {
  const blob = typeof data === "string" ? new Blob([data], { type }) : data;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportPng(svg: SVGSVGElement, name: string) {
  const { text, width, height } = serializeCanvas(svg);
  const img = new Image();
  const scale = 2;
  await new Promise<void>((res, rej) => {
    img.onload = () => res();
    img.onerror = rej;
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(text);
  });
  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0);
  canvas.toBlob((b) => b && download(name, b), "image/png");
}
