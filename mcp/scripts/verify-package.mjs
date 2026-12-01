// Verifica o pacote extraído sem tocar na instalação nem nos bancos pessoais.
import assert from "node:assert/strict";
import path from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const [root, state, python] = process.argv.slice(2);
const client = new Client({ name: "pmal-package-smoke", version: "1.0.0" });
try {
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [path.join(root, "mcp/dist/index.js"), "--transport", "stdio"],
    cwd: root,
    env: { ...process.env, PMAL_PYTHON: python, PMAL_DATA_DIR: state, PMAL_DATABASE: "" },
    stderr: "pipe",
  }));
  assert.equal(client.getServerVersion().version, "0.4.0");
  assert.ok((await client.listTools()).tools.some((tool) => tool.name === "pmal_open_study_panel"));
  const panel = await client.callTool({ name: "pmal_open_study_panel", arguments: {} });
  assert.notEqual(panel.isError, true);
  const resource = await client.readResource({ uri: "ui://pmal/study/v4.html" });
  assert.equal(resource.contents[0].mimeType, "text/html;profile=mcp-app");
  const dashboard = await client.callTool({ name: "pmal_get_dashboard", arguments: {} });
  assert.notEqual(dashboard.isError, true);
  assert.equal(dashboard.structuredContent.attempts_total, 0);
  assert.ok(dashboard.structuredContent.corpus.documents > 26);
  console.log("Desktop: stdio, versão, ferramentas, painel, recurso UI e acervo aprovados.");
} finally {
  await client.close();
}
