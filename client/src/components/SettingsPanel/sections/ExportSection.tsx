import { neutralButtonClass } from "@/components/common/buttonStyles";
import { useSettingsStore } from "@/store/settings";
import { Label, Button } from "flowbite-react";
import { ExportActions } from "../../LayoutSettings/ExportActions";
import { PdfExportControls } from "../../LayoutSettings/PdfExportControls";
import { ToggleButtonGroup, AutoTooltip } from "../../common";
import { useCallback } from "react";
import type { CardOption } from "@/types";
import { settingsToCuttingTemplate, downloadCuttingTemplate } from "@/helpers/exportCuttingTemplate";

const DECKLIST_ORDER_OPTIONS = [
    { id: 'displayed' as const, label: 'As Displayed' },
    { id: 'alpha' as const, label: 'Alphabetical' },
];

type Props = {
    cards: CardOption[];
};

export function ExportSection({ cards }: Props) {
    const pageWidth = useSettingsStore((state) => state.pageWidth);
    const pageHeight = useSettingsStore((state) => state.pageHeight);
    const pageUnit = useSettingsStore((state) => state.pageSizeUnit);
    const decklistSortAlpha = useSettingsStore((state) => state.decklistSortAlpha);
    const setDecklistSortAlpha = useSettingsStore((state) => state.setDecklistSortAlpha);

    // For the cutting template
    const columns = useSettingsStore((state) => state.columns);
    const rows = useSettingsStore((state) => state.rows);
    const bleedEdge = useSettingsStore((state) => state.bleedEdge);
    const bleedEdgeWidth = useSettingsStore((state) => state.bleedEdgeWidth);
    const bleedEdgeUnit = useSettingsStore((state) => state.bleedEdgeUnit);
    const cardSpacingMm = useSettingsStore((state) => state.cardSpacingMm);
    const cardPositionX = useSettingsStore((state) => state.cardPositionX);
    const cardPositionY = useSettingsStore((state) => state.cardPositionY);
    const registrationMarksPortrait = useSettingsStore((state) => state.registrationMarksPortrait);

    const handleExportCuttingTemplate = useCallback(() => {
        const settings = settingsToCuttingTemplate(
            pageWidth,
            pageHeight,
            pageUnit,
            columns,
            rows,
            bleedEdge,
            bleedEdgeWidth,
            bleedEdgeUnit,
            cardSpacingMm,
            cardPositionX,
            cardPositionY,
            registrationMarksPortrait
        );
        downloadCuttingTemplate(settings);
    }, [
        pageWidth, pageHeight, pageUnit, columns, rows,
        bleedEdge, bleedEdgeWidth, bleedEdgeUnit,
        cardSpacingMm, cardPositionX, cardPositionY, registrationMarksPortrait
    ]);

    return (
        <div className="space-y-4">
            <PdfExportControls cards={cards} />
            <ExportActions cards={cards} />

            <div>
                <div className="mb-2 block">
                    <Label>Copy Decklist Order</Label>
                </div>
                <ToggleButtonGroup
                    options={DECKLIST_ORDER_OPTIONS}
                    value={decklistSortAlpha ? 'alpha' : 'displayed'}
                    onChange={(val) => setDecklistSortAlpha(val === 'alpha')}
                    ariaLabel="Copy decklist order"
                />
            </div>

            <div className="flex items-center gap-2">
                <Button
                    color="light"
                    onClick={handleExportCuttingTemplate}
                    className={`flex-1 ${neutralButtonClass}`}
                >
                    <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                    </svg>
                    Cutting Template (SVG)
                </Button>
                <AutoTooltip content="Export an SVG cutting template based on your current layout settings. Import this into Silhouette Studio for print & cut alignment. See setup requirements in the Guides section when registration marks are enabled." />
            </div>
        </div>
    );
}
