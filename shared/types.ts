export const DarkenMode = {
  None: 'none',
  DarkenAll: 'darken-all',
  ContrastEdges: 'contrast-edges',
  ContrastFull: 'contrast-full'
} as const;

export type DarkenMode = typeof DarkenMode[keyof typeof DarkenMode];

export const ImageSource = {
  MPC: 'mpc',
  Scryfall: 'scryfall',
  TCGdex: 'tcgdex',
  UploadLibrary: 'upload-library',
  Cardback: 'cardback'
} as const;

/**
 * Where a picture comes from: an upload, a card back, or a picture source declared by a game
 * (client/src/games/descriptions.ts), so any other string is valid too.
 */
export type ImageSource = (typeof ImageSource)[keyof typeof ImageSource] | (string & {});

export type CardbackSource = 'builtin' | 'uploaded' | 'mpc';

/** Per-card rendering settings from the card editor. */
export interface CardOverrides {
  brightness?: number; // -50 to +50
  contrast?: number; // 0.5-2.0
  saturation?: number; // 0-2.0

  darkenMode?: DarkenMode;
  darkenThreshold?: number; // 0-255
  darkenContrast?: number; // 0.5-2.0
  darkenEdgeWidth?: number; // 0-100
  darkenAmount?: number; // 0-1.0
  darkenBrightness?: number; // -50 to +50
  darkenUseGlobalSettings?: boolean; // false = use the values above
  darkenAutoDetect?: boolean; // true = derive darkness from the histogram, false = use the values above

  sharpness?: number; // 0-1.0
  pop?: number; // 0-100

  hueShift?: number; // -180 to +180 degrees
  sepia?: number; // 0-1.0
  tintColor?: string; // '#rrggbb'
  tintAmount?: number; // 0-1.0
  redBalance?: number; // -100 to +100
  greenBalance?: number; // -100 to +100
  blueBalance?: number; // -100 to +100
  cyanBalance?: number; // -100 to +100
  magentaBalance?: number; // -100 to +100
  yellowBalance?: number; // -100 to +100
  blackBalance?: number; // -100 to +100

  // -100 to +100
  shadowsIntensity?: number;
  midtonesIntensity?: number;
  highlightsIntensity?: number;

  noiseReduction?: number; // 0-100

  cmykPreview?: boolean; // Simulate CMYK print colors

  holoEffect?: "none" | "rainbow" | "glitter" | "stars";
  holoStrength?: number; // 0-100
  holoAreaMode?: "full" | "bright";
  holoAreaThreshold?: number; // 0-100 brightness, for "bright"
  holoAnimation?: "none" | "wave" | "pulse" | "sweep" | "twinkle";
  holoSpeed?: number; // 1-10
  holoSweepWidth?: number; // 10-100 %
  holoStarSize?: number; // 10-100, "stars" only
  holoStarVariety?: number; // 0-100 position randomness, "stars" only
  holoProbability?: number; // 0-100 density
  holoBlur?: number; // 0-100, "glitter" only
  holoExportMode?: "static" | "none";
  // holoAngle is runtime only (animation) and never persisted

  colorReplaceEnabled?: boolean;
  colorReplaceSource?: string; // '#rrggbb'
  colorReplaceTarget?: string; // '#rrggbb'
  colorReplaceThreshold?: number; // 0-100

  gamma?: number; // 0.1-3.0

  vignetteAmount?: number; // 0-1.0
  vignetteSize?: number; // 0-1.0 (higher = more center visible)
  vignetteFeather?: number; // 0-1.0 (higher = softer edge)
}

/** Generated bleed: nearest picture colour (default), picture mirrored across its edge, mirrored and blurred, or one colour. */
export type BleedFill = "extend" | "mirror" | "mirror-soft" | "solid";

export interface CardOption {
  uuid: string;
  name: string;
  order: number;
  imageId?: string | undefined;
  isUserUpload: boolean;
  hasBuiltInBleed?: boolean | undefined;
  /**
   * true: hasBuiltInBleed was detected from the picture's aspect ratio, and is detected again when the card size changes.
   * false: the user declared it. Absent: declared by the picture's source, or an older record
   * (see client/src/helpers/automaticBleed.ts).
   */
  autoBleed?: boolean | undefined;
  bleedMode?: "generate" | "existing" | "none" | undefined; // Per-card override
  existingBleedMm?: number | undefined; // For bleedMode "existing"
  generateBleedMm?: number | undefined; // For bleedMode "generate"; undefined = project setting
  bleedFill?: BleedFill | undefined; // undefined = project setting
  bleedFillColor?: string | undefined; // "#rrggbb" for a solid fill; undefined = project colour or the card's border
  set?: string | undefined;
  number?: string | undefined;
  lang?: string | undefined;
  colors?: string[];
  mana_cost?: string;
  cmc?: number;
  type_line?: string;
  rarity?: string;
  category?: string; // Archidekt deck category (Commander, Mainboard, Sideboard, etc.)
  needsEnrichment?: boolean;
  enrichmentRetryCount?: number;
  enrichmentNextRetryAt?: number;
  lookupError?: string; // Message shown when the card could not be found
  linkedFrontId?: string; // Set on a back: its front's uuid
  linkedBackId?: string; // Set on a front: its back's uuid
  usesDefaultCardback?: boolean; // Backs only. true = follows changes of the default card back
  isFlipped?: boolean; // Shows the back face
  overrides?: CardOverrides;
  token_parts?: TokenPart[]; // Tokens this card can create
  needs_token?: boolean; // The card has token_parts
  isToken?: boolean; // The card itself is a token
  projectId?: string;
  /** Game id (client/src/games). Absent on older records: see client/src/games/legacy.ts. */
  game?: string;
  /** Source of the card's picture. Unreliable on a card without `game` (legacy.ts). */
  source?: ImageSource;
  /**
   * The catalogue's own id of the printing, set when set and number do not identify the picture
   * (e.g. a printing in another language, or a second face used as a back).
   */
  ref?: string;
  /** Variant of the printing that the name does not tell (a colour, a foiling) */
  variant?: string;
  /**
   * Values for filtering and sorting, under the game's own keys. Absent for games that use the fields above
   * and on older records.
   */
  attributes?: Record<string, AttributeValue>;
  /** The user must choose among several matches: no picture yet, `name` is the requested text, `lookupError` the reason. */
  awaitsChoice?: true;
}

/** A value of CardOption.attributes */
export type AttributeValue = string | number | boolean | readonly string[];

/** One line of a card list, as parsed by its game and passed unchanged to the catalogue. */
export interface ReadLine {
  /** The line as written */
  raw: string;
  /** The line without its quantity: the card's label until it is found */
  asked: string;
  quantity: number;
  /** The name alone, without colour, set or number; "" when the line has none */
  name: string;
  /** Set code as written in the game's lists */
  set?: string;
  /** Collector number as printed */
  number?: string;
  lang?: string;
  /** Tells apart cards with the same name (a colour, a version) */
  variant?: string;
  /** The catalogue's own id of a printing */
  ref?: string;
  /**
   * A specific picture: a community picture's file id, or the picture URL of a shared card
   * (several versions can have the same set and number).
   */
  picture?: string;
  /** The line asks for a token */
  token?: boolean;
  /** Heading of the list section the line is in */
  section?: string;
}

export interface PrintInfo {
  imageUrl: string;
  thumbnailUrl?: string;
  set: string;
  number: string;
  lang?: string;
  rarity?: string;
  faceName?: string; // Double-faced cards: the face this image shows
  [key: string]: string | undefined;
}

export interface ScryfallCard {
  name: string;
  imageUrls: string[];
  set?: string | undefined;
  number?: string | undefined;
  lang?: string | undefined;
  colors?: string[];
  mana_cost?: string;
  cmc?: number;
  type_line?: string;
  rarity?: string;
  released_at?: string;
  layout?: string; // e.g. 'transform', 'modal_dfc', 'normal'
  prints?: PrintInfo[];
  card_faces?: Array<{
    name: string;
    imageUrl?: string;
    thumbnailUrl?: string;
  }>;
  token_parts?: TokenPart[];
  needs_token?: boolean;
  // Same meaning as in CardOption
  ref?: string;
  variant?: string;
  attributes?: Record<string, AttributeValue>;
}

export type CardInfo = {
  name: string;
  set?: string | undefined;
  number?: string | undefined;
  quantity?: number | undefined;
  language?: string | undefined;
  category?: string | undefined; // Archidekt deck category
  mpcIdentifier?: string | undefined; // MPC Autofill file id, for one exact picture
  isToken?: boolean | undefined; // Explicitly requested as a token (e.g. "t:" prefix)
  overrides?: CardOverrides | undefined;
  linkedBackImageId?: string | undefined;
  linkedBackName?: string | undefined;
  linkedBackSet?: string;
  linkedBackNumber?: string;
  /** Set when the back's game differs from the entry's */
  linkedBackGame?: string;
  linkedBackOverrides?: CardOverrides;
  preferredImageId?: string; // Exact image to use (id or URL)
  order?: number;
  source?: ImageSource;
  /** Set when it differs from the project's game (e.g. from a shared project) */
  game?: string;
  /** Identifies the entry within its import (client/src/helpers/importRecorder.ts) */
  entry?: number;
  /** The parsed list line; absent when the entry does not come from a list */
  line?: ReadLine;
};

/** A token related to a card, from Scryfall's `all_parts`. */
export interface TokenPart {
  id?: string; // Scryfall id
  name: string;
  type_line?: string;
  uri?: string; // Scryfall API address of the full token data
}

export interface ScryfallSet {
  id: string;
  code: string;
  name: string;
  released_at: string;
  icon_svg_uri: string;
  set_type: string;
  card_count: number;
  digital: boolean;
}
