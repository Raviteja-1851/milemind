import { httpApi } from "./http/client";
import { mockApi } from "./mock/client";
import type { ApiClient } from "./types";

const API_URL = import.meta.env.VITE_API_URL as string | undefined;

export const api: ApiClient = API_URL ? httpApi : mockApi;

export * from "./types";
