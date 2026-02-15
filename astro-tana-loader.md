# Astro Content Loader for Tana

## Overview

Build a custom Astro content loader that pulls structured data from your Tana workspace at build time via the Tana MCP/Local API, making Tana nodes available as type-safe content collections in Astro. This turns Tana into a headless CMS for static sites.

## Background & Context

Astro's Content Layer API (v5+) lets you define custom loaders that fetch data from any source and populate content collections. The loader runs at build time, so your Tana data gets baked into static pages — no runtime dependency on Tana being available.

Tana's Local API exposes an MCP endpoint at `localhost:8262` with tools for searching nodes, reading node content, listing tags, and getting tag schemas. Since you already have a Cloudflare tunnel exposing this at `https://tana.nicobaier.com/`, you could even run builds from CI — though for most cases, local builds with Tana Desktop running is the simplest path.

**Key constraint**: The Tana Local API requires the desktop app to be running. For CI/CD, you'd need the tunnel or a cached/exported data approach.

## Architecture

```
┌─────────────┐     ┌──────────────────┐     ┌─────────────┐
│ Tana Desktop │────▶│ MCP Endpoint     │────▶│ Astro Loader│
│ (Local API)  │     │ localhost:8262   │     │ (build time)│
└─────────────┘     │ or tunnel URL    │     └──────┬──────┘
                    └──────────────────┘            │
                                                    ▼
                                              ┌───────────┐
                                              │ Content    │
                                              │ Collection │
                                              └───────────┘
```

The loader will:

1. Call `search_nodes` via MCP to find nodes matching a supertag
2. Call `read_node` for each result to get full content
3. Optionally call `get_tag_schema` to auto-generate the Zod schema
4. Parse and store entries in Astro's DataStore

## Design Decisions

### MCP vs Input API

The Input API is write-only — it can't read data. The Local API/MCP is the only way to query and read from Tana programmatically. The loader needs to speak MCP's HTTP transport protocol.

### Object Loader vs Inline Loader

Use the **object loader** pattern. It gives access to `meta` for storing sync tokens (e.g., last build timestamp), `generateDigest` for incremental updates, and `parseData` for schema validation. An inline loader would work for a proof-of-concept but lacks these capabilities.

### MCP Transport

Tana's MCP uses HTTP transport (streamable HTTP). The loader will make POST requests to the MCP endpoint with JSON-RPC payloads. This is simpler than dealing with SSE/stdio transports — it's just HTTP.

### One loader per supertag vs. configurable

Make it configurable: the user passes a supertag name or ID, and the loader fetches all nodes with that tag. This way you can have separate collections for `#blog-post`, `#recipe`, `#project`, etc.

## Implementation

### Project Structure

```
your-astro-site/
├── src/
│   ├── content/
│   │   └── config.ts          # Collection definitions
│   ├── loaders/
│   │   └── tana.ts            # The Tana content loader
│   └── pages/
│       └── blog/
│           └── [...slug].astro
├── astro.config.mjs
└── package.json
```

### Milestone 1: MCP Client Helper

Create a minimal MCP client that can call tools on Tana's Local API.

**`src/loaders/tana-mcp-client.ts`**

```typescript
interface MCPToolCall {
   name: string;
   arguments: Record<string, unknown>;
}

interface MCPResponse {
   result?: {
      content?: Array<{ type: string; text?: string }>;
   };
   error?: { code: number; message: string };
}

export class TanaMCPClient {
   private endpoint: string;
   private bearerToken?: string;
   private sessionId?: string;

   constructor(options: { endpoint?: string; bearerToken?: string }) {
      this.endpoint = options.endpoint ?? "http://localhost:8262/mcp";
      this.bearerToken = options.bearerToken;
   }

   /**
    * Initialize the MCP session. Tana's MCP uses HTTP transport
    * with JSON-RPC 2.0 messages.
    */
   async initialize(): Promise<void> {
      const response = await this.sendRequest("initialize", {
         protocolVersion: "2025-03-26",
         capabilities: {},
         clientInfo: { name: "astro-tana-loader", version: "1.0.0" },
      });

      // Send initialized notification
      await this.sendNotification("notifications/initialized", {});
   }

   /**
    * Call a tool on the Tana MCP server.
    */
   async callTool(tool: MCPToolCall): Promise<unknown> {
      const response = await this.sendRequest("tools/call", {
         name: tool.name,
         arguments: tool.arguments,
      });

      if (response.error) {
         throw new Error(`MCP error: ${response.error.message}`);
      }

      // Extract text content from the response
      const content = response.result?.content;
      if (!content?.length) return null;

      const textContent = content
         .filter((c) => c.type === "text" && c.text)
         .map((c) => c.text)
         .join("\n");

      // Attempt JSON parse
      try {
         return JSON.parse(textContent);
      } catch {
         return textContent;
      }
   }

   private async sendRequest(
      method: string,
      params: Record<string, unknown>,
   ): Promise<MCPResponse> {
      const headers: Record<string, string> = {
         "Content-Type": "application/json",
         Accept: "application/json, text/event-stream",
      };

      if (this.bearerToken) {
         headers["Authorization"] = `Bearer ${this.bearerToken}`;
      }

      if (this.sessionId) {
         headers["Mcp-Session-Id"] = this.sessionId;
      }

      const response = await fetch(this.endpoint, {
         method: "POST",
         headers,
         body: JSON.stringify({
            jsonrpc: "2.0",
            id: crypto.randomUUID(),
            method,
            params,
         }),
      });

      // Capture session ID from response
      const sessionHeader = response.headers.get("Mcp-Session-Id");
      if (sessionHeader) {
         this.sessionId = sessionHeader;
      }

      // Handle SSE responses (Tana may return these)
      const contentType = response.headers.get("content-type") ?? "";
      if (contentType.includes("text/event-stream")) {
         return this.parseSSEResponse(response);
      }

      return response.json();
   }

   private async sendNotification(
      method: string,
      params: Record<string, unknown>,
   ): Promise<void> {
      const headers: Record<string, string> = {
         "Content-Type": "application/json",
         Accept: "application/json, text/event-stream",
      };

      if (this.bearerToken) {
         headers["Authorization"] = `Bearer ${this.bearerToken}`;
      }

      if (this.sessionId) {
         headers["Mcp-Session-Id"] = this.sessionId;
      }

      await fetch(this.endpoint, {
         method: "POST",
         headers,
         body: JSON.stringify({
            jsonrpc: "2.0",
            method,
            params,
         }),
      });
   }

   private async parseSSEResponse(response: Response): Promise<MCPResponse> {
      const text = await response.text();
      const lines = text.split("\n");

      for (const line of lines) {
         if (line.startsWith("data: ")) {
            try {
               const data = JSON.parse(line.slice(6));
               if (data.result || data.error) {
                  return data;
               }
            } catch {
               // Continue to next line
            }
         }
      }

      return { result: { content: [] } };
   }
}
```

**Verify**: Write a quick test script that initializes the client and calls `list_workspaces` to confirm connectivity.

### Milestone 2: The Loader

**`src/loaders/tana.ts`**

```typescript
import type { Loader, LoaderContext } from "astro/loaders";
import { z } from "astro/zod";
import { TanaMCPClient } from "./tana-mcp-client";

export interface TanaLoaderOptions {
   /**
    * The supertag to query. Can be a tag name (searched) or a node ID.
    */
   supertag: string;

   /**
    * MCP endpoint URL. Defaults to local Tana.
    */
   endpoint?: string;

   /**
    * Bearer token for authentication (needed for tunnel access).
    */
   bearerToken?: string;

   /**
    * Maximum depth when reading nodes. Default: 3
    */
   readDepth?: number;

   /**
    * Additional search filters passed to search_nodes.
    */
   searchFilter?: Record<string, unknown>;

   /**
    * Transform function to reshape node data before storing.
    * Receives the raw node data and returns the entry data.
    */
   transform?: (node: TanaNode) => Record<string, unknown>;
}

interface TanaNode {
   id: string;
   name: string;
   description?: string;
   children?: TanaNode[];
   fields?: Record<string, unknown>;
   tags?: string[];
   createdAt?: string;
   editedAt?: string;
   [key: string]: unknown;
}

interface SearchResult {
   id: string;
   name: string;
   [key: string]: unknown;
}

export function tanaLoader(options: TanaLoaderOptions): Loader {
   return {
      name: "tana-loader",

      load: async (context: LoaderContext): Promise<void> => {
         const {
            store,
            logger,
            parseData,
            generateDigest,
            meta,
            renderMarkdown,
         } = context;

         const client = new TanaMCPClient({
            endpoint: options.endpoint,
            bearerToken: options.bearerToken,
         });

         logger.info(`Initializing Tana MCP connection`);

         try {
            await client.initialize();
         } catch (err) {
            logger.error(
               `Failed to connect to Tana MCP at ${options.endpoint ?? "localhost:8262"}. ` +
                  `Is Tana Desktop running with Local API enabled?`,
            );
            throw err;
         }

         // Search for nodes with the specified supertag
         logger.info(`Searching for nodes tagged #${options.supertag}`);

         const searchArgs: Record<string, unknown> = {
            ...(options.searchFilter ?? {}),
         };

         // If supertag looks like a node ID (alphanumeric, ~10 chars), use it directly.
         // Otherwise, search by name.
         const isNodeId = /^[a-zA-Z0-9_-]{8,}$/.test(options.supertag);
         if (isNodeId) {
            searchArgs.hasType = options.supertag;
         } else {
            searchArgs.textContains = `#${options.supertag}`;
         }

         const searchResults = (await client.callTool({
            name: "search_nodes",
            arguments: searchArgs,
         })) as SearchResult[] | null;

         if (!searchResults || !Array.isArray(searchResults)) {
            logger.warn(`No results found for #${options.supertag}`);
            return;
         }

         logger.info(`Found ${searchResults.length} nodes`);

         // Clear store for fresh data (full rebuild each time)
         store.clear();

         // Read each node and add to store
         for (const result of searchResults) {
            try {
               const nodeContent = (await client.callTool({
                  name: "read_node",
                  arguments: {
                     nodeId: result.id,
                     maxDepth: options.readDepth ?? 3,
                  },
               })) as string | null;

               // Build the entry data
               const rawData = options.transform
                  ? options.transform({ ...result, content: nodeContent })
                  : {
                       name: result.name,
                       ...result,
                       content: nodeContent,
                    };

               // Generate a URL-safe slug from the name
               const slug = slugify(result.name);

               const data = await parseData({
                  id: result.id,
                  data: rawData,
               });

               const digest = generateDigest(data);

               // If node content is markdown, render it
               let rendered;
               if (typeof nodeContent === "string" && nodeContent.trim()) {
                  try {
                     rendered = await renderMarkdown(nodeContent);
                  } catch {
                     // If markdown rendering fails, store as raw HTML
                     rendered = { html: nodeContent };
                  }
               }

               store.set({
                  id: result.id,
                  data: { ...data, slug },
                  digest,
                  ...(rendered ? { rendered } : {}),
               });
            } catch (err) {
               logger.warn(
                  `Failed to read node ${result.id} (${result.name}): ${err}`,
               );
            }
         }

         // Store build metadata
         meta.set("lastBuild", new Date().toISOString());
         meta.set("nodeCount", String(searchResults.length));

         logger.info(`Loaded ${store.values().length} entries from Tana`);
      },

      // Default schema — users can override in their collection config
      schema: async () =>
         z.object({
            name: z.string(),
            slug: z.string(),
            content: z.string().optional(),
         }),
   };
}

function slugify(text: string): string {
   return text
      .toLowerCase()
      .replace(/[^\w\s-]/g, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .trim();
}

export default tanaLoader;
```

**Verify**: Create a test collection and run `astro build` with Tana Desktop running. Check that entries appear in the build output.

### Milestone 3: Content Config & Usage

**`src/content/config.ts`**

```typescript
import { defineCollection, z } from "astro:content";
import { tanaLoader } from "../loaders/tana";

// Example: Blog posts from Tana
const blog = defineCollection({
   loader: tanaLoader({
      supertag: "blog-post", // or use the node ID of your #blog-post tag
      readDepth: 5,
      transform: (node) => ({
         title: node.name,
         // Extract fields from Tana's node structure
         // Adjust based on your actual tag schema
         description: node.fields?.description ?? "",
         publishDate: node.fields?.date ?? node.createdAt,
         tags: node.tags ?? [],
         content: node.content,
      }),
   }),
   schema: z.object({
      title: z.string(),
      slug: z.string(),
      description: z.string().default(""),
      publishDate: z.coerce.date().optional(),
      tags: z.array(z.string()).default([]),
      content: z.string().optional(),
   }),
});

// Example: Recipes from Tana
const recipes = defineCollection({
   loader: tanaLoader({
      supertag: "recipe",
      transform: (node) => ({
         title: node.name,
         ingredients: node.fields?.ingredients ?? [],
         content: node.content,
      }),
   }),
   schema: z.object({
      title: z.string(),
      slug: z.string(),
      ingredients: z.array(z.string()).default([]),
      content: z.string().optional(),
   }),
});

export const collections = { blog, recipes };
```

**Example page — `src/pages/blog/[...slug].astro`**:

```astro
---
import { getCollection, render } from "astro:content";

export async function getStaticPaths() {
  const posts = await getCollection("blog");
  return posts.map((post) => ({
    params: { slug: post.data.slug },
    props: { post },
  }));
}

const { post } = Astro.props;
const { Content } = await render(post);
---

<article>
  <h1>{post.data.title}</h1>
  {post.data.publishDate && (
    <time>{post.data.publishDate.toLocaleDateString()}</time>
  )}
  <Content />
</article>
```

## Important Considerations

### Tana's MCP Response Format

The `search_nodes` and `read_node` tools return data in formats that may vary. The `read_node` tool returns markdown-formatted content. You'll need to test with your actual workspace to see the exact shape of the data and adjust the `transform` function accordingly. A good approach:

1. Start without a `transform` — log the raw data
2. Inspect the structure
3. Write a `transform` that maps Tana fields to your Astro schema

### Authentication for Tunnel Access

If building from CI using your Cloudflare tunnel at `tana.nicobaier.com`, pass the bearer token:

```typescript
loader: tanaLoader({
  supertag: "blog-post",
  endpoint: "https://tana.nicobaier.com/mcp",
  bearerToken: import.meta.env.TANA_BEARER_TOKEN,
}),
```

Store `TANA_BEARER_TOKEN` in your `.env` file or CI secrets.

### Rate Limiting

Tana's Local API doesn't have strict rate limits documented, but be respectful — add a small delay between `read_node` calls if you have many entries. For large collections (100+ nodes), consider adding a `Promise.all` with a concurrency limiter like `p-limit`:

```typescript
import pLimit from "p-limit";
const limit = pLimit(3); // 3 concurrent reads

await Promise.all(
   searchResults.map((result) => limit(() => readAndStoreNode(result))),
);
```

### Incremental Builds

The loader currently does a full rebuild each time. For incremental support, you could use `meta` to store the last build timestamp and use `editedAt` from nodes to skip unchanged entries. The `digest` field already supports this — if a node's digest matches, `store.set()` returns `false` and skips the update.

### Handling `search_nodes` Arguments

The exact arguments for `search_nodes` depend on Tana's MCP tool definitions. The common patterns based on the codemode MCP project:

```typescript
// Search by tag type
{
   hasType: "tagNodeId123";
}

// Text search
{
   textContains: "some text";
}

// Combined with AND
{
   and: [{ hasType: "tagId" }, { is: "todo" }];
}
```

Test with your workspace to confirm the exact argument format your Tana version supports.

## Next Steps

1. **Prototype first** — get a basic version working with a single supertag
2. **Inspect the data** — log what `search_nodes` and `read_node` actually return
3. **Refine the transform** — map Tana's field structure to your desired schema
4. **Add field extraction** — parse Tana's hierarchical node/field structure into flat data
5. **Package it** — once stable, extract to an npm package (`astro-tana-loader`)
6. **Dev mode** — add file watcher support for live reload during `astro dev`

## Additional Resources

- [Astro Content Loader API Reference](https://docs.astro.build/en/reference/content-loader-reference/)
- [Tana Local API & MCP Documentation](https://tana.inc/docs/local-api-mcp)
- [Tana MCP Codemode (API surface reference)](https://github.com/fabiogaliano/tana-mcp-codemode)
- [MCP Specification — HTTP Transport](https://spec.modelcontextprotocol.io/specification/basic/transports/#streamable-http)
