# Agent control switch (GF-9)

Owner decisions: desktop app, and hosted page through a local helper; pair once and remembered;
scripts and file access always blocked; connected sign A (top bar, with Disconnect); security review
before it lands. Picture: `src/components/drafts/McpSwitchDraft.tsx`.

## Shape

```
agent (Claude Code) --stdio--> helper process --ws://127.0.0.1:4013--> DEViLBOX page or desktop app
```

- The helper (`server/src/mcp/helper.ts`) is an MCP stdio program that the agent starts. Commands enter
  it only through its own stdin. It has no socket on which another program can submit a command.
- The page dials the helper, never the other way. Off means the page makes no socket.
- The developer relay (port 4003, localhost pages, script tool included) is a separate path and stays as it was.
- One allow list and one parameter check (`src/lib/agentControl/agentTools.ts`), used by both sides.

## Threats and answers

| Threat | Answer |
|---|---|
| Another website dials the helper | The handshake is refused unless Origin is exactly `https://devilbox.uprough.net` or `file://` (desktop app). The Host header must be `127.0.0.1:4013`, which stops DNS rebinding. An accepted origin still has to pair. |
| A local program forges the origin, or a local HTML file (also `file://`) dials | It needs the pairing code or a stored secret. Without either the socket is closed; at most 8 sockets may wait, for 10 seconds each. |
| Guessing the code | 8 letters from an alphabet of 32 (40 bits), 5 minutes, one use, 5 tries. A try is counted before it is checked. A new code can only be made by the agent. |
| A local program takes port 4013 and plays helper | Pairing: the page sends a proof made from the code (PBKDF2, 200,000 rounds), never the code; it saves nothing until the other side proves the code too. Later: the helper must prove it knows the stored hash before the page sends anything derived from its secret or accepts a command. |
| A stolen or replayed secret | Fresh random numbers from both sides go into each proof, so recorded traffic is useless. The secret is 32 random bytes; the helper stores only its SHA-256, in a file with mode 0600 in a folder with mode 0700. It is never logged. Removing the pairing makes it worthless. |
| An agent calls a blocked tool | The helper does not register the tool. Each call to the page is checked again in the helper, and again in the page. A new tool is blocked until somebody adds its name to the list. |
| An agent reaches scripts or addresses through an allowed tool | The parameter check refuses SuperCollider and every web audio module type (the named ones load script from another web site too), `url`-like fields, addresses as values (also with control characters in them, or starting with `//`) and prototype keys at any depth. Library loads may send file bytes to the page, but not project files or zip files, which could hold such instruments. |
| A pairing the user forgot | Settings lists every pairing with its dates and a Remove button. The helper forgets a pairing that was not used for 90 days. While an agent is connected the sign cannot be hidden. |
| The user wants it to stop | Disconnect, switching off and Remove close the socket at once. Disconnect stays in force after a reload until the user connects again. |

## Not covered

- A program that runs as the same user can read the browser profile, the agent's own settings and the
  helper's memory. No local pairing can stop it.
- Script that already runs in the page's origin can read the page's secret from local storage.
- A stolen hash file together with a recording of the loopback traffic yields the secret. Recording
  loopback traffic needs administrator rights.
