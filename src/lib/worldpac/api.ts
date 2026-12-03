import type { CatalogApi } from "./catalog";
import { getWorldpacClient } from "./client";
import { mockWorldpacApi, worldpacMockOn } from "./mock";

let mock: CatalogApi | null = null;

/** The WorldPac connection the app uses: the real client, or the local-only fake when WORLDPAC_MOCK=1 allows it (see mock.ts). */
export function getCatalogApi(env: NodeJS.ProcessEnv = process.env): CatalogApi {
  if (worldpacMockOn(env)) return (mock ??= mockWorldpacApi());
  return getWorldpacClient();
}

/** WorldPac can be used: a real login is set, or the local fake is on. */
export function worldpacAvailable(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean((env.WORLDPAC_USERNAME && env.WORLDPAC_PASSWORD) || worldpacMockOn(env));
}
