import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { NodeStreamableHTTPServerTransport } from "@modelcontextprotocol/node";
import { z } from "zod";
import { CoreClient } from "./core-client.js";
import { createToolCatalog } from "./tools.js";
import { registerDashboardResource } from "./ui-resource.js";
import { registerPrompts, SERVER_INSTRUCTIONS } from "./prompts.js";
/** runtime/ que acompanha o servidor, usado quando --project-root é omitido. */
export const BUNDLED_PROJECT_ROOT = fileURLToPath(new URL("../../runtime", import.meta.url));
function optionValue(argv, flag) {
    const index = argv.indexOf(flag);
    return index >= 0 ? argv[index + 1] : undefined;
}
export function parseProjectRoot(argv, cwd = process.cwd(), env = process.env) {
    const value = optionValue(argv, "--project-root") ?? env.PMAL_PROJECT_ROOT ?? BUNDLED_PROJECT_ROOT;
    return path.resolve(cwd, value);
}
/** Banco explícito; sem ele, o CoreClient usa PMAL_DATA_DIR (e copia o seed, se presente). */
export function parseDatabasePath(argv, cwd = process.cwd(), env = process.env) {
    const value = optionValue(argv, "--database") ?? env.PMAL_DATABASE?.trim();
    if (!value || value.includes("${"))
        return undefined;
    return path.resolve(cwd, value);
}
export function parseTransport(argv) {
    const index = argv.indexOf("--transport");
    const value = index >= 0 ? argv[index + 1] : "http";
    if (value !== "http" && value !== "stdio") {
        throw new Error("Transporte deve ser http ou stdio.");
    }
    return value;
}
export function createPmalServer(projectRoot, options = {}) {
    const server = new McpServer({ name: "treinador-pmal-oficial", version: "0.5.0" }, {
        instructions: SERVER_INSTRUCTIONS,
    });
    const ownsCore = !options.core;
    const core = options.core ?? new CoreClient(projectRoot, undefined, options.databasePath);
    if (options.includeUi !== false)
        registerDashboardResource(server);
    registerPrompts(server);
    for (const entry of createToolCatalog(core, { includeRender: options.includeUi !== false })) {
        const { inputSchema, outputSchema, ...definition } = entry.definition;
        server.registerTool(entry.name, { ...definition, inputSchema: z.object(inputSchema),
            ...(outputSchema ? { outputSchema: z.object(outputSchema) } : {}) }, async (input) => entry.handler(input));
    }
    const close = server.close.bind(server);
    server.close = async () => {
        if (ownsCore)
            await core.close();
        await close();
    };
    return server;
}
export function startHttpServer(projectRoot, port, options = {}) {
    const cleanups = new Set();
    const sharedCore = new CoreClient(projectRoot, undefined, options.databasePath);
    const httpServer = createServer(async (request, response) => {
        const address = httpServer.address();
        const actualPort = address && typeof address !== "string" ? address.port : port;
        const allowedHosts = new Set([`127.0.0.1:${actualPort}`, `localhost:${actualPort}`]);
        const origin = request.headers.origin;
        if (!allowedHosts.has(request.headers.host ?? "") ||
            (origin !== undefined && ![...allowedHosts].some((host) => origin === `http://${host}`))) {
            response.writeHead(403).end("Forbidden");
            return;
        }
        const url = new URL(request.url ?? "/", `http://127.0.0.1:${actualPort}`);
        if (origin) {
            response.setHeader("Access-Control-Allow-Origin", origin);
            response.setHeader("Vary", "Origin");
        }
        if (request.method === "GET" && url.pathname === "/") {
            response.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
            response.end("Treinador PMAL Oficial MCP");
            return;
        }
        if (request.method === "OPTIONS" && url.pathname === "/mcp") {
            response.writeHead(204, {
                "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS",
                "Access-Control-Allow-Headers": "content-type, mcp-session-id, mcp-protocol-version, last-event-id",
                "Access-Control-Expose-Headers": "Mcp-Session-Id",
            });
            response.end();
            return;
        }
        if (url.pathname === "/mcp" && ["POST", "GET", "DELETE"].includes(request.method ?? "")) {
            response.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id");
            const server = createPmalServer(projectRoot, { ...options, core: sharedCore });
            const transport = new NodeStreamableHTTPServerTransport({
                sessionIdGenerator: undefined,
                enableJsonResponse: true,
            });
            response.on("close", () => {
                const cleanup = (async () => {
                    try {
                        await transport.close();
                    }
                    finally {
                        await server.close();
                    }
                })();
                cleanups.add(cleanup);
                void cleanup.then(() => cleanups.delete(cleanup), () => cleanups.delete(cleanup));
            });
            try {
                await server.connect(transport);
                await transport.handleRequest(request, response);
            }
            catch {
                if (!response.headersSent)
                    response.writeHead(500).end("Internal server error");
            }
            return;
        }
        response.writeHead(404).end("Not Found");
    });
    httpServer.on("close", () => {
        void sharedCore.close();
    });
    httpServer.listen(port, "127.0.0.1");
    return Object.assign(httpServer, {
        async shutdown() {
            await new Promise((resolve, reject) => httpServer.close((error) => error ? reject(error) : resolve()));
            await Promise.all([...cleanups]);
            await sharedCore.close();
        },
    });
}
const isEntryPoint = process.argv[1]
    ? path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
    : false;
if (isEntryPoint) {
    const arguments_ = process.argv.slice(2);
    const projectRoot = parseProjectRoot(arguments_);
    const transport = parseTransport(arguments_);
    const databasePath = parseDatabasePath(arguments_);
    if (transport === "stdio") {
        const server = createPmalServer(projectRoot, { databasePath });
        let closing = false;
        const shutdown = () => {
            if (closing)
                return;
            closing = true;
            void server.close().finally(() => process.exit(0));
        };
        process.once("SIGINT", shutdown);
        process.once("SIGTERM", shutdown);
        process.stdin.once("end", shutdown);
        await server.connect(new StdioServerTransport());
    }
    else {
        const port = Number(process.env.PORT ?? 8787);
        startHttpServer(projectRoot, port, { databasePath });
    }
}
