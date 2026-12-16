/**
 * Compact bash output.
 *
 * Collapsed: one line per bash call —
 *
 *     Bash("ls -la")                                                        OK
 *
 * The status is right-aligned: `...` while running, `OK` on success, `ERR` on
 * failure. Expanding the result (app.tools.expand, usually ctrl+o) still
 * delegates to the built-in renderer, so the full output and warnings stay
 * available below the call line.
 *
 * Only rendering changes; the tool result sent to the model is untouched.
 */

import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

type Status = "run" | "ok" | "err";

interface BashRenderState {
	status?: Status;
}

/** `Bash("command")` on the left, the status right-aligned on the same line. */
class BashStatusLine implements Component {
	constructor(
		private readonly command: string,
		private readonly state: BashRenderState,
		private readonly theme: Theme,
	) {}

	render(width: number): string[] {
		const status = this.state.status;
		const right =
			status === "ok"
				? this.theme.fg("success", "OK")
				: status === "err"
					? this.theme.fg("error", "ERR")
					: this.theme.fg("muted", "...");

		const rightWidth = visibleWidth(right);
		const leftWidth = Math.max(1, width - rightWidth - 1);
		const prefix = 'Bash("';
		const closing = '")';
		const overhead = visibleWidth(prefix + closing);
		const left =
			leftWidth <= overhead
				? truncateToWidth(prefix + this.command + closing, leftWidth, "…", false)
				: prefix + truncateToWidth(this.command, leftWidth - overhead, "…", false) + closing;
		const gap = Math.max(1, width - visibleWidth(left) - rightWidth);

		return [this.theme.fg("toolTitle", left) + " ".repeat(gap) + right];
	}

	invalidate(): void {}
}

function formatCommand(command: unknown): string {
	const text = String(command ?? "")
		.replace(/\r\n/g, "\n")
		.trim();
	if (!text) return "";

	const lines = text
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean);
	if (lines.length <= 1) return lines[0] ?? "";

	// Keep heredocs and multi-line scripts readable: first line + line count.
	return `${lines[0]} … (${lines.length} lines)`;
}

export default function compactBash(pi: ExtensionAPI) {
	pi.registerToolRenderer((toolName, next) => {
		if (toolName !== "bash") return next();

		const base = next();
		if (!base) return undefined;

		return {
			...base,
			renderCall(args, theme, context) {
				return new BashStatusLine(
					formatCommand((args as { command?: unknown } | null | undefined)?.command),
					context.state as BashRenderState,
					theme,
				);
			},
			renderResult(result, options, theme, context) {
				const state = context.state as BashRenderState;
				state.status = options.isPartial ? "run" : context.isError ? "err" : "ok";

				if (!options.expanded) return EMPTY;

				if (!base.renderResult) return EMPTY;
				// Start from a fresh container: the previous component may be EMPTY.
				return base.renderResult(result, options, theme, { ...context, lastComponent: undefined });
			},
		};
	});
}

/** A result component that occupies no rows in the collapsed view. */
const EMPTY: Component = {
	render: () => [],
	invalidate: () => {},
};
