import type { components } from "@/spa/generated/api";

export type PublicArea = components["schemas"]["PublicArea"];
export type PublicAreaDetails = components["schemas"]["PublicAreaDetails"];
export type PublicClimb = components["schemas"]["PublicClimb"];
export type PublicClimbSend = components["schemas"]["PublicClimbSend"];
export type PublicClimbsPage = components["schemas"]["PublicClimbsPage"];

// Keep in sync with the public catalog domain validation.
export const CATALOG_NAME_MAX_LENGTH = 200;
export const CATALOG_DESCRIPTION_MAX_LENGTH = 4_000;
