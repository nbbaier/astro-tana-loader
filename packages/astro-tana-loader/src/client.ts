/**
 * Tana API Client
 *
 * Wraps the Tana local REST API for use by the content loaders.
 * Handles auth headers, host header requirements, and response parsing.
 */

import type { TanaApiConfig, TanaChildNode, TanaNode } from "./types";

export class TanaClient {
	private endpoint: string;
	private token: string;

	constructor(config: TanaApiConfig) {
		// Strip trailing slash
		this.endpoint = this.normalizeEndpoint(config.endpoint);
		this.token = config.token;
	}

	private normalizeEndpoint(endpoint: string): string {
		let normalized = endpoint.trim();
		if (!normalized) return normalized;
		if (!/^https?:\/\//i.test(normalized)) {
			normalized = `http://${normalized}`;
		}
		return normalized.replace(/\/$/, "");
	}

	private get headers(): Record<string, string> {
		return {
			Authorization: `Bearer ${this.token}`,
			Accept: "application/json",
			"Content-Type": "application/json",
			// Required for Cloudflare tunnel → Tana host header validation
			"http-host-header": "localhost:8262",
		};
	}

	/**
	 * Search for nodes by tag ID (hasType query).
	 */
	async searchByTag(tagId: string, limit = 100): Promise<TanaNode[]> {
		const url = new URL(`${this.endpoint}/nodes/search`);
		url.searchParams.set("query[hasType]", tagId);
		url.searchParams.set("limit", String(limit));

		const response = await fetch(url.toString(), { headers: this.headers });

		if (!response.ok) {
			throw new Error(
				`Tana search failed: ${response.status} ${response.statusText}`,
			);
		}

		const data = await response.json();
		// The API returns an array of nodes directly, or may wrap in { results: [...] }
		return Array.isArray(data) ? data : (data.results ?? data.nodes ?? []);
	}

	/**
	 * Read a single node with its children (for field extraction).
	 */
	async readNode(
		nodeId: string,
		maxDepth = 1,
	): Promise<TanaNode & { children?: TanaChildNode[] }> {
		const url = `${this.endpoint}/nodes/${nodeId}?maxDepth=${maxDepth}`;

		const response = await fetch(url, { headers: this.headers });

		if (!response.ok) {
			throw new Error(
				`Tana read_node failed for ${nodeId}: ${response.status} ${response.statusText}`,
			);
		}

		return response.json();
	}

	/**
	 * Read a single node with its children as structured data.
	 */
	async readNodeWithChildren(
		nodeId: string,
		limit = 200,
	): Promise<TanaNode & { children?: TanaChildNode[] }> {
		const url = `${this.endpoint}/nodes/${nodeId}/children?limit=${limit}&offset=0`;
		const response = await fetch(url, { headers: this.headers });

		if (!response.ok) {
			throw new Error(
				`Tana read_node_children failed for ${nodeId}: ${response.status} ${response.statusText}`,
			);
		}

		const data = await response.json();
		return {
			id: nodeId,
			name: "",
			children: data.children ?? data ?? [],
		} as TanaNode & { children?: TanaChildNode[] };
	}

	/**
	 * Get children of a node, with pagination support.
	 */
	async getChildren(
		nodeId: string,
		limit = 50,
		offset = 0,
	): Promise<{ children: TanaChildNode[]; hasMore: boolean }> {
		const url = `${this.endpoint}/nodes/${nodeId}/children?limit=${limit}&offset=${offset}`;

		const response = await fetch(url, { headers: this.headers });

		if (!response.ok) {
			throw new Error(
				`Tana get_children failed for ${nodeId}: ${response.status} ${response.statusText}`,
			);
		}

		const data = await response.json();
		return {
			children: data.children ?? data ?? [],
			hasMore: data.hasMore ?? false,
		};
	}

	/**
	 * Get all children of a node, paginating through all results.
	 */
	async getAllChildren(
		nodeId: string,
		pageSize = 50,
	): Promise<TanaChildNode[]> {
		const all: TanaChildNode[] = [];
		let offset = 0;
		let hasMore = true;

		while (hasMore) {
			const page = await this.getChildren(nodeId, pageSize, offset);
			all.push(...page.children);
			hasMore = page.hasMore;
			offset += pageSize;
		}

		return all;
	}

	/**
	 * List tags in a workspace.
	 */
	async listTags(
		workspaceId: string,
		limit = 200,
	): Promise<{ id: string; name: string }[]> {
		const url = `${this.endpoint}/workspaces/${workspaceId}/tags?limit=${limit}`;

		const response = await fetch(url, { headers: this.headers });

		if (!response.ok) {
			throw new Error(
				`Tana list_tags failed: ${response.status} ${response.statusText}`,
			);
		}

		return response.json();
	}

	/**
	 * Get the schema for a tag (field definitions).
	 */
	async getTagSchema(tagId: string): Promise<Record<string, unknown>> {
		const url = `${this.endpoint}/tags/${tagId}/schema`;

		const response = await fetch(url, { headers: this.headers });

		if (!response.ok) {
			throw new Error(
				`Tana get_tag_schema failed for ${tagId}: ${response.status} ${response.statusText}`,
			);
		}

		return response.json();
	}
}
