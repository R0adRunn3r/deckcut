import { focusRing } from "@/components/TwoSided/common/styles";

const DONATE_URL = "https://ko-fi.com/r0adrunn3r";
const MORE_TOOLS_URL = "https://punktomato.com/";

function Cup() {
    return (
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M8 6.5c-1.2-1.5 1.2-2.5 0-4M12.5 6.5c-1.2-1.5 1.2-2.5 0-4" />
            <path d="M4 10h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 11.5h1.5a2.5 2.5 0 0 1 0 5.5H17" />
        </svg>
    );
}

export function AppLinks({ className = "" }: { className?: string }) {
    const link = `inline-flex items-center gap-1.5 rounded-sm underline decoration-gray-400 underline-offset-2 hover:text-gray-900 dark:hover:text-white ${focusRing}`;
    return (
        <p className={`flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-gray-500 dark:text-gray-300 ${className}`} data-testid="app-links">
            <a className={link} href={DONATE_URL} target="_blank" rel="noopener noreferrer" title="A small donation on Ko-fi">
                <Cup />
                Buy me a coffee
            </a>
            <a className={link} href={MORE_TOOLS_URL} target="_blank" rel="noopener noreferrer">
                More tools at punktomato.com
            </a>
        </p>
    );
}
