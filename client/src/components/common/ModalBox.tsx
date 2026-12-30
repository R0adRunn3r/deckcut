import { useRef, type HTMLAttributes, type ReactNode } from "react";
import { useWindowFocus } from "@/hooks/useWindowFocus";

export interface ModalBoxProps extends Pick<HTMLAttributes<HTMLDivElement>, "onClick" | "onMouseDown"> {
    /** Accessible name */
    label: string;
    /** Called on Escape */
    onClose: () => void;
    className: string;
    children: ReactNode;
}

/** An unstyled dialog box for small prompts, which holds the keyboard focus while open. */
export function ModalBox({ label, onClose, className, children, ...events }: ModalBoxProps) {
    const box = useRef<HTMLDivElement>(null);
    useWindowFocus(box, true, { onEscape: onClose });
    return (
        <div
            ref={box}
            data-window=""
            role="dialog"
            aria-modal="true"
            aria-label={label}
            tabIndex={-1}
            className={`${className} focus:outline-none`}
            {...events}
        >
            {children}
        </div>
    );
}
