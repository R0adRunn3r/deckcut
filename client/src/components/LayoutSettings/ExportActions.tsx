import { useState, useMemo } from "react";
import { Image, Clipboard, Download } from "lucide-react";
import { buildDecklist, downloadDecklist, listsReady } from "@/helpers/decklistHelper";
import { downloadMpcXml } from "@/helpers/mpcXmlExport";
import { tellIfPartMissing } from "@/helpers/missingPart";
import { useLoadingStore } from "@/store/loading";
import { useSettingsStore } from "@/store/settings";
import { useToastStore } from "@/store/toast";
import { db } from "../../db";
import { useFilteredAndSortedCards } from "@/hooks/useFilteredAndSortedCards";
import { SplitButton } from "../common";
import { extractMpcIdentifierFromImageId } from "@/helpers/mpcAutofillApi";
import type { CardOption } from "../../../../shared/types";
import { useMpcOptionsVisible } from "@/hooks/useMpcOptionsVisible";
import { gameModule } from "@/games/registry";
import { gamesInProject, projectGameOf } from "@/games/legacy";

type Props = {
  cards: CardOption[];
};

type CopyMode = 'standard' | 'withMpc';
type DownloadMode = 'standard' | 'withMpc' | 'xml';
type ImageExportMode = 'zip' | 'individual';

// Offered for every game; the formats of the picture sources' own tools come from the game's module (listExports)
const BASIC_COPY = { value: 'standard' as const, label: 'Basic', description: 'Card names with set info' };
const BASIC_DOWNLOAD = { value: 'standard' as const, label: 'Basic (.txt)', description: 'Card names with set info' };

/** A pending text is given to the clipboard as a promise: browsers may refuse a write that comes long after the click. */
async function copyText(text: string | Promise<string>): Promise<void> {
  if (typeof text !== "string" && typeof ClipboardItem !== "undefined" && "write" in navigator.clipboard) {
    await navigator.clipboard.write([new ClipboardItem({ "text/plain": text.then((words) => new Blob([words], { type: "text/plain" })) })]);
  } else {
    await navigator.clipboard.writeText(await text);
  }
}

const IMAGE_EXPORT_MODES: { value: ImageExportMode; label: string; description: string }[] = [
  { value: 'zip', label: 'ZIP Archive', description: 'All images in a single .zip file' },
  { value: 'individual', label: 'Individual Files', description: 'Download each image separately' },
];

export function ExportActions({ cards }: Props) {
  const setLoadingTask = useLoadingStore((state) => state.setLoadingTask);

  const { filteredAndSortedCards } = useFilteredAndSortedCards(cards);

  const [isCopyDropdownOpen, setIsCopyDropdownOpen] = useState(false);
  const [isDownloadDropdownOpen, setIsDownloadDropdownOpen] = useState(false);
  const [isImageExportDropdownOpen, setIsImageExportDropdownOpen] = useState(false);

  const [selectedCopyMode, setCopyMode] = useState<CopyMode>('withMpc');
  const [selectedDownloadMode, setDownloadMode] = useState<DownloadMode>('withMpc');

  // The formats of the picture sources: those of the project's game first, then of its cards' games. Offered
  // only while the source can be reached or the project has cards from it
  const projectGame = useSettingsStore((state) => projectGameOf(state));
  const sourceExports = useMemo(
    () => gamesInProject(projectGame, cards).flatMap((game) => gameModule(game).sources.flatMap((source) => source.listExports ?? [])),
    [projectGame, cards],
  );
  const pictureIds = sourceExports.find((entry) => entry.kind === "picture-ids");
  const orderFile = sourceExports.find((entry) => entry.kind === "order-file");
  const showIdModes = useMpcOptionsVisible(cards);
  const copyModes: { value: CopyMode; label: string; description: string }[] = [
    BASIC_COPY,
    ...(showIdModes && pictureIds ? [{ value: 'withMpc' as const, label: pictureIds.label, description: pictureIds.description }] : []),
  ];
  const downloadModes: { value: DownloadMode; label: string; description: string }[] = [
    BASIC_DOWNLOAD,
    ...(showIdModes && pictureIds ? [{ value: 'withMpc' as const, label: `${pictureIds.label} (.txt)`, description: pictureIds.description }] : []),
    ...(showIdModes && orderFile ? [{ value: 'xml' as const, label: orderFile.label, description: orderFile.description }] : []),
  ];
  const copyMode: CopyMode = copyModes.some((m) => m.value === selectedCopyMode) ? selectedCopyMode : 'standard';
  const downloadMode: DownloadMode = downloadModes.some((m) => m.value === selectedDownloadMode) ? selectedDownloadMode : 'standard';
  const [imageExportMode, setImageExportMode] = useState<ImageExportMode>('zip');

  const decklistSortAlpha = useSettingsStore((state) => state.decklistSortAlpha);
  const language = useSettingsStore((state) => state.globalLanguage ?? "en");

  const frontCards = useMemo(() =>
    filteredAndSortedCards.filter(c => !c.linkedFrontId),
    [filteredAndSortedCards]
  );

  const handleCopyDecklist = async () => {
    const style = copyMode === 'withMpc' ? "withMpc" : "withSetNum";
    const write = () => buildDecklist(frontCards, { style, sort: decklistSortAlpha ? "alpha" : "none", projectGame, language });
    await copyText(listsReady(frontCards, projectGame)?.then(write) ?? write());
    useToastStore.getState().addToast({ message: 'Copied Decklist!', type: 'success', dismissible: true });
  };

  const handleDownloadDecklist = async () => {
    const date = new Date().toISOString().slice(0, 10);

    if (downloadMode === 'xml') {
      // The XML also needs the linked backs that the current filters leave out
      const cardsToExport = [...filteredAndSortedCards];

      const linkedBackIds = new Set<string>();
      for (const card of filteredAndSortedCards) {
        if (card.linkedBackId) {
          linkedBackIds.add(card.linkedBackId);
        }
      }

      const existingIds = new Set(cardsToExport.map(c => c.uuid));
      const missingBackIds = Array.from(linkedBackIds).filter(id => !existingIds.has(id));

      if (missingBackIds.length > 0) {
        const missingBacks = await db.cards.bulkGet(missingBackIds);
        missingBacks.forEach(back => {
          if (back) cardsToExport.push(back);
        });
      }

      // The XML needs an MPC id, but defaultCardbackId is internal ('cardback_builtin_default'):
      // it can be derived only when the default cardback came from MPC
      const defaultCardbackId = useSettingsStore.getState().defaultCardbackId;
      let mpcDefaultBackId: string | undefined;

      if (defaultCardbackId) {
        const cb = await db.cardbacks.get(defaultCardbackId);
        if (cb) {
          if (cb.sourceUrl) {
            mpcDefaultBackId = extractMpcIdentifierFromImageId(cb.sourceUrl) || undefined;
          }
          if (!mpcDefaultBackId) {
            mpcDefaultBackId = extractMpcIdentifierFromImageId(cb.id) || undefined;
          }
        }
      }

      // A cardback known to exist on MPC
      if (!mpcDefaultBackId) {
        mpcDefaultBackId = '1LrVX0pUcye9n_0RtaDNVl2xPrQgn7CYf';
      }

      downloadMpcXml(cardsToExport, `mpc_decklist_${date}.xml`, mpcDefaultBackId);
    } else {
      const style = downloadMode === 'withMpc' ? "withMpc" : "withSetNum";
      await listsReady(frontCards, projectGame);
      const text = buildDecklist(frontCards, { style, sort: decklistSortAlpha ? "alpha" : "none", projectGame, language });
      const suffix = downloadMode === 'withMpc' ? '_mpc' : '';
      downloadDecklist(`decklist${suffix}_${date}.txt`, text);
    }
  };

  // The notice says that some images are below the project's resolution
  function showImagesNotice(notice: string | null | undefined) {
    if (!notice) return;
    const toasts = useToastStore.getState();
    toasts.scheduleRemoval(toasts.addToast({ type: "info", message: notice, dismissible: true }), 12000);
  }

  function tellFailed(error: unknown) {
    console.error("Image export failed:", error);
    if (tellIfPartMissing(error)) return;
    useToastStore.getState().showErrorToast(`Export failed. ${error instanceof Error ? error.message : String(error)}`);
  }

  async function handleExportZip() {
    setLoadingTask("Exporting ZIP");
    try {
      const { ExportImagesZip } = await import("@/helpers/exportImagesZip");
      const allImages = await db.images.toArray();
      const allCardbacks = await db.cardbacks.toArray();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const mergedImages = [...allImages, ...allCardbacks] as any[];
      // `cards`, not db.cards, which holds the cards of every project
      const result = await ExportImagesZip({
        cards,
        images: mergedImages,
      });
      showImagesNotice(result?.notice);
    } catch (error) {
      tellFailed(error);
    } finally {
      setLoadingTask(null);
    }
  }

  async function handleExportIndividual() {
    setLoadingTask("Exporting ZIP");
    try {
      const { ExportImagesIndividual } = await import("@/helpers/exportImagesZip");
      const allImages = await db.images.toArray();
      const allCardbacks = await db.cardbacks.toArray();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const mergedImages = [...allImages, ...allCardbacks] as any[];
      const result = await ExportImagesIndividual({
        cards,
        images: mergedImages,
      });
      showImagesNotice(result?.notice);
    } catch (error) {
      tellFailed(error);
    } finally {
      setLoadingTask(null);
    }
  }

  const handleImageExport = () => {
    if (imageExportMode === 'zip') {
      handleExportZip();
    } else {
      handleExportIndividual();
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <SplitButton
        label="Export Card Images"
        sublabel={IMAGE_EXPORT_MODES.find(m => m.value === imageExportMode)?.label}
        color="gray"
        disabled={!frontCards.length}
        onClick={handleImageExport}
        isOpen={isImageExportDropdownOpen}
        onToggle={() => setIsImageExportDropdownOpen(!isImageExportDropdownOpen)}
        onClose={() => setIsImageExportDropdownOpen(false)}
        options={IMAGE_EXPORT_MODES}
        value={imageExportMode}
        onSelect={setImageExportMode}
        labelSize="sm"
        icon={Image}
      />

      <SplitButton
        label="Copy Decklist"
        sublabel={copyModes.find(m => m.value === copyMode)?.label}
        color="gray"
        disabled={!frontCards.length}
        onClick={handleCopyDecklist}
        isOpen={isCopyDropdownOpen}
        onToggle={() => setIsCopyDropdownOpen(!isCopyDropdownOpen)}
        onClose={() => setIsCopyDropdownOpen(false)}
        options={copyModes}
        value={copyMode}
        onSelect={setCopyMode}
        labelSize="sm"
        icon={Clipboard}
      />

      <SplitButton
        label="Download Decklist"
        sublabel={downloadModes.find(m => m.value === downloadMode)?.label}
        color="gray"
        disabled={!frontCards.length}
        onClick={handleDownloadDecklist}
        isOpen={isDownloadDropdownOpen}
        onToggle={() => setIsDownloadDropdownOpen(!isDownloadDropdownOpen)}
        onClose={() => setIsDownloadDropdownOpen(false)}
        options={downloadModes}
        value={downloadMode}
        onSelect={setDownloadMode}
        labelSize="sm"
        icon={Download}
      />


    </div>
  );
}
