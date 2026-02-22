const DEFAULT_PORT = 7421;

export class ApiClient {
  private baseUrl: string;

  constructor(port?: number) {
    this.baseUrl = `http://127.0.0.1:${port || DEFAULT_PORT}`;
  }

  async get<T>(path: string): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`);
    if (!response.ok) {
      throw new Error(`API error: ${response.status} ${response.statusText}`);
    }
    return response.json() as Promise<T>;
  }

  async post<T>(path: string, body?: unknown): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) {
      throw new Error(`API error: ${response.status} ${response.statusText}`);
    }
    return response.json() as Promise<T>;
  }

  async health() { return this.get('/health'); }
  async tasks() { return this.get('/tasks'); }
  async queues() { return this.get('/queues'); }
}
