export interface Point {
  x: number;
  y: number;
}

export const linePath = (points: Point[]): string =>
  points.map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(" ");

export const areaPath = (points: Point[], baseline: number): string => {
  if (points.length === 0) return "";
  const first = points[0]!;
  const last = points[points.length - 1]!;
  return `${linePath(points)} L${last.x.toFixed(2)} ${baseline} L${first.x.toFixed(2)} ${baseline} Z`;
};

/** Round a maximum up to a readable axis value (5, 10, 20, 25, 50, 100). */
export const niceMax = (value: number): number => {
  if (value <= 10) return 10;
  if (value <= 20) return 20;
  if (value <= 25) return 25;
  if (value <= 50) return 50;
  if (value <= 100) return 100;
  const magnitude = Math.pow(10, Math.floor(Math.log10(value)));
  return Math.ceil(value / magnitude) * magnitude;
};
