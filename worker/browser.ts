export interface BrowserTarget {
  id?: string;
  targetId?: string;
  type?: string;
  url?: string;
  title?: string;
  devtoolsFrontendUrl?: string;
  webSocketDebuggerUrl?: string;
}

export interface BrowserSession {
  sessionId: string;
  targets?: BrowserTarget[];
}

export interface BrowserConnection {
  sessionId: string;
  webSocket: Fetcher;
  targets?: BrowserTarget[];
}

export interface BrowserBinding {
  acquire(options?: {
    keepAlive?: number;
    targets?: boolean;
    liveViewUrlExpiresInMs?: number;
    recording?: boolean;
  }): Promise<BrowserSession>;
  connectSession(
    sessionId: string,
    options?: { targetId?: string },
  ): Promise<BrowserConnection>;
  launch(options?: {
    keepAlive?: number;
    targets?: boolean;
    liveViewUrlExpiresInMs?: number;
  }): Promise<BrowserConnection>;
  getLiveView(
    sessionId: string,
    options?: { targetId?: string; mode?: "tab" | "full" | "devtools"; expiresInMs?: number },
  ): Promise<{ devtoolsFrontendUrl: string }>;
  listSessions(): Promise<unknown>;
  closeSession(sessionId: string): Promise<string>;
  devtools: {
    listTargets(
      sessionId: string,
      options?: { liveViewUrlExpiresInMs?: number },
    ): Promise<BrowserTarget[]>;
    newTarget(
      sessionId: string,
      url?: string,
      options?: { width?: number; height?: number },
    ): Promise<BrowserTarget>;
    closeTarget(sessionId: string, targetId: string): Promise<unknown>;
    activateTarget(sessionId: string, targetId: string): Promise<unknown>;
  };
}

interface CdpMessage {
  id?: number;
  result?: unknown;
  error?: { message?: string; code?: number };
}

export interface CdpClient {
  send<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>;
  close(): void;
}

const CDP_TIMEOUT = 30_000;

function parseMessage(data: unknown): CdpMessage | null {
  try {
    if (typeof data === "string") {
      // Los eventos CDP pueden llegar a miles y no nos interesan: solo
      // parseamos respuestas a comandos, que empiezan por {"id":...}.
      if (!/^\s*\{\s*"id"\s*:/.test(data)) return null;
      return JSON.parse(data) as CdpMessage;
    }
    if (data instanceof ArrayBuffer) {
      const text = new TextDecoder().decode(data);
      if (!/^\s*\{\s*"id"\s*:/.test(text)) return null;
      return JSON.parse(text) as CdpMessage;
    }
    if (ArrayBuffer.isView(data)) {
      const text = new TextDecoder().decode(data);
      if (!/^\s*\{\s*"id"\s*:/.test(text)) return null;
      return JSON.parse(text) as CdpMessage;
    }
  } catch {
    // Mensaje no JSON: se ignora.
  }
  return null;
}

async function openSocket(
  env: { BROWSER: BrowserBinding },
  sessionId: string,
  targetId?: string,
): Promise<{ socket: WebSocket; client: CdpClient }> {
  const connection = await env.BROWSER.connectSession(sessionId, targetId ? { targetId } : undefined);
  const response = await connection.webSocket.fetch("https://browser-binding.invalid", {
    headers: { Upgrade: "websocket" },
  });
  const socket = response.webSocket;
  if (!socket) throw new Error("Browser Run no ha devuelto un WebSocket.");

  socket.accept();

  let nextId = 0;
  const pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: number }
  >();

  const settleAll = (error: Error) => {
    for (const [, entry] of pending) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    pending.clear();
  };

  socket.addEventListener("message", (event: MessageEvent) => {
    const message = parseMessage(event.data);
    if (!message?.id) return;
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    clearTimeout(entry.timer);
    if (message.error) entry.reject(new Error(message.error.message ?? "Error CDP"));
    else entry.resolve(message.result);
  });

  socket.addEventListener("close", () => settleAll(new Error("Conexión CDP cerrada.")));
  socket.addEventListener("error", () => settleAll(new Error("Error en la conexión CDP.")));

  const client: CdpClient = {
    send<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
      const id = ++nextId;
      return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`CDP ${method} ha caducado.`));
        }, CDP_TIMEOUT) as unknown as number;
        pending.set(id, {
          resolve: (value) => resolve(value as T),
          reject,
          timer,
        });
        try {
          socket.send(JSON.stringify({ id, method, params }));
        } catch (error) {
          clearTimeout(timer);
          pending.delete(id);
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
    },
    close() {
      settleAll(new Error("Conexión CDP cerrada."));
      try {
        socket.close();
      } catch {
        // Ya estaba cerrada.
      }
    },
  };

  return { socket, client };
}

export async function connectPage(
  env: { BROWSER: BrowserBinding },
  sessionId: string,
  targetId: string,
): Promise<CdpClient> {
  const { client } = await openSocket(env, sessionId, targetId);
  return client;
}

export async function connectBrowser(
  env: { BROWSER: BrowserBinding },
  sessionId: string,
): Promise<CdpClient> {
  const { client } = await openSocket(env, sessionId);
  return client;
}

export function targetId(target: BrowserTarget): string | undefined {
  return target.id ?? target.targetId;
}

export async function evaluate<T>(
  client: CdpClient,
  expression: string,
): Promise<T | undefined> {
  const result = await client.send<{
    result?: { value?: T; description?: string };
    exceptionDetails?: { text?: string };
  }>("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text ?? "Error al evaluar la página.");
  }
  return result.result?.value;
}

export async function waitForReady(
  client: CdpClient,
  timeoutMs = 20_000,
): Promise<string> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const ready = await evaluate<string>(client, "document.readyState");
      if (ready === "complete" || ready === "interactive") return ready;
    } catch {
      // La pestaña aún se está creando.
    }
    await new Promise((resolve) => setTimeout(resolve, 700));
  }
  return "timeout";
}

export async function getPageSnapshot(
  client: CdpClient,
  options: { includeHtml?: boolean } = {},
): Promise<{ url: string; title: string; ready: string; text: string; html: string }> {
  const includeHtml = options.includeHtml ?? true;
  const value = await evaluate<{
    url: string;
    title: string;
    ready: string;
    text: string;
    html: string;
  }>(
    client,
    `(() => ({
      url: location.href,
      title: document.title,
      ready: document.readyState,
      text: (document.body?.innerText ?? "").slice(0, 12000),
      html: ${includeHtml ? '(document.documentElement?.outerHTML ?? "")' : '""'}
    }))()`,
  );
  return value ?? { url: "", title: "", ready: "unknown", text: "", html: "" };
}

export async function getCookies(
  env: { BROWSER: BrowserBinding },
  sessionId: string,
): Promise<Array<{ name: string; value: string; domain: string; path: string }>> {
  const client = await connectBrowser(env, sessionId);
  try {
    const result = await client.send<{
      cookies?: Array<{ name: string; value: string; domain: string; path: string }>;
    }>("Storage.getCookies");
    return result.cookies ?? [];
  } finally {
    client.close();
  }
}

export async function closeSession(
  env: { BROWSER: BrowserBinding },
  sessionId: string,
): Promise<void> {
  try {
    await env.BROWSER.closeSession(sessionId);
  } catch {
    // La sesión pudo caducar sola.
  }
}
