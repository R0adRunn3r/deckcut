import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const commands = vi.hoisted(() => ({ saveOpenProjectToFile: vi.fn(async () => { }), openProjectFromFile: vi.fn(async () => { }) }));
vi.mock("./projectFileCommands", () => commands);

import { ProjectFileButtons } from "./ProjectFileButtons";

beforeEach(() => vi.clearAllMocks());

describe("ProjectFileButtons", () => {
    it("saves the open project", () => {
        render(<ProjectFileButtons />);
        fireEvent.click(screen.getByRole("button", { name: "Save to File" }));
        expect(commands.saveOpenProjectToFile).toHaveBeenCalledOnce();
    });

    it("opens the chosen file, and lets the same file be chosen again", () => {
        render(<ProjectFileButtons />);
        const input = screen.getByTestId("project-file-input") as HTMLInputElement;
        expect(input.accept).toBe(".deckcut");
        const click = vi.spyOn(input, "click");
        fireEvent.click(screen.getByRole("button", { name: "Open File…" }));
        expect(click).toHaveBeenCalledOnce();

        const file = new File(["x"], "Lantern Tide.deckcut");
        fireEvent.change(input, { target: { files: [file] } });
        expect(commands.openProjectFromFile).toHaveBeenCalledExactlyOnceWith(file);
        expect(input.value).toBe("");
    });
});
