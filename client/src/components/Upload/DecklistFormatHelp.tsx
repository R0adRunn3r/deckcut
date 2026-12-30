import { useId, useState } from "react";
import { ChevronDown, ExternalLink, HelpCircle } from "lucide-react";
import type { Capabilities, ListFormat } from "@/games/types";
import { FORMAT_HELP_OPEN_KEY } from "./decklistFormats";

function readOpen(): boolean {
    try {
        return localStorage.getItem(FORMAT_HELP_OPEN_KEY) === "true";
    } catch {
        return false;
    }
}

function rememberOpen(open: boolean): void {
    try {
        localStorage.setItem(FORMAT_HELP_OPEN_KEY, String(open));
    } catch {
        // Storage unavailable: the help starts closed next time
    }
}

interface Props {
    formats: ListFormat["formats"];
    /** Without it, the line about language codes is left out */
    languageHelp?: Capabilities["languageHelp"];
}

export function DecklistFormatHelp({ formats, languageHelp }: Props) {
    const [open, setOpen] = useState(readOpen);
    const panelId = useId();

    const toggle = () => {
        const next = !open;
        setOpen(next);
        rememberOpen(next);
    };

    return (
        <div>
            <button
                type="button"
                onClick={toggle}
                aria-expanded={open}
                aria-controls={panelId}
                className="no-active-translate inline-flex items-center gap-1 rounded text-sm text-gray-600 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 dark:text-gray-300 dark:hover:text-white"
            >
                <HelpCircle className="size-4" aria-hidden="true" />
                Line formats
                <ChevronDown className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
            </button>

            {open && (
                <div
                    id={panelId}
                    className="mt-2 rounded-md bg-gray-200 p-3 text-sm select-text dark:bg-gray-800"
                >
                    <dl className="space-y-2">
                        {formats.map((format) => (
                            <div key={format.label}>
                                <dt className="text-xs text-gray-600 dark:text-gray-400">{format.label}</dt>
                                {format.examples.map((example) => (
                                    <dd key={example}>
                                        <code className="font-mono text-xs text-gray-900 dark:text-gray-100">{example}</code>
                                    </dd>
                                ))}
                            </div>
                        ))}
                    </dl>
                    {languageHelp && (
                        <p className="mt-2 text-xs text-gray-600 dark:text-gray-400">
                            <code className="font-mono text-gray-900 dark:text-gray-100">language:fr</code> and{" "}
                            <code className="font-mono text-gray-900 dark:text-gray-100">l:fr</code> work too, with any{" "}
                            <a
                                href={languageHelp.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="underline hover:text-gray-900 dark:hover:text-white"
                            >
                                {languageHelp.label}
                                <ExternalLink className="ml-0.5 inline-block size-3" aria-hidden="true" />
                            </a>
                            .
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}
