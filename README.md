# astro-tana-loader

An [Astro Content Loader](https://docs.astro.build/en/reference/content-loader-reference/) that pulls nodes from [Tana](https://tana.inc) via the local API, turning your Tana workspace into a content source for Astro sites.

## Prerequisites

- **Astro 5.0+** (Content Loader API is v5+)
- **Tana local API** running and accessible (e.g. via `cloudflared` tunnel or directly at `localhost:8262`)
- **Tana Personal Access Token** for authentication

## Install

```bash
npm install astro-tana-loader
```

Or for local development, reference it directly in your Astro project:

```json
// package.json
{
   "dependencies": {
      "astro-tana-loader": "file:../astro-tana-loader"
   }
}
```

## Quick Start

### 1. Set your environment variables

```bash
# .env
TANA_ENDPOINT=https://tana.yourdomain.com
TANA_TOKEN=your-personal-access-token
```

### 2. Define a collection

```typescript
// src/content.config.ts
import { defineCollection, z } from "astro:content";
import { tanaLoader } from "astro-tana-loader";

const posts = defineCollection({
   loader: tanaLoader({
      endpoint: import.meta.env.TANA_ENDPOINT,
      token: import.meta.env.TANA_TOKEN,
      tagId: "YOUR_SUPERTAG_ID", // e.g. the ID of your #post tag
      fetchFields: true,
   }),
   schema: z.object({
      name: z.string(),
      description: z.string().optional(),
      created: z.string().optional(),
      tags: z.array(z.string()).optional(),
      // Fields from your supertag are available as underscore_case keys
      // e.g. a "Published Date" field becomes "published_date"
   }),
});

export const collections = { posts };
```

### 3. Query in your pages

```astro
---
// src/pages/index.astro
import { getCollection } from "astro:content";

const posts = await getCollection("posts");
---

<ul>
  {posts.map((post) => (
    <li>
      <h2>{post.data.name}</h2>
      <p>{post.data.description}</p>
      <time>{post.data.created}</time>
    </li>
  ))}
</ul>
```

## Loaders

### `tanaLoader` — Search by Tag

Fetches all nodes matching a Tana supertag. This is the primary loader for most use cases.

```typescript
tanaLoader({
   endpoint: "https://tana.yourdomain.com",
   token: "your-token",
   tagId: "abc123", // Required: supertag ID
   limit: 100, // Max nodes (API caps at 100)
   fetchFields: true, // Fetch field values from children
   fieldDepth: 1, // Depth for field extraction
   bodyField: "content", // Field to use as renderable body
   transform: (node, fields) => ({
      // Custom data mapping
      title: node.name,
      slug: node.name.toLowerCase().replace(/\s+/g, "-"),
      date: node.created,
   }),
});
```

#### Options

| Option        | Type       | Default | Description                             |
| ------------- | ---------- | ------- | --------------------------------------- |
| `endpoint`    | `string`   | —       | Base URL of the Tana local API          |
| `token`       | `string`   | —       | Personal Access Token                   |
| `tagId`       | `string`   | —       | Supertag ID to search for               |
| `limit`       | `number`   | `100`   | Max nodes to fetch                      |
| `fetchFields` | `boolean`  | `false` | Extract field values from node children |
| `fieldDepth`  | `number`   | `1`     | Depth for field extraction              |
| `bodyField`   | `string`   | —       | Field name to use as entry body content |
| `transform`   | `function` | —       | Custom transform for entry data         |

### `tanaCollectionLoader` — Children of a Node

Fetches children of a specific parent node. Useful for loading items under a daily node, project, or any container.

```typescript
tanaCollectionLoader({
   endpoint: "https://tana.yourdomain.com",
   token: "your-token",
   parentNodeId: "xyz789", // Required: parent node ID
   fetchAll: true, // Paginate through all children
   fetchDetails: false, // Fetch full details per child
   filterByTag: "tweet", // Only include children with this tag
   transform: (child, details) => ({
      title: child.name,
      tags: child.tags,
   }),
});
```

#### Options

| Option         | Type       | Default | Description                        |
| -------------- | ---------- | ------- | ---------------------------------- |
| `endpoint`     | `string`   | —       | Base URL of the Tana local API     |
| `token`        | `string`   | —       | Personal Access Token              |
| `parentNodeId` | `string`   | —       | Node whose children become entries |
| `limit`        | `number`   | `50`    | Page size for child fetching       |
| `fetchAll`     | `boolean`  | `true`  | Paginate through all children      |
| `fetchDetails` | `boolean`  | `false` | Fetch full node details per child  |
| `filterByTag`  | `string`   | —       | Filter children by tag name        |
| `transform`    | `function` | —       | Custom transform for entry data    |

## Examples

### Blog posts from a #post supertag

```typescript
const blog = defineCollection({
   loader: tanaLoader({
      endpoint: import.meta.env.TANA_ENDPOINT,
      token: import.meta.env.TANA_TOKEN,
      tagId: "YOUR_POST_TAG_ID",
      fetchFields: true,
      bodyField: "content",
   }),
   schema: z.object({
      name: z.string(),
      description: z.string().optional(),
      created: z.string().optional(),
      tags: z.array(z.string()).optional(),
      status: z.string().optional(),
      slug: z.string().optional(),
   }),
});
```

### Curated links from today's daily node

```typescript
const todayLinks = defineCollection({
   loader: tanaCollectionLoader({
      endpoint: import.meta.env.TANA_ENDPOINT,
      token: import.meta.env.TANA_TOKEN,
      parentNodeId: "TODAYS_DAY_NODE_ID",
      filterByTag: "website",
   }),
   schema: z.object({
      name: z.string(),
      tags: z.array(z.string()).optional(),
      created: z.string().optional(),
   }),
});
```

### Recipes with custom field mapping

```typescript
const recipes = defineCollection({
   loader: tanaLoader({
      endpoint: import.meta.env.TANA_ENDPOINT,
      token: import.meta.env.TANA_TOKEN,
      tagId: "YOUR_RECIPE_TAG_ID",
      fetchFields: true,
      transform: (node, fields) => {
         const fieldMap = Object.fromEntries(
            (fields ?? []).map((f) => [f.name.toLowerCase(), f.value]),
         );
         return {
            name: node.name,
            cuisine: fieldMap["cuisine"] ?? "unknown",
            servings: fieldMap["servings"] ?? "",
            ingredients: fieldMap["ingredients"] ?? [],
            created: node.created,
         };
      },
   }),
   schema: z.object({
      name: z.string(),
      cuisine: z.string(),
      servings: z.string(),
      ingredients: z.union([z.string(), z.array(z.string())]),
      created: z.string().optional(),
   }),
});
```

## How It Works

1. At build time, Astro calls the loader's `load()` method
2. The loader hits the Tana local API (through your tunnel if remote)
3. Nodes are fetched via search (`hasType` query) or children pagination
4. Optionally, field values are extracted from each node's children
5. Data is validated against your Zod schema and stored in Astro's data store
6. Your pages query the collection like any other Astro content collection

## Finding Tag IDs

You can find tag IDs in Tana by:

- Using the MCP `list_tags` tool
- Looking at the URL when viewing a tag's search results in Tana
- Using the `search_nodes` MCP tool to find nodes and inspect their `tagIds`

## Limitations

- The Tana search API caps results at 100 per query (no cursor pagination)
- Field extraction requires an additional API call per node (`fetchFields: true`)
- The loader does a full reload on each build (no incremental sync yet)
- Requires the Tana local API to be running and accessible at build time

## Development

```bash
git clone <repo>
cd astro-tana-loader
npm install
npm run build     # compile TypeScript
npm run dev       # watch mode
```

## License

MIT
