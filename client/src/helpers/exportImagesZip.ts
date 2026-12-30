import JSZip from "jszip";
import { saveAs } from "file-saver";
import type { CardOption } from "../../../shared/types";
import { DarkenMode } from '../../../shared/types';
import { type Image } from "@/db";
import { hasAdvancedOverrides, overridesToRenderParams, renderCardWithOverridesWorker } from "./cardCanvasWorker";
import { useSettingsStore } from "@/store/settings";
import { imageUrlContext } from "./imageHelper";
import { fetchPicture, loadPicture } from "./loadPicture";
import { whenServerKnown } from "@/store/serverStatus";
import { renderBleedCanvasDirect } from "./webglImageProcessing";
import { darkenModeToInt } from "../components/CardCanvas/types";
import { setEffectCacheEntry } from "./effectCache";
import { exactFillEdgesMm, preparedRenderKey } from "./bleedFill";
import { CONSTANTS } from "@/constants/commonConstants";
import { getEffectiveGlobalDarkenMode } from "./imageSourceUtils";
import { projectPreparedDpi } from "./pdf/resolution";
import { BLANK_CARD_IMAGE_ID } from "./pdf/pageLayout";
import { noPictureStrings } from "../components/Games/strings";
import { sortCards, sortInUse, sortOfGame } from "./sortAndFilterUtils";
import { gameModule } from "@/games/registry";
import { projectGameOf } from "@/games/legacy";

function sanitizeFilename(name: string): string {
  return (
    name
      .replace(/[/?%*:|"<>]/g, "_")
      .replace(/\s+/g, " ")
      .trim() || "card"
  );
}

// Scryfall thumbs sometimes come as .jpg; prefer .png for fewer artifacts
function preferPng(url: string) {
  try {
    const u = new URL(url);
    if (
      u.hostname.endsWith("scryfall.io") &&
      u.pathname.match(/\.(jpg|jpeg)$/i)
    ) {
      u.pathname = u.pathname.replace(/\.(jpg|jpeg)$/i, ".png");
      return u.toString();
    }
  } catch {
    /* noop */
  }
  return url;
}

type ExportOpts = {
  cards: CardOption[];
  images: Image[];
  fileBaseName?: string; // the date is appended; default: card_images
  concurrency?: number;
};

export interface ImagesExportResult {
  files: number;
  /** The resolution of the files */
  dpi: number;
  /** The resolution set in the project */
  askedDpi: number;
  /** Shown to the user when files are missing or below the project's resolution */
  notice: string | null;
}

/**
 * The files are the pictures prepared for the page, at most 1200 dpi and less for very large cards;
 * only the PDF export renders at the project's full resolution.
 * @param withoutPicture cards that gave no file: waiting for a choice, not found, or not loaded
 */
export function imagesExportResult(
  files: number,
  settings: { dpi: number; cardWidthMm: number; cardHeightMm: number } = useSettingsStore.getState(),
  withoutPicture = 0,
): ImagesExportResult {
  const askedDpi = settings.dpi;
  const dpi = projectPreparedDpi(settings);
  const resolution = files > 0 && dpi < askedDpi
    ? `Images saved at ${dpi} DPI, not ${askedDpi}: they are the pictures prepared for the page, which stop at ${dpi} DPI for cards of this size. Export a PDF for the full ${askedDpi} DPI.`
    : null;
  const notice = [withoutPicture > 0 ? noPictureStrings.noFile(withoutPicture) : null, resolution].filter(Boolean).join(" ") || null;
  return { files, dpi, askedDpi, notice };
}

interface FileToExport {
  card: CardOption;
  /** Without the extension */
  name: string;
}

/** Fronts in the order the page shows them; must sort as hooks/useFilteredAndSortedCards.ts does. */
function inSheetOrder(fronts: CardOption[]): CardOption[] {
  const settings = useSettingsStore.getState();
  const game = gameModule(projectGameOf(settings));
  return sortCards(fronts, { by: sortInUse(game, settings.sortBy), order: settings.sortOrder, own: sortOfGame(game, settings.sortBy) });
}

/** Backs with the same picture and adjustments share a key and give one file. A back without a picture is unique. */
function backFileKey(back: CardOption): string {
  if (!back.imageId) return `card:${back.uuid}`;
  const adjustments = Object.entries(back.overrides ?? {}).filter(([, value]) => value !== undefined).sort(([a], [b]) => (a < b ? -1 : 1));
  return JSON.stringify([back.imageId, adjustments]);
}

/**
 * The files of an export, in order: each front with its number on the sheet, followed by its back when no other card
 * has the same one; then the shared backs, once each. Blank backs give no file.
 */
function filesToExport(cards: readonly CardOption[]): FileToExport[] {
  const fronts = inSheetOrder(cards.filter((card) => !card.linkedFrontId));
  const backs = new Map(cards.flatMap((card) => (card.linkedFrontId && card.imageId !== BLANK_CARD_IMAGE_ID ? [[card.linkedFrontId, card] as const] : [])));

  const uses = new Map<string, number>();
  for (const front of fronts) {
    const back = backs.get(front.uuid);
    if (back) uses.set(backFileKey(back), (uses.get(backFileKey(back)) ?? 0) + 1);
  }

  // Compared in lower case: on some file systems "Rose" and "rose" are the same file
  const taken = new Set<string>();
  const unique = (name: string) => {
    let free = name;
    for (let n = 2; taken.has(free.toLowerCase()); n++) free = `${name} (${n})`;
    taken.add(free.toLowerCase());
    return free;
  };

  const files: FileToExport[] = [];
  const shared = new Map<string, FileToExport>();
  fronts.forEach((front, i) => {
    const number = String(i + 1).padStart(3, "0");
    const nameOf = (card: CardOption) => sanitizeFilename(card.name || `Card ${i + 1}`);
    if (front.imageId !== BLANK_CARD_IMAGE_ID) files.push({ card: front, name: `${number} - ${unique(nameOf(front))}` });

    const back = backs.get(front.uuid);
    if (!back) return;
    const key = backFileKey(back);
    if (uses.get(key) === 1) files.push({ card: back, name: `${number} - ${unique(`${nameOf(back)} (back)`)}` });
    else if (!shared.has(key)) shared.set(key, { card: back, name: unique(`Back - ${nameOf(back)}`) });
  });
  return [...files, ...shared.values()];
}

type ExportResult = {
  blob: Blob;
  filename: string;
} | null;

/** Renders one file with the card's darkening and adjustments; null when it has no picture. Exported for the dev bench. */
export async function processCardForExport(
  { card: c, name }: FileToExport,
  imagesById: Map<string, Image>,
  settings: ReturnType<typeof useSettingsStore.getState> = useSettingsStore.getState()
): Promise<ExportResult> {
  const image = c.imageId ? imagesById.get(c.imageId) : undefined;
  const url = image?.sourceUrl || "";

  if (!url && !image?.originalBlob) {
    return null;
  }

  let blob: Blob;

  const globalSettings = settings;
  const darkenMode = globalSettings.darkenMode;
  const useGlobalSettings = c.overrides?.darkenUseGlobalSettings ?? true;
  const cardDarkenMode = c.overrides?.darkenMode;

  const effectiveGlobalDarkenMode = getEffectiveGlobalDarkenMode(
    darkenMode,
    image?.source ?? null,
    globalSettings.darkenApplyToScryfall,
    globalSettings.darkenApplyToMpc,
    globalSettings.darkenApplyToUploads,
    globalSettings.darkenApplyToCardbacks
  );

  const effectiveDarkenMode = (useGlobalSettings ? effectiveGlobalDarkenMode : cardDarkenMode) ?? effectiveGlobalDarkenMode;

  const r_darkenAutoDetect = c.overrides && !useGlobalSettings
    ? (c.overrides.darkenAutoDetect ?? globalSettings.darkenAutoDetect ?? true)
    : (globalSettings.darkenAutoDetect ?? true);

  const resolveParam = (cardVal: number | undefined, globalVal: number) =>
    (c.overrides && !useGlobalSettings) ? (cardVal ?? globalVal) : globalVal;

  const isAutoContrast = r_darkenAutoDetect && (effectiveDarkenMode === 'contrast-edges' || effectiveDarkenMode === 'contrast-full');

  const darkenOpts = {
    darkenThreshold: resolveParam(c.overrides?.darkenThreshold, 30),
    darkenContrast: isAutoContrast ? 2.0 : resolveParam(c.overrides?.darkenContrast, globalSettings.darkenContrast),
    darkenEdgeWidth: resolveParam(c.overrides?.darkenEdgeWidth, globalSettings.darkenEdgeWidth),
    darkenAmount: resolveParam(c.overrides?.darkenAmount, globalSettings.darkenAmount),
    darkenBrightness: isAutoContrast ? -50 : resolveParam(c.overrides?.darkenBrightness, globalSettings.darkenBrightness),
    darkenAutoDetect: r_darkenAutoDetect
  };

  const needsCustomDarken = effectiveDarkenMode !== 'none' && (
    darkenOpts.darkenThreshold !== 30 ||
    darkenOpts.darkenContrast !== 2.0 ||
    darkenOpts.darkenEdgeWidth !== 0.1 ||
    darkenOpts.darkenAmount !== 1.0 ||
    darkenOpts.darkenBrightness !== -50
  );

  // The stored darkened versions use the default darken settings only
  let selectedBlob: Blob | undefined;
  let mustRenderManually = needsCustomDarken;

  if (needsCustomDarken) {
    selectedBlob = image?.exportBlob;
  } else if (effectiveDarkenMode === DarkenMode.None) {
    selectedBlob = image?.exportBlob;
  } else if (effectiveDarkenMode === DarkenMode.DarkenAll) {
    selectedBlob = image?.exportBlobDarkenAll ?? image?.exportBlobDarkened;
  } else if (effectiveDarkenMode === DarkenMode.ContrastEdges) {
    selectedBlob = image?.exportBlobContrastEdges ?? image?.exportBlobDarkened;
  } else if (effectiveDarkenMode === DarkenMode.ContrastFull) {
    selectedBlob = image?.exportBlobContrastFull ?? image?.exportBlobDarkened;
  } else {
    selectedBlob = image?.exportBlob;
  }

  if (!selectedBlob && effectiveDarkenMode !== 'none') {
    selectedBlob = image?.exportBlob;
    mustRenderManually = true;
  }

  if (selectedBlob) {
    blob = selectedBlob;
    const preparedDpi = projectPreparedDpi(globalSettings);
    // A card back's record holds the resolution of its file, not the prepared one
    const pictureDpi = c.imageId?.startsWith("cardback_") ? preparedDpi : image?.exportDpi;

    if (mustRenderManually) {
      const bitmap = await createImageBitmap(blob);
      const darkenCanvas = await renderBleedCanvasDirect(bitmap, bitmap.width, bitmap.height, {
        darkenMode: darkenModeToInt(effectiveDarkenMode),
        ...darkenOpts,
        mimeType: blob.type === "image/webp" ? "image/webp" : "image/png"
      });
      // A bleed colour the user chose must not be darkened
      const keep = exactFillEdgesMm(c, image?.exportBleedWidth ?? 0, globalSettings, image);
      if (keep.x > 0 || keep.y > 0) {
        const pxPerMm = pictureDpi ? pictureDpi / CONSTANTS.MM_PER_IN : bitmap.width / (globalSettings.cardWidthMm + 2 * (image?.exportBleedWidth ?? 0));
        restoreEdgeBand(darkenCanvas, bitmap, Math.round(keep.x * pxPerMm), Math.round(keep.y * pxPerMm));
      }
      bitmap.close();
      blob = await darkenCanvas.convertToBlob({ type: blob.type === "image/webp" ? "image/webp" : "image/png" });
    }

    if (hasAdvancedOverrides(c.overrides)) {
      const params = { ...overridesToRenderParams(c.overrides!, effectiveDarkenMode), dpi: pictureDpi ?? preparedDpi };
      const bitmap = await createImageBitmap(blob);
      blob = await renderCardWithOverridesWorker(bitmap, params);
      bitmap.close();
      // The PDF export takes only effects without darkening, at the project's resolution
      if (c.imageId && c.overrides && effectiveDarkenMode === DarkenMode.None && preparedDpi === globalSettings.dpi) {
        void setEffectCacheEntry(c.imageId, c.overrides, selectedBlob, blob, preparedDpi, preparedRenderKey(image));
      }
    }
  } else if (image?.originalBlob) {
    blob = image.originalBlob;
  } else {
    // Never prepared: the source's file, unprocessed
    try {
      if (c.isUserUpload) {
        blob = await fetchPicture(url, { tries: 1 });
      } else {
        await whenServerKnown();
        blob = await loadPicture(preferPng(url), imageUrlContext(), { tries: 1 });
      }
    } catch (err) {
      console.warn(`[Export skipped] Could not fetch: ${url} (${err instanceof Error ? err.message : String(err)})`);
      return null;
    }
  }

  const ext =
    blob.type === "image/jpeg"
      ? "jpg"
      : blob.type === "image/webp"
        ? "webp"
        : "png";

  return { blob, filename: `${name}.${ext}` };
}

async function runWithConcurrency<T>(
  jobs: Array<() => Promise<T>>,
  limit: number
) {
  const results: T[] = [];
  let next = 0;

  async function worker() {
    while (next < jobs.length) {
      const cur = next++;
      results[cur] = await jobs[cur]();
    }
  }

  const workers = Array.from({ length: Math.max(1, limit) }, worker);
  await Promise.all(workers);
  return results;
}

export async function ExportImagesZip(opts: ExportOpts): Promise<ImagesExportResult> {
  const { cards, images, fileBaseName, concurrency = 6 } = opts;

  const zip = new JSZip();
  const imagesById = new Map(images.map((img) => [img.id, img]));
  const toExport = filesToExport(cards);
  let files = 0;

  const results = await runWithConcurrency(toExport.map((file) => () => processCardForExport(file, imagesById)), concurrency);
  for (const result of results) {
    if (!result) continue;
    zip.file(result.filename, result.blob);
    files++;
  }

  const date = new Date().toISOString().slice(0, 10);
  const outName = `${fileBaseName || "card_images"}_${date}.zip`;
  const content = await zip.generateAsync({ type: "blob" });
  saveAs(content, outName);
  return imagesExportResult(files, undefined, toExport.length - files);
}

/** The same files as the ZIP, each downloaded on its own. */
export async function ExportImagesIndividual(opts: ExportOpts): Promise<ImagesExportResult> {
  const { cards, images, concurrency = 3 } = opts;

  const imagesById = new Map(images.map((img) => [img.id, img]));
  const toExport = filesToExport(cards);
  let files = 0;

  const tasks = toExport.map((file) => async () => {
    const result = await processCardForExport(file, imagesById);
    if (result) {
      files++;
      saveAs(result.blob, result.filename);
      // Browsers can drop downloads that start too close together
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  });

  await runWithConcurrency(tasks, concurrency);
  return imagesExportResult(files, undefined, toExport.length - files);
}

/** Copies the bands along the edges (pixels, per axis) from `original` back over `canvas`, which has the same size. */
function restoreEdgeBand(canvas: OffscreenCanvas, original: ImageBitmap, widthX: number, widthY: number): void {
  const ctx = canvas.getContext("2d");
  if (!ctx || (widthX <= 0 && widthY <= 0)) return;
  const w = canvas.width, h = canvas.height;
  const x = Math.max(0, widthX), y = Math.max(0, widthY);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.rect(x, y, Math.max(0, w - 2 * x), Math.max(0, h - 2 * y));
  ctx.clip("evenodd");
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(original, 0, 0);
  ctx.restore();
}
