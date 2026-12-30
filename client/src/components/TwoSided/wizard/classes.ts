/**
 * Shared class names of the setup window. `brand-*` is the coral accent that `blue-*` and Flowbite `primary-*`
 * also point at. Keep the contrast of secondary text at 4.5:1 or more: in dark mode, gray-300 on gray-700 and gray-800.
 */
import { neutralButtonClass } from "@/components/common/buttonStyles";

export function cx(...parts: Array<string | false | null | undefined>): string {
    return parts.filter(Boolean).join(" ");
}

export const T1 = "text-gray-900 dark:text-white";
export const T2 = "text-gray-600 dark:text-gray-300";
export const T3 = "text-gray-500 dark:text-gray-300";

export const SURFACE = "bg-white dark:bg-gray-700";
export const INSET = "bg-gray-50 dark:bg-gray-800";
export const LINE = "border-gray-300 dark:border-gray-600";
export const LINE_SOFT = "border-gray-200 dark:border-gray-600";

/** Selected choice */
export const RING_ON = "border-brand-500 ring-1 ring-brand-500 dark:border-brand-400 dark:ring-brand-400";
export const RING_WARN = "border-[#c27803] ring-1 ring-[#c27803] dark:border-[#facc15] dark:ring-[#facc15]";
export const FOCUS = "focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-brand-400 dark:focus-visible:ring-offset-gray-700";

const BTN = "inline-flex items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50 " + FOCUS;
export const BTN_MD = "px-4 py-2.5 text-sm leading-5";
export const BTN_SM = "px-3 py-1.5 text-[13px] leading-5";
export const BTN_PRIMARY = `${BTN} bg-brand-600 text-white enabled:hover:bg-brand-700`;
export const BTN_NEUTRAL = `${BTN} ${neutralButtonClass}`;
export const BTN_GHOST = `${BTN} bg-transparent ${T2} enabled:hover:text-gray-900 enabled:hover:underline dark:enabled:hover:text-white`;

export const OK_TEXT = "text-[#057a55] dark:text-[#31c48d]";
export const WARN_ICON = "text-[#c27803] dark:text-[#facc15]";
export const WARN_TEXT = "text-[#8e4b10] dark:text-[#fde68a]";

export const NUM_DOT = "flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700 dark:bg-brand-400/20 dark:text-brand-300";
