/** The setup's steps: Rail is a column for wide windows, TopSteps replaces it with a row from 1100 px down. */
import { Check, Clock } from "lucide-react";
import { INSET, LINE_SOFT, T1, T2, cx } from "./classes";
import { S } from "./strings";

export function Rail({ step, descs }: { step: number; descs: Array<string | null> }) {
    return (
        <nav
            aria-label={S.stepsLabel}
            className={cx("flex w-[216px] shrink-0 flex-col border-r px-3.5 py-5 max-[1100px]:hidden", INSET, LINE_SOFT)}
        >
            <ol className="m-0 flex list-none flex-col gap-0.5 p-0">
                {S.steps.map((name, i) => {
                    const n = i + 1;
                    const done = n < step;
                    const cur = n === step;
                    const d = descs[i];
                    return (
                        <li
                            key={name}
                            aria-current={cur ? "step" : undefined}
                            className={cx(
                                "flex items-start gap-2.5 rounded-lg p-2",
                                cur && "bg-white shadow-[0_0_0_1px_rgb(229,231,235),0_1px_2px_rgba(0,0,0,.05)] dark:bg-gray-700 dark:shadow-[0_0_0_1px_rgb(75,85,99)]",
                            )}
                        >
                            <StepDot n={n} done={done} cur={cur} />
                            <div className="min-w-0">
                                <div className={cx("text-sm leading-6", cur ? cx("font-semibold", T1) : done ? cx("font-medium", T1) : "font-medium text-gray-500 dark:text-gray-400")}>
                                    {name}
                                    {done && <span className="sr-only">, {S.stepDone}</span>}
                                </div>
                                {d && (done || cur) && <div className={cx("-mt-px text-xs leading-snug", T2)}>{d}</div>}
                            </div>
                        </li>
                    );
                })}
            </ol>
            <div className="mt-auto flex items-start gap-2 p-2 text-xs text-gray-500 dark:text-gray-400">
                <Clock className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span>{S.railNote}</span>
            </div>
        </nav>
    );
}

function StepDot({ n, done, cur, small }: { n: number; done: boolean; cur: boolean; small?: boolean }) {
    return (
        <span
            aria-hidden="true"
            className={cx(
                "flex shrink-0 items-center justify-center rounded-full font-semibold",
                small ? "size-[22px] border-[1.5px] text-[11px]" : "size-6 border-[1.5px] text-xs",
                done
                    ? "border-gray-700 bg-gray-700 text-white dark:border-gray-300 dark:bg-gray-300 dark:text-gray-900"
                    : cur
                        ? "border-brand-500 bg-white text-brand-600 ring-1 ring-brand-500 dark:border-brand-400 dark:bg-gray-700 dark:text-brand-300 dark:ring-brand-400"
                        : "border-gray-300 bg-white text-gray-500 dark:border-gray-500 dark:bg-gray-700 dark:text-gray-400",
            )}
        >
            {done ? <Check className={small ? "size-3" : "size-3.5"} strokeWidth={2.5} /> : n}
        </span>
    );
}

export function TopSteps({ step }: { step: number }) {
    return (
        <nav
            aria-label={S.stepsLabel}
            className={cx("hidden shrink-0 items-center border-b px-6 py-2.5 text-[13px] max-[1100px]:flex max-[640px]:px-4 max-[640px]:py-2", INSET, LINE_SOFT, T2)}
        >
            <ol className="m-0 flex list-none items-center gap-1.5 p-0 max-[640px]:gap-1">
                {S.steps.map((name, i) => {
                    const n = i + 1;
                    return (
                        <li key={name} aria-current={n === step ? "step" : undefined} className="flex items-center gap-1.5 max-[640px]:gap-1">
                            {i > 0 && <span aria-hidden="true" className="h-[1.5px] w-[18px] bg-gray-300 max-[640px]:w-2 dark:bg-gray-500" />}
                            <StepDot n={n} done={n < step} cur={n === step} small />
                            <span className="sr-only">{name}{n < step ? `, ${S.stepDone}` : ""}</span>
                        </li>
                    );
                })}
            </ol>
            <span aria-hidden="true" className={cx("ml-2 font-semibold max-[640px]:hidden", T1)}>{S.stepOf(step, S.steps[step - 1])}</span>
        </nav>
    );
}
