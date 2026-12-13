import { describe, it, expect } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from './mcpServer';

async function toolOf(name: string): Promise<{ description?: string; inputSchema: { properties?: Record<string, { description?: string }> } }> {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createMcpServer({ callBrowser: async () => ({ ok: true }) }).connect(b);
  const client = new Client({ name: 't', version: '1' });
  await client.connect(a);
  const { tools } = await client.listTools();
  const tool = tools.find((t) => t.name === name);
  if (!tool) throw new Error(`no tool ${name}`);
  return tool as never;
}

describe('MCP tool descriptions match what the page does', () => {
  // Stop keeps the order position (useTransportStore.stop); agents read "reset" and edited the wrong pattern.
  it('stop says the position stays and names how to go back to the top', async () => {
    const d = (await toolOf('stop')).description ?? '';
    expect(d).not.toMatch(/reset/i);
    expect(d).toMatch(/seek_to/);
  });

  // setCell writes only given fields; an omitted volume stays 0, the XM empty byte. Agents read 0 as "volume zero".
  it('cell tools say volume 0 is the empty column', async () => {
    for (const name of ['set_cell', 'fill_range']) {
      const d = (await toolOf(name)).inputSchema.properties?.volume?.description ?? '';
      expect(d).toMatch(/0 = empty/);
      expect(d).toMatch(/0x10-0x50/);
    }
  });
});
