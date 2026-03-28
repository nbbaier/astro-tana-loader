/**
 * Types for the Astro Tana Content Loader
 */

/** A Tana node as returned by the search/read APIs */
export interface TanaNode {
	id: string;
	name: string;
	description?: string;
	tags?: Array<string | { name?: string }>;
	tagIds?: string[];
	workspaceId?: string;
	docType?: string;
	created?: string;
	breadcrumb?: string[];
	inTrash?: boolean;
	childCount?: number;
}

/** A child node (from get_children) */
export interface TanaChildNode {
        id: string;
        name: string;
	tags?: Array<string | { name?: string }>;
        tagIds?: string[];
        childCount?: number;
        created?: string;
        inTrash?: boolean;
        description?: string;
        children?: TanaChildNode[];
        content?: TanaChildNode[];
}

/** A field value extracted from a node's children */
export interface TanaFieldValue {
	name: string;
	value: string | string[];
}

/** Configuration for connecting to the Tana API */
export interface TanaApiConfig {
	/**
	 * Base URL of the Tana local API.
	 * e.g. "https://tana.nicobaier.com" or "http://localhost:8262"
	 */
	endpoint: string;

	/**
	 * Tana Personal Access Token for authentication.
	 * Passed as Bearer token in the Authorization header.
	 */
	token: string;
}

/**
 * Options for the tanaLoader (search-based).
 *
 * Fetches nodes matching a search query and maps them to collection entries.
 */
export interface TanaLoaderOptions extends TanaApiConfig {
	/**
	 * Tag ID to search for (uses hasType query).
	 * All nodes tagged with this supertag will be returned.
	 */
	tagId: string;

	/**
	 * Maximum number of nodes to fetch.
	 * The Tana API caps this at 100 per request.
	 * @default 100
	 */
	limit?: number;

	/**
	 * Whether to fetch each node's children to extract field values.
	 * This makes additional API calls per node but gives you field data.
	 * @default false
	 */
	fetchFields?: boolean;

	/**
	 * Include non-field children in the entry data.
	 * @default false
	 */
	includeChildren?: boolean;

	/**
	 * Maximum number of child nodes to fetch when extracting fields or children.
	 * @default 200
	 */
	childrenLimit?: number;

	/**
	 * Maximum depth when reading node children for field extraction.
	 * @default 1
	 */
	fieldDepth?: number;

	/**
	 * Custom transform function applied to each node before it's stored.
	 * Use this to reshape the data, extract specific fields, etc.
	 */
	transform?: (
		node: TanaNode,
		fields?: TanaFieldValue[],
	) => Record<string, unknown>;

	/**
	 * A field name whose value should be treated as the entry's rendered body content.
	 * If specified, the loader will look for this field in the node's children
	 * and use its value as renderable markdown content.
	 */
	bodyField?: string;
}

/**
 * Options for the tanaCollectionLoader (children-based).
 *
 * Fetches children of a specific node and maps them to collection entries.
 * Useful for loading items under a specific parent (e.g. a daily node or project).
 */
export interface TanaCollectionLoaderOptions extends TanaApiConfig {
	/**
	 * The parent node ID whose children will become collection entries.
	 */
	parentNodeId: string;

	/**
	 * Maximum number of children to fetch per page.
	 * @default 50
	 */
	limit?: number;

	/**
	 * Whether to paginate through all children.
	 * If false, only the first page is fetched.
	 * @default true
	 */
	fetchAll?: boolean;

	/**
	 * Whether to fetch full node details for each child (via read_node).
	 * Gives richer data but adds API calls.
	 * @default false
	 */
	fetchDetails?: boolean;

	/**
	 * Filter children to only those with a specific tag.
	 * Pass the tag name (matched case-insensitively against the child's tags array).
	 */
	filterByTag?: string;

	/**
	 * Custom transform function applied to each child node before it's stored.
	 */
	transform?: (
		node: TanaChildNode,
		details?: TanaNode,
	) => Record<string, unknown>;
}
