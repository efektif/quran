import type { ReactNode } from "react";

function Icon({ children, solid = false }: { children: ReactNode; solid?: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill={solid ? "currentColor" : "none"}
      stroke={solid ? "none" : "currentColor"}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  );
}

export const SearchIcon = () => (
  <Icon>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </Icon>
);
export const SettingsIcon = () => (
  <Icon>
    <path d="M4 7h9m5 0h2M4 17h2m5 0h9" />
    <circle cx="15.5" cy="7" r="2.5" />
    <circle cx="8.5" cy="17" r="2.5" />
  </Icon>
);
export const MenuIcon = () => (
  <Icon>
    <path d="M4 6h16M4 12h16M4 18h16" />
  </Icon>
);
export const SunIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4m11.4-11.4 1.4-1.4" />
  </Icon>
);
export const MoonIcon = () => (
  <Icon>
    <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
  </Icon>
);
export const CloseIcon = () => (
  <Icon>
    <path d="M6 6l12 12M18 6 6 18" />
  </Icon>
);
export const PlayIcon = () => (
  <Icon solid>
    <path d="M8 5v14l11-7z" />
  </Icon>
);
export const StopIcon = () => (
  <Icon solid>
    <path d="M6 6h12v12H6z" />
  </Icon>
);
export const PrevIcon = () => (
  <Icon solid>
    <path d="M6 5h2v14H6zM20 5v14L9.5 12z" />
  </Icon>
);
export const NextIcon = () => (
  <Icon solid>
    <path d="M16 5h2v14h-2zM4 5v14l10.5-7z" />
  </Icon>
);
export const RepeatIcon = () => (
  <Icon>
    <path d="m17 2 4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4m14-1v1a4 4 0 0 1-4 4H3" />
  </Icon>
);
export const BookmarkIcon = ({ filled }: { filled: boolean }) => (
  <Icon solid={filled}>
    <path d="M6 3h12v18l-6-4.5L6 21z" />
  </Icon>
);
export const CopyIcon = () => (
  <Icon>
    <path d="M9 9h12v12H9zM5 15V3h12" />
  </Icon>
);
export const BookIcon = () => (
  <Icon>
    <path d="M4 19V5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zm0 0a2 2 0 0 0 2 2h13" />
  </Icon>
);
