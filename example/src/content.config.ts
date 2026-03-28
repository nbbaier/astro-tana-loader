// src/content.config.ts

import { defineCollection, z } from "astro:content";
import { feedLoader } from "@ascorbic/feed-loader";
import { tanaLoader } from "astro-tana-loader";

const releases = defineCollection({
	loader: feedLoader({
		url: "https://github.com/withastro/astro/releases.atom",
	}),
});
const posts = defineCollection({
	loader: tanaLoader({
		endpoint: import.meta.env.TANA_ENDPOINT,
		token: import.meta.env.TANA_TOKEN,
		tagId: "8TXlLFLsIWeJ",
		fetchFields: true,
		includeChildren: true,
	}),
	schema: z.object({
		name: z.string(),
		description: z.string().optional(),
		created: z.string().optional(),
		tags: z.array(z.string()).optional(),
		published: z.string().optional(),
		children: z
			.array(
				z.object({
					id: z.string(),
					name: z.string().optional(),
					description: z.string().optional(),
					tags: z.array(z.string()).optional(),
					tagIds: z.array(z.string()).optional(),
					created: z.string().optional(),
					childCount: z.number().optional(),
				}),
			)
			.optional(),
	}),
});

const podcasts = defineCollection({
	loader: feedLoader({
		url: "https://feeds.99percentinvisible.org/99percentinvisible",
	}),
});

export const collections = { posts, releases, podcasts };
