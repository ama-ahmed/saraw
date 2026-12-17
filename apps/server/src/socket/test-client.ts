// Test helper: a real WebSocket client (Node's global WebSocket) that records messages.
export type Json = Record<string, unknown>;

export class TestClient {
  readonly messages: Json[] = [];
  readonly raw: string[] = [];
  closed: { code: number; reason: string } | undefined;
  private readonly socket: WebSocket;

  private constructor(socket: WebSocket) {
    this.socket = socket;
    socket.addEventListener('message', (event) => {
      const text = String(event.data);
      this.raw.push(text);
      this.messages.push(JSON.parse(text) as Json);
    });
    socket.addEventListener('close', (event) => {
      this.closed = { code: event.code, reason: event.reason };
    });
  }

  static async connect(url: string): Promise<TestClient> {
    const socket = new WebSocket(url);
    const client = new TestClient(socket);
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener('open', () => resolve());
      socket.addEventListener('error', () => reject(new Error(`cannot connect to ${url}`)));
    });
    return client;
  }

  send(data: string | Json): void {
    this.socket.send(typeof data === 'string' ? data : JSON.stringify(data));
  }

  close(): void {
    this.socket.close();
  }

  ofType(type: string): Json[] {
    return this.messages.filter((m) => m.type === type);
  }

  async waitFor(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
    const start = Date.now();
    while (!predicate()) {
      if (Date.now() - start > timeoutMs) {
        throw new Error(`timed out; got ${this.raw.join(' | ')}`);
      }
      await new Promise((r) => setTimeout(r, 5));
    }
  }

  async waitForType(type: string, count = 1, timeoutMs = 3000): Promise<void> {
    await this.waitFor(() => this.ofType(type).length >= count, timeoutMs);
  }

  async waitForClose(timeoutMs = 3000): Promise<{ code: number; reason: string }> {
    await this.waitFor(() => this.closed !== undefined, timeoutMs);
    return this.closed as { code: number; reason: string };
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
