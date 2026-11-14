import type { BrowserBinding } from "./browser";

export interface Env {
  BROWSER: BrowserBinding;
  ASSETS: Fetcher;
  DB: D1Database;
  MEDIA: KVNamespace;
  APP_BASE: string;
}
