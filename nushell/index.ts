/**
 * Replaces the `bash` tool's interpreter with Nushell. If permission-gate is
 * loaded too, it is handed nu's own parser (gate.ts) via EVENTS.analyzer, so
 * the same rules, /gate command and config apply to nu scripts. Without `nu`
 * in PATH this extension does nothing.
 *
 * `$XDG_CONFIG_HOME/nushell/pi.nu` is sourced before every script if it exists.
 */

import { accessSync, constants, existsSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { createBashTool } from "@mariozechner/pi-coding-agent";
import { EVENTS } from "../permission-gate/types.ts";
import { analyzeNu } from "./gate.ts";

export default function (pi: ExtensionAPI) {
	// pi checks shellPath with access(2), so a bare name would never be found.
	const nu = (process.env.PATH ?? "")
		.split(delimiter)
		.map((dir) => join(dir, "nu"))
		.find((p) => {
			try {
				accessSync(p, constants.X_OK);
				return true;
			} catch {
				return false;
			}
		});
	if (!nu) return;
	// session_start: every extension's listeners exist by then, whatever the load order.
	pi.on("session_start", () => { pi.events.emit(EVENTS.analyzer, analyzeNu(nu)); });

	// There is no tty: nu would draw box tables clipped to 80 columns with
	// "..." cells. Light borders, no index column and a wide render keep
	// output complete and cheap in tokens. pi.nu may override.
	const prefix = [
		'$env.config.table.mode = "light"',
		'$env.config.table.index_mode = "never"',
		"$env.config.footer_mode = \"never\"",
		"$env.config.hooks.display_output = { table --expand --width 200 }",
	];
	const rc = join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "nushell", "pi.nu");
	if (existsSync(rc)) prefix.push(`source ${JSON.stringify(rc)}`);
	const bash = createBashTool(process.cwd(), { shellPath: nu, commandPrefix: prefix.join("; ") });
	pi.registerTool({
		...bash,
		label: "nushell",
		description:
			"Execute a Nushell (nu) script in the current working directory — this tool runs nu, NOT bash/POSIX sh. " +
			"Returns stdout and stderr, truncated to the last 2000 lines or 50KB. Optional timeout in seconds.",
		promptSnippet: "Run Nushell scripts (nu syntax, not POSIX sh)",
		promptGuidelines: [
			"bash tool runs Nushell: no `&&`, `$(...)`, `>`, `export` or heredocs; use `;`, `(...)`, `| save file`, `$env.FOO = bar`. External commands work as usual; prefix with `^` when a nu built-in shadows them (`^ls`, `^rm`).",
			"bash tool runs Nushell: only the *last* expression's value is shown; use `print` (or `| print`) for intermediate results — `ls; open x.json` shows just the json.",
			"bash tool runs Nushell: prefer structured pipelines over text munging (`open x.json | get a.b`, `ls | where size > 1mb`, `| to json`), nuon for data files.",
			"bash tool runs Nushell: when rewriting a file you read from, `collect` first: `open f.nuon | where x > 1 | collect | save -f f.nuon`.",
		],
	});
}
