import fullLogo from "@/assets/fullLogo.png";
import { logoSvg } from "@/assets";
import { AppLinks } from "@/components/common/AppLinks";

import {
  HR,
} from "flowbite-react";
import { ExternalLink, Lightbulb, MousePointerClick, Move, Copy, Upload, Layers, ImagePlus, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { AutoTooltip } from "./common";
import { PullToRefresh } from "./PullToRefresh";
import { useServerFeatures } from "@/store/serverStatus";
import { useSettingsStore } from "@/store/settings";
import { useSiteReach } from "@/games/availability";
import { gameModule } from "@/games/registry";
import { projectGameOf } from "@/games/legacy";
import { reachOf } from "@/games/shared/reach";
import type { GameTip } from "@/games/types";
import { tipStrings } from "./Games/strings";
import {
  DeckBuilderImporter,
  DecklistUploader,
  FileUploader
} from "./Upload";

type Props = {
  isCollapsed?: boolean;
  onToggle?: () => void;
  cardCount: number;
  mobile?: boolean;
  onUploadComplete?: () => void;
};

const tipLinkClass = "underline hover:text-blue-600 dark:hover:text-blue-400";

function Tip({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 bg-gray-300 dark:bg-gray-600 p-2 rounded-md h-full">
      <Icon className="w-4 h-4 shrink-0 text-blue-600 dark:text-blue-400" />
      <span>{children}</span>
    </div>
  );
}

function TipLink({ label, url }: { label: string; url: string }) {
  return (
    <a href={url} target="_blank" rel="noreferrer" className={tipLinkClass}>
      {label}
      <ExternalLink className="inline-block size-3 ml-1" />
    </a>
  );
}

function gameTipContent(tip: GameTip): ReactNode {
  return tip.segments.map((segment, i) => (typeof segment === "string" ? segment : <TipLink key={i} label={segment.label} url={segment.url} />));
}

export function UploadSection({ isCollapsed, onToggle, cardCount, mobile, onUploadComplete }: Props) {
  const serverFeatures = useServerFeatures();
  const site = useSiteReach();
  const { capabilities } = gameModule(useSettingsStore((s) => projectGameOf(s)));
  const importers = capabilities.listImporters.filter((importer) => reachOf(importer, site) === "ok");
  const gameTips = capabilities.tips.filter((tip) => !tip.needsServer || serverFeatures);

  if (isCollapsed) {
    return (
      <div
        className={`h-full flex flex-col bg-gray-100 dark:bg-gray-700 items-center py-4 gap-4 border-r border-gray-200 dark:border-gray-600 ${mobile ? "mobile-scrollbar-hide" : "overflow-y-auto"} select-none`}
        onDoubleClick={() => onToggle?.()}
      >
        <AutoTooltip content="Deckcut" placement="right" mobile={mobile}>
          <button
            onClick={() => {
              onToggle?.();
            }}
            className="p-2 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
          >
            <img src={logoSvg} className="w-8 h-8" alt="Deckcut Logo" />
          </button>
        </AutoTooltip>
      </div>
    );
  }

  return (
    <div className={`w-full h-full dark:bg-gray-700 bg-gray-100 flex flex-col border-r border-gray-200 dark:border-gray-600 select-none`}>
      {!mobile && (
        <div className="border-b border-gray-300 dark:border-gray-600">
          <img src={fullLogo} alt="Deckcut Logo" className="w-full" />
          <AppLinks className="-mt-1 pb-2" />
        </div>
      )}

      <PullToRefresh className={`flex-1 flex flex-col overflow-y-auto gap-6 px-4 pb-4 pt-4 ${mobile ? "[&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]" : ""}`}>
        {mobile && (
          <div className={`flex flex-col items-center gap-1 mb-2 ${mobile ? 'landscape:hidden' : ''}`}>
            <img src={fullLogo} alt="Deckcut Logo" className="w-[80%] landscape:w-auto landscape:h-12" />
            <AppLinks />
          </div>
        )}
        <div className={`flex flex-col ${mobile ? 'landscape:grid landscape:grid-cols-2 landscape:gap-6 landscape:h-full landscape:grid-rows-[1fr_auto]' : ''} gap-4`}>
          <div className={`flex flex-col gap-4 ${mobile ? 'landscape:gap-2 landscape:h-full landscape:justify-between' : ''}`}>
            <div className={`flex flex-col gap-4 ${mobile ? 'landscape:gap-2' : ''}`}>
              <div className={`hidden ${mobile ? 'landscape:flex' : ''} justify-center mb-2`}>
                <img src={fullLogo} alt="Deckcut Logo" className={`w-[80%] ${mobile ? 'landscape:w-[50%]' : ''} h-auto`} />
              </div>

              <FileUploader mobile={mobile} onUploadComplete={onUploadComplete} />

              {/* Mobile landscape; the other layouts have it below the decklist */}
              {importers.length > 0 && (
                <div className={`hidden ${mobile ? 'landscape:block' : ''}`}>
                  <DeckBuilderImporter mobile={mobile} onUploadComplete={onUploadComplete} />
                </div>
              )}
            </div>
          </div>

          <HR className={`my-0 dark:bg-gray-500 ${mobile ? 'landscape:hidden' : ''}`} />

          <DecklistUploader mobile={mobile} cardCount={cardCount} onUploadComplete={onUploadComplete} />

          <HR className={`my-0 dark:bg-gray-500 ${mobile ? 'landscape:hidden' : ''}`} />

          {importers.length > 0 && (
            <>
              <div className={`${mobile ? 'landscape:hidden' : ''}`}>
                <DeckBuilderImporter mobile={mobile} onUploadComplete={onUploadComplete} />
              </div>

              <HR className={`my-0  dark:bg-gray-500 ${mobile ? 'landscape:hidden' : ''}`} />
            </>
          )}
        </div>

        <div className={`mt-4 ${mobile ? 'landscape:col-span-2' : ''} pb-4`}>
          <h6 className="font-medium dark:text-white mb-2">{tipStrings.heading}</h6>

          <div className={`text-sm dark:text-white/60 flex flex-col gap-2 ${mobile ? 'landscape:grid landscape:grid-cols-2' : ''}`}>
            {gameTips.map((tip) => (
              <Tip key={tip.id} icon={Lightbulb}>{gameTipContent(tip)}</Tip>
            ))}
            <Tip icon={MousePointerClick}>{tipStrings.changeArt(!!mobile)}</Tip>
            <Tip icon={Move}>{tipStrings.move(!!mobile)}</Tip>
            <Tip icon={Copy}>{tipStrings.duplicate(!!mobile)}</Tip>
            <Tip icon={Upload}>{tipStrings.anyPicture}</Tip>
            {!mobile && <Tip icon={ImagePlus}>{tipStrings.drop}</Tip>}
            {importers.length > 0 && (
              <Tip icon={Layers}>
                {tipStrings.listLinks.before}
                {importers.map((importer, i) => (
                  <span key={importer.id}>
                    {i > 0 && (i === importers.length - 1 ? " or " : ", ")}
                    <a href={importer.site} target="_blank" rel="noreferrer" className={tipLinkClass}>{importer.name}</a>
                  </span>
                ))}
                {tipStrings.listLinks.after}
              </Tip>
            )}
          </div>
        </div>

      </PullToRefresh>
    </div>
  );
}
