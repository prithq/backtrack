import type { ReactNode, SVGProps } from "react";

export type IconName =
  | "home"
  | "inbox"
  | "autopilot"
  | "overview"
  | "repositories"
  | "issues"
  | "pulls"
  | "contributors"
  | "insights"
  | "health"
  | "settings"
  | "external"
  | "arrowRight"
  | "arrowUpRight"
  | "chevronDown"
  | "clock"
  | "check"
  | "alert"
  | "menu"
  | "close"
  | "sync"
  | "search"
  | "plus"
  | "branch"
  | "bell"
  | "lock"
  | "star"
  | "sparkles"
  | "filter"
  | "more"
  | "activity";

const paths: Record<IconName, ReactNode> = {
  home: <path d="M3 10 12 3l9 7v10H3zM9 20v-6h6v6" />,
  autopilot: <path d="M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M16 8l-3 5-5 3 3-5z" />,
  inbox: <path d="M4 5h16v16H4z M8 3v4m8-4v4M4 10h16M8 15h3" />,
  overview: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="1" />
      <path d="M9.5 4.5v15M3.5 9.5h6" />
    </>
  ),
  repositories: (
    <>
      <circle cx="6.5" cy="5.5" r="2" />
      <circle cx="6.5" cy="18.5" r="2" />
      <circle cx="17.5" cy="9.5" r="2" />
      <path d="M6.5 7.5v9M8.5 9.5h4a5 5 0 0 1 5 5v2" />
    </>
  ),
  issues: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="2.5" />
    </>
  ),
  pulls: (
    <>
      <circle cx="6.5" cy="5.5" r="2" />
      <circle cx="6.5" cy="18.5" r="2" />
      <circle cx="17.5" cy="18.5" r="2" />
      <path d="M6.5 7.5v9M17.5 16.5v-4a4 4 0 0 0-4-4H9" />
      <path d="m11 6.5-2 2 2 2" />
    </>
  ),
  contributors: (
    <>
      <circle cx="9.5" cy="8.5" r="3" />
      <path d="M3.5 19.5c0-3 2.7-5 6-5s6 2 6 5" />
      <path d="M16 5.6a3 3 0 0 1 0 5.8M17.5 14.9c2 .6 3.5 2.2 3.5 4.6" />
    </>
  ),
  insights: (
    <>
      <path d="M4 19.5V14M9.3 19.5V9M14.7 19.5V11.5M20 19.5V4.5" />
    </>
  ),
  health: (
    <>
      <path d="M2.5 12h4l2.3-5.8 4.1 11.6 2.7-5.8h5.9" />
    </>
  ),
  settings: (
    <>
      <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="8" cy="17" r="2" />
    </>
  ),
  external: (
    <>
      <path d="M13.5 5h5.5v5.5M19 5l-8 8" />
      <path d="M18 14.5v3.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18V7a1.5 1.5 0 0 1 1.5-1.5H9" />
    </>
  ),
  arrowRight: (
    <>
      <path d="M4 12h15M13.5 6.5 19 12l-5.5 5.5" />
    </>
  ),
  arrowUpRight: (
    <>
      <path d="M7 17 17 7M8.5 7H17v8.5" />
    </>
  ),
  chevronDown: (
    <>
      <path d="m6.5 9.5 5.5 5 5.5-5" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  check: (
    <>
      <path d="m4.5 12.5 5 5 10-11" />
    </>
  ),
  alert: (
    <>
      <path d="M12 4 21 20H3L12 4Z" />
      <path d="M12 9.5v4.5M12 17.2v.1" />
    </>
  ),
  menu: (
    <>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </>
  ),
  close: (
    <>
      <path d="M6 6l12 12M18 6 6 18" />
    </>
  ),
  sync: (
    <>
      <path d="M19.5 9A8 8 0 0 0 6 6.5L4 9" />
      <path d="M4 5v4h4" />
      <path d="M4.5 15A8 8 0 0 0 18 17.5l2-2.5" />
      <path d="M20 19v-4h-4" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="m15 15 5 5" />
    </>
  ),
  plus: (
    <>
      <path d="M12 5v14M5 12h14" />
    </>
  ),
  branch: (
    <>
      <circle cx="6.5" cy="5.5" r="2" />
      <circle cx="6.5" cy="18.5" r="2" />
      <circle cx="17.5" cy="5.5" r="2" />
      <path d="M6.5 7.5v9M17.5 7.5v2a4 4 0 0 1-4 4H8" />
    </>
  ),
  bell: (
    <>
      <path d="M18 8.5a6 6 0 0 0-12 0c0 5-2 6.5-2 6.5h16s-2-1.5-2-6.5Z" />
      <path d="M10 19a2.2 2.2 0 0 0 4 0" />
    </>
  ),
  lock: (
    <>
      <rect x="4.5" y="10" width="15" height="10" rx="1.5" />
      <path d="M8 10V7.5a4 4 0 0 1 8 0V10" />
    </>
  ),
  star: (
    <>
      <path d="m12 3.8 2.5 5.1 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8L12 3.8Z" />
    </>
  ),
  sparkles: (
    <>
      <path d="m12 3 1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6L12 3Z" />
      <path d="m18.5 14 .8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z" />
      <path d="m5.5 15 .6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6.6-1.6Z" />
    </>
  ),
  filter: (
    <>
      <path d="M4 6h16M7 12h10M10 18h4" />
    </>
  ),
  more: (
    <>
      <circle cx="5.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="18.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  activity: (
    <>
      <path d="M3 12h4l2.5-6 4.5 12 2.5-6H21" />
    </>
  )
};

interface IconProps extends Omit<SVGProps<SVGSVGElement>, "name"> {
  name: IconName;
  size?: number;
  /** Provide only when the icon carries meaning without visible text. */
  label?: string;
}

export function Icon({ name, size = 18, label, ...props }: IconProps) {
  return (
    <svg
      {...props}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      {paths[name]}
    </svg>
  );
}
