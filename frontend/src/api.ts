export class ApiError extends Error {
  constructor(
    message: string,
    public code: string,
    public details: unknown,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...options.headers },
      signal: options.signal ?? AbortSignal.timeout(30_000),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError('连接服务失败，请确认后端已启动后重试。', 'NETWORK', null);
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      data.message ??
      (Array.isArray(data.detail)
        ? data.detail.map((item: { msg: string }) => item.msg).join('；')
        : '请求失败，请检查输入并重试。');
    throw new ApiError(message, data.code ?? 'VALIDATION', data.details);
  }
  return data as T;
}

export const jsonBody = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
});
