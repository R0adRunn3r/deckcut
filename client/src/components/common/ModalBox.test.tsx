import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { DeleteCardbackModal } from "@/components/ArtworkModal/DeleteCardbackModal";
import { LinkFacesDialog } from "@/components/Upload/LinkFacesDialog";
import { ModalBox } from "./ModalBox";
import { ResponsiveModal } from "./ResponsiveModal";

const at = () => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent;
/** Press Tab; false when it was not left to the browser */
const tab = (shiftKey = false) => fireEvent.keyDown(document.activeElement!, { key: "Tab", shiftKey });
const press = (key: string) => act(async () => { fireEvent.keyDown(document.activeElement!, { key }); });

/** A window with a button that asks a question over it */
function Page({ question, onWindowClose }: { question: (close: () => void) => ReactNode; onWindowClose?: () => void }) {
    const [asking, setAsking] = useState(false);
    return (
        <>
            <ResponsiveModal isOpen={true} onClose={onWindowClose ?? (() => { })} label="Window"><button onClick={() => setAsking(true)}>Ask</button><button>Last</button></ResponsiveModal>
            {asking && question(() => setAsking(false))}
        </>
    );
}

describe("a small question over a window", () => {
    const questions: [string, string, string, (close: () => void) => ReactNode][] = [
        ["Delete Cardback?", "dont-show-again", "No, cancel", (close) => (
            <DeleteCardbackModal pendingDeleteId="x" pendingDeleteName="Mine" defaultCardbackId="d" dontShowAgain={false} onDontShowAgainChange={() => { }} onConfirm={close} onCancel={close} />
        )],
        ["Link Front / Back", "Cancel", "Link Faces", (close) => (
            <LinkFacesDialog hashes={["a", "b"]} items={[]} frontHash="a" onFrontHashChange={() => { }} dragOver={null} onDragOverChange={() => { }} onConfirm={close} onCancel={close} />
        )],
        ["Sure?", "Yes", "No", (close) => <ModalBox label="Sure?" onClose={close} className="p-6"><button onClick={close}>Yes</button><button onClick={close}>No</button></ModalBox>],
    ];
    it.each(questions)("takes the keyboard, keeps it, and gives it back: %s", async (name, first, last, question) => {
        const onWindowClose = vi.fn();
        render(<Page question={question} onWindowClose={onWindowClose} />);
        act(() => screen.getByText("Ask").focus());
        fireEvent.click(screen.getByText("Ask"));
        expect(document.activeElement).toBe(screen.getByRole("dialog", { name }));

        const nameOf = () => document.activeElement?.id || at();
        expect([tab(), nameOf()]).toEqual([false, first]);
        expect([tab(true), nameOf()]).toEqual([false, last]);
        expect([tab(), nameOf()]).toEqual([false, first]);

        // Escape takes the question back, and only that
        await press("Escape");
        await waitFor(() => expect(screen.queryByRole("dialog", { name })).toBeNull());
        expect(onWindowClose).not.toHaveBeenCalled();
        expect(at()).toBe("Ask");
        await press("Escape");
        expect(onWindowClose).toHaveBeenCalledTimes(1);
    });

    it("Escape is for the one on top also when the window under it has been drawn again since", async () => {
        const close = vi.fn();
        const Both = ({ n }: { n: number }) => (
            <>
                <ResponsiveModal isOpen={true} onClose={() => close(`window ${n}`)} label="Window"><p>{n}</p></ResponsiveModal>
                <ModalBox label="Sure?" onClose={() => close(`question ${n}`)} className=""><button>Yes</button></ModalBox>
            </>
        );
        const view = render(<Both n={1} />);
        view.rerender(<Both n={2} />);
        await press("Escape");
        expect(close.mock.calls).toEqual([["question 2"]]);
    });
});
