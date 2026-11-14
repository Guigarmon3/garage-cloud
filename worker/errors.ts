export class HttpError extends Error {
  code: string;
  status: number;
  hint?: string;
  headers?: Record<string, string>;

  constructor(
    code: string,
    message: string,
    options: { status?: number; hint?: string; headers?: Record<string, string> } = {},
  ) {
    super(message);
    this.name = "HttpError";
    this.code = code;
    this.status = options.status ?? 500;
    this.hint = options.hint;
    this.headers = options.headers;
  }
}

export function errorResponse(error: unknown): Response {
  if (error instanceof HttpError) {
    return Response.json(
      { error: { code: error.code, message: error.message, hint: error.hint } },
      { status: error.status, headers: error.headers },
    );
  }
  const message = error instanceof Error ? error.message : String(error);
  console.error("[error]", message);
  return Response.json(
    { error: { code: "internal", message: "Ha ocurrido un error inesperado." } },
    { status: 500 },
  );
}
