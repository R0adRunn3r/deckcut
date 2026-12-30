/**
 * Scrolls `el` fully into view, as little as needed, moving only its nearest scrollable container:
 * Element.scrollIntoView would also shift ancestors with hidden overflow. `keep` stays in view too.
 */
export function revealNearest(el: HTMLElement | null, keep?: HTMLElement | null): void {
    if (!el) return;
    let box: HTMLElement | null = el.parentElement;
    while (box) {
        const overflow = getComputedStyle(box).overflowY;
        if ((overflow === "auto" || overflow === "scroll") && box.scrollHeight > box.clientHeight) break;
        box = box.parentElement;
    }
    if (!box) return;
    const margin = 16;
    const area = box.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    let delta = 0;
    if (r.bottom > area.bottom - margin) delta = r.bottom - area.bottom + margin;
    // When it is taller than the box, show its top
    if (r.top - delta < area.top + margin) delta = r.top - area.top - margin;
    if (keep) {
        const k = keep.getBoundingClientRect();
        if (delta > 0 && k.top - delta < area.top + margin) delta = Math.max(0, k.top - area.top - margin);
    }
    if (delta === 0 || !Number.isFinite(delta)) return;
    const reduce = typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const top = box.scrollTop + delta;
    if (typeof box.scrollTo === "function") box.scrollTo({ top, behavior: reduce ? "auto" : "smooth" });
    else box.scrollTop = top;
}
