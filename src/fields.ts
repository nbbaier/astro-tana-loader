/**
 * Field Extraction Utilities
 *
 * In Tana, a node's "fields" are actually children that follow the pattern:
 *   field-name:: value
 *
 * When you read a node's children, field children have a name like
 * "field-name" and the value is either in the child's own name (for simple fields)
 * or in the child's children (for multi-value or reference fields).
 *
 * This module extracts field values from a node's children into a flat map.
 */

import type { TanaChildNode, TanaFieldValue } from "./types";

/**
 * Parse a Tana node's children into field key-value pairs.
 *
 * Tana represents fields as child nodes. When fetched via the API,
 * field children typically appear with their field name and a nested value.
 * The exact structure depends on the API version, so this handles
 * multiple possible shapes.
 */
export function extractFields(children: TanaChildNode[]): TanaFieldValue[] {
	const fields: TanaFieldValue[] = [];

	for (const child of children) {
		const name = child.name;
		if (!name) continue;

		// Check if this looks like a field child
		// Fields in Tana API responses may have different structures:

		// Pattern 1: The child's name IS the field value, and the field name
		// comes from the child's tag or a parent relationship
		// Pattern 2: The child has sub-children that are the values

		const subChildren = child.children ?? child.content ?? [];

		if (subChildren.length > 0) {
			// Multi-value field: collect all sub-child names
			const values = subChildren.map((sc) => sc.name).filter(Boolean);

			fields.push({
				name,
				value: values.length === 1 ? values[0] : values,
			});
		} else {
			// Simple field or the name itself is meaningful
			// For read_node responses, the description field might hold the value
			const description = child.description;
			fields.push({
				name,
				value: description ?? name,
			});
		}
	}

	return fields;
}

/**
 * Convert field values array to a flat record for Astro data.
 * Normalizes field names to camelCase-friendly keys.
 */
export function fieldsToRecord(
	fields: TanaFieldValue[],
): Record<string, string | string[]> {
	const record: Record<string, string | string[]> = {};

	for (const field of fields) {
		// Normalize the field name: lowercase, replace spaces/hyphens with underscores
		const key = field.name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "_")
			.replace(/^_|_$/g, "");

		record[key] = field.value;
	}

	return record;
}
