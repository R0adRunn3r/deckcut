/**
 * One viewport-sized PixiJS canvas that draws every page, guide and card, scrolling and zooming internally:
 * a single WebGL context whatever the page count.
 */

import { useRef, useEffect, useLayoutEffect, useState, useCallback, memo } from 'react';
import { Application, Container, Sprite as PixiSprite, Texture, Graphics, Rectangle } from 'pixi.js';
import { DarkenFilter, AdjustmentFilter } from './filters';
import {
    pixiSingleton,
    resetPixiSingleton,
    setPixiApp,
} from './pixiSingleton';
import { calculateHoloAnimation, type HoloAnimationStyle } from './holoAnimation';
import { useClearAreas } from './useClearAreas';
import { usePageGuides } from './usePageGuides';
import { usePerCardGuides } from './usePerCardGuides';
import { useRegistrationMarks } from './useRegistrationMarks';
import {
    hasActiveAdjustments,
    applyDarkenFilter,
    applyAdjustmentFilter,
    calculateCardHoloAnimation,
    destroySpriteData,
    type SpriteData,
} from './cardFilterUtils';
import type { CardOption, DarkenMode } from '../../../../shared/types';
import { useSettingsStore } from '../../store/settings';
import { getEffectiveGlobalDarkenMode } from '../../helpers/imageSourceUtils';
import { ImageSource } from '../../../../shared/types';
import { CONSTANTS } from "@/constants/commonConstants";
import { exactFillEdgesMm } from "@/helpers/bleedFill";
import { fitStalePicture } from "@/helpers/staleFit";
import type { PreparedPictureRecord } from "@/helpers/imageSpecs";

export interface CardWithGlobalLayout {
    card: CardOption;
    backCard?: CardOption;
    imageBlob?: Blob;
    backBlob?: Blob;
    frontImageId?: string;
    backImageId?: string;
    backOverrides?: CardOption['overrides'];
    darknessFactor: number;
    /** Pixel sizes, when known: a picture of another shape shown whole leaves a gap that is not darkened. */
    picture?: PreparedPictureRecord;
    backPicture?: PreparedPictureRecord;
    imageSource?: ImageSource;
    backImageSource?: ImageSource;
    /** Pixels from the page content origin, before zoom. */
    globalX: number;
    globalY: number;
    width: number;
    height: number;
    bleedMm: number;
    backBleedMm?: number;
    /** Precomputed so the memo comparison needs no JSON.stringify per render. */
    overridesHash?: string;
    backOverridesHash?: string;
}

export interface PageLayoutInfo {
    pageIndex: number;
    pageWidthPx: number;
    pageHeightPx: number;
    pageYOffset: number; // includes the gaps between pages
}

interface PixiVirtualCanvasProps {
    cards: CardWithGlobalLayout[];
    pages: PageLayoutInfo[];
    viewportWidth: number;
    viewportHeight: number;
    scrollTop: number; // for viewport culling
    scrollContainerRef?: React.RefObject<HTMLDivElement | null>; // for scroll updates outside React's render cycle
    zoom: number;
    globalDarkenMode: DarkenMode;
    flippedCards: Set<string>;
    activeId?: string | null;
    guideWidth: number;
    cutLineStyle: 'none' | 'full' | 'edges';
    perCardGuideStyle: 'corners' | 'rounded-corners' | 'dashed-corners' | 'dashed-rounded-corners' | 'solid-squared-rect' | 'dashed-squared-rect' | 'dashed-rounded-rect' | 'solid-rounded-rect' | 'none';
    perCardGuideColor: number; // 0xRRGGBB
    perCardGuidePlacement: 'inside' | 'outside' | 'center';
    cutGuideLengthMm: number;
    registrationMarks: 'none' | '3' | '4';
    registrationMarksPortrait: boolean;
    isDarkMode: boolean;
    /** Receives the cards whose textures are loaded, so their placeholders can be hidden. */
    onRenderedCardsChange?: (renderedCardUuids: Set<string>) => void;
    className?: string;
    style?: React.CSSProperties;
}

// Cards this far (px) above or below the viewport are rendered ahead of scrolling
const RENDER_MARGIN = 1000;

// Cards kept loaded even when out of view: four pages of nine
const PRE_INIT_COUNT = 36;

const BLANK_CARDBACK_ID = 'cardback_builtin_blank';

function PixiVirtualCanvasInner({
    cards,
    pages,
    viewportWidth,
    viewportHeight,
    scrollTop,
    scrollContainerRef,
    zoom,
    globalDarkenMode,
    flippedCards,
    activeId,
    guideWidth,
    cutLineStyle,
    perCardGuideStyle,
    perCardGuideColor,
    perCardGuidePlacement,
    cutGuideLengthMm,
    registrationMarks,
    registrationMarksPortrait,
    isDarkMode,
    onRenderedCardsChange,
    className,
    style,
}: PixiVirtualCanvasProps) {
    const cardWidthMm = useSettingsStore((s) => s.cardWidthMm);
    const cardHeightMm = useSettingsStore((s) => s.cardHeightMm);
    const cardCornerRadiusMm = useSettingsStore((s) => s.cardCornerRadiusMm);
    const pictureFit = useSettingsStore((s) => s.pictureFit);
    const globalDarkenContrast = useSettingsStore((s) => s.darkenContrast);
    const globalDarkenEdgeWidth = useSettingsStore((s) => s.darkenEdgeWidth);
    const globalDarkenAmount = useSettingsStore((s) => s.darkenAmount);
    const globalDarkenBrightness = useSettingsStore((s) => s.darkenBrightness);
    const globalDarkenAutoDetect = useSettingsStore((s) => s.darkenAutoDetect);
    const darkenApplyToScryfall = useSettingsStore((s) => s.darkenApplyToScryfall);
    const darkenApplyToMpc = useSettingsStore((s) => s.darkenApplyToMpc);
    const darkenApplyToUploads = useSettingsStore((s) => s.darkenApplyToUploads);
    const darkenApplyToCardbacks = useSettingsStore((s) => s.darkenApplyToCardbacks);
    const bleedFill = useSettingsStore((s) => s.bleedFill);
    const bleedSolidMode = useSettingsStore((s) => s.bleedSolidMode);
    const bleedSolidColor = useSettingsStore((s) => s.bleedSolidColor);
    const withBleedSourceAmount = useSettingsStore((s) => s.withBleedSourceAmount);
    const withBleedTargetMode = useSettingsStore((s) => s.withBleedTargetMode);
    const noBleedTargetMode = useSettingsStore((s) => s.noBleedTargetMode);

    const canvasRef = useRef<HTMLCanvasElement>(null);
    const appRef = useRef<Application | null>(null);
    const worldContainerRef = useRef<Container | null>(null);
    const pagesContainerRef = useRef<Container | null>(null);
    const pageGuidesContainerRef = useRef<Container | null>(null);
    const cardsContainerRef = useRef<Container | null>(null);
    const guidesContainerRef = useRef<Container | null>(null);
    const spritesRef = useRef<Map<string, SpriteData>>(new Map());
    const pageGraphicsRef = useRef<Map<number, Graphics>>(new Map());
    const updateCounterRef = useRef(0); // lets an async sprite update see that a later one replaced it
    const [isReady, setIsReady] = useState(false);

    // Refs, so the init effect reads current values without depending on them
    const dimensionsRef = useRef({ width: viewportWidth, height: viewportHeight });
    dimensionsRef.current = { width: viewportWidth, height: viewportHeight };
    const zoomRef = useRef(zoom);
    zoomRef.current = zoom;

    const [recentlyDroppedId, setRecentlyDroppedId] = useState<string | null>(null);
    const previousActiveIdRef = useRef<string | null>(null);

    useEffect(() => {
        if (previousActiveIdRef.current && !activeId) {
            setRecentlyDroppedId(previousActiveIdRef.current);
            const timer = setTimeout(() => setRecentlyDroppedId(null), 200);
            return () => clearTimeout(timer);
        }
        previousActiveIdRef.current = activeId ?? null;
    }, [activeId]);

    const holoAngleRef = useRef(45);
    const holoStrengthRef = useRef(50);
    const lastAnimationTimeRef = useRef(performance.now());
    const [holoAnimationTick, setHoloAnimationTick] = useState(0);

    const hasHoloCards = cards.some(({ card }) => {
        const overrides = card.overrides;
        return overrides?.holoEffect && overrides.holoEffect !== 'none';
    });

    // Forces a render when holo settings change: with animation 'none' no tick would do it
    const holoSettingsKey = cards.map(c =>
        `${c.card.overrides?.holoEffect}:${c.card.overrides?.holoAnimation}:${c.card.overrides?.holoSpeed}:${c.card.overrides?.holoStrength}:${c.card.overrides?.holoSweepWidth}`
    ).join(',');

    useEffect(() => {
        if (!isReady) return;
        setHoloAnimationTick(t => t + 1);
    }, [isReady, holoSettingsKey]);

    // A ref, so the animation loop does not restart when the cards change
    const cardsRef = useRef(cards);
    cardsRef.current = cards;

    useEffect(() => {
        const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (!hasHoloCards || !isReady || prefersReducedMotion) return;

        let intervalId: ReturnType<typeof setInterval> | null = null;

        const animate = () => {
            const now = performance.now();
            const delta = (now - lastAnimationTimeRef.current) / 1000;
            lastAnimationTimeRef.current = now;

            // The first animated card sets the angle and strength for all
            let hasAutoAnimation = false;
            let animationStyle = 'wave';
            let speed = 5;
            let baseStrength = 50;

            for (const { card } of cardsRef.current) {
                const overrides = card.overrides;
                if (overrides?.holoEffect && overrides.holoEffect !== 'none' &&
                    overrides.holoAnimation && overrides.holoAnimation !== 'none') {
                    hasAutoAnimation = true;
                    animationStyle = overrides.holoAnimation;
                    speed = overrides.holoSpeed ?? 5;
                    baseStrength = overrides.holoStrength ?? 50;
                    break;
                }
            }

            if (hasAutoAnimation) {
                const result = calculateHoloAnimation(
                    animationStyle as HoloAnimationStyle,
                    now,
                    speed,
                    baseStrength,
                    holoAngleRef.current,
                    delta
                );
                holoAngleRef.current = result.angle;
                holoStrengthRef.current = result.strength;
            }

            setHoloAnimationTick(t => t + 1);
        };

        intervalId = setInterval(animate, 50); // 20 FPS

        return () => { if (intervalId) clearInterval(intervalId); };
    }, [hasHoloCards, isReady]);

    useEffect(() => {
        if (!canvasRef.current) return;

        const canvas = canvasRef.current;
        const sprites = spritesRef.current;

        if (pixiSingleton.app?.stage && pixiSingleton.canvas === canvas) {
            appRef.current = pixiSingleton.app;
            worldContainerRef.current = pixiSingleton.worldContainer;
            pagesContainerRef.current = pixiSingleton.pagesContainer;
            pageGuidesContainerRef.current = pixiSingleton.pageGuidesContainer;
            cardsContainerRef.current = pixiSingleton.cardsContainer;
            guidesContainerRef.current = pixiSingleton.guidesContainer;
            if (pixiSingleton.worldContainer) {
                pixiSingleton.worldContainer.scale.set(zoomRef.current);
            }
            setIsReady(true);
            return;
        }

        if (pixiSingleton.isInitializing) {
            const waitForInit = async () => {
                if (pixiSingleton.initPromise) {
                    await pixiSingleton.initPromise;
                }
                if (pixiSingleton.app) {
                    appRef.current = pixiSingleton.app;
                    worldContainerRef.current = pixiSingleton.worldContainer;
                    pagesContainerRef.current = pixiSingleton.pagesContainer;
                    pageGuidesContainerRef.current = pixiSingleton.pageGuidesContainer;
                    cardsContainerRef.current = pixiSingleton.cardsContainer;
                    guidesContainerRef.current = pixiSingleton.guidesContainer;
                    if (pixiSingleton.worldContainer) {
                        pixiSingleton.worldContainer.scale.set(zoomRef.current);
                    }
                    setIsReady(true);
                }
            };
            waitForInit();
            return;
        }

        // Destroyed, or left by a canvas that was removed while its app was starting
        if (pixiSingleton.app) {
            resetPixiSingleton();
        }

        // Set before the async init, so that a second mount waits instead of starting another
        pixiSingleton.isInitializing = true;

        const initApp = async () => {
            const newApp = new Application();

            try {
                const { width, height } = dimensionsRef.current;
                await newApp.init({
                    canvas,
                    width: width || 816,
                    height: height || 1056,
                    backgroundAlpha: 0,
                    antialias: true,
                    resolution: window.devicePixelRatio || 1,
                    autoDensity: true,
                    autoStart: false,
                    powerPreference: 'high-performance',
                    preferWebGLVersion: 2,
                    roundPixels: false,
                });
                newApp.ticker.stop();
            } catch (e) {
                console.warn('[PixiVirtualCanvas] Init failed:', e);
                pixiSingleton.isInitializing = false;
                return;
            }

            // Draw order, bottom to top: pages, page guides, cards, per-card guides
            const worldContainer = new Container();
            worldContainer.label = 'world-container';
            worldContainer.scale.set(zoomRef.current);
            newApp.stage.addChild(worldContainer);

            const pagesContainer = new Container();
            pagesContainer.label = 'pages-container';
            worldContainer.addChild(pagesContainer);

            const pageGuidesContainer = new Container();
            pageGuidesContainer.label = 'page-guides-container';
            worldContainer.addChild(pageGuidesContainer);

            const cardsContainer = new Container();
            cardsContainer.label = 'cards-container';
            worldContainer.addChild(cardsContainer);

            const guidesContainer = new Container();
            guidesContainer.label = 'per-card-guides-container';
            worldContainer.addChild(guidesContainer);

            pixiSingleton.app = newApp;
            pixiSingleton.canvas = canvas;
            pixiSingleton.worldContainer = worldContainer;
            pixiSingleton.pagesContainer = pagesContainer;
            pixiSingleton.pageGuidesContainer = pageGuidesContainer;
            pixiSingleton.cardsContainer = cardsContainer;
            pixiSingleton.guidesContainer = guidesContainer;
            pixiSingleton.isInitializing = false;

            // PixiCardPreview renders with this app
            setPixiApp(newApp);

            appRef.current = newApp;
            worldContainerRef.current = worldContainer;
            pagesContainerRef.current = pagesContainer;
            pageGuidesContainerRef.current = pageGuidesContainer;
            cardsContainerRef.current = cardsContainer;
            guidesContainerRef.current = guidesContainer;
            setIsReady(true);
        };

        pixiSingleton.initPromise = initApp();

        const pageGraphics = pageGraphicsRef.current;
        const blobUrls = blobUrlsRef.current;

        return () => {
            setIsReady(false);

            try {
                sprites.forEach((data) => destroySpriteData(data));
                sprites.clear();
            } catch {
                // Ignore
            }

            try {
                pageGraphics.forEach((g) => {
                    try { g?.destroy(); } catch { /* ignore */ }
                });
                pageGraphics.clear();
            } catch {
                // Ignore
            }

            try {
                blobUrls.forEach((url) => {
                    try { URL.revokeObjectURL(url); } catch { /* ignore */ }
                });
                blobUrls.clear();
            } catch {
                // Ignore
            }

            // A remount (a changed key) must start with a fresh WebGL context
            resetPixiSingleton();

            appRef.current = null;
            worldContainerRef.current = null;
            pagesContainerRef.current = null;
            pageGuidesContainerRef.current = null;
            cardsContainerRef.current = null;
            guidesContainerRef.current = null;
        };
    }, []);

    useEffect(() => {
        if (!appRef.current) return;
        try {
            appRef.current.renderer.resize(viewportWidth, viewportHeight);
            appRef.current.render();
        } catch (e) {
            console.warn('[PixiVirtualCanvas] Resize failed:', e);
        }
    }, [viewportWidth, viewportHeight]);

    useLayoutEffect(() => {
        if (!worldContainerRef.current) return;
        worldContainerRef.current.scale.set(zoom);
    }, [zoom]);

    // Scrolls and renders synchronously, outside React, to stay aligned with CardControlsOverlay
    useEffect(() => {
        const scrollContainer = scrollContainerRef?.current;
        const world = worldContainerRef.current;
        const app = appRef.current;
        if (!world || !app) return;

        const handleScroll = () => {
            const currentScrollTop = scrollContainer?.scrollTop ?? scrollTop;
            // Screen pixels: not divided by the zoom, which world.scale applies
            world.y = -currentScrollTop;
            app.render();
        };

        handleScroll();

        if (scrollContainer) {
            scrollContainer.addEventListener('scroll', handleScroll, { passive: true });
            return () => scrollContainer.removeEventListener('scroll', handleScroll);
        }
    }, [scrollContainerRef, scrollTop, zoom]);

    const blobUrlsRef = useRef<Map<string, string>>(new Map());
    useEffect(() => {
        const urls = blobUrlsRef.current;
        return () => {
            urls.forEach((url) => URL.revokeObjectURL(url));
            urls.clear();
        };
    }, []);

    const createTexture = useCallback(async (blob: Blob, cacheKey: string): Promise<Texture | null> => {
        const existingUrl = blobUrlsRef.current.get(cacheKey);
        let url: string;

        if (existingUrl) {
            url = existingUrl;
        } else {
            url = URL.createObjectURL(blob);
            blobUrlsRef.current.set(cacheKey, url);
        }

        try {
            const img = new Image();
            await new Promise<void>((resolve, reject) => {
                img.onload = () => resolve();
                img.onerror = () => reject(new Error('Image load failed'));
                img.src = url;
            });

            const texture = Texture.from(img);
            // Mipmaps and anisotropic filtering reduce moiré and shimmer when cards are scaled down
            if (texture.source) {
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const source = texture.source as any;
                source.mipmap = true;

                if (source.style) {
                    source.style.anisotropy = 16;
                    source.style.minFilter = 'linear';
                    source.style.magFilter = 'linear';
                    source.style.mipmapFilter = 'linear';
                }
            }
            return texture;
        } catch (e) {
            console.warn('[PixiVirtualCanvas] Failed to create texture:', e);
            URL.revokeObjectURL(url);
            blobUrlsRef.current.delete(cacheKey);
            return null;
        }
    }, []);

    useEffect(() => {
        if (!isReady || !pagesContainerRef.current) return;
        const container = pagesContainerRef.current;
        const existingGraphics = pageGraphicsRef.current;

        const currentPageIndices = new Set(pages.map(p => p.pageIndex));
        existingGraphics.forEach((g, idx) => {
            if (!currentPageIndices.has(idx)) {
                container.removeChild(g);
                g.destroy();
                existingGraphics.delete(idx);
            }
        });

        // 0x374151 is Tailwind's gray-700
        const pageColor = isDarkMode ? 0x374151 : 0xffffff;
        pages.forEach((page) => {
            let g = existingGraphics.get(page.pageIndex);
            if (!g) {
                g = new Graphics();
                container.addChild(g);
                existingGraphics.set(page.pageIndex, g);
            }

            g.clear();
            g.rect(0, page.pageYOffset, page.pageWidthPx, page.pageHeightPx);
            g.fill({ color: pageColor });
        });

        if (appRef.current) {
            appRef.current.render();
        }
    }, [isReady, pages, isDarkMode]);

    const clearFaces = useClearAreas(cards, flippedCards);

    usePageGuides({
        isReady,
        container: pageGuidesContainerRef.current,
        app: appRef.current,
        pages,
        cards,
        cutLineStyle,
        guidePlacement: perCardGuidePlacement,
        guideWidth,
        clearFaces,
    });

    usePerCardGuides({
        isReady,
        container: guidesContainerRef.current,
        app: appRef.current,
        cards,
        guideStyle: perCardGuideStyle,
        guideColor: perCardGuideColor,
        guidePlacement: perCardGuidePlacement,
        guideWidth,
        cutGuideLengthMm,
        activeId,
        clearFaces,
    });

    // In guidesContainer, so that the marks are drawn over the cards
    useRegistrationMarks({
        isReady,
        container: guidesContainerRef.current,
        app: appRef.current,
        pages,
        registrationMarks,
        registrationMarksPortrait,
    });

    useEffect(() => {
        if (!isReady || !cardsContainerRef.current) return;
        const container = cardsContainerRef.current;
        const sprites = spritesRef.current;

        const thisUpdate = ++updateCounterRef.current;
        const isStale = () => updateCounterRef.current !== thisUpdate;

        const updateSprites = async () => {
            if (isStale()) return;

            const currentCardIds = new Set(cards.map(c => c.card.uuid));

            const cleanupSprite = (uuid: string) => {
                const data = sprites.get(uuid);
                if (!data) return;

                try {
                    container.removeChild(data.sprite);
                    destroySpriteData(data);
                } catch (e) {
                    console.warn('[PixiVirtualCanvas] Error removing sprite:', e);
                }

                // Blob URLs left alive end in ERR_BLOB_OUT_OF_MEMORY
                const frontKey = `front-${uuid}`;
                const backKey = `back-${uuid}`;
                const oldFrontUrl = blobUrlsRef.current.get(frontKey);
                const oldBackUrl = blobUrlsRef.current.get(backKey);

                if (oldFrontUrl) {
                    URL.revokeObjectURL(oldFrontUrl);
                    blobUrlsRef.current.delete(frontKey);
                }
                if (oldBackUrl) {
                    URL.revokeObjectURL(oldBackUrl);
                    blobUrlsRef.current.delete(backKey);
                }
                sprites.delete(uuid);
            };

            sprites.forEach((_, uuid) => {
                if (!currentCardIds.has(uuid)) {
                    cleanupSprite(uuid);
                }
            });

            // In content coordinates (before zoom)
            const visibleTop = scrollTop / zoom - RENDER_MARGIN;
            const visibleBottom = (scrollTop + viewportHeight) / zoom + RENDER_MARGIN;

            for (let i = 0; i < cards.length; i++) {
                if (isStale()) return;

                const { card, imageBlob, backBlob, frontImageId, backImageId, backOverrides, darknessFactor, imageSource, backImageSource, globalX, globalY, width, height } = cards[i];
                const uuid = card.uuid;

                const cardBottom = globalY + height;
                const cardTop = globalY;
                const shouldPreInit = i < PRE_INIT_COUNT;
                const isInView = cardBottom >= visibleTop && cardTop <= visibleBottom;

                if (activeId === uuid || recentlyDroppedId === uuid) {
                    const existing = sprites.get(uuid);
                    if (existing) {
                        existing.sprite.visible = false;
                    }
                    continue;
                }

                // Out of view: destroyed to free memory
                if (sprites.has(uuid) && !isInView && !shouldPreInit) {
                    cleanupSprite(uuid);
                    continue;
                }

                if (!isInView && !shouldPreInit) {
                    continue;
                }

                let spriteData = sprites.get(uuid);
                const isFlipped = flippedCards.has(uuid);

                const frontBlobSize = imageBlob?.size ?? 0;
                const backBlobSize = backBlob?.size;
                const artworkChanged = spriteData && (
                    spriteData.frontImageId !== frontImageId ||
                    spriteData.backImageId !== backImageId ||
                    spriteData.frontBlobSize !== frontBlobSize ||
                    spriteData.backBlobSize !== backBlobSize
                );

                if (artworkChanged && spriteData) {
                    cleanupSprite(uuid);
                    spriteData = undefined;
                }

                if (!spriteData) {
                    let frontTexture: Texture | null = null;
                    let isPlaceholder = false;

                    if (!imageBlob) {
                        frontTexture = Texture.WHITE;
                        isPlaceholder = true;
                    } else {
                        if (isStale()) return;

                        frontTexture = await createTexture(imageBlob, `front-${uuid}`);

                        if (isStale()) {
                            continue;
                        }
                    }

                    if (!frontTexture) continue;

                    let backTexture: Texture | undefined;
                    if (backBlob) {
                        backTexture = (await createTexture(backBlob, `back-${uuid}`)) ?? undefined;
                        if (isStale()) return;
                    }

                    const initialTexture = isFlipped && backTexture ? backTexture : frontTexture;

                    const sprite = new PixiSprite(initialTexture);

                    if (isPlaceholder) {
                        sprite.tint = 0x000000;
                    }

                    const darkenFilter = new DarkenFilter();
                    const adjustFilter = new AdjustmentFilter();
                    sprite.filters = [darkenFilter, adjustFilter];

                    container.addChild(sprite);

                    spriteData = {
                        sprite,
                        darkenFilter,
                        adjustFilter,
                        frontTexture: frontTexture!,
                        backTexture,
                        frontBlobSize,
                        backBlobSize,
                        frontImageId,
                        backImageId,
                        isPlaceholder,
                    };
                    sprites.set(uuid, spriteData);
                }

                const { sprite, darkenFilter, adjustFilter, frontTexture, backTexture } = spriteData;

                // A blank back is not drawn at all: the page shows through
                const isBlankBack = backImageId === BLANK_CARDBACK_ID;
                const isBackLoading = isFlipped && !backTexture && !isBlankBack;
                const shouldHide = (isFlipped && isBlankBack) || isBackLoading;

                const activeBleedMm = isFlipped && cards[i].backBleedMm !== undefined ? cards[i].backBleedMm! : cards[i].bleedMm;
                const bleedDiffMm = activeBleedMm - cards[i].bleedMm;
                const bleedDiffPx = bleedDiffMm * CONSTANTS.DISPLAY_MM_TO_PX;
                const boxX = globalX - bleedDiffPx;
                const boxY = globalY - bleedDiffPx;
                const boxWidth = width + (bleedDiffPx * 2);
                const boxHeight = height + (bleedDiffPx * 2);

                // After a change of card size or fit, a picture prepared for the previous one is drawn
                // in proportion, never stretched, until its replacement is ready
                const targetTexture = isFlipped && backTexture ? backTexture : frontTexture;
                const stale = spriteData.isPlaceholder || shouldHide
                    ? null
                    : fitStalePicture(targetTexture.width, targetTexture.height, boxWidth, boxHeight, pictureFit === "whole" ? "contain" : "cover");
                let shownTexture = targetTexture;
                if (stale && (stale.frame.width < targetTexture.width - 0.5 || stale.frame.height < targetTexture.height - 0.5)) {
                    const frame = new Rectangle(Math.round(stale.frame.x), Math.round(stale.frame.y), Math.max(1, Math.round(stale.frame.width)), Math.max(1, Math.round(stale.frame.height)));
                    const key = `${frame.x},${frame.y},${frame.width},${frame.height}`;
                    if (spriteData.fitted?.of !== targetTexture || spriteData.fitted.key !== key) {
                        spriteData.fitted?.texture.destroy(false);
                        spriteData.fitted = { of: targetTexture, key, texture: new Texture({ source: targetTexture.source, frame }) };
                    }
                    shownTexture = spriteData.fitted.texture;
                } else if (spriteData.fitted) {
                    if (sprite.texture === spriteData.fitted.texture) sprite.texture = targetTexture;
                    spriteData.fitted.texture.destroy(false);
                    spriteData.fitted = undefined;
                }

                if (!shouldHide && sprite.texture !== shownTexture) {
                    sprite.texture = shownTexture;
                }

                sprite.x = boxX + (stale ? stale.place.x : 0);
                sprite.y = boxY + (stale ? stale.place.y : 0);
                sprite.width = stale ? stale.place.width : boxWidth;
                sprite.height = stale ? stale.place.height : boxHeight;
                sprite.visible = !shouldHide;

                const overrides = isFlipped ? (backOverrides ?? card.overrides) : card.overrides;

                const currentSource = isFlipped ? (backImageSource ?? null) : (imageSource ?? null);
                const effectiveGlobalDarkenMode = getEffectiveGlobalDarkenMode(
                    globalDarkenMode,
                    currentSource,
                    darkenApplyToScryfall,
                    darkenApplyToMpc,
                    darkenApplyToUploads,
                    darkenApplyToCardbacks
                );

                const standardTextureSize: [number, number] = [width, height];

                applyDarkenFilter(darkenFilter, overrides, {
                    darkenMode: effectiveGlobalDarkenMode,
                    darkenContrast: globalDarkenContrast,
                    darkenEdgeWidth: globalDarkenEdgeWidth,
                    darkenAmount: globalDarkenAmount,
                    darkenBrightness: globalDarkenBrightness,
                    darkenAutoDetect: globalDarkenAutoDetect,
                }, darknessFactor, standardTextureSize);

                // A solid colour chosen by the user is not darkened, as in the export: neither the bleed
                // band nor the gap beside a picture shown whole
                const activeCard = isFlipped ? (cards[i].backCard ?? card) : card;
                const activePicture = isFlipped && cards[i].backCard ? cards[i].backPicture : cards[i].picture;
                const keepMm = exactFillEdgesMm(activeCard, activeBleedMm, {
                    bleedFill, bleedSolidMode, bleedSolidColor, withBleedSourceAmount, withBleedTargetMode, noBleedTargetMode,
                    cardWidthMm, cardHeightMm, cardCornerRadiusMm, pictureFit,
                }, activePicture);
                darkenFilter.keepEdge = [
                    keepMm.x / (cardWidthMm + 2 * activeBleedMm),
                    keepMm.y / (cardHeightMm + 2 * activeBleedMm),
                ];

                const dpi = useSettingsStore.getState().dpi ?? 300;
                const SCREEN_DPI = 96.0;
                const kernelScale = Math.max(1.0, dpi / SCREEN_DPI);

                // Matches the relative kernel size of the PDF worker
                adjustFilter.resolution = zoom > 0 ? kernelScale / zoom : 1;
                const physicalTextureSize: [number, number] = [width, height];

                const holoAnimation = calculateCardHoloAnimation(overrides);
                applyAdjustmentFilter(adjustFilter, overrides, physicalTextureSize, holoAnimation);

                // A filter's UVs cover only the part of the card on screen: the holo shader needs the offset
                // and scale of that part. The scroll is read from the container, as React state lags behind.
                const currentScrollTop = scrollContainerRef?.current?.scrollTop ?? scrollTop;
                const screenTop = currentScrollTop / zoom;
                const screenBottom = (currentScrollTop + viewportHeight) / zoom;
                const cardClippedTop = Math.max(cardTop, screenTop);
                const cardClippedBottom = Math.min(cardBottom, screenBottom);
                const clippedHeight = cardClippedBottom - cardClippedTop;

                if (clippedHeight < height && clippedHeight > 0) {
                    const uvOffsetY = (cardClippedTop - cardTop) / height;
                    const uvScaleY = clippedHeight / height;
                    adjustFilter.holoUvOffset = [0, uvOffsetY];
                    adjustFilter.holoUvScale = [1, uvScaleY];
                } else {
                    adjustFilter.holoUvOffset = [0, 0];
                    adjustFilter.holoUvScale = [1, 1];
                }

                // The same for the darken filter, but of the sprite, which is larger when a flipped back has more bleed
                const spriteTop = sprite.y;
                const spriteHeight = sprite.height;
                const shownTop = Math.max(spriteTop, screenTop);
                const shownBottom = Math.min(spriteTop + spriteHeight, screenBottom);
                darkenFilter.frameUv = shownBottom - shownTop < spriteHeight && shownBottom > shownTop
                    ? [0, (shownTop - spriteTop) / spriteHeight, 1, (shownBottom - shownTop) / spriteHeight]
                    : [0, 0, 1, 1];

                const useGlobal = overrides?.darkenUseGlobalSettings ?? true;
                const effectiveMode = useGlobal ? effectiveGlobalDarkenMode : (overrides?.darkenMode ?? effectiveGlobalDarkenMode);
                const filters: import('pixi.js').Filter[] = [];
                if (effectiveMode !== 'none') {
                    filters.push(darkenFilter);
                }
                if (hasActiveAdjustments(overrides)) {
                    filters.push(adjustFilter);
                }

                sprite.filters = filters.length > 0 ? filters : null;
            }

            if (!isStale() && appRef.current) {
                try {
                    appRef.current.render();
                } catch (e) {
                    console.warn('[PixiVirtualCanvas] Render failed:', e);
                }
            }

            if (onRenderedCardsChange && !isStale()) {
                const renderedUuids = new Set<string>();
                sprites.forEach((spriteData, uuid) => {
                    if (spriteData.isPlaceholder) return;

                    const isFlipped = flippedCards.has(uuid);
                    if (isFlipped && !spriteData.backTexture) return;

                    renderedUuids.add(uuid);
                });
                onRenderedCardsChange(renderedUuids);
            }
        };

        updateSprites();
    }, [
        isReady,
        cards,
        isDarkMode,
        activeId,
        recentlyDroppedId,
        scrollTop,
        viewportHeight,
        zoom,
        globalDarkenMode,
        globalDarkenContrast,
        globalDarkenEdgeWidth,
        globalDarkenAmount,
        globalDarkenBrightness,
        globalDarkenAutoDetect,
        darkenApplyToScryfall,
        darkenApplyToMpc,
        darkenApplyToUploads,
        darkenApplyToCardbacks,
        bleedFill,
        bleedSolidMode,
        bleedSolidColor,
        withBleedSourceAmount,
        withBleedTargetMode,
        noBleedTargetMode,
        cardWidthMm,
        cardHeightMm,
        cardCornerRadiusMm,
        pictureFit,
        flippedCards,
        createTexture,
        onRenderedCardsChange,
        holoAnimationTick,
        holoSettingsKey,
        scrollContainerRef
    ]);

    return (
        <canvas
            ref={canvasRef}
            data-testid="pixi-virtual-canvas"
            width={viewportWidth}
            height={viewportHeight}
            className={className}
            style={{
                ...style,
                width: viewportWidth,
                height: viewportHeight,
            }}
        />
    );
}

const SHALLOW_COMPARE_KEYS: (keyof PixiVirtualCanvasProps)[] = [
    'viewportWidth', 'viewportHeight', 'scrollTop', 'zoom',
    'globalDarkenMode', 'flippedCards', 'activeId',
    'guideWidth', 'cutLineStyle', 'perCardGuideStyle',
    'perCardGuideColor', 'perCardGuidePlacement', 'cutGuideLengthMm', 'isDarkMode', 'pages',
    'registrationMarks', 'registrationMarksPortrait',
];

const CARD_SHALLOW_KEYS: (keyof CardWithGlobalLayout)[] = [
    'imageBlob', 'backBlob', 'globalX', 'globalY', 'width', 'height', 'darknessFactor',
    'bleedMm', 'backBleedMm',
    'frontImageId', 'backImageId',
];

function arePropsEqual(prevProps: PixiVirtualCanvasProps, nextProps: PixiVirtualCanvasProps): boolean {
    for (const key of SHALLOW_COMPARE_KEYS) {
        if (prevProps[key] !== nextProps[key]) return false;
    }

    const prevCards = prevProps.cards;
    const nextCards = nextProps.cards;
    if (prevCards.length !== nextCards.length) return false;

    for (let i = 0; i < prevCards.length; i++) {
        const prev = prevCards[i];
        const next = nextCards[i];

        if (prev.card.uuid !== next.card.uuid) return false;

        for (const key of CARD_SHALLOW_KEYS) {
            if (prev[key] !== next[key]) return false;
        }

        if (prev.overridesHash !== next.overridesHash) return false;
        if (prev.backOverridesHash !== next.backOverridesHash) return false;
    }

    return true;
}

const PixiVirtualCanvas = memo(PixiVirtualCanvasInner, arePropsEqual);
export default PixiVirtualCanvas;
