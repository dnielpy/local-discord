export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly data: Record<string, unknown>,
  ) {
    super(message);
  }

  get field(): string | undefined {
    return typeof this.data.field === 'string' ? this.data.field : undefined;
  }

  get banned(): boolean {
    return this.data.banned === true;
  }

  get locked(): boolean {
    return this.data.locked === true;
  }
}

type FailureHandler = (error: ApiError) => void;

interface RequestOptions {
  allow401?: boolean;
}

class ApiClient {
  private onUnauthorized: FailureHandler = () => {};
  private onBanned: FailureHandler = () => {};

  configure(handlers: { onUnauthorized: FailureHandler; onBanned: FailureHandler }) {
    this.onUnauthorized = handlers.onUnauthorized;
    this.onBanned = handlers.onBanned;
  }

  async request<T>(method: string, url: string, body?: unknown, options: RequestOptions = {}): Promise<T> {
    const init: RequestInit = { method, headers: {}, credentials: 'same-origin' };
    const headers = init.headers as Record<string, string>;
    if (body instanceof Blob) {
      init.body = body;
      headers['Content-Type'] = body.type;
    } else if (body !== undefined) {
      init.body = JSON.stringify(body);
      headers['Content-Type'] = 'application/json';
    }
    const response = await fetch(url, init);
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    const message = typeof data.error === 'string' ? data.error : 'Error';
    const error = new ApiError(message, response.status, data);
    if (response.status === 403 && error.banned) {
      this.onBanned(error);
      throw error;
    }
    if (response.status === 401 && !options.allow401) {
      this.onUnauthorized(error);
      throw new ApiError('No autenticado', 401, data);
    }
    if (!response.ok) throw error;
    return data as T;
  }

  get<T>(url: string, options?: RequestOptions) {
    return this.request<T>('GET', url, undefined, options);
  }

  post<T>(url: string, body?: unknown, options?: RequestOptions) {
    return this.request<T>('POST', url, body, options);
  }

  patch<T>(url: string, body?: unknown) {
    return this.request<T>('PATCH', url, body);
  }

  delete<T>(url: string) {
    return this.request<T>('DELETE', url);
  }

  upload(file: File, onProgress: (fraction: number) => void): Promise<{ file: string; size: number; type: string }> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/upload');
      xhr.setRequestHeader('Content-Type', file.type);
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
      xhr.onload = () => {
        let data: Record<string, unknown> = {};
        try {
          data = JSON.parse(xhr.responseText);
        } catch {
          data = {};
        }
        if (xhr.status >= 200 && xhr.status < 300) resolve(data as { file: string; size: number; type: string });
        else reject(new Error(typeof data.error === 'string' ? data.error : 'Error al subir'));
      };
      xhr.onerror = () => reject(new Error('Error de red al subir'));
      xhr.send(file);
    });
  }
}

export const api = new ApiClient();

export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : 'Error');
