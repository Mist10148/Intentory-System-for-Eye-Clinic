import type { FastifySchema } from "fastify";

export const uuid = { type: "string", pattern: "^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$" };
export const text = (maxLength: number, minLength = 0) => ({ type: "string", minLength, maxLength });
export const quantity = { type: "integer", minimum: 0, maximum: 999999 };
export const roles = ["stock", "counter", "optometrist", "dispensing", "manager"] as const;
export const categories = ["Frames", "Lenses", "Contacts", "Solutions", "Accessories"] as const;

export function object(properties: Record<string, object>, required = Object.keys(properties)) {
  return { type: "object", properties, required, additionalProperties: false };
}

export function body(properties: Record<string, object>, required?: string[]): FastifySchema {
  return { body: object(properties, required) };
}

export const idParams = { params: object({ id: uuid }) };
