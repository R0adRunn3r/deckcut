/**
 * What every game module must pass: one suite, called by each module's own
 * conformance test with samples of its real lists and with files or answers of
 * its real catalogue. A game is added by writing its module and making this
 * pass; registry.test.ts fails for a registered game without it.
 *
 * Each subject has a file of its own in conformance/. A module that is not
 * registered yet is added to the games for its own test.
 */
import { describe, expect, it } from "vitest";
import { addGameForTests, games } from "./registry";
import { describeIdentity } from "./conformance/identity.testutil";
import { describeLists } from "./conformance/lists.testutil";
import { describeWrittenLines } from "./conformance/written.testutil";
import { describeSharing } from "./conformance/sharing.testutil";
import { describeFields } from "./conformance/fields.testutil";
import { describePictures } from "./conformance/pictures.testutil";
import { describeBulkCatalogue, withItsFiles } from "./conformance/bulk.testutil";
import { describeNames } from "./conformance/names.testutil";
import { describeChoices } from "./conformance/choices.testutil";
import { describeLiveCatalogue } from "./conformance/live.testutil";
import { missingProofs, type ConformanceSetup } from "./conformance/setup.testutil";

export { PENDING, missingProofs, type ConformanceSetup, type LineCase, type ListSample } from "./conformance/setup.testutil";

export function describeGameModule(setup: ConformanceSetup): void {
    if (!games().some((game) => game.id === setup.module.id)) addGameForTests(setup.module);

    describe(`game module "${setup.module.id}"`, () => {
        withItsFiles(setup);
        it("is set up to prove everything it declares", () => {
            expect(missingProofs(setup), "The conformance setup of the module leaves out what these need").toEqual([]);
        });

        describeIdentity(setup);
        describeLists(setup);
        describeWrittenLines(setup);
        describePictures(setup);
        describeFields(setup);
        describeLiveCatalogue(setup);
        describeBulkCatalogue(setup);
        describeNames(setup);
        describeChoices(setup);
        describeSharing(setup);
    });
}
