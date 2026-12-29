// Writes a commit message with Kiro CLI: `kiro-cli chat --no-interactive`, trusting no tool and
// loading no workspace config (hooks, agents, MCP servers of the folder). Added locally (not upstream).

import { exec, home } from "herdr";

export const kiro = {
  tool: "kiro-cli",
  name: "Kiro",
  // Haiku first: the cheapest; "auto" lets Kiro choose.
  models: [["claude-haiku-5.5", "Claude Haiku 5.5"], ["auto", "Auto"]],
  // kiro-cli.svg in this folder: the ghost alone (eyes cut out), so the one-color tint stays readable.
  color: "#a476ff", // Kiro purple, a bit lighter to read on the dark panel
  async list() {
    const r = await exec("kiro-cli", ["chat", "--list-models", "--format", "json"], { cwd: home(), timeout: 15000 });
    const models = JSON.parse(r.stdout).models;
    return models.map((m) => [m.model_id, m.model_name === m.model_id ? m.model_id : m.model_name]);
  },
  run: (who, text, timeout) => exec("kiro-cli", ["chat", "--no-interactive", "--trust-tools=", "--workspace-trust", "untrusted",
    "--wrap", "never", "--output-format", "text", "--model", who.model, text], { cwd: home(), timeout }),
};
