const numberFormatter = new Intl.NumberFormat("en-US");

export const formatNumber = (value: number): string => numberFormatter.format(value);

/** 30_600 -> "8h 30m", 90_000 -> "1d 1h". Used for response and review times. */
export const formatDuration = (seconds: number): string => {
  if (seconds < 60) return `${seconds}s`;

  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;

  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
};

export const formatPercent = (value: number): string => `${Math.round(value)}%`;

export const plural = (count: number, singular: string, pluralForm?: string): string =>
  `${formatNumber(count)} ${count === 1 ? singular : (pluralForm ?? `${singular}s`)}`;

export const initials = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();

/** Compact relative time for status lines. Never used for precise timestamps. */
export const relativeDays = (days: number): string => {
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  if (days < 60) return "a month ago";
  return `${Math.floor(days / 30)} months ago`;
};
