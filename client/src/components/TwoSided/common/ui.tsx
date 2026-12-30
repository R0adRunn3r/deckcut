import { useId, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, CircleDashed, Info } from "lucide-react";
import { focusRing, hintClass } from "./styles";
import type { StatusTone } from "./format";

export function SwitchRow({ checked, onChange, label, hint, id }: {
    checked: boolean;
    onChange: (on: boolean) => void;
    label: string;
    hint?: string;
    id?: string;
}) {
    const auto = useId();
    const labelId = `${id ?? auto}-label`;
    const hintId = `${id ?? auto}-hint`;
    return (
        <div className="flex items-start gap-3">
            <button
                type="button"
                role="switch"
                id={id}
                aria-checked={checked}
                aria-labelledby={labelId}
                aria-describedby={hint ? hintId : undefined}
                onClick={() => onChange(!checked)}
                className={`no-active-translate relative mt-px h-6 w-11 shrink-0 rounded-full transition-colors ${checked ? "bg-blue-600" : "bg-gray-300 dark:bg-gray-600"} ${focusRing}`}
            >
                <span
                    aria-hidden="true"
                    className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${checked ? "translate-x-5" : ""}`}
                />
            </button>
            <div className="min-w-0">
                <span id={labelId} className="block cursor-pointer text-sm font-semibold text-gray-900 select-none dark:text-white" onClick={() => onChange(!checked)}>
                    {label}
                </span>
                {hint && <p id={hintId} className={`mt-0.5 ${hintClass}`}>{hint}</p>}
            </div>
        </div>
    );
}

const toneIcon: Record<StatusTone, ReactNode> = {
    ok: <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />,
    neutral: <CircleDashed className="size-3.5 shrink-0" aria-hidden="true" />,
    warn: <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />,
};
const toneText: Record<StatusTone, string> = {
    ok: "text-green-700 dark:text-green-400",
    neutral: "text-gray-700 dark:text-gray-200",
    warn: "text-yellow-800 dark:text-yellow-200",
};

export function StatusText({ tone, children, className = "" }: { tone: StatusTone; children: ReactNode; className?: string }) {
    return (
        <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${toneText[tone]} ${className}`}>
            {toneIcon[tone]}
            <span>{children}</span>
        </span>
    );
}

export type CalloutTone = "warn" | "info" | "ok";

const calloutBox: Record<CalloutTone, string> = {
    warn: "border-yellow-300 bg-yellow-50 dark:border-yellow-300/35 dark:bg-yellow-300/[0.08]",
    info: "border-gray-300 bg-white dark:border-gray-600 dark:bg-gray-800",
    ok: "border-green-200 bg-green-50 dark:border-green-400/35 dark:bg-green-400/[0.08]",
};
const calloutIcon: Record<CalloutTone, ReactNode> = {
    warn: <AlertTriangle className="mt-0.5 size-4 shrink-0 text-yellow-600 dark:text-yellow-300" aria-hidden="true" />,
    info: <Info className="mt-0.5 size-4 shrink-0 text-gray-500 dark:text-gray-300" aria-hidden="true" />,
    ok: <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-green-700 dark:text-green-400" aria-hidden="true" />,
};

export function Callout({ tone, title, children, actions, role, icon, className = "" }: {
    tone: CalloutTone;
    title: ReactNode;
    children?: ReactNode;
    actions?: ReactNode;
    role?: "status" | "alert";
    icon?: ReactNode;
    className?: string;
}) {
    return (
        <div role={role} className={`flex gap-2.5 rounded-[10px] border px-3.5 py-3 text-[13px] ${calloutBox[tone]} ${className}`}>
            {icon ?? calloutIcon[tone]}
            <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-gray-900 dark:text-white">{title}</p>
                {children && <div className="mt-0.5 text-gray-700 dark:text-gray-200">{children}</div>}
                {actions && <div className="mt-2.5 flex flex-col gap-2">{actions}</div>}
            </div>
        </div>
    );
}

export function Pill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "warn" }) {
    const look = tone === "warn"
        ? "border border-yellow-300 bg-yellow-50 text-yellow-800 dark:border-yellow-300/35 dark:bg-yellow-300/[0.08] dark:text-yellow-200"
        : "bg-gray-100 text-gray-700 dark:bg-gray-600 dark:text-gray-100";
    return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${look}`}>{children}</span>;
}
