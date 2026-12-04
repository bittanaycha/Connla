import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Quote } from "lucide-react";
import { runSelectionAction, type SelectionAction } from "../components/selection-action.ts";
import type { CapturedSelection } from "../components/selection-text.ts";

const capture = { messageId: "m", range: {} as Range, selector: { text: "x", start: 0, end: 1, prefix: "", suffix: "" } } satisfies CapturedSelection;
const action = (over: Partial<SelectionAction>): SelectionAction => ({
	id: "a", label: "A", ariaLabel: "Do A", icon: Quote, onSelect: () => true, ...over,
});

describe("runSelectionAction", () => {
	it("reports handled only when the action took the selection", () => {
		assert.equal(runSelectionAction(action({ onSelect: () => true }), capture), true);
		assert.equal(runSelectionAction(action({ onSelect: () => false }), capture), false);
	});

	it("never runs an action whose selection is too long", () => {
		const tooLong = action({ disabledLabel: () => "Shorten selection", onSelect: () => assert.fail("must not run") });
		assert.equal(runSelectionAction(tooLong, capture), false);
	});
});
