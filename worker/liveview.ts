import type { BrowserBinding } from "./browser";

export async function getLiveViewSafe(
  env: { BROWSER: BrowserBinding },
  sessionId: string,
  targetId: string,
): Promise<{ devtoolsFrontendUrl?: string; error?: string }> {
  try {
    const result = await env.BROWSER.getLiveView(sessionId, {
      targetId,
      mode: "tab",
      expiresInMs: 300_000,
    });
    return result;
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}
