import type { ComponentProps, ComponentType } from "react";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/ssr/ArrowRight";
import { CalendarBlankIcon } from "@phosphor-icons/react/dist/ssr/CalendarBlank";
import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr/CaretDown";
import { ChartBarIcon } from "@phosphor-icons/react/dist/ssr/ChartBar";
import { ChatCircleDotsIcon } from "@phosphor-icons/react/dist/ssr/ChatCircleDots";
import { ClipboardTextIcon } from "@phosphor-icons/react/dist/ssr/ClipboardText";
import { CoinsIcon } from "@phosphor-icons/react/dist/ssr/Coins";
import { EnvelopeSimpleIcon } from "@phosphor-icons/react/dist/ssr/EnvelopeSimple";
import { FileTextIcon } from "@phosphor-icons/react/dist/ssr/FileText";
import { FlagIcon } from "@phosphor-icons/react/dist/ssr/Flag";
import { HouseIcon } from "@phosphor-icons/react/dist/ssr/House";
import { MapPinIcon } from "@phosphor-icons/react/dist/ssr/MapPin";
import { MapTrifoldIcon } from "@phosphor-icons/react/dist/ssr/MapTrifold";
import { MountainsIcon } from "@phosphor-icons/react/dist/ssr/Mountains";
import { PackageIcon } from "@phosphor-icons/react/dist/ssr/Package";
import { PhoneIcon } from "@phosphor-icons/react/dist/ssr/Phone";
import { TrayIcon } from "@phosphor-icons/react/dist/ssr/Tray";
import { UserCircleIcon } from "@phosphor-icons/react/dist/ssr/UserCircle";
import { UsersIcon } from "@phosphor-icons/react/dist/ssr/Users";

const ICONS = {
  "arrow-right": ArrowRightIcon,
  "calendar": CalendarBlankIcon,
  "caret-down": CaretDownIcon,
  "chart-bar": ChartBarIcon,
  "chat": ChatCircleDotsIcon,
  "clipboard": ClipboardTextIcon,
  "coins": CoinsIcon,
  "envelope": EnvelopeSimpleIcon,
  "file-text": FileTextIcon,
  "flag": FlagIcon,
  "home": HouseIcon,
  "map-pin": MapPinIcon,
  "map": MapTrifoldIcon,
  "mountains": MountainsIcon,
  "package": PackageIcon,
  "phone": PhoneIcon,
  "tray": TrayIcon,
  "user-circle": UserCircleIcon,
  "users": UsersIcon,
} satisfies Record<string, ComponentType<ComponentProps<typeof ArrowRightIcon>>>;

const ICON_SIZES = {
  sm: 16,
  md: 20,
  lg: 24,
} as const;

export type IconName = keyof typeof ICONS;
export type IconSize = keyof typeof ICON_SIZES;

export function Icon({
  name,
  size = "md",
  label,
  className,
}: {
  name: IconName;
  size?: IconSize;
  label?: string;
  className?: string;
}) {
  const Glyph = ICONS[name];

  return (
    <Glyph
      aria-hidden={label ? undefined : true}
      aria-label={label}
      className={["ui-icon", className].filter(Boolean).join(" ")}
      role={label ? "img" : undefined}
      size={ICON_SIZES[size]}
      weight="regular"
    />
  );
}
