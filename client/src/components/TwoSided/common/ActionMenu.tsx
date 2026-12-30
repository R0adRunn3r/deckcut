import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { MoreVertical } from "lucide-react";
import { focusRing } from "./styles";

export interface MenuItem {
    id: string;
    label: string;
    icon: ReactNode;
    onSelect: () => void;
    disabled?: boolean;
    danger?: boolean;
    /** Draws a separator above the item */
    separated?: boolean;
}

const MENU_WIDTH = 220;

/** A "more actions" button and its menu, positioned fixed so that a scrolling list does not clip it. */
export function ActionMenu({ label, items, buttonClassName = "", buttonId }: { label: string; items: MenuItem[]; buttonClassName?: string; buttonId?: string }) {
    const [open, setOpen] = useState(false);
    const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const menuId = useId();

    const close = (focusButton: boolean) => {
        setOpen(false);
        if (focusButton) buttonRef.current?.focus();
    };

    useLayoutEffect(() => {
        if (!open || !buttonRef.current) return;
        const r = buttonRef.current.getBoundingClientRect();
        const height = menuRef.current?.offsetHeight ?? 220;
        const below = window.innerHeight - r.bottom;
        const top = below < height + 12 && r.top > height + 12 ? r.top - height - 6 : r.bottom + 6;
        const left = Math.max(8, Math.min(window.innerWidth - MENU_WIDTH - 8, r.right - MENU_WIDTH));
        setPos({ top, left });
    }, [open]);

    useEffect(() => {
        if (!open) return;
        menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus();
        const onDown = (e: MouseEvent) => {
            const t = e.target as Node;
            if (!menuRef.current?.contains(t) && !buttonRef.current?.contains(t)) setOpen(false);
        };
        const onScroll = (e: Event) => { if (!menuRef.current?.contains(e.target as Node)) setOpen(false); };
        document.addEventListener("mousedown", onDown, true);
        window.addEventListener("scroll", onScroll, true);
        window.addEventListener("resize", onScroll);
        return () => {
            document.removeEventListener("mousedown", onDown, true);
            window.removeEventListener("scroll", onScroll, true);
            window.removeEventListener("resize", onScroll);
        };
    }, [open]);

    const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
        const list = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? []);
        const i = list.indexOf(document.activeElement as HTMLElement);
        const go = (n: number) => { e.preventDefault(); list[(n + list.length) % list.length]?.focus(); };
        if (e.key === "ArrowDown") go(i + 1);
        else if (e.key === "ArrowUp") go(i - 1);
        else if (e.key === "Home") go(0);
        else if (e.key === "End") go(list.length - 1);
        else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); }
        else if (e.key === "Tab") setOpen(false);
    };

    return (
        <>
            <button
                ref={buttonRef}
                id={buttonId}
                type="button"
                aria-label={label}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-controls={open ? menuId : undefined}
                onClick={() => setOpen(!open)}
                onKeyDown={(e) => { if (e.key === "ArrowDown" && !open) { e.preventDefault(); setOpen(true); } }}
                className={`no-active-translate flex size-9 shrink-0 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-gray-600 dark:hover:text-white ${open ? "bg-gray-200 text-gray-900 dark:bg-gray-600 dark:text-white" : ""} ${focusRing} ${buttonClassName}`}
            >
                <MoreVertical className="size-4" aria-hidden="true" />
            </button>
            {open && (
                <div
                    ref={menuRef}
                    id={menuId}
                    role="menu"
                    aria-label={label}
                    onKeyDown={onMenuKey}
                    style={{ position: "fixed", top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: MENU_WIDTH }}
                    className="z-[60] rounded-[10px] border border-gray-200 bg-white p-1.5 shadow-xl dark:border-gray-600 dark:bg-gray-700"
                >
                    {items.map((item) => (
                        <div key={item.id} role="none">
                            {item.separated && <div role="separator" className="mx-0.5 my-1 h-px bg-gray-200 dark:bg-gray-600" />}
                            <button
                                type="button"
                                role="menuitem"
                                disabled={item.disabled}
                                onClick={() => { close(false); item.onSelect(); }}
                                className={`no-active-translate flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm hover:bg-gray-100 focus:bg-gray-100 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent dark:hover:bg-gray-600 dark:focus:bg-gray-600 ${item.danger ? "text-red-700 dark:text-red-300" : "text-gray-900 dark:text-white"}`}
                            >
                                <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden="true">{item.icon}</span>
                                {item.label}
                            </button>
                        </div>
                    ))}
                </div>
            )}
        </>
    );
}
