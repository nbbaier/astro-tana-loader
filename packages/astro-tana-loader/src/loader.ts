/**
 * tanaLoader — Search-based Astro Content Loader
 *
 * Fetches all nodes matching a Tana supertag and maps them to
 * Astro content collection entries.
 *
 * Usage in src/content.config.ts:
 *
 *   import { defineCollection, z } from "astro:content";
 *   import { tanaLoader } from "astro-tana-loader";
 *
 *   const posts = defineCollection({
 *     loader: tanaLoader({
 *       endpoint: "https://tana.nicobaier.com",
 *       token: import.meta.env.TANA_TOKEN,
 *       tagId: "YOUR_TAG_ID",
 *       fetchFields: true,
 *     }),
 *     schema: z.object({
 *       name: z.string(),
 *       description: z.string().optional(),
 *       created: z.string().optional(),
 *       tags: z.array(z.string()).optional(),
 *       // Any additional fields from your supertag schema
 *     }),
 *   });
 */

import type { Loader, LoaderContext } from "astro/loaders";
import { TanaClient } from "./client";
import { extractFields, fieldsToRecord } from "./fields";
import type {
	TanaChildNode,
	TanaFieldValue,
	TanaLoaderOptions,
	TanaNode,
} from "./types";

function coerceTags(tags: TanaNode["tags"]): string[] {
	if (!tags) return [];
	return tags
		.map((tag) => {
			if (typeof tag === "string") return tag;
			if (tag && typeof tag === "object") {
				const name = (tag as { name?: unknown }).name;
				return typeof name === "string" ? name : "";
			}
			return "";
		})
		.filter(Boolean);
}

export function tanaLoader(options: TanaLoaderOptions): Loader {
	const {
		endpoint,
		token,
		tagId,
		limit = 100,
		fetchFields = false,
		includeChildren = false,
		childrenLimit = 200,
		fieldDepth = 1,
		transform,
		bodyField,
	} = options;

	return {
		name: "tana-loader",

		load: async (context: LoaderContext): Promise<void> => {
			const { store, logger, parseData, generateDigest, meta } = context;

			const client = new TanaClient({ endpoint, token });

			logger.info(`Fetching nodes with tag ${tagId} from ${endpoint}`);

			// Check if data has changed using a simple timestamp-based approach
			const now = new Date().toISOString();

			let nodes: TanaNode[] = [];
			try {
				nodes = await client.searchByTag(tagId, limit);
			} catch (err) {
				logger.error(`Failed to fetch from Tana: ${err}`);
				throw err;
			}

			logger.info(`Fetched ${nodes.length} nodes`);

			// Clear and reload (search API doesn't support incremental sync easily)
			store.clear();

			for (const node of nodes) {
				// Skip trashed nodes
				if (node.inTrash) continue;

				let fields: TanaFieldValue[] = [];
				let fieldRecord: Record<string, string | string[]> = {};
				let nodeChildren: TanaChildNode[] = [];
				let bodyContent: string | undefined;

				// Optionally fetch field values from children
				if (fetchFields || includeChildren) {
					try {
						const detailed = await client.readNodeWithChildren(
							node.id,
							childrenLimit,
						);
						if (detailed.children) {
							nodeChildren = detailed.children;
							if (fetchFields) {
								fields = extractFields(detailed.children as TanaChildNode[]);
								fieldRecord = fieldsToRecord(fields);
							}

							// Extract body content if specified
							if (bodyField && fetchFields) {
								const body = fields.find(
									(f) => f.name.toLowerCase() === bodyField.toLowerCase(),
								);
								if (body) {
									bodyContent = Array.isArray(body.value)
										? body.value.join("\n")
										: body.value;
								}
							}
						}
					} catch (err) {
						logger.warn(`Failed to fetch fields for node ${node.id}: ${err}`);
					}
				}

				// Build the entry data
				let entryData: Record<string, unknown>;

				if (transform) {
					entryData = transform(node, fields);
				} else {
					const children = includeChildren
						? nodeChildren
							.map((child) => ({
								id: child.id,
								name: child.name,
								description: child.description,
								tags: coerceTags(child.tags),
								tagIds: child.tagIds ?? [],
								created: child.created,
								childCount: child.childCount ?? 0,
							}))
						: [];

					entryData = {
						name: node.name,
						description: node.description ?? "",
						created: node.created,
						tags: coerceTags(node.tags),
						tagIds: node.tagIds ?? [],
						breadcrumb: node.breadcrumb ?? [],
						...(includeChildren ? { children } : {}),
						...fieldRecord,
					};
				}

				const data = await parseData({
					id: node.id,
					data: entryData,
				});

				const digest = generateDigest(data);

				const entry: {
					id: string;
					data: typeof data;
					digest: string;
					body?: string;
					rendered?: { html: string };
				} = {
					id: node.id,
					data,
					digest,
				};

				// If there's body content, store it for rendering
				if (bodyContent) {
					entry.body = bodyContent;
				}

				// If the node description has markdown-like content, we can render it
				if (node.description && !bodyContent) {
					entry.body = node.description;
				}

				store.set(entry);
			}

			meta.set("lastSync", now);
			logger.info(`Stored ${store.entries().length} entries`);
		},
	};
}
