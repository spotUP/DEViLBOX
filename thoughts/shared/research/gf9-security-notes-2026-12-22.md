# GF-9 agent control: notes for the security review

Not landed. Plan and threat table: `thoughts/shared/plans/2026-12-22-agent-control-switch.md`.

## Entry points

| Entry | Who may call it | Check | Where |
|---|---|---|---|
| Helper stdin/stdout (MCP) | The process that started the helper (the agent) | None beyond being the parent process. Only allow-listed tools and `start_pairing` are registered | `server/src/mcp/helper.ts`, `createHelperServer` in `agentHelper.ts` |
| Helper socket `ws://127.0.0.1:4013` | A page with Origin exactly `https://devilbox.uprough.net` or `file://`, and Host `127.0.0.1:4013` | `verifyClient`; at most 8 waiting sockets, 10 s to finish the handshake; then code or secret. No path to submit a command: a live page can send answers and `forget` only | `AgentHelper.listen`, `accept`, `onLiveMessage` in `server/src/mcp/agentHelper.ts` |
| Same port, plain HTTP | Anyone local | Always 404 | `AgentHelper.listen` |
| `DEVILBOX_HELPER_LOCAL_PAGE` (environment) | Whoever starts the helper | Adds one origin, only `http://localhost:<port>` or `http://127.0.0.1:<port>` | `extraOrigins` |
| `DEVILBOX_API_BASE` (environment) | Whoever starts the helper | Not checked. Library searches and downloads go there; default is the hosted site | `helper.ts`, `mcpServer.ts` |
| Page, incoming calls | The helper on the live link only | Switch on, not paused, helper proved itself, then `agentCallRefusal` | `answer` in `src/bridge/agentLinkClient.ts` |
| Developer relay, port 4003 | Localhost pages, clients without an Origin, and the paths `/mcp`, `/controller`, `/probe` | `acceptsConnection`. The two opt-ins for the hosted page (`DEVILBOX_MCP_ALLOW_HOSTED` and `devilbox.mcp.allowHosted`) are removed. Scripts still work there | `server/src/mcp/wsRelay.ts`, `src/bridge/MCPBridge.ts` |

## Pairing

- Code: 8 characters from 32 (40 bits), `crypto.randomInt`, in helper memory only. 5 minutes, one use, 5 tries, each counted before it is checked. A new code replaces the old one. The agent sees it, because the agent shows it to the user.
- Exchange: both sides send a random 16-byte number. Key = PBKDF2-SHA-256 (code, both numbers, 200,000 rounds). Page and helper prove the key with HMAC-SHA-256 under different roles.
- Secret: 32 random bytes made by the helper, sent XORed with an HMAC under a third role.
- Stored in the helper: SHA-256 of the secret in `~/.devilbox/agent-pairings.json`, file 0600, folder 0700, written to a temporary file and renamed.
- Stored in the page: the secret in readable form in local storage, key `devilbox-agent-control`.
- Later connections: the helper first proves it knows the stored hash; then the page sends the secret XORed with an HMAC keyed by that hash. The helper hashes the result.
- Compared with `sameHex` (constant time for equal lengths), helper and page.
- Revoked: Remove in Settings deletes the page's copy. It deletes the helper's copy only when that pairing is the connected one. The helper drops a pairing unused for 90 days.
- Disconnect, switching off and Remove close the socket at once; the page ignores what the old socket still delivers.
- Logging: the helper logs only port errors and fatal errors. No code, secret or proof is logged by these files. The code is in the agent's own transcript.

## Tools

One list, `AGENT_TOOLS` in `src/lib/agentControl/agentTools.ts`. A tool not on it is blocked, new ones included. Enforced in three places:

1. `createMcpServer({ allowTool })`: other tools are not registered in the helper.
2. `AgentHelper.callPage`: `agentCallRefusal` before a call is sent.
3. `answer` in the page: `agentCallRefusal` before dispatch.

Blocked on purpose: `evaluate_script`, `execute_command`, `batch`, `load_file`, `play_fur`, `dj_load_file`, `dj_vj_action`, `voice_to_notes`, `set_instrument_sample`, every `export_*`, `share_song`, `open_share`, `hard_reload`, and the test and measuring tools. The server tools that touch the disk were listed from the `readFile` and `writeFileSync` calls in `mcpServer.ts`; none of them is on the list.

`load_file` exists as a page call only, behind the library loads: file bytes only, no path, no project file, no zip.

Allowed tools also get a parameter check at every depth: SuperCollider and all WAM types, `script`, `url` and `uri` fields, addresses as values, prototype keys.

Found and closed on 2026-12-22 while preparing this review:
- An address with a tab or control character inside, or starting with `//`, passed the check.
- `WAMOBXd`, `WAMBigMuff` and the other named WAM types passed, and those load script from `mainline.i3s.unice.fr`.

## Unsure, look here first

1. The parameter check is a block list inside allowed tools (`create_instrument`, `update_instrument`, `update_synth_config`, `set_master_effects`, `update_master_effect`). A synth or effect that takes script or an address under a field name the check does not know would pass. I searched `src` for `new Function`, `eval` and `fetch` on configuration; I did not read all synth engines.
2. An address in a field with an ordinary name is refused only when it has a scheme or starts with `//`. A path on the same site, such as `/api/...`, passes unless the field name ends in `url` or `uri`.
3. `load_file` in the page trusts the file name for "project file". `classifySong` picks projects by name, so a renamed one should not open as a project. Importers for third-party formats parse untrusted bytes, as they do for any download.
4. `file://` as an origin also covers any HTML file opened from disk. It still needs the code or a secret.
5. The Origin that the packaged desktop app really sends was not measured. In development it loads `http://localhost:5173`, which needs `DEVILBOX_HELPER_LOCAL_PAGE`.
6. A public page that dials 127.0.0.1 may meet a browser permission question or a block. Not tried in any browser.
7. Whoever holds port 4013 first wins. A false helper cannot connect or learn the secret, but it does see the pairing ids and can keep the real one away.
8. A false helper that is running while the user types a code gets one PBKDF2-based proof to search offline. With 40 bits and 200,000 rounds this should outlast the code, and the secret does not depend on that code afterwards.
9. A call that already started in the page when Disconnect is pressed runs to its end.
10. An open dialog covers the sign in the top bar.
11. Text in a song, such as sample names, reaches the agent and can hold instructions aimed at it. The allow list limits the damage to the open song.
12. `helper.ts` loads `mcpServer.ts`, which reads the repository's `.env` into the helper's process. No tool returns the environment.

## Tests

`server/src/mcp/agentHelper.test.ts`, `server/src/mcp/relayRefusesHostedOrigin.test.ts`, `src/lib/agentControl/agentTools.test.ts`, `src/bridge/__tests__/agentLinkClient.test.ts` (real helper and page client over a real socket).
