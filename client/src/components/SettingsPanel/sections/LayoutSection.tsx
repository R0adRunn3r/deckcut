import { useSettingsStore } from "@/store/settings";
import { Label } from "flowbite-react";
import { PageSizeControl } from "../../LayoutSettings/PageSizeControl";
import { NumberInput } from "@/components/common";
import { useNormalizedInput } from "@/hooks/useInputHooks";
import { useId } from "react";
import { hintClass } from "@/components/TwoSided/common/styles";
import { gridNoteStrings } from "@/components/CardSize/strings";

export function LayoutSection() {
    const columns = useSettingsStore((state) => state.columns);
    const rows = useSettingsStore((state) => state.rows);
    const setColumns = useSettingsStore((state) => state.setColumns);
    const setRows = useSettingsStore((state) => state.setRows);
    // Set when a change of card size changed the grid; cleared when the user edits columns or rows
    const adjusted = useSettingsStore((state) => state.gridAdjustedForCardSize);
    const noteId = useId();

    const columnsInput = useNormalizedInput(
        columns,
        (value) => setColumns(value),
        { min: 1, max: 10, isInteger: true }
    );

    const rowsInput = useNormalizedInput(
        rows,
        (value) => setRows(value),
        { min: 1, max: 10, isInteger: true }
    );

    return (
        <div className="space-y-4">
            <PageSizeControl />

            <div>
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <Label htmlFor="columns-input">Columns</Label>
                        <NumberInput
                            id="columns-input"
                            ref={columnsInput.inputRef}
                            className="w-full"
                            min={1}
                            max={10}
                            defaultValue={columnsInput.defaultValue}
                            onChange={columnsInput.handleChange}
                            onBlur={columnsInput.handleBlur}
                            placeholder={columns.toString()}
                            aria-describedby={adjusted ? noteId : undefined}
                        />
                    </div>
                    <div>
                        <Label htmlFor="rows-input">Rows</Label>
                        <NumberInput
                            id="rows-input"
                            ref={rowsInput.inputRef}
                            className="w-full"
                            min={1}
                            max={10}
                            defaultValue={rowsInput.defaultValue}
                            onChange={rowsInput.handleChange}
                            onBlur={rowsInput.handleBlur}
                            placeholder={rows.toString()}
                            aria-describedby={adjusted ? noteId : undefined}
                        />
                    </div>
                </div>
                <div aria-live="polite">
                    {adjusted && <p id={noteId} className={`mt-2 ${hintClass}`}>{gridNoteStrings.adjusted(adjusted.columns, adjusted.rows)}</p>}
                </div>
            </div>
        </div>
    );
}
