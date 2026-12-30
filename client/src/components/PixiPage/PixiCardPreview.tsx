/** The card editor's live preview, rendered with the page view's PixiJS application and copied to its own canvas. */

import { useRef, useEffect, useState, memo } from 'react';
import { Container, Sprite as PixiSprite, Texture, RenderTexture } from 'pixi.js';
import { DarkenFilter, AdjustmentFilter } from './filters';
import { getPixiApp } from './pixiSingleton';
import { calculateHoloAnimation, type HoloAnimationStyle } from './holoAnimation';
import { useSettingsStore } from '@/store/settings';
import {
    applyDarkenFilter,
    applyAdjustmentFilter,
    type CardOverrides
} from './cardFilterUtils';
import { hasActiveAdjustments } from '@/helpers/adjustmentUtils';
import { CONSTANTS } from "@/constants/commonConstants";
import { cardSizeCssPx } from "@/helpers/cardSize";
import { cardSizeOf } from "@/store/settings";
import type { ImageSource } from '@/types';
import type { RenderParams } from '../CardCanvas/types';
import { getEffectiveGlobalDarkenMode } from '@/helpers/imageSourceUtils';

interface PixiCardPreviewProps {
    imageBlob: Blob | null;
    imageSource?: ImageSource | null;
    params: RenderParams;
    darknessFactor: number;
    /** Pixels */
    width: number;
    /** Pixels */
    height: number;
    className?: string;
    style?: React.CSSProperties;
}

function PixiCardPreviewInner({
    imageBlob,
    imageSource,
    params,
    darknessFactor,
    width,
    height,
    className,
    style,
}: PixiCardPreviewProps) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const containerRef = useRef<Container | null>(null);
    const spriteRef = useRef<PixiSprite | null>(null);
    const darkenFilterRef = useRef<DarkenFilter | null>(null);
    const adjustFilterRef = useRef<AdjustmentFilter | null>(null);
    const textureRef = useRef<Texture | null>(null);
    const renderTextureRef = useRef<RenderTexture | null>(null);
    const [isReady, setIsReady] = useState(false);
    const [textureVersion, setTextureVersion] = useState(0); // a loaded texture triggers a render
    const blobUrlRef = useRef<string | null>(null);
    const prevDimensionsRef = useRef({ width: 0, height: 0 });

    useEffect(() => {
        const container = new Container();
        container.label = 'card-preview-container';

        const sprite = new PixiSprite();
        sprite.label = 'card-preview-sprite';

        const darkenFilter = new DarkenFilter();
        const adjustFilter = new AdjustmentFilter();

        container.addChild(sprite);

        containerRef.current = container;
        spriteRef.current = sprite;
        darkenFilterRef.current = darkenFilter;
        adjustFilterRef.current = adjustFilter;

        setIsReady(true);

        return () => {
            if (textureRef.current) {
                textureRef.current.destroy();
                textureRef.current = null;
            }
            if (renderTextureRef.current) {
                renderTextureRef.current.destroy();
                renderTextureRef.current = null;
            }
            if (blobUrlRef.current) {
                URL.revokeObjectURL(blobUrlRef.current);
                blobUrlRef.current = null;
            }
            container.destroy({ children: true });
            darkenFilter.destroy();
            adjustFilter.destroy();
            containerRef.current = null;
            spriteRef.current = null;
            darkenFilterRef.current = null;
            adjustFilterRef.current = null;
            setIsReady(false);
        };
    }, []);

    const holoAngleRef = useRef(params.holoAngle);
    const holoStrengthRef = useRef(params.holoStrength);
    const lastAnimationTimeRef = useRef(performance.now());
    const [holoAnimationTick, setHoloAnimationTick] = useState(0);

    useEffect(() => {
        if (!isReady || params.holoEffect === 'none' || params.holoAnimation === 'none') return;

        let intervalId: ReturnType<typeof setInterval> | null = null;

        const animate = () => {
            const now = performance.now();
            const delta = (now - lastAnimationTimeRef.current) / 1000;
            lastAnimationTimeRef.current = now;

            const result = calculateHoloAnimation(
                params.holoAnimation as HoloAnimationStyle,
                now,
                params.holoSpeed,
                params.holoStrength,
                holoAngleRef.current,
                delta
            );
            holoAngleRef.current = result.angle;
            holoStrengthRef.current = result.strength;

            setHoloAnimationTick(t => t + 1);
        };

        intervalId = setInterval(animate, 50);
        return () => { if (intervalId) clearInterval(intervalId); };
    }, [isReady, params.holoEffect, params.holoAnimation, params.holoSpeed, params.holoStrength]);

    useEffect(() => {
        if (!isReady) return;

        if (prevDimensionsRef.current.width === width && prevDimensionsRef.current.height === height) {
            return;
        }
        prevDimensionsRef.current = { width, height };

        if (renderTextureRef.current) {
            renderTextureRef.current.destroy();
        }

        const renderTexture = RenderTexture.create({
            width,
            height,
            resolution: 1,
        });
        renderTextureRef.current = renderTexture;

        if (textureRef.current && spriteRef.current) {
            const texture = textureRef.current;
            const sprite = spriteRef.current;
            const scale = Math.min(width / texture.width, height / texture.height);
            sprite.width = texture.width * scale;
            sprite.height = texture.height * scale;
            sprite.x = (width - sprite.width) / 2;
            sprite.y = (height - sprite.height) / 2;
        }
    }, [isReady, width, height]);

    useEffect(() => {
        if (!isReady || !imageBlob || !spriteRef.current) return;

        const sprite = spriteRef.current;

        if (textureRef.current) {
            textureRef.current.destroy();
            textureRef.current = null;
        }
        if (blobUrlRef.current) {
            URL.revokeObjectURL(blobUrlRef.current);
        }

        const url = URL.createObjectURL(imageBlob);
        blobUrlRef.current = url;

        const img = new Image();
        img.onload = () => {
            if (!spriteRef.current) return;

            const texture = Texture.from(img);
            textureRef.current = texture;
            sprite.texture = texture;

            const scale = Math.min(width / texture.width, height / texture.height);
            sprite.width = texture.width * scale;
            sprite.height = texture.height * scale;
            sprite.x = (width - sprite.width) / 2;
            sprite.y = (height - sprite.height) / 2;

            setTextureVersion(v => v + 1);
        };
        img.onerror = () => {
            console.error('[PixiCardPreview] Failed to load image');
        };
        img.src = url;
    }, [imageBlob, isReady, width, height]);

    useEffect(() => {
        if (!isReady) return;

        const app = getPixiApp();
        const container = containerRef.current;
        const sprite = spriteRef.current;
        const darkenFilter = darkenFilterRef.current;
        const adjustFilter = adjustFilterRef.current;
        const renderTexture = renderTextureRef.current;
        const canvas = canvasRef.current;

        if (!app || !container || !sprite || !darkenFilter || !adjustFilter || !renderTexture || !canvas || !textureRef.current) {
            return;
        }

        const globalSettings = useSettingsStore.getState();

        // The adjustments are computed at the card's 96 DPI layout size, whatever the preview's size on screen
        const cardPx = cardSizeCssPx(cardSizeOf(globalSettings));
        const standardTextureSize: [number, number] = [cardPx.width, cardPx.height];

        const effectiveGlobalDarkenMode = getEffectiveGlobalDarkenMode(
            globalSettings.darkenMode,
            imageSource || null,
            globalSettings.darkenApplyToScryfall,
            globalSettings.darkenApplyToMpc,
            globalSettings.darkenApplyToUploads,
            globalSettings.darkenApplyToCardbacks
        );

        const activeDarkenMode = params.darkenUseGlobalSettings ? effectiveGlobalDarkenMode : params.darkenMode;
        const activeDarkenAutoDetect = params.darkenUseGlobalSettings ? globalSettings.darkenAutoDetect : params.darkenAutoDetect;

        const resolvedOverrides: RenderParams = { ...params };
        resolvedOverrides.darkenMode = activeDarkenMode;
        resolvedOverrides.darkenAutoDetect = activeDarkenAutoDetect;
        resolvedOverrides.darkenEdgeWidth = params.darkenUseGlobalSettings ? globalSettings.darkenEdgeWidth : params.darkenEdgeWidth;
        resolvedOverrides.darkenAmount = params.darkenUseGlobalSettings ? globalSettings.darkenAmount : params.darkenAmount;
        resolvedOverrides.darkenContrast = params.darkenUseGlobalSettings ? globalSettings.darkenContrast : params.darkenContrast;
        resolvedOverrides.darkenBrightness = params.darkenUseGlobalSettings ? globalSettings.darkenBrightness : params.darkenBrightness;

        applyDarkenFilter(
            darkenFilter,
            resolvedOverrides,
            globalSettings,
            darknessFactor,
            [sprite.width, sprite.height]
        );

        // Matches the relative kernel size of the PDF worker
        const dpi = globalSettings.dpi ?? 300;
        const kernelScale = Math.max(1.0, dpi / CONSTANTS.SCREEN_DPI);
        adjustFilter.resolution = sprite.width > 0 ? (cardPx.width * kernelScale) / sprite.width : 1;

        applyAdjustmentFilter(
            adjustFilter,
            resolvedOverrides,
            standardTextureSize,
            { angle: holoAngleRef.current, strength: holoStrengthRef.current }
        );

        const filters: import('pixi.js').Filter[] = [];

        if (activeDarkenMode && activeDarkenMode !== 'none') {
            filters.push(darkenFilter);
        }

        if (hasActiveAdjustments(resolvedOverrides as unknown as CardOverrides, false)) {
            filters.push(adjustFilter);
        }

        sprite.filters = filters.length > 0 ? filters : null;

        try {
            app.renderer.render({
                container,
                target: renderTexture,
            });

            const ctx = canvas.getContext('2d');
            if (ctx) {
                const pixels = app.renderer.extract.pixels(renderTexture);
                const imageData = new ImageData(
                    new Uint8ClampedArray(pixels.pixels),
                    renderTexture.width,
                    renderTexture.height
                );
                ctx.putImageData(imageData, 0, 0);
            }
        } catch (e) {
            console.warn('[PixiCardPreview] Render failed:', e);
        }
    }, [isReady, params, darknessFactor, width, height, textureVersion, holoAnimationTick, imageSource]);

    return (
        <canvas
            ref={canvasRef}
            width={width}
            height={height}
            className={className}
            style={{ display: 'block', ...style }}
        />
    );
}

export const PixiCardPreview = memo(PixiCardPreviewInner);
