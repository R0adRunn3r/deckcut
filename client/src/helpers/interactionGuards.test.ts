import { describe, it, expect, afterEach } from "vitest";
import { isEditableTarget, isFindShortcut, isPageViewCovered, PAGE_VIEW_ROOT_ATTR } from "./interactionGuards";

function el(html: string): HTMLElement {
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.appendChild(host);
    return host.firstElementChild as HTMLElement;
}

afterEach(() => {
    document.body.innerHTML = "";
});

describe("isEditableTarget (paste and find guard)", () => {
    it("treats text fields as editable", () => {
        expect(isEditableTarget(el('<input type="text" />'))).toBe(true);
        expect(isEditableTarget(el("<input />"))).toBe(true);
        expect(isEditableTarget(el('<input type="search" />'))).toBe(true);
        expect(isEditableTarget(el('<input type="number" />'))).toBe(true);
        expect(isEditableTarget(el("<textarea></textarea>"))).toBe(true);
        expect(isEditableTarget(el("<select><option>a</option></select>"))).toBe(true);
    });

    it("treats contenteditable and its children as editable", () => {
        const editor = el('<div contenteditable="true"><p>text</p></div>');
        expect(isEditableTarget(editor)).toBe(true);
        expect(isEditableTarget(editor.querySelector("p"))).toBe(true);
    });

    it("leaves buttons, checkboxes and plain elements to the page", () => {
        expect(isEditableTarget(el('<input type="checkbox" />'))).toBe(false);
        expect(isEditableTarget(el('<input type="range" />'))).toBe(false);
        expect(isEditableTarget(el('<input type="file" />'))).toBe(false);
        expect(isEditableTarget(el("<button>Go</button>"))).toBe(false);
        expect(isEditableTarget(el("<div>card</div>"))).toBe(false);
        expect(isEditableTarget(document.body)).toBe(false);
    });

    it("handles non-element targets", () => {
        expect(isEditableTarget(null)).toBe(false);
        expect(isEditableTarget(window)).toBe(false);
        expect(isEditableTarget(document)).toBe(false);
    });
});

describe("isFindShortcut", () => {
    const key = (k: Partial<KeyboardEvent>) => ({ key: "f", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...k });

    it("is Ctrl+F on Windows and Linux", () => {
        expect(isFindShortcut(key({ ctrlKey: true }), false)).toBe(true);
        expect(isFindShortcut(key({ ctrlKey: true, key: "F" }), false)).toBe(true);
        expect(isFindShortcut(key({ metaKey: true }), false)).toBe(false);
    });

    it("is Cmd+F on macOS", () => {
        expect(isFindShortcut(key({ metaKey: true }), true)).toBe(true);
        expect(isFindShortcut(key({ ctrlKey: true }), true)).toBe(false);
    });

    it("ignores other combinations", () => {
        expect(isFindShortcut(key({}), false)).toBe(false);
        expect(isFindShortcut(key({ ctrlKey: true, shiftKey: true }), false)).toBe(false);
        expect(isFindShortcut(key({ ctrlKey: true, altKey: true }), false)).toBe(false);
        expect(isFindShortcut(key({ ctrlKey: true, key: "g" }), false)).toBe(false);
    });
});

describe("isPageViewCovered", () => {
    it("is covered when there is no page view", () => {
        expect(isPageViewCovered()).toBe(true);
    });

    it("is covered when the page view has no size (a hidden tab)", () => {
        el(`<div ${PAGE_VIEW_ROOT_ATTR}></div>`);
        expect(isPageViewCovered()).toBe(true);
    });

    it("uses the element at the centre of the page view", () => {
        const root = el(`<div ${PAGE_VIEW_ROOT_ATTR}><span>card</span></div>`);
        const inside = root.querySelector("span")!;
        const dialog = el("<div role='dialog'></div>");
        root.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 300, right: 400, bottom: 300, x: 0, y: 0, toJSON: () => ({}) });

        const original = document.elementFromPoint;
        document.elementFromPoint = () => inside;
        expect(isPageViewCovered()).toBe(false);
        document.elementFromPoint = () => dialog;
        expect(isPageViewCovered()).toBe(true);
        document.elementFromPoint = original;
    });
});
