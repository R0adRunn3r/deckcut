import { MID, MUTE, SOFT } from "./art";
import { Acc, Badge, Figure, Grid3, Head, Paper } from "./parts";

/** A sheet of card fronts turning over onto its backs, lined up. */
export function SetupFigure({ className }: { className?: string }) {
    const backs = [];
    for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
            backs.push(
                <g key={`${r}-${c}`}>
                    <rect x={5 + c * 22} y={5 + r * 32} width={20} height={30} rx={1.5} className={`${SOFT} ${MID}`} strokeWidth={1.5} />
                    <path d={`M${15 + c * 22} ${13 + r * 32}l5 7-5 7-5-7z`} fill="none" className={MUTE} strokeWidth={1.5} />
                </g>,
            );
        }
    }
    return (
        <Figure className={className}>
            <Paper x={30} y={22} w={74} h={104} />
            <Grid3 x={30} y={22} w={74} h={104} />
            <g transform="translate(136 22)">
                <Paper x={0} y={0} w={74} h={104} />
                {backs}
            </g>
            <Acc d="M90 16 C 108 -2, 132 -2, 150 16" />
            <Head x={150} y={16} angle={50} />
            <path d="M67 134v6h40M173 134v6h-42" fill="none" className={MUTE} strokeWidth={1.5} strokeDasharray="3 3" strokeLinecap="round" />
            <Badge cx={120} cy={142} />
        </Figure>
    );
}
