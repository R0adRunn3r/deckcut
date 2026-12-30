import { createPortal } from "react-dom";
import { Callout } from "@/components/TwoSided/common/ui";
import { ghostButton, primaryButton } from "@/components/TwoSided/common/styles";
import { missingPartStrings as S, useMissingPartStore } from "@/helpers/missingPart";

/** Reports that a lazily loaded part of the app failed to load, and offers to reload the page. */
export function MissingPartNotice() {
    const shown = useMissingPartStore((s) => s.shown);
    const close = useMissingPartStore((s) => s.close);
    if (!shown) return null;
    return createPortal(
        // At the top, clear of the toasts at the bottom
        <div className="pointer-events-none fixed inset-x-0 top-6 z-10000 flex justify-center px-4">
            {/* Opaque base: the callout's tint is translucent */}
            <div className="pointer-events-auto w-full max-w-sm rounded-[10px] bg-white shadow-lg dark:bg-gray-800">
                <Callout
                    tone="warn"
                    role="alert"
                    title={S.title}
                    actions={
                        <div className="flex flex-wrap gap-2">
                            <button type="button" autoFocus className={primaryButton("sm")} onClick={() => window.location.reload()}>{S.reload}</button>
                            <button type="button" className={ghostButton("sm")} onClick={close}>{S.close}</button>
                        </div>
                    }
                >
                    <p>{S.body}</p>
                </Callout>
            </div>
        </div>,
        document.body,
    );
}
