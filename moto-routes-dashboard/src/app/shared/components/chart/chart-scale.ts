/** Un eje que empieza en 0: hasta dónde llega y qué cifras lleva escritas. */
export interface Scale {
  max: number;
  ticks: number[];
}

/**
 * Un eje con cifras redondas (1, 2, 2,5 o 5 por una potencia de diez) que cubre hasta `max`, con
 * unas `count` divisiones. Sin nada que medir, solo el 0.
 */
export function niceScale(max: number, count = 4): Scale {
  if (!Number.isFinite(max) || max <= 0) return { max: 1, ticks: [0] };

  const rough = max / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 2.5, 5, 10].find((factor) => factor * power >= rough) ?? 10) * power;
  const steps = Math.ceil(max / step - 1e-9);
  // Se multiplica en vez de sumar, para no acumular decimales (0,1 + 0,2)
  return { max: step * steps, ticks: Array.from({ length: steps + 1 }, (_, index) => Number((step * index).toPrecision(12))) };
}

/** Una barra con las esquinas de arriba redondeadas y la base recta. Sin altura, nada. */
export function barPath(x: number, y: number, width: number, height: number, radius = 4): string {
  if (height <= 0) return '';
  const r = Math.min(radius, height, width / 2);
  return `M${x} ${y + height}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + width - r}Q${x + width} ${y} ${x + width} ${y + r}V${y + height}Z`;
}
