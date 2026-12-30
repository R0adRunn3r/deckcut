import { forwardRef, useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { CircleCheck, Info, TriangleAlert } from "lucide-react";
import {
    BTN_GHOST, BTN_MD, BTN_NEUTRAL, BTN_PRIMARY, BTN_SM, FOCUS, INSET, LINE, NUM_DOT, OK_TEXT, RING_ON, RING_WARN, SURFACE,
    T1, T2, WARN_ICON, WARN_TEXT, cx,
} from "./classes";
import type { RadioItemProps } from "./useRadioKeys";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: "primary" | "neutral" | "ghost";
    size?: "md" | "sm";
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
    { variant = "neutral", size = "md", className, type = "button", ...rest },
    ref,
) {
    const look = variant === "primary" ? BTN_PRIMARY : variant === "ghost" ? BTN_GHOST : BTN_NEUTRAL;
    return <button ref={ref} type={type} className={cx(look, size === "sm" ? BTN_SM : BTN_MD, variant === "ghost" && "px-2", className)} {...rest} />;
});

/** WizardFrame moves the focus to `data-step-heading` on every step change. */
export function StepHeading({ children, icon, className }: { children: ReactNode; icon?: ReactNode; className?: string }) {
    const h = (
        <h1
            tabIndex={-1}
            data-step-heading=""
            className={cx("m-0 text-[22px] font-semibold leading-tight tracking-[-0.01em] outline-none max-[640px]:text-xl [@media(max-height:820px)]:text-xl", T1, className)}
        >
            {children}
        </h1>
    );
    if (!icon) return h;
    return <div className="flex items-center gap-3">{icon}{h}</div>;
}

export function Lead({ children, className }: { children: ReactNode; className?: string }) {
    return <p className={cx("mt-1.5 mb-0 max-w-[640px] text-[15px] leading-snug max-[640px]:text-sm [@media(max-height:820px)]:text-sm", T2, className)}>{children}</p>;
}

export function Label({ children, id, htmlFor, className }: { children: ReactNode; id?: string; htmlFor?: string; className?: string }) {
    if (htmlFor) return <label id={id} htmlFor={htmlFor} className={cx("block text-sm font-medium", T1, className)}>{children}</label>;
    return <div id={id} className={cx("text-sm font-semibold", T1, className)}>{children}</div>;
}

export function Hint({ children, className, id }: { children: ReactNode; className?: string; id?: string }) {
    return <div id={id} className={cx("mt-1.5 text-xs leading-snug", T2, className)}>{children}</div>;
}

export function FigureBox({ children, className }: { children: ReactNode; className?: string }) {
    return <div className={cx("flex items-center justify-center rounded-xl", INSET, className)}>{children}</div>;
}

export function RadioDot({ on, small }: { on: boolean; small?: boolean }) {
    return (
        <span
            aria-hidden="true"
            className={cx(
                "block shrink-0 rounded-full bg-white dark:bg-gray-700",
                small ? "size-3.5" : "size-[18px]",
                on ? (small ? "border-4 border-brand-600" : "border-[5px] border-brand-600") : "border-[1.5px] border-gray-400",
            )}
        />
    );
}

type RadioProps = RadioItemProps;

/** A choice card. "column" puts the picture on top, but becomes a row on phones. */
export function OptionCard({
    radio, on, title, desc, pic, tag, layout = "column", picClassName, className,
}: {
    radio: RadioProps;
    on: boolean;
    title: ReactNode;
    desc?: ReactNode;
    pic?: ReactNode;
    tag?: ReactNode;
    layout?: "column" | "row";
    picClassName?: string;
    className?: string;
}) {
    const { ref, ...aria } = radio;
    const row = layout === "row";
    return (
        <button
            type="button"
            ref={ref}
            {...aria}
            className={cx(
                "relative flex rounded-xl border p-2.5 text-left transition-colors",
                SURFACE, T1, FOCUS,
                on ? RING_ON : cx(LINE, "hover:border-gray-400 dark:hover:border-gray-400"),
                row ? "flex-row items-center gap-3.5 px-3.5 py-3" : "flex-col gap-2.5 max-[640px]:flex-row max-[640px]:items-center max-[640px]:gap-3",
                className,
            )}
        >
            {row && <RadioDot on={on} />}
            {pic && (
                <FigureBox
                    className={cx(
                        "overflow-hidden [&>svg]:h-full [&>svg]:w-full",
                        row ? "h-20 w-[120px] shrink-0 max-[640px]:h-[68px] max-[640px]:w-[96px]" : "h-[168px] w-full max-[1100px]:h-[128px] [@media(max-height:820px)]:h-[140px] max-[640px]:h-[76px] max-[640px]:w-[104px] max-[640px]:shrink-0",
                        picClassName,
                    )}
                >
                    {pic}
                </FigureBox>
            )}
            <span className={cx("block min-w-0", !row && "px-1 pb-1 max-[640px]:pr-6 max-[640px]:pb-0")}>
                <span className="flex flex-wrap items-center gap-2 text-[15px] font-semibold leading-snug">{title}</span>
                {desc && <span className={cx("mt-0.5 block text-[13px] leading-snug", T2)}>{desc}</span>}
            </span>
            {!row && (
                <span className="absolute top-[18px] right-[18px] max-[640px]:top-3 max-[640px]:right-3">
                    <RadioDot on={on} />
                </span>
            )}
            {tag && !row && (
                <span className="absolute top-[146px] left-[18px] max-[1100px]:top-[106px] [@media(max-height:820px)]:top-[118px] max-[640px]:hidden">{tag}</span>
            )}
        </button>
    );
}

export function Pill({ children }: { children: ReactNode }) {
    return (
        <span className="inline-flex items-center rounded-full border border-gray-300 bg-white px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap text-gray-700 dark:border-gray-500 dark:bg-gray-700 dark:text-gray-100">
            {children}
        </span>
    );
}

export function AnswerChip({ radio, on, children }: { radio: RadioProps; on: boolean; children: ReactNode }) {
    const { ref, ...aria } = radio;
    return (
        <button
            type="button"
            ref={ref}
            {...aria}
            className={cx(
                "inline-flex items-center gap-1.5 rounded-lg border px-3 py-[7px] text-[13px] font-medium max-[640px]:py-2.5",
                SURFACE, T1, FOCUS,
                on ? RING_ON : "border-gray-300 dark:border-gray-500",
            )}
        >
            <RadioDot on={on} small />
            {children}
        </button>
    );
}

export function Callout({
    tone = "info", title, children, actions, footnote, icon, className, live,
}: {
    tone?: "info" | "warn" | "ok";
    title?: ReactNode;
    children?: ReactNode;
    actions?: ReactNode;
    footnote?: ReactNode;
    icon?: ReactNode;
    className?: string;
    /** Announced by screen readers when it appears */
    live?: boolean;
}) {
    const box = tone === "warn"
        ? "border-[#fce96a] bg-[#fdfdea] dark:border-[rgba(250,204,21,.35)] dark:bg-[rgba(250,204,21,.08)]"
        : tone === "ok"
            ? "border-[#bcf0da] bg-[#f3faf7] dark:border-[rgba(49,196,141,.35)] dark:bg-[rgba(49,196,141,.08)]"
            : "border-gray-300 bg-gray-100 dark:border-gray-600 dark:bg-gray-800";
    const ic = icon ?? (tone === "warn"
        ? <TriangleAlert className={cx("size-4", WARN_ICON)} aria-hidden="true" />
        : tone === "ok"
            ? <CircleCheck className={cx("size-4", OK_TEXT)} aria-hidden="true" />
            : <Info className={cx("size-4", T2)} aria-hidden="true" />);
    return (
        <div role={live ? "status" : undefined} className={cx("flex gap-2.5 rounded-[10px] border px-3.5 py-3 text-[13px] leading-snug", box, className)}>
            <span className="mt-px shrink-0">{ic}</span>
            <div className="min-w-0 flex-1">
                {title && <div className={cx("mb-0.5 text-sm font-semibold", T1)}>{title}</div>}
                {children && <div className={cx(tone === "warn" ? "text-gray-600 dark:text-gray-300" : T2)}>{children}</div>}
                {actions && <div className="mt-2.5 flex flex-wrap items-center gap-2">{actions}</div>}
                {footnote && <div className={cx("mt-2 text-xs", T2)}>{footnote}</div>}
            </div>
        </div>
    );
}

export function NumberedList({ items, className }: { items: Array<{ title: ReactNode; sub?: ReactNode }>; className?: string }) {
    return (
        <ol className={cx("m-0 mt-2.5 flex list-none flex-col gap-2.5 p-0", className)}>
            {items.map((it, i) => (
                <li key={i} className="flex items-start gap-3">
                    <span className={cx(NUM_DOT, "mt-px")} aria-hidden="true">{i + 1}</span>
                    <span className="min-w-0">
                        <span className={T1}>{it.title}</span>
                        {it.sub && <span className={cx("block text-[13px]", T2)}>{it.sub}</span>}
                    </span>
                </li>
            ))}
        </ol>
    );
}

export function Fact({ icon, label, value, note, warn }: { icon: ReactNode; label: string; value: ReactNode; note?: ReactNode; warn?: boolean }) {
    return (
        <div className={cx("grid grid-cols-[40px_1fr] items-center gap-3 rounded-xl border px-3.5 py-3", SURFACE, warn ? RING_WARN : LINE)}>
            <span className={cx("flex size-10 items-center justify-center rounded-[10px]", INSET, T2)} aria-hidden="true">{icon}</span>
            <div className="min-w-0">
                <div className={cx("text-xs font-medium", T2)}>{label}</div>
                <div className={cx("text-[15px] font-semibold", warn ? WARN_TEXT : T1)}>{value}</div>
                {note && <div className={cx("mt-0.5 text-xs", T2)}>{note}</div>}
            </div>
        </div>
    );
}

/** A polite live region that scrolls itself into view when `reveal` changes to another non-null value. */
export function Reveal({ reveal, children, className }: { reveal: string | null; children: ReactNode; className?: string }) {
    const ref = useRef<HTMLDivElement>(null);
    const seen = useRef(reveal);
    useEffect(() => {
        if (reveal === seen.current) return;
        seen.current = reveal;
        const el = ref.current;
        if (!reveal || !el?.scrollIntoView) return;
        const reduce = typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        el.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
    }, [reveal]);
    return <div ref={ref} aria-live="polite" className={cx("scroll-mt-4 scroll-mb-6", className)}>{children}</div>;
}
