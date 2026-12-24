// Numbers as the page shows them: 46,374,525 in full, 4.53M and 338k short.

function millions(n: number): string {
  return `${(n / 1e6).toFixed(2).replace(/\.?0+$/, "")}M`;
}

/** 4.53M, 352k, 812. */
export function short(n: number): string {
  if (n >= 999_500) return millions(n);
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(Math.round(n));
}

export function count(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

/** "42 min", "1 h 5 min", "2 h". */
export function duration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} min`;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

export const minutesLeft = (minutes: number): string => `${duration(minutes)} left`;

const two = (n: number) => String(n).padStart(2, "0");

/** "13:42". */
export function clock(time: number): string {
  const d = new Date(time);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}
