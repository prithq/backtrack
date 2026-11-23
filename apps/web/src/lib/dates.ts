/** Date and relative-time helpers shared by server and client components. */

const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "UTC"
});

const dateTimeFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC"
});

const shortDateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC"
});

const monthFormatter = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  year: "numeric",
  timeZone: "UTC"
});

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return "—";
  return dateFormatter.format(new Date(value));
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return "—";
  return dateTimeFormatter.format(new Date(value));
}

export function formatShortDate(value: string | Date | null | undefined): string {
  if (!value) return "—";
  return shortDateFormatter.format(new Date(value));
}

export function formatMonth(value: string | Date | null | undefined): string {
  if (!value) return "—";
  return monthFormatter.format(new Date(value));
}

/** Days since a timestamp, floored and never negative. */
export function ageInDays(value: string | Date | null | undefined, now = Date.now()): number {
  if (!value) return 0;
  const difference = now - new Date(value).getTime();
  return Math.max(0, Math.floor(difference / 86_400_000));
}

export function formatRelativeTime(
  value: string | Date | null | undefined,
  now = Date.now()
): string {
  if (!value) return "Never";

  const seconds = Math.round((now - new Date(value).getTime()) / 1000);

  if (seconds < 45) return "just now";
  if (seconds < 90) return "a minute ago";

  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minutes ago`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;

  const days = Math.round(hours / 24);
  if (days < 30) return `${days} ${days === 1 ? "day" : "days"} ago`;

  const months = Math.round(days / 30);
  if (months < 12) return `${months} ${months === 1 ? "month" : "months"} ago`;

  const years = Math.round(months / 12);
  return `${years} ${years === 1 ? "year" : "years"} ago`;
}

export function startOfUtcWeek(value: string | Date): Date {
  const date = new Date(value);
  const day = date.getUTCDay();
  const diff = (day + 6) % 7; // Monday as the first day
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - diff));
}

export function startOfUtcDay(value: string | Date): Date {
  const date = new Date(value);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}
