import { createContext, useContext, type ReactNode } from "react";
import type { SheetPage } from "@/helpers/duplex/drawList";

/** Provided by the frame to each step view: the rail, and the larger sheet view. */
export interface FrameApi {
    rail: ReactNode;
    zoom: (pages: [SheetPage, SheetPage], index: 0 | 1, labels?: [string, string]) => void;
}

export const FrameContext = createContext<FrameApi>({ rail: null, zoom: () => {} });

export function useFrame(): FrameApi {
    return useContext(FrameContext);
}
