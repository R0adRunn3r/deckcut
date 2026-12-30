import { Component, lazy, useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useMissingPartStore } from "@/helpers/missingPart";
import { MissingPartNotice } from "./MissingPartNotice";
import { OnDemand } from "./OnDemand";

const gone = () => Promise.reject(new TypeError("Failed to fetch dynamically imported module: https://deckcut.example/assets/Part-abc.js"));

/** A page with a button that opens a part loaded on first use, as the printer's setup is */
function Page({ load }: { load: () => Promise<{ default: () => ReactNode }> }) {
    const [Part] = useState(() => lazy(load));
    const [open, setOpen] = useState(false);
    return (
        <>
            <button onClick={() => setOpen(true)}>Open the part</button>
            <p>{open ? "open" : "closed"}</p>
            {open && <OnDemand onMissing={() => setOpen(false)}><Part /></OnDemand>}
            <MissingPartNotice />
        </>
    );
}

class Outer extends Component<{ children: ReactNode }, { message: string }> {
    state = { message: "" };
    static getDerivedStateFromError = (error: Error) => ({ message: error.message });
    render() { return this.state.message ? <p>caught: {this.state.message}</p> : this.props.children; }
}

describe("a part of the app loaded on first use", () => {
    beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => { /* React tells of the error */ }); });
    afterEach(() => {
        act(() => useMissingPartStore.getState().close());
        vi.restoreAllMocks();
    });

    it("is mounted when it comes", async () => {
        render(<Page load={async () => ({ default: () => <p>the part</p> })} />);
        fireEvent.click(screen.getByText("Open the part"));
        expect(await screen.findByText("the part")).toBeInTheDocument();
        expect(screen.queryByRole("alert")).toBeNull();
    });

    it("leaves the page as it was when it does not come, says so with a way to reload, and says it again when asked again", async () => {
        render(<Page load={gone} />);
        fireEvent.click(screen.getByText("Open the part"));
        const message = await screen.findByRole("alert");
        expect(message).toHaveTextContent("A part of the app did not load");
        expect(message).toHaveTextContent("A new version of the app may be out");
        expect(message).toHaveTextContent("your cards and settings are kept");
        expect(screen.getByRole("button", { name: "Reload the page" })).toHaveFocus();
        expect(screen.getByText("Open the part")).toBeInTheDocument();
        expect(screen.getByText("closed")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Close" }));
        expect(screen.queryByRole("alert")).toBeNull();
        fireEvent.click(screen.getByText("Open the part"));
        expect(await screen.findByRole("alert")).toBeInTheDocument();
    });

    it("does not hide an error of the part itself", async () => {
        render(<Outer><Page load={async () => ({ default: () => { throw new Error("a mistake in the part"); } })} /></Outer>);
        fireEvent.click(screen.getByText("Open the part"));
        expect(await screen.findByText("caught: a mistake in the part")).toBeInTheDocument();
        expect(useMissingPartStore.getState().shown).toBe(false);
    });
});
