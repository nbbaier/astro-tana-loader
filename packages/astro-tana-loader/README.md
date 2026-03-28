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
      tagId: "abc123",
      fetchFields: true,
   }),
   schema: z.object({
      name: z.string(),
      created: z.string().optional(),
      published_date: z.string().optional(),
   }),
});
```
