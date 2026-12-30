import logoSvg from "@/assets/logo.svg";
import { Button } from "flowbite-react";
import { ChevronDown, ChevronRight, Star, RefreshCw } from "lucide-react";
import { CardGrid } from "./CardGrid";
import { CardArtFilterBar } from "./CardArtFilterBar/CardArtFilterBar";
import { CardImageSvg } from "./CardImageSvg";
import { CataloguePicture } from "./CataloguePicture";
import { tellApart, type TileWords } from "./tellApart";

import { useCatalogueSearch } from "@/hooks/useCatalogueSearch";
import { useCataloguePrintings, type AskedCard } from "@/hooks/useCataloguePrintings";
import { useCatalogueSets } from "@/hooks/useCatalogueSets";
import { useMpcSearch } from "@/hooks/useMpcSearch";
import { useSettingsStore } from "@/store";

import {
  type MpcAutofillCard,
  getMpcAutofillImageUrl,
  extractMpcIdentifierFromImageId,
} from "@/helpers/mpcAutofillApi";
import { useUserPreferencesStore } from "@/store";
import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import {
  getUploadLibraryItems,
  type UploadLibraryItem,
} from "@/helpers/uploadLibrary";
import { ImageSource } from '@/types';
import { UploadLibraryGrid } from '../Upload/UploadLibraryGrid';
import { cardAspectRatioCss, useCardSize } from "@/hooks/useCardSize";
import { BUILT_IN_BLEED_MM } from "@/helpers/cardSize";
import { gameModule } from "@/games/registry";
import { projectGameOf } from "@/games/legacy";
import { CATALOGUE_TAB, SECOND_TAB, type ArtTab } from "@/games/artTabs";
import { failureMessage } from "@/games/shared/failures";
import { pictureOf } from "@/games/shared/transfer";
import { byDeclaredOrder, matchesChosen, ownValuesOf } from "@/helpers/sortAndFilterUtils";
import type { GameId, GameModule, Printing, SetInfo } from "@/games/types";
import { tileFocusClass } from "@/hooks/useRovingTiles";
import { chooseStrings } from "../ArtworkModal/strings";
import type { UserPreferences } from "@/db";
/**
 * The id of the picture listed first: the one selected when the source became active, the query changed
 * or the first data arrived. A later selection does not change it, so tiles do not move under the pointer.
 */
function useStableSortKey<T>(
  isActive: boolean,
  query: string,
  selectedId: string | undefined,
  dataSignature: T // compared by reference, to detect new data
) {
  const sortKeyRef = useRef<string | undefined>(isActive ? selectedId : undefined);
  const lastQueryRef = useRef(query);
  const lastActiveRef = useRef(isActive);
  const lastDataRef = useRef(dataSignature);

  if (query !== lastQueryRef.current) {
    lastQueryRef.current = query;
    if (isActive) {
      sortKeyRef.current = selectedId;
    }
  }

  if (isActive && !lastActiveRef.current) {
    sortKeyRef.current = selectedId;
  }
  lastActiveRef.current = isActive;

  if (dataSignature !== lastDataRef.current) {
    lastDataRef.current = dataSignature;
    if (isActive && sortKeyRef.current === undefined && selectedId) {
      sortKeyRef.current = selectedId;
    }
  }

  if (!isActive) {
    sortKeyRef.current = undefined;
  }

  return sortKeyRef.current;
}

type ArtSource = ArtTab | "upload-library";

export interface CardArtContentProps {
  artSource: ArtSource;
  query: string;
  /** Tile zoom multiplier */
  cardSize?: number;
  onSelectCard: (
    cardName: string,
    imageUrl?: string,
    specificPrint?: { set: string; number: string; ref?: string }
  ) => void;
  /** When given, called instead of onSelectCard for the catalogue's tiles, with the face that was shown */
  onSelectPrinting?: (print: Printing, face: 0 | 1) => void;
  onSwitchSource?: () => void;
  onUploadLibraryItemSelect?: (upload: UploadLibraryItem) => void;

  /** 'prints' lists the pictures of one card, whose name is the query */
  mode?: "search" | "prints";

  /** The picture's address in the catalogue's tab, the proxied one in the second source's */
  selectedArtId?: string;
  /** Processed picture of the selected card (catalogue only) */
  processedDisplayUrl?: string | null;
  /** The face being edited: uploads list the pictures that fit it */
  selectedFace?: "front" | "back";
  /** Which face of a two-faced card's printings is listed (prints mode only) */
  face?: 0 | 1;
  /** Tells apart cards that share a name (prints mode only) */
  card?: AskedCard;
  /** Search on every query change (second source only) */
  autoSearch?: boolean;
  filtersCollapsed?: boolean;
  onFilterCountChange?: (count: number) => void;
  /** When given, called instead of onSelectCard for the second source's tiles */
  onSelectMpcCard?: (card: MpcAutofillCard) => void;

  containerClassStyle?: string;
  /** The tab is visible; the selected picture is moved to the front when it becomes so */
  isActive?: boolean;
  /** Used to detect tokens in the second source's search */
  cardTypeLine?: string;
  /** Defaults to the project's game */
  game?: GameId;
}

const EMPTY_ARRAY: string[] = [];
const NO_PREFERENCES: NonNullable<NonNullable<UserPreferences["tcgPreferences"]>[string]> = {};
const NO_PRINTS: Printing[] = [];
const NO_SETS: ReadonlySet<string> = new Set();

interface PrintEntry {
  print: Printing;
  face: 0 | 1;
  url: string;
}

/** Accessible name of a tile: face, set and number, and what tells it from the card's other printings. */
function printingLabel(print: Printing, face: 0 | 1, setsById: ReadonlyMap<string, SetInfo>, words?: TileWords): string {
  const set = setsById.get(print.set)?.name ?? print.setName ?? print.set.toUpperCase();
  return [print.faces?.[face]?.name ?? print.name, [set, print.number].filter(Boolean).join(" "), words?.version, words?.id].filter(Boolean).join(", ");
}

function PrintingCaption({ words }: { words: TileWords }) {
  return (
    <div aria-hidden="true" className="mt-1.5 px-1 text-center text-xs text-balance text-gray-500 dark:text-gray-400" data-testid="tile-caption">
      <div>{words.place}</div>
      {words.version && <div className="text-gray-700 dark:text-gray-200">{words.version}</div>}
    </div>
  );
}

/**
 * The contents of one tab of the art window: a game's catalogue, its second source or the user's uploads.
 * Searches, filters, sorts and names come from the game's module.
 */
export function CardArtContent({
  artSource,
  query,
  cardSize = 1.0,
  onSelectCard,
  onSelectPrinting,
  onSwitchSource,
  mode = "search",
  selectedArtId,
  processedDisplayUrl,
  selectedFace,
  face = 0,
  card,
  autoSearch = true,
  filtersCollapsed = false,
  onFilterCountChange,
  onSelectMpcCard,
  onUploadLibraryItemSelect,
  containerClassStyle,
  isActive,
  cardTypeLine,
  game,
}: CardArtContentProps) {
  const stripQuery = useCallback((url?: string) => url?.split("?")[0], []);
  const [uploadLibraryItems, setUploadLibraryItems] = useState<UploadLibraryItem[]>([]);

  useEffect(() => {
    if (artSource === ImageSource.UploadLibrary) {
      getUploadLibraryItems().then(setUploadLibraryItems);
    }
  }, [artSource]);

  const refreshUploadLibraryItems = useCallback(async () => {
    const items = await getUploadLibraryItems();
    setUploadLibraryItems(items);
  }, []);

  const handleUploadLibraryItemSelect = useCallback((item: UploadLibraryItem) => {
    if (onUploadLibraryItemSelect) {
      onUploadLibraryItemSelect(item);
    } else {
      onSelectCard(item.displayName || item.canonicalCardName || "Upload", item.imageUrl);
    }
  }, [onUploadLibraryItemSelect, onSelectCard]);

  const projectGame = useSettingsStore((s) => projectGameOf(s));
  const gameId = game ?? projectGame;
  const module = gameModule(gameId);
  const catalogueSource = module.sources[0];
  const namesAreShared = module.catalogue?.sharedNames === "ask";
  const secondSource = module.sources.length > 1 ? module.sources[1] : undefined;
  const isCatalogue = artSource === CATALOGUE_TAB;
  const isSecond = artSource === SECOND_TAB;

  const tcgPrefs = useUserPreferencesStore((s) => s.preferences?.tcgPreferences?.[gameId]) ?? NO_PREFERENCES;
  const favoriteSets = tcgPrefs.favoriteSets || EMPTY_ARRAY;
  const toggleFavoriteSet = useUserPreferencesStore((s) => s.toggleFavoriteTcgSet);

  // Choices sent with the search; the other facets narrow the results already loaded
  const searchFacets = useMemo(
    () => (catalogueSource?.filters ?? []).filter((facet) => facet.control === "choice" && facet.scope === "search"),
    [catalogueSource]
  );
  const [choices, setChoices] = useState<Record<string, string>>({});
  const rememberedChoice = tcgPrefs.favoriteSearchMode;
  const choiceInitializedRef = useRef(false);
  useEffect(() => {
    const facet = searchFacets.find((f) => f.remembered);
    if (
      !choiceInitializedRef.current &&
      facet &&
      rememberedChoice !== undefined &&
      rememberedChoice !== null
    ) {
      setChoices((prev) => ({ ...prev, [facet.id]: rememberedChoice }));
      choiceInitializedRef.current = true;
    }
  }, [rememberedChoice, searchFacets]);
  const searchChoices = useMemo(
    () => Object.fromEntries(searchFacets.map((facet) => [facet.id, choices[facet.id] ?? facet.initial ?? ""])),
    [searchFacets, choices]
  );

  // Both by facet id
  const [switches, setSwitches] = useState<Record<string, boolean>>({});

  const [pickedValues, setPickedValues] = useState<Record<string, readonly string[]>>({});
  const valueFacets = useMemo(() => (catalogueSource?.filters ?? []).filter((facet) => facet.control === "chips"), [catalogueSource]);
  const chosenValues = useMemo(
    () => valueFacets.map((filter) => ({ filter, chosen: pickedValues[filter.id] ?? [] })).filter(({ chosen }) => chosen.length > 0),
    [valueFacets, pickedValues]
  );
  const chosenValueCount = chosenValues.reduce((count, { chosen }) => count + chosen.length, 0);

  const [setFilters, setSetFilters] = useState<Set<string>>(
    new Set()
  );

  // Preferences load after mount: favourites are applied once, when they arrive
  const hasInitializedSetFilters = useRef(false);
  useEffect(() => {
    if (
      !hasInitializedSetFilters.current &&
      favoriteSets.length > 0
    ) {
      setSetFilters(new Set(favoriteSets));
      hasInitializedSetFilters.current = true;
    }
  }, [favoriteSets]);

  const searchData = useCatalogueSearch(gameId, query, {
    autoSearch: isCatalogue && mode === "search" && !!query.trim(),
    choices: searchChoices,
  });
  const printsData = useCataloguePrintings(gameId, query, isCatalogue && mode === "prints", card);
  // A choice between cards that share a name is shown whole: favourite sets must not hide the right one
  const isChoice = mode === "prints" && !!printsData.choice;
  const setsInUse = isChoice ? NO_SETS : setFilters;
  const barSource = useMemo(
    () => (isChoice && catalogueSource ? { ...catalogueSource, filters: catalogueSource.filters.filter((facet) => facet.control !== "set-list") } : catalogueSource),
    [isChoice, catalogueSource]
  );

  const selectedMpcId = useMemo(() => {
    if (!selectedArtId) return undefined;
    return extractMpcIdentifierFromImageId(selectedArtId) ?? undefined;
  }, [selectedArtId]);
  const mpcData = useMpcSearch(isSecond && secondSource ? query : "", {
    autoSearch,
    cardData: cardTypeLine ? { type_line: cardTypeLine } : undefined,
    sourceName: secondSource?.name,
    // In prints mode, never show another card's pictures while loading
    keepPrevious: mode === "search",
  });

  const printEntries = useMemo(() => {
    const entries: PrintEntry[] = [];
    for (const print of printsData.prints) {
      if (face === 1 && (print.faces?.length ?? 0) < 2) continue;
      const url = pictureOf(module, print, "full", face);
      if (url) entries.push({ print, face, url });
    }
    return entries;
  }, [printsData.prints, face, module]);

  // From the unfiltered list, so captions do not change with the filters
  const tileWords = useMemo(() => tellApart(mode === "prints" ? printsData.prints : searchData.prints), [mode, printsData.prints, searchData.prints]);

  // The face is part of the key: each face is a list of its own, with its own picture first
  const catalogueSortKey = useStableSortKey(
    !!isActive && isCatalogue,
    `${face}|${query}`,
    selectedArtId,
    printEntries
  );

  const mpcSortKey = useStableSortKey(
    !!isActive && isSecond,
    query,
    selectedMpcId,
    mpcData.filteredCards
  );

  // Unlike the sort keys, the selection ring follows the current selection
  const highlightSelectedArtId = selectedArtId;
  const highlightSelectedMpcId = selectedMpcId;

  const { sets: catalogueSets, byId: setsById, isLoading: setsLoading } = useCatalogueSets(gameId, isCatalogue);

  // Every set while the query is empty, otherwise those in the results
  const availableSets = useMemo(() => {
    if (!query.trim() && isCatalogue && mode === "search") {
      return new Set(setsById.keys());
    }

    const sets = new Set<string>();
    const sourceList = mode === "prints" ? printsData.prints : searchData.prints;
    sourceList.forEach((print) => {
      if (print.set) sets.add(print.set);
    });
    return sets;
  }, [
    query,
    isCatalogue,
    mode,
    setsById,
    searchData.prints,
    printsData.prints,
  ]);

  // Includes chosen values that the results do not have, so they can be cleared
  const facetValues = useMemo(() => {
    const prints = mode === "prints" ? printsData.prints : searchData.prints;
    return Object.fromEntries(valueFacets.map((facet) => [
      facet.id,
      [...new Set([...prints.flatMap((print) => ownValuesOf(print, facet)), ...(pickedValues[facet.id] ?? [])])].sort(byDeclaredOrder(facet)),
    ]));
  }, [mode, printsData.prints, searchData.prints, valueFacets, pickedValues]);

  const sorts = catalogueSource?.sorts ?? [];
  const rememberedSort = tcgPrefs.favoriteSort;
  const [sortBy, setSortBy] = useState<string>(sorts[0]?.id ?? "name");

  useEffect(() => {
    if (rememberedSort && sorts.some((sort) => sort.id === rememberedSort)) {
      setSortBy(rememberedSort);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rememberedSort]);

  const [sortDir, setSortDir] = useState<"asc" | "desc">(
    sorts[0]?.firstDirection ?? "asc"
  );
  const sortsByDate = sorts.find((sort) => sort.id === sortBy)?.field === "released";
  const [groupBySet, setGroupBySet] = useState(false);

  // Applied once, not on every preference change
  const rememberedGroupBySet = tcgPrefs.favoriteGroupBySet;
  const groupBySetInitializedRef = useRef(false);
  useEffect(() => {
    if (
      !groupBySetInitializedRef.current &&
      rememberedGroupBySet !== undefined
    ) {
      setGroupBySet(rememberedGroupBySet);
      groupBySetInitializedRef.current = true;
    }
  }, [rememberedGroupBySet]);

  const [collapsedSets, setCollapsedSets] = useState<Set<string>>(new Set());
  const [allSetsCollapsed, setAllSetsCollapsed] = useState(false);

  const filteredSearch = useMemo(() => {
    if (mode === "search" && isCatalogue && !query.trim())
      return NO_PRINTS;

    let prints = searchData.prints;

    if (setFilters.size > 0) {
      prints = prints.filter((p) => p.set && setFilters.has(p.set));
    }
    if (chosenValues.length > 0) prints = prints.filter((p) => matchesChosen(p, chosenValues));

    if (query.trim()) {
      for (const facet of catalogueSource?.filters ?? []) {
        const keeps = facet.keeps;
        if (facet.control === "toggle" && keeps && switches[facet.id]) {
          prints = prints.filter((p) => keeps(p, query));
        }
      }
    }

    if (prints.length > 0) {
      return [...prints].sort((a, b) => {
        let comparison = 0;
        if (sortsByDate) {
          const dateA = a.released ? new Date(a.released).getTime() : 0;
          const dateB = b.released ? new Date(b.released).getTime() : 0;
          comparison = dateA - dateB;
        } else {
          comparison = a.name.localeCompare(b.name);
        }
        return sortDir === "asc" ? comparison : -comparison;
      });
    }

    return prints;
  }, [
    searchData.prints,
    setFilters,
    chosenValues,
    sortsByDate,
    sortDir,
    switches,
    catalogueSource,
    query,
    isCatalogue,
    mode,
  ]);

  const filteredPrints = useMemo(() => {
    let entries = printEntries;
    if (setsInUse.size > 0) {
      entries = printEntries.filter((e) => e.print.set && setsInUse.has(e.print.set));
    }
    if (chosenValues.length > 0) entries = entries.filter((e) => matchesChosen(e.print, chosenValues));
    for (const facet of catalogueSource?.filters ?? []) {
      const keeps = facet.keeps;
      if (facet.control === "toggle" && keeps && switches[facet.id]) {
        entries = entries.filter((e) => keeps(e.print, query));
      }
    }

    return [...entries].sort((a, b) => {
      if (catalogueSortKey) {
        const aSelected =
          stripQuery(a.url) === stripQuery(catalogueSortKey);
        const bSelected =
          stripQuery(b.url) === stripQuery(catalogueSortKey);
        if (aSelected && !bSelected) return -1;
        if (!aSelected && bSelected) return 1;
      }

      let comparison = 0;

      if (sortsByDate) {
        const dateA = setsById.get(a.print.set)?.released || "";
        const dateB = setsById.get(b.print.set)?.released || "";

        const timeA = dateA ? new Date(dateA).getTime() : 0;
        const timeB = dateB ? new Date(dateB).getTime() : 0;
        comparison = timeA - timeB;
      } else {
        // Printings of one card share its name: order by set code instead
        comparison = (a.print.set || "").localeCompare(b.print.set || "");
      }

      return sortDir === "asc" ? comparison : -comparison;
    });
  }, [
    printEntries,
    setsInUse,
    chosenValues,
    switches,
    catalogueSource,
    query,
    sortsByDate,
    sortDir,
    setsById,
    catalogueSortKey,
    stripQuery,
  ]);

  const sortedMpcCards = useMemo(() => {
    const cards = mpcData.filteredCards;
    if (mpcSortKey && cards.length > 0) {
      const idx = cards.findIndex((c) => c.identifier === mpcSortKey);
      if (idx > 0) {
        const result = [...cards];
        const [card] = result.splice(idx, 1);
        result.unshift(card);
        return result;
      }
    }
    return cards;
  }, [mpcData.filteredCards, mpcSortKey]);

  useEffect(() => {
    if (isSecond && onFilterCountChange) {
      onFilterCountChange(mpcData.activeFilterCount);
    } else if (isCatalogue && onFilterCountChange) {
      onFilterCountChange(setsInUse.size + chosenValueCount);
    }
  }, [
    isSecond,
    isCatalogue,
    onFilterCountChange,
    mpcData.activeFilterCount,
    setsInUse.size,
    chosenValueCount,
  ]);

  // An empty list from a name search counts as not searched: the window then invites a search
  const printsSearched = module.catalogue?.cardPictures === "name-search"
    ? printsData.prints.length > 0
    : printsData.hasSearched;
  const hasSearched =
    artSource === "upload-library"
      ? true
      : isCatalogue
        ? mode === "prints"
          ? printsSearched
          : searchData.hasSearched
        : mpcData.hasSearched;
  const hasResults =
    artSource === "upload-library" ||
    (isSecond && mpcData.filteredCards.length > 0) ||
    (isCatalogue &&
      (mode === "prints"
        ? filteredPrints.length > 0
        : filteredSearch.length > 0));

  // While allSourcesCollapsed is true, this set holds the expanded sources instead
  const [collapsedSources, setCollapsedSources] = useState<Set<string>>(
    new Set()
  );
  const [allSourcesCollapsed, setAllSourcesCollapsed] = useState(false);

  const [mpcGroupBySource, setMpcGroupBySource] = useState(false);

  const userMpcGroupBySource = useUserPreferencesStore(
    (state) => state.preferences?.favoriteMpcGroupBySource
  );
  const mpcGroupBySourceInitializedRef = useRef(false);
  useEffect(() => {
    if (
      !mpcGroupBySourceInitializedRef.current &&
      userMpcGroupBySource !== undefined
    ) {
      setMpcGroupBySource(userMpcGroupBySource);
      mpcGroupBySourceInitializedRef.current = true;
    }
  }, [userMpcGroupBySource]);

  const favoriteMpcSources = useUserPreferencesStore(
    (s) => s.preferences?.favoriteMpcSources || EMPTY_ARRAY
  );
  const toggleFavoriteMpcSource = useUserPreferencesStore(
    (s) => s.toggleFavoriteMpcSource
  );

  // Updated only when the grouping or the query changes, so starring a source does not reorder the groups
  const stableFavoriteSourcesRef = useRef<string[]>([]);
  const lastQueryRef = useRef(query);
  const lastGroupBySetRef = useRef(groupBySet);
  const lastMpcSortByRef = useRef(mpcGroupBySource);

  useEffect(() => {
    const queryChanged = query !== lastQueryRef.current;
    const groupingChanged = groupBySet !== lastGroupBySetRef.current;
    const mpcGroupingChanged = mpcGroupBySource !== lastMpcSortByRef.current;

    if (queryChanged || groupingChanged || mpcGroupingChanged) {
      stableFavoriteSourcesRef.current = [...favoriteMpcSources];
      lastQueryRef.current = query;
      lastGroupBySetRef.current = groupBySet;
      lastMpcSortByRef.current = mpcGroupBySource;
    }
  }, [
    query,
    groupBySet,
    mpcGroupBySource,
    favoriteMpcSources,
  ]);

  useEffect(() => {
    stableFavoriteSourcesRef.current = [...favoriteMpcSources];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isSourceCollapsed = useCallback(
    (sourceName: string) => {
      if (allSourcesCollapsed) {
        return !collapsedSources.has(sourceName);
      }
      return collapsedSources.has(sourceName);
    },
    [allSourcesCollapsed, collapsedSources]
  );

  const toggleSourceCollapse = useCallback((sourceName: string) => {
    setCollapsedSources((prev) => {
      const next = new Set(prev);
      if (next.has(sourceName)) {
        next.delete(sourceName);
      } else {
        next.add(sourceName);
      }
      return next;
    });
  }, []);

  const handleMpcCardSelect = (card: MpcAutofillCard) => {
    if (onSelectMpcCard) {
      onSelectMpcCard(card);
    } else {
      const primaryUrl = getMpcAutofillImageUrl(card.identifier);
      onSelectCard(card.name, primaryUrl);
    }
  };

  const tileCard = useCardSize();
  const tileAspect = cardAspectRatioCss(tileCard);
  const tileRadius = `${tileCard.cornerRadiusMm}mm`;
  // The second source's pictures are print-ready, with 1/8 inch of bleed on each side
  const builtInBleed = {
    amountMm: BUILT_IN_BLEED_MM,
    sourceWidthMm: tileCard.widthMm + 2 * BUILT_IN_BLEED_MM,
    sourceHeightMm: tileCard.heightMm + 2 * BUILT_IN_BLEED_MM,
  };

  const renderSearchTile = (print: Printing, index: number) => {
    return (
      <CatalogueSearchTile
        key={`${print.name}-${print.ref.id}-${index}`}
        module={module}
        print={print}
        index={index}
        highlightSelectedArtId={highlightSelectedArtId ?? null}
        processedDisplayUrl={processedDisplayUrl ?? null}
        onSelectCard={onSelectCard}
        onSelectPrinting={onSelectPrinting}
        stripQuery={stripQuery}
        query={query}
        cardSize={cardSize}
        setsById={setsById}
        words={tileWords.get(print)}
      />
    );
  };

  const renderPrint = (entry: PrintEntry, index: number) => {
    const { print } = entry;
    const words = tileWords.get(print);
    const isSelected =
      stripQuery(highlightSelectedArtId) === stripQuery(entry.url);

    return (
      <div
        key={`${print.set}-${print.number}-${print.faces?.[entry.face]?.name || print.name || ""}-${index}`}
        className={`relative group cursor-pointer ${tileFocusClass}`}
        style={{ borderRadius: tileRadius }}
        data-testid="artwork-card"
        data-tile=""
        role="button"
        tabIndex={-1}
        aria-pressed={isSelected}
        aria-label={printingLabel(print, entry.face, setsById, words)}
        onClick={() => {
          if (onSelectPrinting) onSelectPrinting(print, entry.face);
          else onSelectCard(query, entry.url);
        }}
      >
        <div className="relative">
          <div
            className="relative w-full overflow-hidden"
            style={{ aspectRatio: tileAspect }}
          >
            <CataloguePicture
              module={module}
              print={print}
              face={entry.face}
              preparedUrl={isSelected ? processedDisplayUrl : undefined}
              id={`print-${index}`}
              cardSize={cardSize}
            />
          </div>
          {isSelected && (
            <div className="absolute inset-0 ring-4 ring-green-500 pointer-events-none" style={{ borderRadius: tileRadius }} />
          )}
        </div>
        {words && <PrintingCaption words={words} />}
      </div>
    );
  };

  const renderMpcCard = (card: MpcAutofillCard, index: number) => {
    const isSelected = highlightSelectedMpcId === card.identifier;
    const primaryUrl = getMpcAutofillImageUrl(card.identifier, "small");
    const fallbackUrl = card.smallThumbnailUrl || "";

    return (
      <div
        key={`mpc-${index}`}
        className={`relative group cursor-pointer ${tileFocusClass}`}
        style={{ borderRadius: tileRadius }}
        data-testid="artwork-card"
        data-tile=""
        role="button"
        tabIndex={-1}
        aria-pressed={isSelected}
        aria-label={`${card.name}, ${card.dpi} DPI, ${card.sourceName}`}
        onClick={() => handleMpcCardSelect(card)}
      >
        <div
          className="relative w-full overflow-hidden"
          style={{ aspectRatio: tileAspect }}
        >
          <CardImageSvg
            url={primaryUrl}
            fallbackUrl={fallbackUrl}
            id={card.identifier}
            bleed={builtInBleed}
            rounded={true}
          />
        </div>
        {isSelected && (
          <div className="absolute inset-0 ring-4 ring-green-500 pointer-events-none" style={{ borderRadius: tileRadius }} />
        )}
        <div
          className={`absolute top-2 right-2 text-white text-xs px-2 py-1 rounded transition-all z-30 cursor-pointer hover:scale-105 active:scale-95 ${mpcData.filters.minDpi > 0 && card.dpi >= mpcData.filters.minDpi
            ? "bg-blue-600 hover:bg-blue-500"
            : "bg-black/70 hover:bg-black/90"
            }`}
          onClick={(e) => {
            e.stopPropagation();
            mpcData.toggleDpi(card.dpi);
          }}
          title="Set as minimum DPI"
        >
          {card.dpi} DPI
        </div>
        <div className="absolute bottom-0 left-0 right-0 bg-linear-to-t from-black/80 to-transparent p-2 z-30 transition-opacity opacity-0 group-hover:opacity-100" style={{ borderBottomLeftRadius: tileRadius, borderBottomRightRadius: tileRadius }}>
          <div
            className={`text-[10px] truncate max-w-full px-2 py-0.5 rounded transition-all inline-block mb-1 cursor-pointer hover:scale-105 active:scale-95 ${mpcData.filters.sourceFilters.has(card.sourceName)
              ? "bg-blue-600 text-white hover:bg-blue-500"
              : "bg-black/60 text-white hover:bg-black/80"
              }`}
            onClick={(e) => {
              e.stopPropagation();
              mpcData.toggleSource(card.sourceName);
            }}
            title="Add source to filter"
          >
            {card.sourceName}
          </div>
          {card.tags && card.tags.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1">
              {card.tags.slice(0, 3).map((tag) => (
                <span
                  key={tag}
                  className={`text-white text-[10px] px-1.5 py-0.5 rounded transition-all cursor-pointer hover:scale-105 active:scale-95 ${mpcData.filters.tagFilters.has(tag)
                    ? "bg-blue-600 hover:bg-blue-500"
                    : "bg-white/20 hover:bg-white/40"
                    }`}
                  onClick={(e) => {
                    e.stopPropagation();
                    mpcData.toggleTag(tag);
                  }}
                  title="Add tag to filter"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  const searchHint = module.catalogue?.searchHint;
  const emptyMessage =
    artSource === "upload-library" ? (
      <>No uploads yet. Upload images to build your library.</>
    ) : isCatalogue ? (
      <>
        Search for a card to preview.
        {searchHint && (
          <>
            <br />
            {searchHint.map((part, index) =>
              typeof part === "string" ? (
                part
              ) : (
                <a
                  key={index}
                  href={part.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline text-blue-500"
                >
                  {part.label}
                </a>
              )
            )}
          </>
        )}
      </>
    ) : (
      <>
        Search for a card to find custom art.
        {secondSource && (
          <>
            <br />
            Results from{" "}
            <a
              href={secondSource.site}
              target="_blank"
              rel="noopener noreferrer"
              className="underline text-blue-500"
            >
              {secondSource.name}
            </a>
            .
          </>
        )}
      </>
    );
  // A failed request is reported as such, not as "No cards found"
  const searchFailure = isCatalogue && mode === "search" ? searchData.error : null;
  const listFailure = isCatalogue && mode === "prints" && namesAreShared ? printsData.problem ?? (card?.waits ? chooseStrings.nothing : null) : null;
  // Printings exist but the source has no picture for any: not an effect of the filters
  const hasNoPictures = isCatalogue && mode === "prints" && face === 0 && printsData.prints.length > 0 && printEntries.length === 0;
  const noPictures = hasNoPictures ? failureMessage("no-picture", catalogueSource.name) : null;
  const noResultsMessage =
    searchFailure ?? listFailure ?? noPictures ?? (isCatalogue
      ? "No cards found."
      : `No ${secondSource?.shortName ?? secondSource?.name ?? ""} art found for "${query}"`);

  // Before filtering, with the query that the loaded results answer
  const catalogueTotal = mode === "prints" ? printsData.prints.length : searchData.prints.length;
  const catalogueAsked = mode === "prints" ? query : searchData.answered ?? query;
  const hasResultsButFiltered =
    (isSecond &&
      mpcData.cards.length > 0 &&
      mpcData.filteredCards.length === 0) ||
    (isCatalogue &&
      (mode === "prints"
        ? printsData.prints.length > 0 &&
        !hasNoPictures &&
        filteredPrints.length === 0
        : searchData.prints.length > 0 &&
        filteredSearch.length === 0 &&
        !!query.trim()));
  const filteredOutMessage =
    isSecond
      ? `"${query}" had ${mpcData.cards.length} result${mpcData.cards.length > 1 ? "s" : ""}, but current filters return none.`
      : `"${catalogueAsked}" had ${catalogueTotal} result${catalogueTotal !== 1 ? "s" : ""}, but current filters return none.`;

  const toggleSetCollapse = (setCode: string) => {
    setCollapsedSets((prev) => {
      const next = new Set(prev);
      if (next.has(setCode)) next.delete(setCode);
      else next.add(setCode);
      return next;
    });
  };

  return (
    <div
      className={`${containerClassStyle || "h-full min-h-0"} flex flex-col flex-1 w-full`}
    >
      <div className="flex-1 overflow-y-auto overflow-x-hidden relative scrollbar-thin scrollbar-thumb-gray-300 dark:scrollbar-thumb-gray-600 scrollbar-track-transparent flex flex-col min-h-0">
        <div className="px-6 flex flex-col gap-4 w-full flex-1">
          {isSecond && !filtersCollapsed && (
            <CardArtFilterBar
              filters={mpcData.filters}
              cards={mpcData.cards}
              filteredCards={mpcData.filteredCards}
              groupedBySource={mpcData.groupedBySource}
              setMinDpi={mpcData.setMinDpi}
              setSortBy={mpcData.setSortBy}
              setSortDir={mpcData.setSortDir}
              toggleSource={mpcData.toggleSource}
              toggleTag={mpcData.toggleTag}
              clearFilters={mpcData.clearFilters}
              setSourceFilters={mpcData.setSourceFilters}
              setTagFilters={mpcData.setTagFilters}
              collapsedSources={collapsedSources}
              setCollapsedSources={setCollapsedSources}
              allSourcesCollapsed={allSourcesCollapsed}
              setAllSourcesCollapsed={setAllSourcesCollapsed}
              groupBySource={mpcGroupBySource}
              onToggleGroupBySource={() => setMpcGroupBySource((prev) => !prev)}
              mode="mpc"
            />
          )}

          {isCatalogue && !filtersCollapsed && barSource && (
            <CardArtFilterBar
              mode="catalogue"
              game={gameId}
              source={barSource}
              sets={catalogueSets}
              setsLoading={setsLoading}
              availableSets={availableSets}
              selectedSets={setFilters}
              onSelectSet={setSetFilters}
              sortBy={sortBy}
              setSortBy={setSortBy}
              sortDir={sortDir}
              setSortDir={setSortDir}
              groupBySet={groupBySet}
              onToggleGroupBySet={() => setGroupBySet((prev) => !prev)}
              collapsedSets={collapsedSets}
              setCollapsedSets={setCollapsedSets}
              allSetsCollapsed={allSetsCollapsed}
              setAllSetsCollapsed={setAllSetsCollapsed}
              totalCount={
                mode === "prints"
                  ? printEntries.length
                  : query.trim()
                    ? searchData.prints.length
                    : 0
              }
              filteredCount={
                mode === "prints"
                  ? filteredPrints.length
                  : filteredSearch.length
              }
              choices={searchChoices}
              onChoose={(facetId, value) => setChoices((prev) => ({ ...prev, [facetId]: value }))}
              switches={switches}
              onSwitch={(facetId) => setSwitches((prev) => ({ ...prev, [facetId]: !prev[facetId] }))}
              facetValues={facetValues}
              pickedValues={pickedValues}
              onPickValues={(facetId, values) => setPickedValues((prev) => ({ ...prev, [facetId]: values }))}
              hideSearchChoices={mode === "prints"}
            />
          )}

          {hasResults || hasResultsButFiltered ? (
            <>
              {hasResultsButFiltered && (
                <div className="px-6 pt-6 flex flex-col items-center justify-center w-full flex-1 text-gray-400 dark:text-gray-500">
                  <p className="text-sm font-medium text-center mb-4">
                    {filteredOutMessage}
                  </p>
                  <Button
                    color="red"
                    onClick={
                      isSecond
                        ? mpcData.clearFilters
                        : () => {
                          setSetFilters(new Set());
                          setSwitches({});
                          setPickedValues({});
                        }
                    }
                    className="mb-2"
                  >
                    Clear All Filters
                  </Button>
                </div>
              )}

              <div className={!filtersCollapsed ? "" : "pt-6"}>
                {artSource === "upload-library" ? (
                  <UploadLibraryGrid
                    key={selectedFace}
                    mode={onUploadLibraryItemSelect ? 'artwork-modal' : 'search'}
                    items={uploadLibraryItems}
                    onRefresh={refreshUploadLibraryItems}
                    cardSize={cardSize}
                    query={query}
                    filtersCollapsed={filtersCollapsed}
                    selectedHash={highlightSelectedArtId ?? undefined}
                    onSelectItem={handleUploadLibraryItemSelect}
                    selectedFace={selectedFace}
                    game={gameId}
                  />
                ) : isCatalogue ? (
                  groupBySet ? (
                    <div className="flex flex-col gap-4">
                      {(() => {
                        const groups = new Map<
                          string,
                          (Printing | PrintEntry)[]
                        >();
                        const list: (Printing | PrintEntry)[] =
                          mode === "prints"
                            ? filteredPrints
                            : filteredSearch;

                        list.forEach((item) => {
                          const setCode = ("print" in item ? item.print.set : item.set) || "ukn";
                          if (!groups.has(setCode)) groups.set(setCode, []);
                          groups.get(setCode)!.push(item);
                        });

                        // Favourites first, then the chosen sort, then the set code
                        const sortedGroups = Array.from(groups.entries()).sort(
                          (a, b) => {
                            const codeA = a[0];
                            const codeB = b[0];

                            const isFavA = favoriteSets.includes(codeA);
                            const isFavB = favoriteSets.includes(codeB);

                            if (isFavA && !isFavB) return -1;
                            if (!isFavA && isFavB) return 1;

                            if (sortsByDate) {
                              const releasedA = setsById.get(codeA)?.released;
                              const releasedB = setsById.get(codeB)?.released;
                              const dateA = releasedA
                                ? new Date(releasedA).getTime()
                                : 0;
                              const dateB = releasedB
                                ? new Date(releasedB).getTime()
                                : 0;
                              const dateComparison =
                                sortDir === "asc"
                                  ? dateA - dateB
                                  : dateB - dateA;
                              if (dateComparison !== 0) return dateComparison;
                            } else {
                              const nameA = setsById.get(codeA)?.name || codeA;
                              const nameB = setsById.get(codeB)?.name || codeB;
                              const nameComparison = nameA.localeCompare(nameB);
                              return sortDir === "asc"
                                ? nameComparison
                                : -nameComparison;
                            }

                            return codeA.localeCompare(codeB);
                          }
                        );

                        return sortedGroups.map(([setCode, items]) => {
                          const setInfo = setsById.get(setCode);
                          const displayName = setInfo?.name || setCode.toUpperCase();
                          return (
                            <div
                              key={setCode}
                              className="border border-gray-200 dark:border-gray-600 rounded-lg overflow-hidden"
                            >
                              <div
                                role="button"
                                tabIndex={0}
                                onClick={() => toggleSetCollapse(setCode)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ")
                                    toggleSetCollapse(setCode);
                                }}
                                className="w-full flex items-center justify-between px-4 py-3 bg-gray-200 dark:bg-gray-800 hover:bg-gray-300 dark:hover:bg-gray-900 transition-colors cursor-pointer"
                              >
                                <div className="flex items-center gap-2">
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleFavoriteSet(gameId, setCode);
                                    }}
                                    className="p-1 hover:text-yellow-500 transition-colors"
                                    title={
                                      favoriteSets.includes(setCode)
                                        ? "Remove from favorites"
                                        : "Add to favorites"
                                    }
                                  >
                                    <Star
                                      className={`w-4 h-4 ${favoriteSets.includes(setCode) ? "fill-yellow-400 text-yellow-400" : "text-gray-400"}`}
                                    />
                                  </button>
                                  {setInfo?.icon && (
                                    <img
                                      src={setInfo.icon}
                                      alt=""
                                      className="w-5 h-5 dark:invert"
                                    />
                                  )}
                                  <span className="font-medium text-gray-900 dark:text-white">
                                    {displayName}
                                  </span>
                                  <span className="text-xs text-gray-500 ml-2">
                                    ({setCode.toUpperCase()})
                                  </span>
                                </div>
                                <span className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
                                  <span>
                                    {items.length} card
                                    {items.length !== 1 ? "s" : ""}
                                  </span>
                                  {collapsedSets.has(setCode) ? (
                                    <ChevronRight className="w-4 h-4" />
                                  ) : (
                                    <ChevronDown className="w-4 h-4" />
                                  )}
                                </span>
                              </div>
                              {!collapsedSets.has(setCode) && (
                                <div className="p-4">
                                  <CardGrid cardSize={cardSize}>
                                    {items.map((item, idx) =>
                                      "print" in item
                                        ? renderPrint(item, idx)
                                        : renderSearchTile(item, idx)
                                    )}
                                  </CardGrid>
                                </div>
                              )}
                            </div>
                          );
                        });
                      })()}
                    </div>
                  ) : (
                    <CardGrid cardSize={cardSize}>
                      {mode === "prints"
                        ? filteredPrints.map(renderPrint)
                        : filteredSearch.map(renderSearchTile)}
                    </CardGrid>
                  )
                ) : /* The second source */
                  mpcGroupBySource ? (
                    <div className="flex flex-col gap-4">
                      {(() => {
                        if (!mpcData.groupedBySource) return null;

                        // Favourites first; the rest keep their order
                        const sortedGroups = Array.from(
                          mpcData.groupedBySource.entries()
                        ).sort((a, b) => {
                          const sourceA = a[0];
                          const sourceB = b[0];
                          const aIsFav =
                            stableFavoriteSourcesRef.current.includes(sourceA);
                          const bIsFav =
                            stableFavoriteSourcesRef.current.includes(sourceB);
                          if (aIsFav && !bIsFav) return -1;
                          if (!aIsFav && bIsFav) return 1;
                          return 0;
                        });
                        return sortedGroups.map(([sourceName, cards]) => (
                          <div
                            key={sourceName}
                            className="border border-gray-200 dark:border-gray-600 rounded-lg overflow-hidden"
                          >
                            <div
                              role="button"
                              tabIndex={0}
                              onClick={() => toggleSourceCollapse(sourceName)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ")
                                  toggleSourceCollapse(sourceName);
                              }}
                              className="w-full flex items-center justify-between px-4 py-3 bg-gray-200 dark:bg-gray-800 hover:bg-gray-300 dark:hover:bg-gray-900 transition-colors cursor-pointer"
                            >
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleFavoriteMpcSource(sourceName);
                                  }}
                                  className="p-1 hover:text-yellow-500 transition-colors"
                                  title={
                                    favoriteMpcSources.includes(sourceName)
                                      ? "Remove from favorites"
                                      : "Add to favorites"
                                  }
                                >
                                  <Star
                                    className={`w-4 h-4 ${favoriteMpcSources.includes(sourceName) ? "fill-yellow-400 text-yellow-400" : "text-gray-400"}`}
                                  />
                                </button>
                                <span className="font-medium text-gray-900 dark:text-white">
                                  {sourceName}
                                </span>
                              </div>
                              <span className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
                                <span>
                                  {cards.length} card
                                  {cards.length !== 1 ? "s" : ""}
                                </span>
                                {isSourceCollapsed(sourceName) ? (
                                  <ChevronRight className="w-4 h-4" />
                                ) : (
                                  <ChevronDown className="w-4 h-4" />
                                )}
                              </span>
                            </div>
                            {!isSourceCollapsed(sourceName) && (
                              <div className="p-4">
                                <CardGrid cardSize={cardSize}>
                                  {cards.map(renderMpcCard)}
                                </CardGrid>
                              </div>
                            )}
                          </div>
                        ));
                      })()}
                    </div>
                  ) : (
                    <CardGrid cardSize={cardSize}>
                      {sortedMpcCards.map(renderMpcCard)}
                    </CardGrid>
                  )}
              </div>
            </>
          ) : (
            <div className="flex flex-col items-center justify-center w-full flex-1 text-gray-400 dark:text-gray-500">
              <img
                src={logoSvg}
                alt="Deckcut Logo"
                className="w-24 h-24 mb-4 opacity-50"
              />
              <p className="text-sm font-medium text-center mb-2">
                {hasSearched && query.trim() ? noResultsMessage : emptyMessage}
              </p>
              {onSwitchSource &&
                hasSearched &&
                query.trim() &&
                isSecond &&
                catalogueSource && (
                  <Button color="blue" onClick={onSwitchSource}>
                    Switch to {catalogueSource.name}
                  </Button>
                )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface CatalogueSearchTileProps {
  module: GameModule;
  print: Printing;
  index: number;
  highlightSelectedArtId: string | null;
  processedDisplayUrl: string | null;
  onSelectCard: CardArtContentProps["onSelectCard"];
  onSelectPrinting: CardArtContentProps["onSelectPrinting"];
  stripQuery: (url?: string) => string | undefined;
  query: string;
  cardSize: number;
  setsById: ReadonlyMap<string, SetInfo>;
  /** Absent when the picture alone tells it from the card's other printings */
  words?: TileWords;
}

function CatalogueSearchTile({
  module,
  print,
  index,
  highlightSelectedArtId,
  processedDisplayUrl,
  onSelectCard,
  onSelectPrinting,
  stripQuery,
  query,
  cardSize,
  setsById,
  words,
}: CatalogueSearchTileProps) {
  const [isFlipped, setIsFlipped] = useState(false);
  const tileCard = useCardSize();
  const tileAspect = cardAspectRatioCss(tileCard);
  const tileRadius = `${tileCard.cornerRadiusMm}mm`;

  const faces = print.faces;
  // Show the back when only its name matches the query
  useEffect(() => {
    if (!faces || faces.length < 2) return;
    const q = query.toLowerCase();
    if (!q) return;
    const frontName = (faces[0].name || '').toLowerCase();
    const backName = (faces[1].name || '').toLowerCase();
    const shouldFlip = backName.includes(q) && !frontName.includes(q);
    setIsFlipped(shouldFlip);
  }, [query, faces]);

  const front = pictureOf(module, print, "full", 0) || "";
  const back = faces && faces.length > 1 ? pictureOf(module, print, "full", 1) || "" : "";
  const isDfc = !!back;

  const currentFaceUrl = isFlipped ? back : front;
  // Also when the back is selected and the front is showing
  const isSelected =
    stripQuery(highlightSelectedArtId ?? undefined) ===
    stripQuery(currentFaceUrl) ||
    (isDfc &&
      !isFlipped &&
      stripQuery(highlightSelectedArtId ?? undefined) === stripQuery(back));

  const handleFlip = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsFlipped(!isFlipped);
  };

  return (
    <div
      className={`relative group cursor-pointer ${tileFocusClass}`}
      style={{ borderRadius: tileRadius }}
      data-testid="artwork-card"
      data-tile=""
      role="button"
      tabIndex={-1}
      aria-pressed={isSelected}
      aria-label={printingLabel(print, isFlipped ? 1 : 0, setsById, words)}
      onClick={() => {
        if (onSelectPrinting) {
          onSelectPrinting(print, isFlipped ? 1 : 0);
        } else {
          onSelectCard(print.name, currentFaceUrl, {
            set: print.set || "",
            number: print.number || "",
            ref: print.ref.id,
          });
        }
      }}
    >
      <div className="relative">
        <div
          className="relative w-full overflow-hidden"
          style={{ aspectRatio: tileAspect }}
        >
          <CataloguePicture
            module={module}
            print={print}
            face={isFlipped ? 1 : 0}
            preparedUrl={isSelected ? processedDisplayUrl : undefined}
            id={`scry-${index}-${isFlipped ? "back" : "front"}`}
            cardSize={cardSize}
          />
        </div>

        {isSelected && (
          <div className="absolute inset-0 ring-4 ring-green-500 pointer-events-none" style={{ borderRadius: tileRadius }} />
        )}
      </div>
      {words && <PrintingCaption words={words} />}

      {isDfc && (
        <button
          type="button"
          tabIndex={-1}
          data-tile-control=""
          onClick={handleFlip}
          className={`no-active-translate absolute right-[4px] top-2 w-6 h-6 rounded-sm flex items-center justify-center cursor-pointer group-hover:opacity-100 select-none z-20 transition-colors ${isFlipped
            ? "bg-blue-500 text-white opacity-100"
            : "bg-white text-gray-700 opacity-50 hover:bg-gray-100"
            }`}
          title={isFlipped ? "Show front" : "Show back"}
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
