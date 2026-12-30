import { neutralButtonClass } from "@/components/common/buttonStyles";

/** Keyboard focus ring. `outline-solid` is required: `focus:outline-none` sets the outline style to none, which a width alone does not undo. */
export const focusRing =
    "focus:outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-blue-500 dark:focus-visible:outline-blue-400";

const base = `inline-flex items-center justify-center gap-2 rounded-lg font-medium leading-5 transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${focusRing}`;
// min-h-11: 44 px touch targets on phones
const sizes = { md: "px-4 py-2.5 text-sm max-sm:min-h-11", sm: "px-3 py-1.5 text-[13px] max-sm:min-h-11" } as const;

type Size = keyof typeof sizes;

/** Coral; at most one per panel. */
export const primaryButton = (size: Size = "md") => `${base} ${sizes[size]} bg-blue-600 text-white hover:bg-blue-700`;
export const neutralButton = (size: Size = "md") => `${base} ${sizes[size]} ${neutralButtonClass}`;
export const ghostButton = (size: Size = "sm") =>
    `${base} ${sizes[size]} bg-transparent text-gray-700 hover:text-gray-900 hover:underline underline-offset-2 dark:text-gray-200 dark:hover:text-white`;
/** Confirms a destructive action in an alert dialog. */
export const dangerButton = (size: Size = "md") => `${base} ${sizes[size]} bg-red-700 text-white hover:bg-red-800`;
/** A destructive choice listed among others. */
export const dangerOutlineButton = (size: Size = "md") =>
    `${base} ${sizes[size]} border border-red-600 bg-transparent text-red-700 hover:bg-red-50 dark:border-red-400 dark:text-red-300 dark:hover:bg-red-400/10`;
export const linkButton =
    `rounded-sm font-medium text-gray-900 underline decoration-gray-400 underline-offset-2 hover:decoration-gray-700 dark:text-white dark:decoration-gray-400 dark:hover:decoration-white ${focusRing}`;

export const labelClass = "block text-sm font-medium text-gray-900 dark:text-white";
export const hintClass = "text-xs text-gray-600 dark:text-gray-300";
export const cardClass = "rounded-[10px] border border-gray-200 bg-white p-3.5 dark:border-gray-600 dark:bg-gray-700";
