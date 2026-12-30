import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { FloatingPortal, autoUpdate, flip, offset, size, useFloating } from "@floating-ui/react";
import { Check, Search } from "lucide-react";
import type { GameId } from "@/games/types";
import { useSiteReach } from "@/games/availability";
import { FIND_FIELD_FROM, comparable, matchesWordStart, picturesLoadOn, usualSizeNote, type GameEntry } from "./format";
import { gameListStrings as S } from "./strings";

/** In px, find field included. */
const MAX_LIST_HEIGHT = 480;
/** A longer pause in typing starts a new type-ahead word. */
const TYPE_AHEAD_MS = 600;

// Matches the look and size of Flowbite's Select, used by the other menus
const buttonClass =
    "block w-full appearance-none truncate rounded-lg border bg-arrow-down-icon bg-[length:0.75em_0.75em] bg-[position:right_12px_center] bg-no-repeat " +
    "p-2.5 pr-10 text-left text-sm border-gray-300 bg-gray-50 text-gray-900 focus:border-primary-500 focus:outline-none focus:ring-1 focus:ring-primary-500 " +
    "dark:border-gray-600 dark:bg-gray-700 dark:text-white dark:focus:border-primary-500 dark:focus:ring-primary-500 " +
    "no-active-translate pointer-coarse:min-h-11";
const panelClass = "z-50 flex flex-col overflow-hidden rounded-md border border-gray-200 bg-white shadow-lg dark:border-gray-600 dark:bg-gray-700";
const optionClass = "mx-1 flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm text-gray-900 dark:text-white pointer-coarse:min-h-11";
const findClass =
    "block w-full rounded-lg border border-gray-300 bg-gray-50 py-2 pl-9 pr-2.5 text-sm text-gray-900 placeholder-gray-500 focus:border-primary-500 focus:outline-none focus:ring-1 focus:ring-primary-500 " +
    "dark:border-gray-500 dark:bg-gray-600 dark:text-white dark:placeholder-gray-300 pointer-coarse:min-h-11";

/** The nearest scrolling ancestor, used as the list's boundary so the column never clips it. */
function scrollingAncestor(element: Element | null): Element | undefined {
    for (let node = element?.parentElement ?? null; node; node = node.parentElement) {
        const overflow = getComputedStyle(node).overflowY;
        if (overflow === "auto" || overflow === "scroll") return node;
    }
    return undefined;
}

/** Touch device, where opening the list must not bring up the on-screen keyboard. */
function coarsePointer(): boolean {
    return typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;
}

interface Props {
    id: string;
    labelId: string;
    value: GameId;
    onChange: (game: GameId) => void;
    games: readonly GameEntry[];
    /** Shown when `value` is not in `games` (a project made by a later version) */
    valueName?: string;
}

/**
 * The menu of games: the user's own game first, then the games with card search, by name.
 *
 * A select-only combobox (ARIA): the focus stays on the button and the active option is its
 * active descendant. With the find field, shown when there are many games, the focus moves to
 * the field instead, except on touch devices.
 */
export function GameList({ id, labelId, value, onChange, games, valueName }: Props) {
    const ids = useId();
    const listId = `${ids}-list`;
    const groupHeadingId = `${ids}-group`;
    const optionId = (game: GameId) => `${ids}-option-${game.replace(/[^A-Za-z0-9_-]/g, "_")}`;

    const buttonRef = useRef<HTMLButtonElement>(null);
    const findRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const typed = useRef({ text: "", at: 0 });

    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [active, setActive] = useState<GameId | null>(null);
    const [boundary, setBoundary] = useState<Element | undefined>(undefined);
    const site = useSiteReach();

    const own = useMemo(() => games.filter((game) => game.kind === "own"), [games]);
    const catalogue = useMemo(
        () => games.filter((game) => game.kind !== "own").sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })),
        [games],
    );
    const withFind = games.length >= FIND_FIELD_FROM;
    const found = useMemo(() => (withFind ? catalogue.filter((game) => matchesWordStart(game.name, query)) : catalogue), [catalogue, query, withFind]);
    const options = useMemo(() => [...own, ...found], [own, found]);
    const current = games.find((game) => game.id === value);
    const ownName = own[0]?.name ?? "";

    const { refs, floatingStyles } = useFloating({
        open,
        strategy: "fixed",
        placement: "bottom-start",
        whileElementsMounted: autoUpdate,
        middleware: [
            offset(4),
            flip({ padding: 8, boundary, fallbackStrategy: "initialPlacement" }),
            size({
                padding: 8,
                boundary,
                apply({ rects, availableHeight, elements }) {
                    Object.assign(elements.floating.style, {
                        width: `${rects.reference.width}px`,
                        maxHeight: `${Math.max(120, Math.min(MAX_LIST_HEIGHT, availableHeight))}px`,
                    });
                },
            }),
        ],
    });
    const setButton = (node: HTMLButtonElement | null) => {
        buttonRef.current = node;
        refs.setReference(node);
    };

    const openList = (start: "selected" | "first" | "last" = "selected") => {
        setQuery("");
        setBoundary(scrollingAncestor(buttonRef.current));
        const all = [...own, ...catalogue];
        const initial = start === "first" ? all[0] : start === "last" ? all[all.length - 1] : all.find((game) => game.id === value) ?? all[0];
        setActive(initial?.id ?? null);
        setOpen(true);
    };

    const close = (focusButton: boolean) => {
        setOpen(false);
        setQuery("");
        typed.current = { text: "", at: 0 };
        if (focusButton) buttonRef.current?.focus();
    };

    const choose = (game: GameId) => {
        close(true);
        if (game !== value) onChange(game);
    };

    // Focused from the ref callback because the portal mounts the field only after the list opens
    const setFind = useCallback((field: HTMLInputElement | null) => {
        findRef.current = field;
        if (!field || coarsePointer()) return;
        field.focus();
        field.setSelectionRange(field.value.length, field.value.length);
    }, []);

    // A click outside closes the list, and so does a scroll that moves the button. Scroll events arrive late:
    // one from before the list opened must not close it, hence the check on the button's position
    useEffect(() => {
        if (!open) return;
        const place = () => buttonRef.current?.getBoundingClientRect().top ?? 0;
        const openedAt = place();
        const inside = (target: EventTarget | null) =>
            target instanceof Node && (!!refs.floating.current?.contains(target) || !!buttonRef.current?.contains(target));
        const onPointer = (event: Event) => {
            if (!inside(event.target)) close(false);
        };
        const onScroll = (event: Event) => {
            const scrolled = event.target;
            if (scrolled instanceof Element && buttonRef.current && scrolled.contains(buttonRef.current) && Math.abs(place() - openedAt) > 1) close(false);
        };
        document.addEventListener("mousedown", onPointer);
        document.addEventListener("touchstart", onPointer);
        window.addEventListener("scroll", onScroll, true);
        return () => {
            document.removeEventListener("mousedown", onPointer);
            document.removeEventListener("touchstart", onPointer);
            window.removeEventListener("scroll", onScroll, true);
        };
        // close only sets state; refs are stable
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    // Not scrollIntoView, which would scroll the ancestors too
    useLayoutEffect(() => {
        if (!open || !active) return;
        const list = listRef.current;
        const option = document.getElementById(optionId(active));
        if (!list || !option) return;
        // The list is the options' offset parent
        const top = option.offsetTop;
        const bottom = top + option.offsetHeight;
        if (top < list.scrollTop) list.scrollTop = top;
        else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
        // optionId only depends on the component's own id
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, active, options]);

    // The first match becomes the active option, so Enter chooses it
    const find = (text: string) => {
        setQuery(text);
        const first = text.trim() ? catalogue.find((game) => matchesWordStart(game.name, text)) ?? own[0] : options.find((game) => game.id === value);
        setActive(first?.id ?? null);
    };

    // The find field can filter out the active option; the first remaining one replaces it
    const activeShown = active !== null && options.some((game) => game.id === active) ? active : options[0]?.id ?? null;

    const move = (to: "next" | "previous" | "first" | "last" | "pageDown" | "pageUp") => {
        if (options.length === 0) return;
        const at = Math.max(0, options.findIndex((game) => game.id === activeShown));
        const index = {
            next: Math.min(options.length - 1, at + 1),
            previous: Math.max(0, at - 1),
            first: 0,
            last: options.length - 1,
            pageDown: Math.min(options.length - 1, at + 10),
            pageUp: Math.max(0, at - 10),
        }[to];
        setActive(options[index].id);
    };

    // Repeating one letter cycles through the games that start with it
    const typeAhead = (key: string) => {
        const now = Date.now();
        const text = now - typed.current.at > TYPE_AHEAD_MS ? key : typed.current.text + key;
        typed.current = { text, at: now };
        const all = [...own, ...catalogue];
        const repeated = text.length > 1 && [...text].every((ch) => ch === text[0]);
        const wanted = comparable(repeated ? text[0] : text);
        const at = all.findIndex((game) => game.id === (open ? activeShown : value));
        const startFrom = text.length === 1 || repeated ? at + 1 : at;
        const ordered = [...all.slice(Math.max(0, startFrom)), ...all.slice(0, Math.max(0, startFrom))];
        const hit = ordered.find((game) => comparable(game.name).startsWith(wanted));
        if (!hit) return;
        if (!open) {
            setQuery("");
            setBoundary(scrollingAncestor(buttonRef.current));
            setOpen(true);
        }
        setActive(hit.id);
    };

    const onButtonKey = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
        const { key, altKey, ctrlKey, metaKey } = event;
        if (!open) {
            if (key === "ArrowDown" || key === "ArrowUp" || key === "Enter" || key === " ") {
                event.preventDefault();
                openList();
            } else if (key === "Home" || key === "End") {
                event.preventDefault();
                openList(key === "Home" ? "first" : "last");
            } else if (key.length === 1 && !ctrlKey && !metaKey && !altKey && key !== " " && !withFind) {
                event.preventDefault();
                typeAhead(key);
            } else if (key.length === 1 && !ctrlKey && !metaKey && !altKey && key !== " " && withFind) {
                // The typed letter goes into the find field
                event.preventDefault();
                openList();
                setQuery(key);
            }
            return;
        }
        listKeys(event, true);
    };

    // Firefox clicks a button on Space keyup even when the keydown was prevented, which would toggle the list again
    const onButtonKeyUp = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
        if (event.key === " ") event.preventDefault();
    };

    const listKeys = (event: ReactKeyboardEvent<HTMLElement>, onButton: boolean) => {
        const { key, altKey, ctrlKey, metaKey } = event;
        const typingAhead = onButton && Date.now() - typed.current.at < TYPE_AHEAD_MS && typed.current.text.length > 0;
        if (key === "ArrowDown") {
            event.preventDefault();
            move("next");
        } else if (key === "ArrowUp" && altKey) {
            event.preventDefault();
            if (activeShown) choose(activeShown);
        } else if (key === "ArrowUp") {
            event.preventDefault();
            move("previous");
        } else if (onButton && (key === "Home" || key === "End")) {
            event.preventDefault();
            move(key === "Home" ? "first" : "last");
        } else if (key === "PageDown" || key === "PageUp") {
            event.preventDefault();
            move(key === "PageDown" ? "pageDown" : "pageUp");
        } else if (key === "Enter" || (onButton && key === " " && !typingAhead)) {
            event.preventDefault();
            if (activeShown) choose(activeShown);
        } else if (key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            close(true);
        } else if (key === "Tab") {
            if (onButton) {
                close(false);
            } else {
                // The field is in a portal at the end of the page, so a plain Tab would leave the page
                event.preventDefault();
                close(true);
            }
        } else if (onButton && key.length === 1 && !ctrlKey && !metaKey && !altKey) {
            event.preventDefault();
            typeAhead(key);
        }
    };

    const optionRow = (game: GameEntry, line?: string) => {
        const selected = game.id === value;
        const isActive = game.id === activeShown;
        const note = usualSizeNote(game);
        return (
            <div
                key={game.id}
                id={optionId(game.id)}
                role="option"
                aria-selected={selected}
                className={`${optionClass} ${isActive ? "bg-gray-100 dark:bg-gray-600" : ""}`}
                onMouseMove={() => { if (!isActive) setActive(game.id); }}
                // Keeps the focus where it is
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(game.id)}
            >
                <span className="flex w-4 shrink-0 justify-center" aria-hidden="true">
                    {selected && <Check className="size-4" />}
                </span>
                <span className="min-w-0 flex-1">
                    <span className={`block ${selected ? "font-medium" : ""}`}>{game.name}</span>
                    {line && <span className="block text-xs text-gray-500 dark:text-gray-300">{line}</span>}
                </span>
                {note && <span className="shrink-0 text-xs tabular-nums text-gray-500 dark:text-gray-300">{note}</span>}
            </div>
        );
    };

    const activeId = open && activeShown ? optionId(activeShown) : undefined;

    return (
        <>
            <button
                ref={setButton}
                id={id}
                type="button"
                role="combobox"
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-controls={open ? listId : undefined}
                aria-activedescendant={!withFind ? activeId : undefined}
                className={`mt-1 ${buttonClass}`}
                onClick={() => (open ? close(true) : openList())}
                onKeyDown={onButtonKey}
                onKeyUp={onButtonKeyUp}
            >
                {current?.name ?? valueName ?? value}
            </button>

            {open && (
                <FloatingPortal>
                    <div ref={refs.setFloating} style={floatingStyles} className={panelClass}>
                        {withFind && (
                            <div className="relative shrink-0 p-2">
                                <Search className="pointer-events-none absolute left-4.5 top-1/2 size-4 -translate-y-1/2 text-gray-500 dark:text-gray-300" aria-hidden="true" />
                                <input
                                    ref={setFind}
                                    type="text"
                                    role="combobox"
                                    aria-label={S.find}
                                    aria-expanded="true"
                                    aria-controls={listId}
                                    aria-autocomplete="list"
                                    aria-activedescendant={activeId}
                                    autoComplete="off"
                                    spellCheck={false}
                                    placeholder={S.find}
                                    className={findClass}
                                    value={query}
                                    onChange={(event) => find(event.target.value)}
                                    onKeyDown={(event) => listKeys(event, false)}
                                />
                            </div>
                        )}
                        <div ref={listRef} id={listId} role="listbox" aria-labelledby={labelId} className="relative min-h-0 overflow-y-auto overscroll-contain py-1">
                            {own.map((game) => optionRow(game, S.ownLine))}
                            {own.length > 0 && found.length > 0 && <div aria-hidden="true" className="mx-2 my-1 border-t border-gray-200 dark:border-gray-600" />}
                            {found.length > 0 && (
                                <div role="group" aria-labelledby={groupHeadingId}>
                                    <div id={groupHeadingId} role="presentation" className="px-3 pb-1 pt-1.5 text-xs font-medium uppercase text-gray-500 dark:text-gray-300">
                                        {S.catalogueGroup}
                                    </div>
                                    {found.map((game) => optionRow(game, picturesLoadOn(site, game) ? undefined : S.noPictures))}
                                </div>
                            )}
                        </div>
                        {withFind && (
                            <div role="status" className="shrink-0">
                                {found.length === 0 && query.trim() && (
                                    <p className="border-t border-gray-200 px-3 py-2 text-sm text-gray-600 dark:border-gray-600 dark:text-gray-300">{S.noMatch(query.trim(), ownName)}</p>
                                )}
                            </div>
                        )}
                    </div>
                </FloatingPortal>
            )}
        </>
    );
}
