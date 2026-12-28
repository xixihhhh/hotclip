// Original, procedural source for the review challenge. Rendered in a blank offline tab.
// The eight squares encode the source frame number, most significant bit first.
export function stationFrame({ frame, fps }) {
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 540;
  const c = canvas.getContext("2d");
  const t = frame / fps;
  const wide = t >= 4;
  function box(x, y, w, h, color, r = 0) {
    c.fillStyle = color;
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    c.fill();
  }
  function shape(color, ...points) {
    c.fillStyle = color;
    c.beginPath();
    for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
    c.fill();
  }
  function label(text, x, y, font, color) {
    c.font = font;
    c.fillStyle = color;
    c.fillText(text, x, y);
  }
  const ink = "#10283d", snow = "#fff5d7", yolk = "#ffc04b";
  const sky = c.createLinearGradient(0, 0, 0, 340);
  sky.addColorStop(0, "#526aa4");
  sky.addColorStop(0.54, "#ff9d88");
  sky.addColorStop(1, "#ffda87");
  box(0, 0, 960, 540, sky);
  c.fillStyle = "#ffefac";
  c.beginPath();
  c.arc(wide ? 296 : 684, wide ? 172 : 174, wide ? 84 : 104, 0, 2 * Math.PI);
  c.fill();
  for (let i = 0; i < 10; i++) {
    const x = i * 211 % 1000 - 60 + t * 3;
    box(x, 70 + i * 14, 55 + i * 13, 3 + i % 4, "#ffdbc097", 4);
  }
  shape("#a46380", 0, 250, 182, 151, 336, 257, 479, 210, 554, 237, 716, 174, 877, 253, 960, 180, 960, 340, 0, 340);
  shape("#595780", 0, 237, 95, 205, 229, 281, 428, 163, 574, 247, 655, 227, 774, 278, 920, 200, 960, 221, 960, 330, 0, 330);
  box(0, 300, 960, 240, "#3e6781");
  for (let i = 0; i < 55; i++) {
    box(i * 107 % 998 - 32, i * 47 % 230 + 300, 12 + i % 54, 2, "#7194a2");
    box((wide ? 290 : 685) + i * 83 % 144 - 98, 301 + i * 4, 18 + i % 43, 3, "#f9b47b");
  }
  for (let i = 0; i < 48; i++) {
    const x = i * 22, h = 12 + i * 17 % 68;
    box(x, 305 - h, 25, h, "#294460");
    if (i % 3) box(x + 5, 311 - h, 8, 4, yolk);
  }
  // Close-up at the platform, then a long shot of the same train departing over water.
  c.save();
  if (wide) { c.translate(0, 184); c.scale(0.37, 0.37); }
  for (let i = 0; i < 12; i++) box(i * 250 + 80, 381, 26, 700, "#142e45");
  box(0, 366, 2800, 36, ink);
  box(0, 369, 2800, 5, "#f98a64");
  for (let i = 0; i < 7; i++) {
    box(i * 545 - 35, 105, 8, 260, ink);
    box(i * 545 - 45, 108, 94, 5, ink);
  }
  box(0, 121, 2800, 3, ink);
  c.translate(wide ? 600 + (t - 4) * 566 : 499 + Math.pow(t, 2) * 53, 0);
  for (let i = 0; i < 5; i++) {
    const x = -478 * i;
    box(x - 470, 343, 431, 23, "#091d33", 10);
    box(x - 478, 254, 465, 80, "#294460", 5);
    box(x - 470, 217, 470, 133, snow, 16);
    box(x - 437, 204, 211, 14, "#47607a", 5);
    if (!i) {
      shape(snow, -55, 217, 7, 217, 132, 305, 148, 326, 148, 346, -55, 350);
      shape(ink, -35, 229, 12, 229, 93, 286, 12, 286);
      box(86, 317, 42, 10, "#fff", 5);
    }
    box(x - 470, 297, i ? 470 : 594, 13, "#ea5743");
    box(x - 470, 316, i ? 470 : 539, 5, "#e6603f");
    for (let j = 0; j < 6; j++) {
      const left = x - 452 + j * 67;
      box(left, 239, 55, 45, "#263f59", 7);
      shape("#42627a", left + 4, 243, left + 33, 243, left + 19, 280, left + 4, 280);
    }
  }
  c.restore();
  if (!wide) {
    box(0, 377, 960, 163, ink);
    box(0, 381, 960, 8, yolk);
    box(169, 60, 16, 318, ink);
    box(60, 84, 234, 162, snow, 10);
    box(66, 90, 222, 150, ink, 6);
    label("PLATFORM", 98, 126, "bold 29px Arial", snow);
    label("07", 113, 222, "bold 112px Arial", yolk);
  } else {
    shape(ink, 0, 300, 190, 422, 412, 491, 522, 540, 0, 540);
    shape(ink, 960, 270, 790, 357, 620, 537, 960, 540);
  }
  const mm = n => String(n).padStart(2, "0");
  box(24, 18, 194, 40, ink, 4);
  label("00:00:" + mm(Math.floor(t)) + ":" + mm(frame % fps), 35, 47, "bold 26px monospace", snow);
  box(774, 18, 162, 40, ink, 4);
  for (let i = 0; i < 8; i++) {
    box(783 + i * 18, 28, 14, 20, frame & (128 >> i) ? "#ffffff" : "#304965");
  }
  return canvas.toDataURL("image/png").split(",")[1];
}
