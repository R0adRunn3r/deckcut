// Cut guide geometry, shared by the page view and the PDF export so that both draw the same guides.

export type GuideStyle =
    | 'corners'
    | 'rounded-corners'
    | 'dashed-corners'
    | 'dashed-rounded-corners'
    | 'solid-rounded-rect'
    | 'dashed-rounded-rect'
    | 'solid-squared-rect'
    | 'dashed-squared-rect'
    | 'none';

type PathCommand =
    | { type: 'moveTo'; x: number; y: number }
    | { type: 'lineTo'; x: number; y: number }
    | { type: 'arc'; cx: number; cy: number; r: number; startAngle: number; endAngle: number };

/** Satisfied by both Canvas2D and PixiJS GraphicsContext. */
export interface DrawingContext {
    moveTo(x: number, y: number): void;
    lineTo(x: number, y: number): void;
    arc(cx: number, cy: number, r: number, startAngle: number, endAngle: number): void;
}

/** Arcs are drawn as line segments: the native arc() leaves stray lines on Android WebGL. */
export function executePathCommands(ctx: DrawingContext, commands: PathCommand[]): void {
    for (const cmd of commands) {
        switch (cmd.type) {
            case 'moveTo':
                ctx.moveTo(cmd.x, cmd.y);
                break;
            case 'lineTo':
                ctx.lineTo(cmd.x, cmd.y);
                break;
            case 'arc': {
                const arcLength = Math.abs(cmd.endAngle - cmd.startAngle) * cmd.r;
                // About 2 px per segment
                const numSegments = Math.max(8, Math.ceil(arcLength / 2));
                const angleStep = (cmd.endAngle - cmd.startAngle) / numSegments;

                const startX = cmd.cx + Math.cos(cmd.startAngle) * cmd.r;
                const startY = cmd.cy + Math.sin(cmd.startAngle) * cmd.r;
                ctx.moveTo(startX, startY);

                for (let i = 1; i <= numSegments; i++) {
                    const angle = cmd.startAngle + angleStep * i;
                    const x = cmd.cx + Math.cos(angle) * cmd.r;
                    const y = cmd.cy + Math.sin(angle) * cmd.r;
                    ctx.lineTo(x, y);
                }
                break;
            }
        }
    }
}

/** The commands as polylines, one for each run without a gap. */
export function linesOfCommands(commands: PathCommand[]): [number, number][][] {
    const lines: [number, number][][] = [];
    const start = (x: number, y: number) => { lines.push([[x, y]]); };
    executePathCommands({ moveTo: start, lineTo: (x, y) => { lines[lines.length - 1].push([x, y]); }, arc: () => { /* drawn as lines */ } }, commands);
    return lines;
}

/** The outline of a rounded rectangle as one closed polyline, starting at the middle of its top side. */
export function rectangleLine(x: number, y: number, w: number, h: number, radius: number): [number, number][] {
    const steps = radius > 0 ? 12 : 0;
    const line: [number, number][] = [[x + w / 2, y]];
    [[x + w - radius, y + radius], [x + w - radius, y + h - radius], [x + radius, y + h - radius], [x + radius, y + radius]].forEach(([cx, cy], corner) => {
        for (let i = 0; i <= steps; i++) {
            const angle = (Math.PI / 2) * (corner - 1 + (steps > 0 ? i / steps : 0));
            line.push([cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)]);
        }
    });
    line.push([x + w / 2, y]);
    return line;
}

/** Splits commands at each moveTo, to be stroked separately: Android WebGL joins them with a line after an arc. */
export function groupPathCommandsIntoSegments(commands: PathCommand[]): PathCommand[][] {
    const segments: PathCommand[][] = [];
    let currentSegment: PathCommand[] = [];

    for (const cmd of commands) {
        if (cmd.type === 'moveTo' && currentSegment.length > 0) {
            segments.push(currentSegment);
            currentSegment = [cmd];
        } else {
            currentSegment.push(cmd);
        }
    }

    if (currentSegment.length > 0) {
        segments.push(currentSegment);
    }

    return segments;
}

/** A dashed line with a gap at both ends. All dashes have the given length except the centre one, which takes up the rest. */
function* generateSymmetricDashedLine(
    x1: number, y1: number,
    x2: number, y2: number,
    dashLen: number, gapLen: number
): Generator<PathCommand[]> {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const totalLen = Math.sqrt(dx * dx + dy * dy);

    if (totalLen < 2 * gapLen || !(dashLen > 0)) return;

    const ux = dx / totalLen;
    const uy = dy / totalLen;

    const startPos = gapLen;
    const endPos = totalLen - gapLen;
    const fillLen = endPos - startPos;

    if (fillLen <= 0) return;

    // Dash, gap, ... centre ..., gap, dash; the centre is kept between dashLen and maxCenterLen
    const cycle = dashLen + gapLen;
    let numSideCycles = Math.max(0, Math.floor((fillLen - dashLen) / (2 * cycle)));

    let centerLen = fillLen - (numSideCycles * 2 * cycle);

    const maxCenterLen = 2 * dashLen + gapLen;
    while (centerLen > maxCenterLen) {
        const newCycles = numSideCycles + 1;
        const newCenterLen = fillLen - (newCycles * 2 * cycle);

        if (newCenterLen >= dashLen) {
            numSideCycles = newCycles;
            centerLen = newCenterLen;
        } else {
            break;
        }
    }

    while (centerLen < dashLen && numSideCycles > 0) {
        numSideCycles--;
        centerLen = fillLen - (numSideCycles * 2 * cycle);
    }

    let currentPos = startPos;
    for (let i = 0; i < numSideCycles; i++) {
        yield [
            { type: 'moveTo', x: x1 + ux * currentPos, y: y1 + uy * currentPos },
            { type: 'lineTo', x: x1 + ux * (currentPos + dashLen), y: y1 + uy * (currentPos + dashLen) }
        ];
        currentPos += cycle;
    }

    for (let i = 0; i < numSideCycles; i++) {
        const dashEnd = endPos - i * cycle;
        const dashStart = dashEnd - dashLen;
        yield [
            { type: 'moveTo', x: x1 + ux * dashStart, y: y1 + uy * dashStart },
            { type: 'lineTo', x: x1 + ux * dashEnd, y: y1 + uy * dashEnd }
        ];
    }

    const centerStart = startPos + numSideCycles * cycle;
    const centerEnd = endPos - numSideCycles * cycle;

    if (centerEnd > centerStart) {
        yield [
            { type: 'moveTo', x: x1 + ux * centerStart, y: y1 + uy * centerStart },
            { type: 'lineTo', x: x1 + ux * centerEnd, y: y1 + uy * centerEnd }
        ];
    }
}

function generateDashedLCorner(
    cornerX: number, cornerY: number,
    leg1DirX: number, leg1DirY: number,
    leg2DirX: number, leg2DirY: number,
    legLen: number
): PathCommand[] {
    const commands: PathCommand[] = [];

    // Five dashes, the middle one bent around the corner.
    // Per leg, from the corner: d/2 + g + d + g + d = 3.7d, with g = 0.6d
    const d = legLen / 3.7;
    const g = d * 0.6;

    // One continuous path, so that the strokes join at the outside of the corner
    commands.push({
        type: 'moveTo',
        x: cornerX + leg1DirX * (d / 2),
        y: cornerY + leg1DirY * (d / 2)
    });
    commands.push({
        type: 'lineTo',
        x: cornerX,
        y: cornerY
    });
    commands.push({
        type: 'lineTo',
        x: cornerX + leg2DirX * (d / 2),
        y: cornerY + leg2DirY * (d / 2)
    });

    const addLegDashes = (dirX: number, dirY: number) => {
        const start2 = d / 2 + g;
        const end2 = start2 + d;
        commands.push({
            type: 'moveTo',
            x: cornerX + dirX * start2,
            y: cornerY + dirY * start2
        });
        commands.push({
            type: 'lineTo',
            x: cornerX + dirX * end2,
            y: cornerY + dirY * end2
        });

        const start3 = end2 + g;
        const end3 = start3 + d;
        commands.push({
            type: 'moveTo',
            x: cornerX + dirX * start3,
            y: cornerY + dirY * start3
        });
        commands.push({
            type: 'lineTo',
            x: cornerX + dirX * end3,
            y: cornerY + dirY * end3
        });
    };

    addLegDashes(leg1DirX, leg1DirY);
    addLegDashes(leg2DirX, leg2DirY);

    return commands;
}

function generateDashedRoundedCorner(
    cx: number, cy: number, arcR: number,
    startAngle: number, endAngle: number,
    lineExtend: number,
    dashLen: number, // above 0: dashes of this length, to match the adjacent edges; 0: five equal dashes
    leg1StartX: number, leg1StartY: number, leg1DirX: number, leg1DirY: number,
    leg2EndX: number, leg2EndY: number, leg2DirX: number, leg2DirY: number
): PathCommand[] {
    const commands: PathCommand[] = [];
    const arcLen = Math.abs(endAngle - startAngle) * arcR;
    const angleTotal = endAngle - startAngle;

    // Two dashes on each leg where they fit, one on the arc
    if (dashLen > 0) {
        const d = dashLen;
        const g = d * 0.6;

        const dCenter = Math.max(0, arcLen - 2 * g);

        commands.push({ type: 'moveTo', x: leg1StartX, y: leg1StartY });
        commands.push({ type: 'lineTo', x: leg1StartX + leg1DirX * d, y: leg1StartY + leg1DirY * d });

        const leg1Dash2Start = d + g;
        if (leg1Dash2Start < lineExtend) {
            const t2 = Math.min(leg1Dash2Start + d, lineExtend);
            commands.push({ type: 'moveTo', x: leg1StartX + leg1DirX * leg1Dash2Start, y: leg1StartY + leg1DirY * leg1Dash2Start });
            commands.push({ type: 'lineTo', x: leg1StartX + leg1DirX * t2, y: leg1StartY + leg1DirY * t2 });
        }

        if (dCenter > 0) {
            const startRad = startAngle + angleTotal * (g / arcLen);
            const endRad = startAngle + angleTotal * ((g + dCenter) / arcLen);
            commands.push({ type: 'moveTo', x: cx + Math.cos(startRad) * arcR, y: cy + Math.sin(startRad) * arcR });
            commands.push({ type: 'arc', cx, cy, r: arcR, startAngle: startRad, endAngle: endRad });
        }

        const leg2OriginX = leg2EndX - leg2DirX * lineExtend;
        const leg2OriginY = leg2EndY - leg2DirY * lineExtend;

        commands.push({ type: 'moveTo', x: leg2OriginX, y: leg2OriginY });
        commands.push({ type: 'lineTo', x: leg2OriginX + leg2DirX * d, y: leg2OriginY + leg2DirY * d });

        if (leg1Dash2Start < lineExtend) {
            const t2 = Math.min(leg1Dash2Start + d, lineExtend);
            commands.push({ type: 'moveTo', x: leg2OriginX + leg2DirX * leg1Dash2Start, y: leg2OriginY + leg2DirY * leg1Dash2Start });
            commands.push({ type: 'lineTo', x: leg2OriginX + leg2DirX * t2, y: leg2OriginY + leg2DirY * t2 });
        }

        return commands;
    }

    const totalLen = 2 * lineExtend + arcLen;

    // Five dashes and four gaps along leg 1, arc and leg 2: 5d + 4g = 7.4d, with g = 0.6d
    const d = totalLen / 7.4;
    const g = d * 0.6;

    // Distances along the path: leg 1 starts at 0, the arc at lineExtend, leg 2 at lineExtend + arcLen
    const dashPositions: { start: number; end: number }[] = [];
    let pos = 0;
    for (let i = 0; i < 5; i++) {
        dashPositions.push({ start: pos, end: pos + d });
        pos += d + g;
    }

    for (const dash of dashPositions) {
        const startPos = dash.start;
        const endPos = dash.end;

        if (endPos <= lineExtend && lineExtend > 0) {
            const t1 = startPos;
            const t2 = endPos;
            commands.push({ type: 'moveTo', x: leg1StartX + leg1DirX * t1, y: leg1StartY + leg1DirY * t1 });
            commands.push({ type: 'lineTo', x: leg1StartX + leg1DirX * t2, y: leg1StartY + leg1DirY * t2 });
        } else if (startPos >= lineExtend + arcLen) {
            const leg2OriginX = leg2EndX - leg2DirX * lineExtend;
            const leg2OriginY = leg2EndY - leg2DirY * lineExtend;
            const t1 = startPos - lineExtend - arcLen;
            const t2 = endPos - lineExtend - arcLen;
            commands.push({ type: 'moveTo', x: leg2OriginX + leg2DirX * t1, y: leg2OriginY + leg2DirY * t1 });
            commands.push({ type: 'lineTo', x: leg2OriginX + leg2DirX * t2, y: leg2OriginY + leg2DirY * t2 });
        } else if (startPos >= lineExtend && endPos <= lineExtend + arcLen) {
            const arcStart = startPos - lineExtend;
            const arcEnd = endPos - lineExtend;
            const startRad = startAngle + angleTotal * (arcStart / arcLen);
            const endRad = startAngle + angleTotal * (arcEnd / arcLen);
            commands.push({ type: 'moveTo', x: cx + Math.cos(startRad) * arcR, y: cy + Math.sin(startRad) * arcR });
            commands.push({ type: 'arc', cx, cy, r: arcR, startAngle: startRad, endAngle: endRad });
        } else {
            // The dash crosses from a leg to the arc: each part is drawn on its own
            if (startPos < lineExtend && lineExtend > 0) {
                const t1 = startPos;
                const t2 = Math.min(endPos, lineExtend);
                commands.push({ type: 'moveTo', x: leg1StartX + leg1DirX * t1, y: leg1StartY + leg1DirY * t1 });
                commands.push({ type: 'lineTo', x: leg1StartX + leg1DirX * t2, y: leg1StartY + leg1DirY * t2 });
            }
            const arcStartPos = Math.max(startPos, lineExtend) - lineExtend;
            const arcEndPos = Math.min(endPos, lineExtend + arcLen) - lineExtend;
            if (arcEndPos > arcStartPos) {
                const startRad = startAngle + angleTotal * (arcStartPos / arcLen);
                const endRad = startAngle + angleTotal * (arcEndPos / arcLen);
                commands.push({ type: 'moveTo', x: cx + Math.cos(startRad) * arcR, y: cy + Math.sin(startRad) * arcR });
                commands.push({ type: 'arc', cx, cy, r: arcR, startAngle: startRad, endAngle: endRad });
            }
            if (endPos > lineExtend + arcLen) {
                const leg2OriginX = leg2EndX - leg2DirX * lineExtend;
                const leg2OriginY = leg2EndY - leg2DirY * lineExtend;
                const t1 = Math.max(startPos - lineExtend - arcLen, 0);
                const t2 = endPos - lineExtend - arcLen;
                commands.push({ type: 'moveTo', x: leg2OriginX + leg2DirX * t1, y: leg2OriginY + leg2DirY * t1 });
                commands.push({ type: 'lineTo', x: leg2OriginX + leg2DirX * t2, y: leg2OriginY + leg2DirY * t2 });
            }
        }
    }

    return commands;
}

/** Keeps the radius positive when an inside guide is wider than the card's corner. */
const MIN_ARC_RADIUS = 1e-3;

/**
 * The guide of one card. Lengths are in the caller's unit: millimetres for the PDF, pixels on screen.
 * Empty for the solid rectangle styles, which the caller draws with a native rounded rectangle.
 */
export function generatePerCardGuide(
    contentW: number,
    contentH: number,
    radiusPx: number,
    guideWidthPx: number,
    style: GuideStyle,
    placement: 'inside' | 'outside' | 'center',
    targetLegExtendPx: number // length of a corner mark along each side, from the corner; normally 6.25 mm
): PathCommand[] {
    const commands: PathCommand[] = [];
    const halfStroke = guideWidthPx / 2;
    // The stroke touches the cut line from outside or inside, or is centred on it
    const offset = placement === 'outside' ? -halfStroke : placement === 'inside' ? halfStroke : 0;

    // On a small card the marks and the corners must stay within half its side
    const halfSide = Math.min(contentW, contentH) / 2;
    radiusPx = Math.max(0, Math.min(radiusPx, halfSide));
    targetLegExtendPx = Math.min(targetLegExtendPx, halfSide);

    const isRect = style.includes('rect');
    const isCorners = !isRect;
    // With square corners the rounded styles become the squared ones
    const isRounded = style.includes('rounded') && radiusPx > 0;
    const isDashed = style.includes('dashed');

    if (isRect) {
        const r = isRounded ? radiusPx : 0;
        const x = offset;
        const y = offset;
        const w = contentW - 2 * offset;
        const h = contentH - 2 * offset;

        if (isDashed) {
            if (r > 0) {
                // Based on the radius: the configurable length applies to the corner styles only
                const lineExtend = Math.min(r * 1.5, Math.max(0, halfSide - r));
                const arcR = Math.max(MIN_ARC_RADIUS, r + (placement === 'outside' ? halfStroke : placement === 'inside' ? -halfStroke : 0));

                // A leg holds two dashes and a gap (2.6d); without a leg the arc alone holds five dashes (7.4d)
                const hasLegs = lineExtend > 1e-9;
                const edgeDash = hasLegs ? lineExtend / 2.6 : (Math.PI / 2 * arcR) / 7.4;
                const cornerDash = hasLegs ? edgeDash : 0;
                const cornerGap = edgeDash * 0.6;

                // Clockwise from the top-left corner, each followed by the edge after it
                commands.push(...generateDashedRoundedCorner(r, r, arcR, Math.PI, Math.PI * 1.5, lineExtend, cornerDash,
                    r - arcR, r + lineExtend, 0, -1,
                    r + lineExtend, r - arcR, 1, 0));

                for (const seg of generateSymmetricDashedLine(r + lineExtend, r - arcR, contentW - r - lineExtend, r - arcR, edgeDash, cornerGap)) {
                    commands.push(...seg);
                }

                commands.push(...generateDashedRoundedCorner(contentW - r, r, arcR, -Math.PI / 2, 0, lineExtend, cornerDash,
                    contentW - r - lineExtend, r - arcR, 1, 0,
                    contentW - r + arcR, r + lineExtend, 0, 1));

                for (const seg of generateSymmetricDashedLine(contentW - r + arcR, r + lineExtend, contentW - r + arcR, contentH - r - lineExtend, edgeDash, cornerGap)) {
                    commands.push(...seg);
                }

                commands.push(...generateDashedRoundedCorner(contentW - r, contentH - r, arcR, 0, Math.PI / 2, lineExtend, cornerDash,
                    contentW - r + arcR, contentH - r - lineExtend, 0, 1,
                    contentW - r - lineExtend, contentH - r + arcR, -1, 0));

                for (const seg of generateSymmetricDashedLine(contentW - r - lineExtend, contentH - r + arcR, r + lineExtend, contentH - r + arcR, edgeDash, cornerGap)) {
                    commands.push(...seg);
                }

                commands.push(...generateDashedRoundedCorner(r, contentH - r, arcR, Math.PI / 2, Math.PI, lineExtend, cornerDash,
                    r + lineExtend, contentH - r + arcR, -1, 0,
                    r - arcR, contentH - r - lineExtend, 0, -1));

                for (const seg of generateSymmetricDashedLine(r - arcR, contentH - r - lineExtend, r - arcR, r + lineExtend, edgeDash, cornerGap)) {
                    commands.push(...seg);
                }
            } else {
                const cornerLen = targetLegExtendPx - offset;

                // Must match the dashes of generateDashedLCorner
                const cornerDash = cornerLen / 3.7;
                const cornerGap = cornerDash * 0.6;

                commands.push(...generateDashedLCorner(x, y, 1, 0, 0, 1, cornerLen));
                commands.push(...generateDashedLCorner(x + w, y, -1, 0, 0, 1, cornerLen));
                commands.push(...generateDashedLCorner(x + w, y + h, -1, 0, 0, -1, cornerLen));
                commands.push(...generateDashedLCorner(x, y + h, 1, 0, 0, -1, cornerLen));

                for (const seg of generateSymmetricDashedLine(x + cornerLen, y, x + w - cornerLen, y, cornerDash, cornerGap)) {
                    commands.push(...seg);
                }
                for (const seg of generateSymmetricDashedLine(x + w, y + cornerLen, x + w, y + h - cornerLen, cornerDash, cornerGap)) {
                    commands.push(...seg);
                }
                for (const seg of generateSymmetricDashedLine(x + w - cornerLen, y + h, x + cornerLen, y + h, cornerDash, cornerGap)) {
                    commands.push(...seg);
                }
                for (const seg of generateSymmetricDashedLine(x, y + h - cornerLen, x, y + cornerLen, cornerDash, cornerGap)) {
                    commands.push(...seg);
                }
            }
        } else {
            // Solid: drawn by the caller
        }
    } else if (isCorners) {
        const lineExtend = Math.max(0, targetLegExtendPx - radiusPx);

        // Marks shorter than the radius draw only this share of the 90° arc, centred on the corner
        const arcFraction = targetLegExtendPx >= radiusPx ? 1.0 : targetLegExtendPx / radiusPx;

        if (isRounded) {
            const arcR = Math.max(MIN_ARC_RADIUS, radiusPx + (placement === 'outside' ? halfStroke : placement === 'inside' ? -halfStroke : 0));

            if (isDashed) {
                if (arcFraction >= 1) {
                    commands.push(...generateDashedRoundedCorner(radiusPx, radiusPx, arcR, Math.PI, Math.PI * 1.5, lineExtend, 0,
                        radiusPx - arcR, radiusPx + lineExtend, 0, -1,
                        radiusPx + lineExtend, radiusPx - arcR, 1, 0));

                    commands.push(...generateDashedRoundedCorner(contentW - radiusPx, radiusPx, arcR, -Math.PI / 2, 0, lineExtend, 0,
                        contentW - radiusPx - lineExtend, radiusPx - arcR, 1, 0,
                        contentW - radiusPx + arcR, radiusPx + lineExtend, 0, 1));

                    commands.push(...generateDashedRoundedCorner(contentW - radiusPx, contentH - radiusPx, arcR, 0, Math.PI / 2, lineExtend, 0,
                        contentW - radiusPx + arcR, contentH - radiusPx - lineExtend, 0, 1,
                        contentW - radiusPx - lineExtend, contentH - radiusPx + arcR, -1, 0));

                    commands.push(...generateDashedRoundedCorner(radiusPx, contentH - radiusPx, arcR, Math.PI / 2, Math.PI, lineExtend, 0,
                        radiusPx + lineExtend, contentH - radiusPx + arcR, -1, 0,
                        radiusPx - arcR, contentH - radiusPx - lineExtend, 0, -1));
                } else {
                    const totalArcAngle = (Math.PI / 2) * arcFraction;

                    // Five dashes and four gaps: 7.4d
                    const dashAngle = totalArcAngle / 7.4;
                    const gapAngle = dashAngle * 0.6;

                    const addDashedCorner = (cx: number, cy: number, apex: number) => {
                        commands.push({
                            type: 'arc', cx, cy, r: arcR,
                            startAngle: apex - dashAngle / 2,
                            endAngle: apex + dashAngle / 2
                        });
                        const innerLeftStart = apex - dashAngle / 2 - gapAngle - dashAngle;
                        commands.push({
                            type: 'arc', cx, cy, r: arcR,
                            startAngle: innerLeftStart,
                            endAngle: innerLeftStart + dashAngle
                        });
                        const outerLeftStart = innerLeftStart - gapAngle - dashAngle;
                        commands.push({
                            type: 'arc', cx, cy, r: arcR,
                            startAngle: outerLeftStart,
                            endAngle: outerLeftStart + dashAngle
                        });
                        const innerRightStart = apex + dashAngle / 2 + gapAngle;
                        commands.push({
                            type: 'arc', cx, cy, r: arcR,
                            startAngle: innerRightStart,
                            endAngle: innerRightStart + dashAngle
                        });
                        const outerRightStart = innerRightStart + dashAngle + gapAngle;
                        commands.push({
                            type: 'arc', cx, cy, r: arcR,
                            startAngle: outerRightStart,
                            endAngle: outerRightStart + dashAngle
                        });
                    };

                    addDashedCorner(radiusPx, radiusPx, Math.PI * 1.25);
                    addDashedCorner(contentW - radiusPx, radiusPx, -Math.PI * 0.25);
                    addDashedCorner(contentW - radiusPx, contentH - radiusPx, Math.PI * 0.25);
                    addDashedCorner(radiusPx, contentH - radiusPx, Math.PI * 0.75);
                }
            } else {
                const halfArc = (Math.PI / 2) * arcFraction * 0.5;

                if (arcFraction >= 1) {
                    commands.push({ type: 'moveTo', x: radiusPx - arcR, y: radiusPx + lineExtend });
                    commands.push({ type: 'lineTo', x: radiusPx - arcR, y: radiusPx });
                    commands.push({ type: 'arc', cx: radiusPx, cy: radiusPx, r: arcR, startAngle: Math.PI, endAngle: Math.PI * 1.5 });
                    commands.push({ type: 'moveTo', x: radiusPx, y: radiusPx - arcR });
                    commands.push({ type: 'lineTo', x: radiusPx + lineExtend, y: radiusPx - arcR });

                    commands.push({ type: 'moveTo', x: contentW - radiusPx - lineExtend, y: radiusPx - arcR });
                    commands.push({ type: 'lineTo', x: contentW - radiusPx, y: radiusPx - arcR });
                    commands.push({ type: 'arc', cx: contentW - radiusPx, cy: radiusPx, r: arcR, startAngle: -Math.PI / 2, endAngle: 0 });
                    commands.push({ type: 'moveTo', x: contentW - radiusPx + arcR, y: radiusPx });
                    commands.push({ type: 'lineTo', x: contentW - radiusPx + arcR, y: radiusPx + lineExtend });

                    commands.push({ type: 'moveTo', x: contentW - radiusPx + arcR, y: contentH - radiusPx - lineExtend });
                    commands.push({ type: 'lineTo', x: contentW - radiusPx + arcR, y: contentH - radiusPx });
                    commands.push({ type: 'arc', cx: contentW - radiusPx, cy: contentH - radiusPx, r: arcR, startAngle: 0, endAngle: Math.PI / 2 });
                    commands.push({ type: 'moveTo', x: contentW - radiusPx, y: contentH - radiusPx + arcR });
                    commands.push({ type: 'lineTo', x: contentW - radiusPx - lineExtend, y: contentH - radiusPx + arcR });

                    commands.push({ type: 'moveTo', x: radiusPx + lineExtend, y: contentH - radiusPx + arcR });
                    commands.push({ type: 'lineTo', x: radiusPx, y: contentH - radiusPx + arcR });
                    commands.push({ type: 'arc', cx: radiusPx, cy: contentH - radiusPx, r: arcR, startAngle: Math.PI / 2, endAngle: Math.PI });
                    commands.push({ type: 'moveTo', x: radiusPx - arcR, y: contentH - radiusPx });
                    commands.push({ type: 'lineTo', x: radiusPx - arcR, y: contentH - radiusPx - lineExtend });
                } else {
                    const tlApex = Math.PI * 1.25;
                    commands.push({ type: 'arc', cx: radiusPx, cy: radiusPx, r: arcR, startAngle: tlApex - halfArc, endAngle: tlApex + halfArc });

                    const trApex = -Math.PI * 0.25;
                    commands.push({ type: 'arc', cx: contentW - radiusPx, cy: radiusPx, r: arcR, startAngle: trApex - halfArc, endAngle: trApex + halfArc });

                    const brApex = Math.PI * 0.25;
                    commands.push({ type: 'arc', cx: contentW - radiusPx, cy: contentH - radiusPx, r: arcR, startAngle: brApex - halfArc, endAngle: brApex + halfArc });

                    const blApex = Math.PI * 0.75;
                    commands.push({ type: 'arc', cx: radiusPx, cy: contentH - radiusPx, r: arcR, startAngle: blApex - halfArc, endAngle: blApex + halfArc });
                }
            }
        } else {
            const totalExtend = targetLegExtendPx - offset;

            if (isDashed) {
                commands.push(...generateDashedLCorner(offset, offset, 1, 0, 0, 1, totalExtend));
                commands.push(...generateDashedLCorner(contentW - offset, offset, -1, 0, 0, 1, totalExtend));
                commands.push(...generateDashedLCorner(contentW - offset, contentH - offset, -1, 0, 0, -1, totalExtend));
                commands.push(...generateDashedLCorner(offset, contentH - offset, 1, 0, 0, -1, totalExtend));
            } else {
                const x = offset;
                const y = offset;
                const w = contentW - 2 * offset;
                const h = contentH - 2 * offset;

                commands.push({ type: 'moveTo', x: x + totalExtend, y });
                commands.push({ type: 'lineTo', x, y });
                commands.push({ type: 'lineTo', x, y: y + totalExtend });

                commands.push({ type: 'moveTo', x: x + w - totalExtend, y });
                commands.push({ type: 'lineTo', x: x + w, y });
                commands.push({ type: 'lineTo', x: x + w, y: y + totalExtend });

                commands.push({ type: 'moveTo', x: x + w, y: y + h - totalExtend });
                commands.push({ type: 'lineTo', x: x + w, y: y + h });
                commands.push({ type: 'lineTo', x: x + w - totalExtend, y: y + h });

                commands.push({ type: 'moveTo', x: x + totalExtend, y: y + h });
                commands.push({ type: 'lineTo', x, y: y + h });
                commands.push({ type: 'lineTo', x, y: y + h - totalExtend });
            }
        }
    }

    return commands;
}
