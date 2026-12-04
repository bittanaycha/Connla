import type { LucideIcon } from "lucide-react";
import type { CapturedSelection } from "./selection-text";

/** One action over a captured tutor selection. Cite and Ask are the two the
 *  transcript popup runs; each lives with the feature that owns it. */
export interface SelectionAction {
	id: string;
	label: string;
	ariaLabel: string;
	icon: LucideIcon;
	/** A reason the action can't run for this selection (e.g. "Shorten
	 *  selection"): shown instead of the label, button disabled. */
	disabledLabel?: (capture: CapturedSelection) => string | null;
	/** Return true when handled: the selection clears and the popup closes. */
	onSelect: (capture: CapturedSelection) => boolean;
}

export function runSelectionAction(action: SelectionAction, capture: CapturedSelection): boolean {
	if (action.disabledLabel?.(capture)) return false;
	return action.onSelect(capture);
}
