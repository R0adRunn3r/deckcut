import { describeGameModule } from "../conformance.testutil";
import { gameFolder } from "../recordedAnswers.testutil";
import { ownModule } from "./index";

describeGameModule({
    module: ownModule,
    folder: gameFolder("own"),
});
