import Dexie, { type Table } from 'dexie';
import { ImageSource, type CardOption, type PrintInfo } from '../../shared/types';
import { generateUUID } from './helpers/uuid';
import { storageFullMiddleware } from './helpers/storageQuota';
import type { PrinterProfile } from './helpers/duplex/types';
import type { StoredCatalogue, StoredCataloguePart } from './games/shared/bulkStore';

export interface Image {
  id: string; // hash for uploads, URL for Scryfall
  refCount: number;
  source?: ImageSource;
  originalBlob?: Blob;

  // Not darkened
  displayBlob?: Blob;
  displayDpi?: number;
  displayBleedWidth?: number;

  exportBlob?: Blob;
  exportDpi?: number;
  exportBleedWidth?: number;

  // What the prepared blobs were made with; a mismatch with the current settings invalidates them
  generatedHasBuiltInBleed?: boolean;
  generatedBleedMode?: string;
  /** helpers/bleedFill.ts key; absent: "extend" */
  generatedBleedFill?: string;
  /** Resampling filter (helpers/resample/kernel.ts); absent: "bilinear" */
  generatedResample?: string;
  /** Card size and picture fit (helpers/cardSize.ts cardGeometryKey); absent: the standard card, "fill" */
  generatedCardKey?: string;
  /** Version of the edge and corner rules (helpers/pictureEdges.ts EDGE_RULES); absent: older than any */
  generatedEdges?: number;
  /** Pixel size of the source picture; 0 x 0: looked for and not found (helpers/pictureSize.ts) */
  sourceWidth?: number;
  sourceHeight?: number;
  /** Dominant border colour, measured once (helpers/cardBorderColor.ts) */
  borderColor?: { key: string; result: import('./helpers/borderColor').BorderColorResult | null };

  // Darkened versions, one per mode, so switching is instant
  displayBlobDarkenAll?: Blob;
  exportBlobDarkenAll?: Blob;
  displayBlobContrastEdges?: Blob;
  exportBlobContrastEdges?: Blob;
  displayBlobContrastFull?: Blob;
  exportBlobContrastFull?: Blob;
  // Legacy, same as contrast-edges
  displayBlobDarkened?: Blob;
  exportBlobDarkened?: Blob;

  // For the card editor, which darkens in its shader
  baseDisplayBlob?: Blob; // not darkened
  baseExportBlob?: Blob; // not darkened
  distanceFieldBlob?: Blob; // edge distance texture from the jump flood
  darknessFactor?: number; // 0-1, from the histogram

  sourceUrl?: string;
  imageUrls?: string[];

  prints?: PrintInfo[];
}

// Cardbacks have no refCount: they are only deleted explicitly by the user
export interface Cardback {
  id: string;
  originalBlob?: Blob;

  displayBlob?: Blob;
  displayDpi?: number;
  displayBleedWidth?: number;
  exportBlob?: Blob;
  exportDpi?: number;
  exportBleedWidth?: number;

  displayBlobDarkenAll?: Blob;
  exportBlobDarkenAll?: Blob;
  displayBlobContrastEdges?: Blob;
  exportBlobContrastEdges?: Blob;
  displayBlobContrastFull?: Blob;
  exportBlobContrastFull?: Blob;
  // Legacy, same as contrast-edges
  displayBlobDarkened?: Blob;
  exportBlobDarkened?: Blob;

  // What the prepared blobs were made with; see Image
  generatedHasBuiltInBleed?: boolean;
  generatedBleedMode?: string;
  generatedBleedFill?: string;
  generatedResample?: string;
  generatedCardKey?: string;
  generatedEdges?: number;
  sourceWidth?: number;
  sourceHeight?: number;

  sourceUrl?: string;
  source?: ImageSource;
  displayName?: string;
  hasBuiltInBleed?: boolean;
  displayVersion?: number;
  processedWithAaBlur?: boolean;

  mpcSource?: string;
  tags?: string[];

  // Not darkened
  baseDisplayBlob?: Blob;
  baseExportBlob?: Blob;
  darknessFactor?: number;
}


export type Json =
  | string
  | number
  | boolean
  | null
  | undefined
  | { [key: string]: Json }
  | Json[];

export interface Setting {
  id: string;
  value: Json;
}

export interface Project {
  id: string;
  name: string;
  createdAt: number;
  lastOpenedAt: number;
  cardCount: number;
  settings: Json;
  shareId?: string; // server share ID, for auto-sync
  lastSharedAt?: number;
  lastSyncedHash?: string; // hash of the state at last sync, to detect local edits
  lastSyncedLink?: string; // hash of the link's content at last sync, to detect a new version of it
  lastSyncedContent?: string; // hash of all stored project data at last sync; only an unchanged project may be replaced
  /** Progress of the share link's import; absent once everything has arrived (helpers/linkImport.ts) */
  linkImport?: {
    /** Hash of the link's content */
    link: string;
    /** The link's entries, in card order */
    order: number[];
    /** Answered entries, each with its card uuid ("" when the user has dealt with it) */
    done: Record<number, string>;
    /** The placeholder card of each entry still to be answered */
    waiting: Record<number, string>;
    /** Hashes of each imported card's front and back as last written by the import (shareSync.ts isUntouched) */
    cards: Record<string, { front: string; back: string }>;
    /** Settings the project was created with */
    madeWith: Json;
    /** Hashes of the settings after the link's were applied */
    settings?: string[];
    /** The project this one replaces when complete, and its name when this one was created */
    replaces?: { id: string; name: string };
  };
}

// Uploads, content-addressed and shared across projects. Orphan cleanup removes those no card references.
export interface UserImage {
  hash: string; // SHA-256
  data: Blob;
  type: string; // MIME type
  createdAt: number;
  displayName?: string;
  typeLine?: string; // from the matched card, e.g. "Creature — Human Wizard"
  canonicalCardName?: string;
  canonicalCardSet?: string;
  canonicalCardNumber?: string;
  isFavorite?: boolean;
  tags?: string[];
  hasBuiltInBleed?: boolean;
  linkedFrontHash?: string;
  linkedBackHash?: string;
}

export interface TcgScopedPreferences {
  favoriteSets?: string[];
  favoriteSort?: 'name' | 'released' | null;
  favoriteGroupBySet?: boolean;
  favoriteSearchMode?: 'cards' | 'prints' | null;
  /** The source last chosen for the game on this device; the default for projects that choose none */
  pictureSource?: string;
}

export interface UserPreferences {
  id: 'default';
  settings: Json;
  favoriteCardbacks: string[];
  lastProjectId?: string;
  tcgPreferences?: Record<string, TcgScopedPreferences>;
  favoriteMpcSources?: string[];
  favoriteMpcTags?: string[];
  favoriteMpcDpi?: number | null;
  favoriteMpcSort?: 'name' | 'dpi' | 'source' | null;
  favoriteMpcGroupBySource?: boolean;
  // Legacy flat fields, migrated to tcgPreferences on load
  favoriteScryfallSets?: string[];
  favoriteScryfallSort?: 'name' | 'released' | null;
  favoriteScryfallGroupBySet?: boolean;
  favoriteScryfallSearchMode?: 'cards' | 'prints' | null;
  favoritePokemonSets?: string[];
  favoritePokemonSort?: 'name' | 'released' | null;
  favoritePokemonGroupBySet?: boolean;
  uploadLibrarySort?: 'name' | 'date' | 'type' | null;
  uploadLibrarySortDirection?: 'asc' | 'desc';
  favoriteUploadLibraryGroupByType?: boolean;
  favoriteCardbackOrigins?: string[];
  favoriteCardbackSources?: string[];
  favoriteCardbackSort?: 'name' | 'source' | 'origin' | 'dpi' | null;
  favoriteCardbackGroupBy?: boolean;
  settingsPanelState?: { order: string[], collapsed: Record<string, boolean> };
  settingsPanelWidth?: number;
  isSettingsPanelCollapsed?: boolean;
  isUploadPanelCollapsed?: boolean;
  uploadPanelWidth?: number;
  cardEditorSectionCollapsed?: Record<string, boolean>;
  cardEditorSectionOrder?: string[];
  filterSectionCollapsed?: Record<string, boolean>;
  // Whether the two-sided panel was ever opened (hides the "New" mark), and "Print without setting up"
  twoSidedPanelSeen?: boolean;
  twoSidedSetupSkipped?: boolean;
}

export interface CachedImage {
  url: string;
  blob: Blob;
  cachedAt: number; // last access, for the TTL
  size: number; // bytes
}

// Pre-rendered export images of cards with overrides (holo, brightness, etc.)
export interface EffectCacheEntry {
  key: string; // imageId + hash(overrides)
  blob: Blob;
  size: number; // bytes
  cachedAt: number; // for LRU eviction
}

class DeckcutDexie extends Dexie {
  cards!: Table<CardOption, string>;

  images!: Table<Image, string>;

  cardbacks!: Table<Cardback, string>;

  settings!: Table<Setting, string>;

  imageCache!: Table<CachedImage, string>;

  cardMetadataCache!: Table<CachedMetadata, string>;

  effectCache!: Table<EffectCacheEntry, string>;

  mpcSearchCache!: Table<MpcSearchCacheEntry, [string, string]>;
  projects!: Table<Project, string>;
  userPreferences!: Table<UserPreferences, string>;
  scryfallSetsCache!: Table<ScryfallSetsCacheEntry, string>;

  // Despite its name, also holds the other catalogues' responses
  scryfallCache!: Table<ScryfallCacheEntry, string>;

  user_images!: Table<UserImage, string>;

  // Printer profiles belong to the device, not to a project
  printerProfiles!: Table<PrinterProfile, string>;

  // Catalogues that are one download (games/shared/bulkStore.ts): the copy in use, and the copies in parts
  catalogues!: Table<StoredCatalogue, string>;
  catalogueParts!: Table<StoredCataloguePart, [string, string, number]>;

  constructor() {
    super('DeckcutDB');
    this.version(1).stores({
      cards: '&uuid, imageId, order, name',
      images: '&id, refCount, displayDpi, displayBleedWidth, exportDpi, exportBleedWidth',
      settings: '&id',
    });
    // Version 2: darkened blob fields (optional, no index change)
    this.version(2).stores({
      cards: '&uuid, imageId, order, name',
      images: '&id, refCount, displayDpi, displayBleedWidth, exportDpi, exportBleedWidth',
      settings: '&id',
    });
    // Version 3: needsEnrichment index
    this.version(3).stores({
      cards: '&uuid, imageId, order, name, needsEnrichment',
      images: '&id, refCount, displayDpi, displayBleedWidth, exportDpi, exportBleedWidth',
      settings: '&id',
    });
    // Version 4: imageCache table
    this.version(4).stores({
      cards: '&uuid, imageId, order, name, needsEnrichment',
      images: '&id, refCount, displayDpi, displayBleedWidth, exportDpi, exportBleedWidth',
      settings: '&id',
      imageCache: '&url, cachedAt',
    });
    // Version 5: cardMetadataCache table
    this.version(5).stores({
      cards: '&uuid, imageId, order, name, needsEnrichment',
      images: '&id, refCount, displayDpi, displayBleedWidth, exportDpi, exportBleedWidth',
      settings: '&id',
      imageCache: '&url, cachedAt',
      cardMetadataCache: 'id, name, set, number, cachedAt',
    });
    // Version 6: linkedFrontId and linkedBackId indexes for double-faced cards
    this.version(6).stores({
      cards: '&uuid, imageId, order, name, needsEnrichment, linkedFrontId, linkedBackId',
      images: '&id, refCount, displayDpi, displayBleedWidth, exportDpi, exportBleedWidth',
      settings: '&id',
      imageCache: '&url, cachedAt',
      cardMetadataCache: 'id, name, set, number, cachedAt',
    });
    // Version 7: cardbacks table
    this.version(7).stores({
      cards: '&uuid, imageId, order, name, needsEnrichment, linkedFrontId, linkedBackId',
      images: '&id, refCount, displayDpi, displayBleedWidth, exportDpi, exportBleedWidth',
      cardbacks: '&id',
      settings: '&id',
      imageCache: '&url, cachedAt',
      cardMetadataCache: 'id, name, set, number, cachedAt',
    });
    // Version 8: effectCache table
    this.version(8).stores({
      cards: '&uuid, imageId, order, name, needsEnrichment, linkedFrontId, linkedBackId',
      images: '&id, refCount, displayDpi, displayBleedWidth, exportDpi, exportBleedWidth',
      cardbacks: '&id',
      settings: '&id',
      imageCache: '&url, cachedAt',
      cardMetadataCache: 'id, name, set, number, cachedAt',
      effectCache: '&key, cachedAt',
    });
    // Version 9: mpcSearchCache table
    this.version(9).stores({
      cards: '&uuid, imageId, order, name, needsEnrichment, linkedFrontId, linkedBackId',
      images: '&id, refCount, displayDpi, displayBleedWidth, exportDpi, exportBleedWidth',
      cardbacks: '&id',
      settings: '&id',
      imageCache: '&url, cachedAt',
      cardMetadataCache: 'id, name, set, number, cachedAt',
      effectCache: '&key, cachedAt',
      mpcSearchCache: '&[query+cardType], cachedAt',
    });
    // Version 10: clears cardMetadataCache, which held stale double-faced card data
    this.version(10).stores({
      cards: '&uuid, imageId, order, name, needsEnrichment, linkedFrontId, linkedBackId',
      images: '&id, refCount, displayDpi, displayBleedWidth, exportDpi, exportBleedWidth',
      cardbacks: '&id',
      settings: '&id',
      imageCache: '&url, cachedAt',
      cardMetadataCache: 'id, name, set, number, cachedAt',
      effectCache: '&key, cachedAt',
      mpcSearchCache: '&[query+cardType], cachedAt',
    }).upgrade(tx => {
      return tx.table('cardMetadataCache').clear();
    });
    // Version 11: optional source field (no index change)
    this.version(11).stores({
      cards: '&uuid, imageId, order, name, needsEnrichment, linkedFrontId, linkedBackId',
      images: '&id, refCount, displayDpi, displayBleedWidth, exportDpi, exportBleedWidth',
      cardbacks: '&id',
      settings: '&id',
      imageCache: '&url, cachedAt',
      cardMetadataCache: 'id, name, set, number, cachedAt',
      effectCache: '&key, cachedAt',
      mpcSearchCache: '&[query+cardType], cachedAt',
    });
    // Version 12: needs_token index
    this.version(12).stores({
      cards: '&uuid, imageId, order, name, needsEnrichment, needs_token, linkedFrontId, linkedBackId',
      images: '&id, refCount, displayDpi, displayBleedWidth, exportDpi, exportBleedWidth',
      cardbacks: '&id',
      settings: '&id',
      imageCache: '&url, cachedAt',
      cardMetadataCache: 'id, name, set, number, cachedAt',
      effectCache: '&key, cachedAt',
      mpcSearchCache: '&[query+cardType], cachedAt',
    });
    // Version 13: removes tokens that list themselves (e.g. Treasure needing Treasure)
    this.version(13).stores({
      cards: '&uuid, imageId, order, name, needsEnrichment, needs_token, linkedFrontId, linkedBackId',
      images: '&id, refCount, displayDpi, displayBleedWidth, exportDpi, exportBleedWidth',
      cardbacks: '&id',
      settings: '&id',
      imageCache: '&url, cachedAt',
      cardMetadataCache: 'id, name, set, number, cachedAt',
      effectCache: '&key, cachedAt',
      mpcSearchCache: '&[query+cardType], cachedAt',
    }).upgrade(async tx => {
      // Filtered instead of using the needs_token index, which can throw key errors
      await tx.table('cards').filter(c => c.needs_token).modify(card => {
        if (card.token_parts && card.token_parts.length > 0) {
          const validParts = card.token_parts.filter((p: { name?: string }) =>
            !p.name || p.name.toLowerCase() !== card.name.toLowerCase()
          );

          if (validParts.length !== card.token_parts.length) {
            card.token_parts = validParts;
            card.needs_token = validParts.length > 0;
          }
        }
      });
    });
    // Version 14: tokens have no token_parts (removes links such as Treasure -> Smaug)
    this.version(14).stores({
      cards: '&uuid, imageId, order, name, needsEnrichment, needs_token, linkedFrontId, linkedBackId',
      images: '&id, refCount, displayDpi, displayBleedWidth, exportDpi, exportBleedWidth',
      cardbacks: '&id',
      settings: '&id',
      imageCache: '&url, cachedAt',
      cardMetadataCache: 'id, name, set, number, cachedAt',
      effectCache: '&key, cachedAt',
      mpcSearchCache: '&[query+cardType], cachedAt',
    }).upgrade(async tx => {
      await tx.table('cards').filter(c => c.needs_token).modify(card => {
        if (card.type_line && card.type_line.toLowerCase().includes('token')) {
          card.token_parts = [];
          card.needs_token = false;
        }
      });
    });
    // Version 15: clears cardMetadataCache, whose entries lacked token_parts
    this.version(15).stores({
      cards: '&uuid, imageId, order, name, needsEnrichment, needs_token, linkedFrontId, linkedBackId',
      images: '&id, refCount, displayDpi, displayBleedWidth, exportDpi, exportBleedWidth',
      cardbacks: '&id',
      settings: '&id',
      imageCache: '&url, cachedAt',
      cardMetadataCache: 'id, name, set, number, cachedAt',
      effectCache: '&key, cachedAt',
      mpcSearchCache: '&[query+cardType], cachedAt',
    }).upgrade(tx => {
      return tx.table('cardMetadataCache').clear();
    });

    // Version 16: projects and userPreferences tables; existing settings go to a default project
    this.version(16).stores({
      cards: '&uuid, imageId, order, name, needsEnrichment, needs_token, linkedFrontId, linkedBackId, projectId',
      images: '&id, refCount, displayDpi, displayBleedWidth, exportDpi, exportBleedWidth',
      cardbacks: '&id',
      settings: '&id',
      imageCache: '&url, cachedAt',
      cardMetadataCache: 'id, name, set, number, cachedAt',
      effectCache: '&key, cachedAt',
      mpcSearchCache: '&[query+cardType], cachedAt',
      projects: '&id, lastOpenedAt',
      userPreferences: '&id',
    }).upgrade(async tx => {
      const defaultProjectId = generateUUID();
      const cardCount = await tx.table('cards').count();

      const settingRecord = await tx.table('settings').get('proxxied:layout-settings:v1');
      const existingSettings = settingRecord?.value || {};

      await tx.table('projects').add({
        id: defaultProjectId,
        name: 'My Project',
        createdAt: Date.now(),
        lastOpenedAt: Date.now(),
        cardCount,
        settings: existingSettings,
      });

      await tx.table('userPreferences').add({
        id: 'default',
        settings: existingSettings,
        favoriteCardbacks: [],
        lastProjectId: defaultProjectId,
      });
    });

    // Version 17: user_images table for uploads; cards are filtered by projectId, images is a cache cleared on project switch
    this.version(17).stores({
      cards: '&uuid, imageId, order, name, needsEnrichment, needs_token, linkedFrontId, linkedBackId, projectId',
      images: '&id, refCount, displayDpi, displayBleedWidth, exportDpi, exportBleedWidth',
      cardbacks: '&id',
      settings: '&id',
      imageCache: '&url, cachedAt',
      cardMetadataCache: 'id, name, set, number, cachedAt',
      effectCache: '&key, cachedAt',
      mpcSearchCache: '&[query+cardType], cachedAt',
      projects: '&id, lastOpenedAt',
      userPreferences: '&id',
      user_images: '&hash', // SHA-256
    });

    // Version 19: scryfallSetsCache table, projects.shareId index
    this.version(19).stores({
      cards: '&uuid, imageId, order, name, needsEnrichment, needs_token, linkedFrontId, linkedBackId, projectId',
      images: '&id, refCount, displayDpi, displayBleedWidth, exportDpi, exportBleedWidth',
      cardbacks: '&id',
      settings: '&id',
      imageCache: '&url, cachedAt',
      cardMetadataCache: 'id, name, set, number, cachedAt',
      effectCache: '&key, cachedAt',
      mpcSearchCache: '&[query+cardType], cachedAt',
      projects: '&id, shareId, lastOpenedAt',
      userPreferences: '&id',
      user_images: '&hash',
      scryfallSetsCache: '&key, cachedAt',
    });
    // Version 20: user_images metadata and indexes for the upload library
    this.version(20).stores({
      cards: '&uuid, imageId, order, name, needsEnrichment, needs_token, linkedFrontId, linkedBackId, projectId',
      images: '&id, refCount, displayDpi, displayBleedWidth, exportDpi, exportBleedWidth',
      cardbacks: '&id',
      settings: '&id',
      imageCache: '&url, cachedAt',
      cardMetadataCache: 'id, name, set, number, cachedAt',
      effectCache: '&key, cachedAt',
      mpcSearchCache: '&[query+cardType], cachedAt',
      projects: '&id, shareId, lastOpenedAt',
      userPreferences: '&id',
      user_images: '&hash, displayName, isFavorite, createdAt',
      scryfallSetsCache: '&key, cachedAt',
    });

    // Version 21: renames the 'custom' source to 'upload-library'
    this.version(21).stores({
      cards: '&uuid, imageId, order, name, needsEnrichment, needs_token, linkedFrontId, linkedBackId, projectId',
      images: '&id, refCount, displayDpi, displayBleedWidth, exportDpi, exportBleedWidth',
      cardbacks: '&id',
      settings: '&id',
      imageCache: '&url, cachedAt',
      cardMetadataCache: 'id, name, set, number, cachedAt',
      effectCache: '&key, cachedAt',
      mpcSearchCache: '&[query+cardType], cachedAt',
      projects: '&id, shareId, lastOpenedAt',
      userPreferences: '&id',
      user_images: '&hash, displayName, isFavorite, createdAt',
      scryfallSetsCache: '&key, cachedAt',
    }).upgrade(async tx => {
      await tx.table('images')
        .filter(img => img.source === 'custom')
        .modify({ source: ImageSource.UploadLibrary });
    });

    // Version 22: fills in missing source fields of images, cardbacks and cards
    this.version(22).stores({
      cards: '&uuid, imageId, order, name, needsEnrichment, needs_token, linkedFrontId, linkedBackId, projectId',
      images: '&id, refCount, displayDpi, displayBleedWidth, exportDpi, exportBleedWidth',
      cardbacks: '&id',
      settings: '&id',
      imageCache: '&url, cachedAt',
      cardMetadataCache: 'id, name, set, number, cachedAt',
      effectCache: '&key, cachedAt',
      mpcSearchCache: '&[query+cardType], cachedAt',
      projects: '&id, shareId, lastOpenedAt',
      userPreferences: '&id',
      user_images: '&hash, displayName, isFavorite, createdAt',
      scryfallSetsCache: '&key, cachedAt',
    }).upgrade(async tx => {
      await tx.table('cardbacks')
        .filter(cb => !cb.source)
        .modify({ source: ImageSource.Cardback });

      await tx.table('images')
        .filter(img => !img.source)
        .modify(img => {
          if (img.id.startsWith('http://') || img.id.startsWith('https://')) {
            img.source = ImageSource.Scryfall;
          } else if (img.id.startsWith('mpc-')) {
            img.source = ImageSource.MPC;
          } else {
            // The rest are hashes or UUIDs of uploads
            img.source = ImageSource.UploadLibrary;
          }
        });

      await tx.table('cards')
        .filter(card => !card.source)
        .modify(card => {
          if (card.isUserUpload) {
            card.source = ImageSource.UploadLibrary;
          } else if (card.imageId) {
            if (card.imageId.startsWith('http://') || card.imageId.startsWith('https://')) {
              card.source = ImageSource.Scryfall;
            } else if (card.imageId.startsWith('mpc-')) {
              card.source = ImageSource.MPC;
            } else if (card.imageId.startsWith('cardback_')) {
              card.source = ImageSource.Cardback;
            }
          }
        });
    });

    // Version 23: scryfallCache table
    this.version(23).stores({
      cards: '&uuid, imageId, order, name, needsEnrichment, needs_token, linkedFrontId, linkedBackId, projectId',
      images: '&id, refCount, displayDpi, displayBleedWidth, exportDpi, exportBleedWidth',
      cardbacks: '&id',
      settings: '&id',
      imageCache: '&url, cachedAt',
      cardMetadataCache: 'id, name, set, number, cachedAt',
      effectCache: '&key, cachedAt',
      mpcSearchCache: '&[query+cardType], cachedAt',
      projects: '&id, shareId, lastOpenedAt',
      userPreferences: '&id',
      user_images: '&hash, displayName, isFavorite, createdAt',
      scryfallSetsCache: '&key, cachedAt',
      scryfallCache: '&key, expiresAt',
    });

    // Version 24: printerProfiles table; the "duplex" export mode becomes the twoSidedPrinting switch
    this.version(24).stores({
      cards: '&uuid, imageId, order, name, needsEnrichment, needs_token, linkedFrontId, linkedBackId, projectId',
      images: '&id, refCount, displayDpi, displayBleedWidth, exportDpi, exportBleedWidth',
      cardbacks: '&id',
      settings: '&id',
      imageCache: '&url, cachedAt',
      cardMetadataCache: 'id, name, set, number, cachedAt',
      effectCache: '&key, cachedAt',
      mpcSearchCache: '&[query+cardType], cachedAt',
      projects: '&id, shareId, lastOpenedAt',
      userPreferences: '&id',
      user_images: '&hash, displayName, isFavorite, createdAt',
      scryfallSetsCache: '&key, cachedAt',
      scryfallCache: '&key, expiresAt',
      printerProfiles: '&id, name, updatedAt',
    }).upgrade(async tx => {
      const migrate = (settings: unknown) => {
        if (!settings || typeof settings !== 'object') return false;
        const s = settings as Record<string, unknown>;
        if (s.exportMode !== 'duplex') return false;
        s.exportMode = 'fronts';
        s.twoSidedPrinting = true;
        return true;
      };
      await tx.table('projects').toCollection().modify((project: { settings?: unknown }) => {
        migrate(project.settings);
      });
      await tx.table('userPreferences').toCollection().modify((prefs: { settings?: unknown }) => {
        migrate(prefs.settings);
      });
    });

    // Version 25: catalogues and catalogueParts tables. Tables not listed stay as they are.
    this.version(25).stores({
      catalogues: '&game',
      catalogueParts: '&[game+copy+part]',
    });
  }
}

// Bump when adding required metadata fields
export const METADATA_CACHE_VERSION = 3;

export type JsonObject = { [key: string]: Json };

export interface CachedMetadata {
  id: string;
  name: string;
  set: string; // or empty
  number: string; // or empty
  data: JsonObject & { prints?: PrintInfo[] };
  cachedAt: number; // last access
  size: number; // bytes, estimated
  cacheVersion?: number;
  /** The game whose catalogue answered: two games can have a card of the same name */
  game?: string;
}

export interface MpcSearchCacheEntry {
  query: string; // lowercase, normalized
  cardType: 'CARD' | 'CARDBACK' | 'TOKEN';
  cards: unknown[]; // MpcAutofillCard[]; unknown avoids a circular import
  cachedAt: number;
}

export interface ScryfallCacheEntry {
  key: string; // method + URL (+ body)
  data: unknown;
  cachedAt: number;
  /** When the entry is removed */
  expiresAt: number;
  /** When the answer stops counting as current, if before its removal (games/shared/pacedClient.ts); absent: expiresAt */
  freshUntil?: number;
}

export interface ScryfallSetsCacheEntry {
  key: 'sets';
  sets: unknown[]; // ScryfallSet[]
  cachedAt: number; // when last checked or updated
  dataHash: string; // hash of the set codes
}

export const db = new DeckcutDexie();

// Reports "storage is full" from any write
db.use(storageFullMiddleware);
