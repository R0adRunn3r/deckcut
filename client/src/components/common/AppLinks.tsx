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

function GitHubMark() {
    return (
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="currentColor">
            <path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z" />
        </svg>
    );
}

export function AppLinks({ className = "" }: { className?: string }) {
    const plain = `inline-flex items-center gap-1.5 rounded-sm hover:text-gray-900 dark:hover:text-white ${focusRing}`;
    const link = `${plain} underline decoration-gray-400 underline-offset-2`;
    return (
        <p className={`flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-gray-500 dark:text-gray-300 ${className}`} data-testid="app-links">
            <a className={link} href={DONATE_URL} target="_blank" rel="noopener noreferrer" title="A small donation on Ko-fi">
                <Cup />
                Buy me a coffee
            </a>
            <span className="inline-flex items-center gap-x-4 whitespace-nowrap">
                <a className={link} href={MORE_TOOLS_URL} target="_blank" rel="noopener noreferrer" title="More tools at punktomato.com">
                    punktomato.com
                </a>
                <a className={plain} href={__APP_SOURCE__} target="_blank" rel="noopener noreferrer" title="Source code on GitHub" aria-label="Source code on GitHub">
                    <GitHubMark />
                </a>
            </span>
        </p>
    );
}
