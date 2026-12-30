/** The setup's figures. All decorative (aria-hidden): the text beside each one must say what it shows. */
import type { FlipEdge, ManualFeed } from "@/helpers/duplex/types";
import { ACC, ACC_FILL, ACC_SOFT, BG, GHOST, MID, MUTE, SOFT, cls } from "./art";
import { Acc, Badge, Figure, Grid3, Head, Lines, Paper, TopMark } from "./parts";

type P = { className?: string };

/** Turning the sheet over. `wrong`: the back came out upside down. */
export function FlipFigure({ edge, wrong = false, className }: P & { edge: FlipEdge; wrong?: boolean }) {
    const tone = wrong ? MUTE : ACC;
    if (edge === "short") {
        return (
            <Figure className={className}>
                <Paper x={30} y={40} w={64} h={92} />
                <Lines x={40} y={58} w={44} n={4} />
                <path d="M14 40h96" fill="none" className={tone} strokeWidth={2} strokeDasharray="5 5" strokeLinecap="round" />
                {!wrong && <Acc d="M62 18 A9 22 0 0 1 62 62" width={2} dash="2 4" opacity={0.7} />}
                <path d="M62 62 A9 22 0 0 1 62 18" fill="none" className={tone} strokeWidth={2.25} strokeLinecap="round" />
                <Head x={63} y={17.5} angle={10} tone={wrong ? "mute" : "acc"} />
                <path d="M130 86h8" fill="none" className={MUTE} strokeWidth={2} strokeLinecap="round" />
                <Head x={140} y={86} angle={0} size={5} tone="mute" />
                <Paper x={152} y={40} w={64} h={92} />
                <g transform={wrong ? "rotate(180 184 86)" : undefined}>
                    <TopMark cx={184} y={48} />
                    <Lines x={162} y={72} w={44} n={4} gap={8} tone="mute" />
                </g>
                {wrong && <Badge cx={216} cy={40} kind="cross" />}
            </Figure>
        );
    }
    return (
        <Figure className={className}>
            <Paper x={30} y={34} w={64} h={92} />
            <Lines x={40} y={50} w={44} n={4} />
            <path d="M94 18v126" fill="none" className={tone} strokeWidth={2} strokeDasharray="5 5" strokeLinecap="round" />
            {!wrong && <Acc d="M116 84 A22 9 0 0 0 72 84" width={2} dash="2 4" opacity={0.7} />}
            <path d="M72 84 A22 9 0 0 0 116 84" fill="none" className={tone} strokeWidth={2.25} strokeLinecap="round" />
            <Head x={116.5} y={83} angle={-80} tone={wrong ? "mute" : "acc"} />
            <path d="M130 80h8" fill="none" className={MUTE} strokeWidth={2} strokeLinecap="round" />
            <Head x={140} y={80} angle={0} size={5} tone="mute" />
            <Paper x={152} y={34} w={64} h={92} />
            <g transform={wrong ? "rotate(180 184 80)" : undefined}>
                <TopMark cx={184} y={42} />
                <Lines x={162} y={66} w={44} n={4} gap={8} tone="mute" />
            </g>
            {wrong && <Badge cx={216} cy={34} kind="cross" />}
        </Figure>
    );
}

/** Manual two-sided: the printed sheet goes back into the printer. */
export function ManualFigure({ className }: P) {
    return (
        <Figure className={className}>
            <rect x={58} y={78} width={124} height={50} rx={8} className={SOFT} stroke="currentColor" strokeWidth={2} />
            <path d="M70 78v-8a4 4 0 0 1 4-4h92a4 4 0 0 1 4 4v8" fill="none" stroke="currentColor" strokeWidth={2} />
            <rect x={76} y={112} width={88} height={8} rx={2} className="fill-white dark:fill-gray-600" stroke="currentColor" strokeWidth={2} />
            <circle cx={164} cy={92} r={3} fill="currentColor" />
            <path d="M140 92h14" fill="none" className={MID} strokeWidth={2} strokeLinecap="round" />
            <g transform="rotate(-8 116 36)">
                <Paper x={92} y={14} w={48} h={40} />
                <Lines x={100} y={24} w={30} n={3} />
            </g>
            <Acc d="M120 58v10" />
            <Head x={120} y={70} angle={90} />
            <Acc d="M150 20 C 166 14, 176 26, 168 40" />
            <Head x={167} y={41} angle={110} />
        </Figure>
    );
}

/** The sheet held against a lamp, the back's lines showing through. */
export function LampFigure({ className }: P) {
    return (
        <Figure className={className}>
            <path d="M22 140h44" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" />
            <path d="M44 140V92l20-30" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
            <path d="M52 50l30-12 10 22-30 14z" className={SOFT} stroke="currentColor" strokeWidth={2} strokeLinejoin="round" />
            <path d="M96 52l14-5M98 64l15 1M94 76l12 8" fill="none" className={ACC} strokeWidth={2} strokeLinecap="round" />
            <g transform="rotate(4 168 80)">
                <Paper x={128} y={18} w={82} h={116} />
                <path d="M152 46v18M144 55h16" fill="none" stroke="currentColor" strokeWidth={1.5} />
                <path d="M154.5 44v22" fill="none" className={GHOST} strokeWidth={3} strokeLinecap="round" />
                <Lines x={140} y={92} w={56} n={3} gap={8} />
                <path d="M182 34v14M176 41h12" fill="none" stroke="currentColor" strokeWidth={1.5} />
                <path d="M184 32v18" fill="none" className={GHOST} strokeWidth={3} strokeLinecap="round" />
            </g>
            <path d="M128 132 c-6 -2 -9 6 -4 10 l10 6 c5 2 9 -3 6 -8z" className="fill-white dark:fill-gray-600" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" />
            <path d="M206 138 c6 -2 9 6 4 10 l-10 6 c-5 2 -9 -3 -6 -8z" className="fill-white dark:fill-gray-600" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" />
        </Figure>
    );
}

/** Thick card: a pin pushed through the small circle, across the scale. */
export function PinFigure({ className }: P) {
    return (
        <Figure className={className}>
            <Paper x={36} y={28} w={168} h={120} />
            <path d="M64 82h56" fill="none" stroke="currentColor" strokeWidth={1.5} />
            {Array.from({ length: 15 }, (_, i) => (
                <path key={i} d={`M${64 + i * 4} 82v${i % 4 === 0 ? 10 : i % 2 === 0 ? 7 : 4}`} fill="none" stroke="currentColor" strokeWidth={1.25} />
            ))}
            <circle cx={100} cy={86} r={4.5} fill="none" className={ACC} strokeWidth={1.75} />
            <path d="M100 86 L 150 30" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" />
            <circle cx={156} cy={24} r={11} className={cls(ACC_SOFT, ACC)} strokeWidth={2} />
            <path d="M140 120h40M140 128h28" fill="none" className={MID} strokeWidth={2} strokeLinecap="round" />
        </Figure>
    );
}

/** The print dialog; the numbers match the list of settings beside it. */
export function PrintDialogFigure({ className }: P) {
    const widths = [36, 44, 30];
    return (
        <Figure className={className}>
            <rect x={16} y={14} width={208} height={134} rx={8} className="fill-white dark:fill-gray-600" stroke="currentColor" strokeWidth={2} />
            <path d="M16 32h208" fill="none" className={MID} strokeWidth={2} />
            {[28, 37, 46].map((cx) => <circle key={cx} cx={cx} cy={23} r={2.5} className="fill-gray-300 dark:fill-gray-500" />)}
            <rect x={28} y={44} width={60} height={86} rx={2} className={cls(SOFT, MID)} strokeWidth={1.5} />
            <Grid3 x={28} y={44} w={60} h={86} />
            {[0, 1, 2].map((i) => (
                <g key={i}>
                    <rect x={100} y={46 + i * 28} width={112} height={22} rx={5} className={cls(ACC_SOFT, ACC)} strokeWidth={1.5} />
                    <circle cx={112} cy={57 + i * 28} r={7} className={ACC_FILL} />
                    <text x={112} y={60.5 + i * 28} textAnchor="middle" fontSize={10} fontWeight={700} fill="#fff" fontFamily="ui-sans-serif, system-ui, sans-serif">{i + 1}</text>
                    <path d={`M126 ${57 + i * 28}h${widths[i]}`} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" />
                    <path d={`M196 ${55 + i * 28}l3 3 3-3`} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
                </g>
            ))}
        </Figure>
    );
}

export function TrayFigure({ feed, className }: P & { feed: ManualFeed }) {
    if (feed === "rear") {
        return (
            <Figure className={className}>
                <path d="M92 18h56l6 52H86z" className="fill-white dark:fill-gray-600" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" />
                <path d="M76 70l8-64h72l8 64" fill="none" className={MID} strokeWidth={2} strokeLinejoin="round" />
                <rect x={44} y={66} width={152} height={58} rx={8} className={SOFT} stroke="currentColor" strokeWidth={2} />
                <path d="M72 124v10h96v-10" fill="none" stroke="currentColor" strokeWidth={2} />
                <circle cx={176} cy={84} r={3} fill="currentColor" />
                <Acc d="M168 24v30" width={2.5} />
                <Head x={168} y={55} angle={90} />
                <path d="M100 30h40M100 40h40" fill="none" className={MID} strokeWidth={2} strokeLinecap="round" strokeDasharray="1 5" />
            </Figure>
        );
    }
    return (
        <Figure className={className}>
            <rect x={44} y={12} width={152} height={54} rx={8} className={SOFT} stroke="currentColor" strokeWidth={2} />
            <path d="M60 66v8h120v-8" fill="none" stroke="currentColor" strokeWidth={2} />
            <path d="M56 74h128l8 74H48z" className={SOFT} stroke="currentColor" strokeWidth={2} strokeLinejoin="round" />
            <path d="M86 80h68l4 62H82z" className="fill-white dark:fill-gray-600" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" />
            <path d="M94 104h52M93 114h54M92 124h36" fill="none" className={MID} strokeWidth={2} strokeLinecap="round" />
            <Acc d="M120 98V84" width={2.5} />
            <Head x={120} y={83} angle={-90} />
            <Acc d="M120 60V36" width={2} dash="3 4" />
        </Figure>
    );
}

/** A bank card laid on the box printed on the front. */
export function CardCheckFigure({ className }: P) {
    return (
        <Figure className={className}>
            <Paper x={18} y={18} w={204} h={124} />
            <rect x={52} y={34} width={136} height={86} rx={6} fill="none" stroke="currentColor" strokeWidth={1.5} />
            <g transform="translate(-4 -6)">
                <rect x={56} y={40} width={136} height={86} rx={6} className={cls(ACC_SOFT, ACC)} strokeWidth={2} />
                <rect x={70} y={62} width={22} height={17} rx={3} fill="none" className={ACC} strokeWidth={1.75} />
                <path d="M70 100h56M70 110h34" fill="none" className={ACC} strokeWidth={2} strokeLinecap="round" />
            </g>
        </Figure>
    );
}

/** A card of the check sheet against a lamp: the cross inside the circle, the frames even. */
export function FramesFigure({ className }: P) {
    return (
        <Figure className={className}>
            <rect x={58} y={12} width={96} height={134} rx={7} className="fill-white dark:fill-gray-600" stroke="currentColor" strokeWidth={2} />
            <rect x={66} y={20} width={80} height={118} rx={4} fill="none" className={GHOST} strokeWidth={3.5} />
            <circle cx={106} cy={79} r={10} fill="none" className={GHOST} strokeWidth={3.5} />
            <path d="M94 79h24M106 67v24" fill="none" stroke="currentColor" strokeWidth={1.75} />
            <Badge cx={192} cy={54} r={18} />
            <path d="M164 106h52M164 116h40" fill="none" className={MID} strokeWidth={2} strokeLinecap="round" />
            <path d="M20 60h24M20 70h30M20 80h18" fill="none" className={MID} strokeWidth={2} strokeLinecap="round" />
        </Figure>
    );
}

/** Thick card: on the corrected test sheet the pin hole sits on 0. */
export function PinCheckFigure({ className }: P) {
    const ticks = [];
    const nums = [];
    for (let i = 0; i <= 28; i++) {
        const x = 50 + i * 5;
        const zero = i === 14;
        const len = zero ? 16 : i % 4 === 2 ? 11 : i % 2 === 0 ? 8 : 5;
        ticks.push(<path key={i} d={`M${x} 58v${len}`} fill="none" stroke="currentColor" strokeWidth={zero ? 2.5 : 1.2} />);
        if (i % 4 === 2) {
            nums.push(
                <text key={i} x={x} y={51} textAnchor="middle" fontSize={9} fontWeight={zero ? 700 : 400} fill="currentColor" fontFamily="ui-sans-serif, system-ui, sans-serif">
                    {Math.abs(i - 14) / 2}
                </text>,
            );
        }
    }
    return (
        <Figure className={className}>
            <Paper x={24} y={20} w={192} h={124} />
            <path d="M50 58h140" fill="none" stroke="currentColor" strokeWidth={1.5} />
            {ticks}
            {nums}
            <circle cx={120} cy={68} r={9.5} fill="none" className={ACC} strokeWidth={2} />
            <circle cx={120} cy={68} r={3.4} className={BG} stroke="currentColor" strokeWidth={1.75} />
            <path d="M50 104h84M50 114h56" fill="none" className={MID} strokeWidth={2} strokeLinecap="round" />
            <Badge cx={196} cy={40} r={13} />
        </Figure>
    );
}
