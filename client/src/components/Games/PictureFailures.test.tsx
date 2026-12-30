import "fake-indexeddb/auto";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { usePictureFailures } from "@/store/pictureFailures";
import { useProjectStore } from "@/store/projectStore";
import type { CardOption } from "@/types";
import { PictureFailures } from "./PictureFailures";

const card = (uuid: string, imageId: string, projectId = "p"): CardOption => ({ uuid, name: uuid, order: 10, isUserUpload: false, projectId, imageId });
const fail = (...imageIds: string[]) => act(async () => { for (const id of imageIds) usePictureFailures.getState().noteFailed(id); });

describe("the line of the pictures that could not be loaded", () => {
    beforeEach(async () => {
        await db.cards.clear();
        await db.cards.bulkAdd([card("a", "one"), card("a2", "one"), card("b", "two"), card("c", "three"), card("x", "elsewhere", "other")]);
        useProjectStore.setState({ currentProjectId: "p" });
        usePictureFailures.getState().clear();
    });
    afterEach(() => act(() => usePictureFailures.getState().clear()));

    it("is one for all of them, counts the cards of the open project, and asks for them all again", async () => {
        render(<PictureFailures />);
        const line = screen.getByRole("status");
        // Out of sight, taking no room, until there is something to say
        expect(line).toBeEmptyDOMElement();
        expect(line).toHaveClass("sr-only");

        await fail("one", "elsewhere");
        await waitFor(() => expect(line).toHaveTextContent("The pictures of 2 cards could not be loaded. Try again"));
        await fail("two", "three");
        await waitFor(() => expect(line).toHaveTextContent("The pictures of 4 cards could not be loaded. Try again"));
        expect(line).not.toHaveClass("sr-only");

        fireEvent.click(screen.getByRole("button", { name: "Try again" }));
        expect([...usePictureFailures.getState().askedAgain!.imageIds].sort()).toEqual(["elsewhere", "one", "three", "two"]);
        expect(line).toHaveFocus();
        await waitFor(() => expect(line).toBeEmptyDOMElement());
        // What is under it does not move away
        expect(line).toHaveClass("min-h-5");
    });

    it("counts a card once, whichever of its sides it is", async () => {
        await db.cards.bulkAdd([{ ...card("b-back", "back"), linkedFrontId: "b" }, { ...card("c-back", "back"), linkedFrontId: "c" }]);
        render(<PictureFailures />);
        await fail("two");
        await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("The picture of one card could not be loaded. Try again"));
        await fail("back");
        await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("The pictures of 2 cards could not be loaded. Try again"));
    });

    it("goes with the cards", async () => {
        render(<PictureFailures />);
        await fail("two");
        await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("one card"));
        await act(async () => { await db.cards.delete("b"); });
        await waitFor(() => expect(screen.getByRole("status")).toBeEmptyDOMElement());
    });
});
