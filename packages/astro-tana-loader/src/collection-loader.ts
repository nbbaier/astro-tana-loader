/**
 * tanaCollectionLoader — Children-based Astro Content Loader
 *
 * Fetches all children of a specific Tana node and maps them to
 * Astro content collection entries. Useful for loading items under
 * a specific parent node (e.g. a project node, a daily node, etc.).
 *
 * Usage in src/content.config.ts:
 *
 *   import { defineCollection, z } from "astro:content";
 *   import { tanaCollectionLoader } from "astro-tana-loader";
 *
 *   const dailyItems = defineCollection({
 *     loader: tanaCollectionLoader({
 *       endpoint: "https://tana.nicobaier.com",
 *       token: import.meta.env.TANA_TOKEN,
 *       parentNodeId: "YOUR_NODE_ID",
 *       filterByTag: "tweet",
 *     }),
 *     schema: z.object({
 *       name: z.string(),
 *       tags: z.array(z.string()).optional(),
 *       created: z.string().optional(),
 *     }),
 *   });
 */

import type { Loader, LoaderContext } from "astro/loaders";
import { TanaClient } from "./client";
import type {
	TanaChildNode,
	TanaCollectionLoaderOptions,
	TanaNode,
} from "./types";

function coerceTags(tags: TanaChildNode["tags"]): string[] {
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

export function tanaCollectionLoader(
	options: TanaCollectionLoaderOptions,
): Loader {
	const {
		endpoint,
		token,
		parentNodeId,
		limit = 50,
		fetchAll = true,
		fetchDetails = false,
		filterByTag,
		transform,
	} = options;

	return {
		name: "tana-collection-loader",

		load: async (context: LoaderContext): Promise<void> => {
			const { store, logger, parseData, generateDigest } = context;

			const client = new TanaClient({ endpoint, token });

			logger.info(`Fetching children of node ${parentNodeId} from ${endpoint}`);

			let children: TanaChildNode[] = [];
			try {
				if (fetchAll) {
					children = await client.getAllChildren(parentNodeId, limit);
				} else {
					const page = await client.getChildren(parentNodeId, limit, 0);
					children = page.children;
				}
			} catch (err) {
				logger.error(`Failed to fetch children from Tana: ${err}`);
				throw err;
			}

			logger.info(`Fetched ${children.length} children`);

			// Apply tag filter if specified
			if (filterByTag) {
				const tagLower = filterByTag.toLowerCase();
				children = children.filter((child) =>
					coerceTags(child.tags).some((tag) => tag.toLowerCase() === tagLower),
				);
				logger.info(
					`Filtered to ${children.length} children with tag "${filterByTag}"`,
				);
			}

			// Filter out trashed nodes
			children = children.filter((child) => !child.inTrash);

			store.clear();

			for (const child of children) {
				let details: TanaNode | undefined;

				if (fetchDetails) {
					try {
						details = await client.readNode(child.id);
					} catch (err) {
						logger.warn(`Failed to fetch details for ${child.id}: ${err}`);
					}
				}

				let entryData: Record<string, unknown>;

				if (transform) {
					entryData = transform(child, details);
				} else {
					entryData = {
						name: child.name,
						tags: coerceTags(child.tags),
						tagIds: child.tagIds ?? [],
						created: child.created,
						childCount: child.childCount ?? 0,
						...(details
							? {
									description: details.description ?? "",
									breadcrumb: details.breadcrumb ?? [],
								}
							: {}),
					};
				}

				const data = await parseData({
					id: child.id,
					data: entryData,
				});

				const digest = generateDigest(data);

				store.set({
					id: child.id,
					data,
					digest,
				});
			}

			logger.info(`Stored ${store.entries().length} entries`);
		},
	};
}
