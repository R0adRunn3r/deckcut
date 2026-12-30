import { useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { Check, ChevronDown, ExternalLink } from "lucide-react";
import type { GameId, PictureSourceInfo, SourceId } from "@/games/types";
import { gameModule } from "@/games/registry";
import { setPictureSource, usePictureSource } from "@/games/pictureSource";
import { useSiteReach } from "@/games/availability";
import { reachOf, type SiteReach } from "@/games/shared/reach";
import { focusRing } from "@/components/TwoSided/common/styles";
import { siteName } from "./format";
import { pictureSourceStrings as S } from "./strings";

const triggerClass =
    `no-active-translate inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-sm text-sm text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white pointer-coarse:min-h-11 ${focusRing}`;

interface Props {
    game: GameId;
    /** The heading */
    children: ReactNode;
}

/**
 * A heading with the game's picture source at its right: a menu when there are several,
 * a link to its site when there is one. Sources that cannot work on this site are listed
 * as unavailable, with the reason.
 */
export function PictureSourceHeading({ game, children }: Props) {
    const module = gameModule(game);
    const sources = module.sources;
    const current = usePictureSource(game);
    const site = useSiteReach();
    const currentSource = sources.find((source) => source.id === current) ?? sources[0];

    return (
        <div className="relative flex flex-wrap items-center justify-between gap-x-2">
            <div className="shrink-0 whitespace-nowrap">{children}</div>
            {sources.length === 1 && currentSource && <SourceLink source={currentSource} />}
            {sources.length > 1 && currentSource && (
                <SourceChoice game={game} sources={sources} current={currentSource.id} site={site} />
            )}
        </div>
    );
}

function SourceLink({ source }: { source: PictureSourceInfo }) {
    return (
        <a
            href={source.site}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={S.openSite(source.name)}
            title={source.name}
            className={`${triggerClass} group`}
        >
            <span>{S.pictures}</span>
            <span className="truncate text-gray-900 underline decoration-gray-400 underline-offset-2 group-hover:decoration-gray-700 dark:text-white dark:group-hover:decoration-white">
                {source.name}
            </span>
            <ExternalLink className="size-4 shrink-0" aria-hidden="true" />
        </a>
    );
}

interface ChoiceProps {
    game: GameId;
    sources: readonly PictureSourceInfo[];
    current: SourceId;
    site: SiteReach;
}

function SourceChoice({ game, sources, current, site }: ChoiceProps) {
    const ids = useId();
    const panelId = `${ids}-panel`;
    const titleId = `${ids}-title`;
    const [open, setOpen] = useState(false);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);
    // Choosing with the pointer closes the panel; choosing with the arrow keys leaves it open
    const byPointer = useRef(false);
    const currentName = sources.find((source) => source.id === current)?.name ?? "";

    const close = (focusButton: boolean) => {
        setOpen(false);
        if (focusButton) buttonRef.current?.focus();
    };

    useEffect(() => {
        if (!open) return;
        const checked = panelRef.current?.querySelector<HTMLInputElement>("input[type=radio]:checked")
            ?? panelRef.current?.querySelector<HTMLInputElement>("input[type=radio]:not(:disabled)");
        checked?.focus();
    }, [open]);

    useEffect(() => {
        if (!open) return;
        const onPointer = (event: Event) => {
            const target = event.target;
            if (target instanceof Node && (panelRef.current?.contains(target) || buttonRef.current?.contains(target))) return;
            setOpen(false);
        };
        document.addEventListener("mousedown", onPointer);
        document.addEventListener("touchstart", onPointer);
        return () => {
            document.removeEventListener("mousedown", onPointer);
            document.removeEventListener("touchstart", onPointer);
        };
    }, [open]);

    // Keys choose through the radio's change event, the pointer through its click
    const chooseByKey = (source: SourceId) => {
        if (!byPointer.current && source !== current) setPictureSource(game, source);
    };
    const chooseByPointer = (source: SourceId) => {
        if (!byPointer.current) return;
        byPointer.current = false;
        if (source !== current) setPictureSource(game, source);
        close(true);
    };

    const onPanelKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
        byPointer.current = false;
        if (event.key === "Escape" || (event.key === "Enter" && event.target instanceof HTMLInputElement)) {
            event.preventDefault();
            event.stopPropagation();
            close(true);
        }
    };

    const onPanelBlur = (event: FocusEvent<HTMLDivElement>) => {
        const next = event.relatedTarget;
        if (next instanceof Node && (panelRef.current?.contains(next) || buttonRef.current?.contains(next))) return;
        if (next) setOpen(false);
    };

    return (
        <>
            <button
                ref={buttonRef}
                type="button"
                className={triggerClass}
                title={currentName}
                aria-label={S.changeSource(currentName)}
                aria-expanded={open}
                aria-controls={open ? panelId : undefined}
                onClick={() => (open ? close(true) : setOpen(true))}
            >
                <span>{S.pictures}</span>
                <span className="truncate font-medium text-gray-900 dark:text-white">{currentName}</span>
                <ChevronDown className={`size-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
            </button>

            {open && (
                <div
                    ref={panelRef}
                    id={panelId}
                    className="absolute inset-x-0 top-full z-30 mt-1 rounded-md border border-gray-200 bg-white text-sm shadow-lg dark:border-gray-600 dark:bg-gray-700"
                    onKeyDown={onPanelKey}
                    onBlur={onPanelBlur}
                >
                    <fieldset>
                        <legend id={titleId} className="block px-3 pb-1 pt-2.5 text-xs font-medium uppercase text-gray-500 dark:text-gray-300">
                            {S.menuTitle}
                        </legend>
                        <div className="py-1">
                            {sources.map((source) => {
                                const reach = reachOf(source, site);
                                const unavailable = reach !== "ok";
                                const checked = source.id === current;
                                const inputId = `${ids}-${source.id}`;
                                const nameId = `${inputId}-name`;
                                const lineId = `${inputId}-line`;
                                return (
                                    <div
                                        key={source.id}
                                        className={`relative mx-1 rounded-md has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-blue-500 dark:has-[input:focus-visible]:outline-blue-400 ${checked ? "bg-gray-100 dark:bg-gray-600" : unavailable ? "" : "hover:bg-gray-100 dark:hover:bg-gray-600"}`}
                                    >
                                        <label
                                            htmlFor={inputId}
                                            className={`flex gap-2 px-2 py-2 pointer-coarse:min-h-11 ${unavailable ? "cursor-not-allowed" : "cursor-pointer"}`}
                                            onPointerDown={() => { byPointer.current = true; }}
                                        >
                                            <input
                                                id={inputId}
                                                type="radio"
                                                name={`${ids}-source`}
                                                className="sr-only"
                                                checked={checked}
                                                disabled={unavailable}
                                                aria-labelledby={nameId}
                                                aria-describedby={lineId}
                                                onChange={() => chooseByKey(source.id)}
                                                onClick={() => chooseByPointer(source.id)}
                                            />
                                            <span className="flex h-5 w-4 shrink-0 items-center justify-center dark:text-white" aria-hidden="true">
                                                {checked && <Check className="size-4" />}
                                            </span>
                                            <span className="min-w-0 flex-1">
                                                {/* pr-24 leaves room for the site link positioned over the row */}
                                                <span id={nameId} className={`block pr-24 ${checked ? "font-medium" : ""} ${unavailable ? "text-gray-500 dark:text-gray-400" : "text-gray-900 dark:text-white"}`}>
                                                    {source.name}
                                                </span>
                                                <span id={lineId} className="mt-0.5 block text-xs text-gray-600 dark:text-gray-300">
                                                    {reach === "needs-server" ? S.needsServer : reach === "needs-relay" ? S.needsRelay : source.goodFor}
                                                </span>
                                            </span>
                                        </label>
                                        <a
                                            href={source.site}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className={`absolute right-2 top-2 rounded-sm text-xs text-gray-600 underline pointer-coarse:-m-2 pointer-coarse:p-2 decoration-gray-400 underline-offset-2 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white ${focusRing}`}
                                        >
                                            {siteName(source.site)}
                                        </a>
                                    </div>
                                );
                            })}
                        </div>
                    </fieldset>
                    <p className="mx-2 border-t border-gray-200 px-1 pb-2.5 pt-2 text-xs text-gray-600 dark:border-gray-600 dark:text-gray-300">
                        {S.menuFooter(sources.filter((source) => reachOf(source, site) === "ok").length)}
                    </p>
                </div>
            )}
        </>
    );
}
