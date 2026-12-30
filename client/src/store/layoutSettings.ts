export const LAYOUT_FIELDS = [
    'pageSizeUnit',
    'pageOrientation',
    'pageSizePreset',
    'pageWidth',
    'pageHeight',
    'customPageWidth',
    'customPageHeight',
    'columns',
    'rows',
    'cardSpacingMm',
    'cardPositionX',
    'cardPositionY',
    'dpi',
] as const;

export type LayoutField = typeof LAYOUT_FIELDS[number];

