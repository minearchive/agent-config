/**
 * Alias Extension
 *
 * Adds common muscle-memory aliases for built-in commands:
 *   /clear -> /new   (start a new session)
 *   /exit  -> /quit  (exit Pi)
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function aliasExtension(pi: ExtensionAPI) {
	pi.registerCommand("clear", {
		description: "Start a new session (alias for /new)",
		handler: async (_args, ctx) => {
			await ctx.newSession();
		},
	});

	pi.registerCommand("exit", {
		description: "Exit Pi (alias for /quit)",
		handler: async (_args, ctx) => {
			ctx.shutdown();
		},
	});
}
