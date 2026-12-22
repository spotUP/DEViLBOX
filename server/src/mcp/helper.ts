#!/usr/bin/env node
/**
 * DEViLBOX agent helper (GF-9): the program an AI agent starts to control the hosted page or the
 * desktop app. Speaks MCP on stdin and stdout; the page connects to it on 127.0.0.1.
 * Run: npx tsx server/src/mcp/helper.ts   (docs/MCP_DEBUGGING_GUIDE.md, "Agent control for users")
 *
 * This is not the developer path: index.ts and the relay on port 4003 serve localhost pages.
 */
import { homedir } from 'os';
import { join } from 'path';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { AgentHelper, createHelperServer, extraOrigins, PAGE_ORIGINS } from './agentHelper';

async function main(): Promise<void> {
  // Read when mcpServer loads: a user's computer has no DEViLBOX server of its own.
  process.env.DEVILBOX_API_BASE ??= 'https://devilbox.uprough.net';

  const helper = new AgentHelper({
    dir: join(homedir(), '.devilbox'),
    origins: [...PAGE_ORIGINS, ...extraOrigins(process.env.DEVILBOX_HELPER_LOCAL_PAGE)],
    agentName: () => mcp.server.getClientVersion()?.name ?? 'Agent',
  });
  const mcp = await createHelperServer(helper);

  const stop = (): void => { helper.close(); process.exit(0); };
  process.stdin.on('end', stop);
  process.stdin.on('close', stop);
  await mcp.connect(new StdioServerTransport());
  // A second agent session keeps running without the port; each call tries again.
  await helper.listen().catch((e: Error) => console.error(`[agent-helper] ${e.message}`));
}

main().catch((e) => {
  console.error('[agent-helper] Fatal error:', e);
  process.exit(1);
});
