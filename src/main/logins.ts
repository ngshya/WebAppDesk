/** Passwords asked by proxies and sites. They are kept until the app is closed, never on disk. */
import type { AuthInfo } from 'electron';
import type { LoginRequest } from '../core/model.js';

interface Pending { request: LoginRequest; key: string; answer: (user?: string, password?: string) => void }
interface Login { user: string; password: string }

export class Logins {
  #pending: Pending[] = [];
  #last = 0;
  readonly #known = new Map<string, Login>();

  constructor(private readonly onChange: () => void) {}

  /** The one to ask the user about. */
  get first(): LoginRequest | null { return this.#pending[0]?.request ?? null; }

  /** What the user has already written for a proxy. */
  forProxy(host: string, port: number): Login | undefined { return this.#known.get(`proxy ${host}:${port}`); }

  forgetAll(): void { this.#known.clear(); }

  ask(info: AuthInfo, answer: Pending['answer']): void {
    this.#last += 1;
    this.#pending.push({
      request: { id: this.#last, host: `${info.host}:${info.port}`, isProxy: info.isProxy },
      key: `${info.isProxy ? 'proxy' : 'site'} ${info.host}:${info.port}`, answer,
    });
    this.onChange();
  }

  answer(id: unknown, user: unknown, password: unknown): void {
    const pending = this.#pending.find((item) => item.request.id === id);
    if (!pending) return;
    const given = typeof user === 'string' && typeof password === 'string' ? { user, password } : null;
    if (given) this.#known.set(pending.key, given);
    // A page opens many connections: one answer is enough for all of them.
    for (const item of this.#pending.filter((other) => other.key === pending.key)) {
      if (given) item.answer(given.user, given.password);
      else item.answer();
    }
    this.#pending = this.#pending.filter((item) => item.key !== pending.key);
    this.onChange();
  }
}
