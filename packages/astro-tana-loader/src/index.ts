/**
 * astro-tana-loader
 *
 * An Astro Content Loader that fetches nodes from Tana's local API
 * and exposes them as content collections.
 *
 * Designed to work with a Tana local API endpoint
 */

export { tanaCollectionLoader } from "./collection-loader";
export { tanaLoader } from "./loader";
export type {
	TanaCollectionLoaderOptions,
	TanaFieldValue,
	TanaLoaderOptions,
	TanaNode,
} from "./types";
