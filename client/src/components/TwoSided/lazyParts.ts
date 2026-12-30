/**
 * Parts of two-sided printing loaded on first use. Call `preload…` on hover or focus of the control
 * (or when the export starts), so that the part does not appear empty while it loads.
 */
import { lazy } from "react";

export const preloadProfilesDialog = () => import("./profiles/ProfilesDialog");
export const LazyProfilesDialog = lazy(() => preloadProfilesDialog().then((m) => ({ default: m.ProfilesDialog })));

export const preloadFineTuneBody = () => import("./panel/FineTuneBody");
export const LazyFineTuneBody = lazy(() => preloadFineTuneBody().then((m) => ({ default: m.FineTuneBody })));

export const preloadPerCardOffsetModal = () => import("@/components/PerCardOffsetModal");
export const LazyPerCardOffsetModal = lazy(() => preloadPerCardOffsetModal().then((m) => ({ default: m.PerCardOffsetModal })));

export const preloadHowToPrint = () => import("./export/HowToPrint");
export const LazyHowToPrint = lazy(() => preloadHowToPrint().then((m) => ({ default: m.HowToPrint })));
