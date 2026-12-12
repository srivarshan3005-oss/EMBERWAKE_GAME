/** Typed lookup key for a service. Create with `createToken<T>('name')`. */
export interface ServiceToken<T> {
  readonly name: string;
  /** Phantom field that carries T for inference. Never read at runtime. */
  readonly __type?: T;
}

export function createToken<T>(name: string): ServiceToken<T> {
  return Object.freeze({ name }) as ServiceToken<T>;
}

export class ServiceRegistry {
  private readonly services = new Map<ServiceToken<unknown>, unknown>();

  register<T>(token: ServiceToken<T>, impl: T): void {
    if (this.services.has(token)) {
      throw new Error(`Service "${token.name}" is already registered. Never register a second implementation of a shared service.`);
    }
    this.services.set(token, impl);
  }

  get<T>(token: ServiceToken<T>): T {
    if (!this.services.has(token)) {
      throw new Error(`Service "${token.name}" is not registered. Check module dependsOn ordering.`);
    }
    return this.services.get(token) as T;
  }

  tryGet<T>(token: ServiceToken<T>): T | undefined {
    return this.services.get(token) as T | undefined;
  }

  has<T>(token: ServiceToken<T>): boolean {
    return this.services.has(token);
  }

  /** Remove a service (used when a module is disposed). */
  unregister<T>(token: ServiceToken<T>): void {
    this.services.delete(token);
  }
}
