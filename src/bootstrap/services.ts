import { Context } from "cordis";

// The bootstrap owns Cordis. Business services receive only their declared inputs.
export interface Service {
  name: string;
  needs: readonly string[];
  optional?: boolean;
  start(get: (key: string) => unknown): Promise<{
    value: object;
    stop?: () => void | Promise<void>;
  }>;
}

export function service<T extends object, K extends keyof T & string>(
  name: string,
  needs: readonly K[],
  create: (deps: Pick<T, K>) => object | Promise<object>,
  options: {
    optional?: boolean;
    stop?: (value: object) => void | Promise<void>;
  } = {},
): Service {
  return {
    name,
    needs,
    optional: options.optional,
    async start(get) {
      const deps = Object.fromEntries(
        needs.map((key) => [key, get(key)]),
      ) as Pick<T, K>;
      const value = await create(deps);
      return { value, stop: options.stop && (() => options.stop!(value)) };
    },
  };
}

function validate(services: Service[]) {
  const definitions = new Map<string, Service>();
  for (const item of services) {
    if (definitions.has(item.name))
      throw Error("Duplicate service: " + item.name);
    definitions.set(item.name, item);
  }
  const sorted: Service[] = [];
  const visit = (name: string, path: string[]) => {
    const item = definitions.get(name);
    if (!item)
      throw Error("Missing dependency: " + [...path, name].join(" -> "));
    if (sorted.includes(item)) return;
    if (path.includes(name))
      throw Error("Dependency cycle: " + [...path, name].join(" -> "));
    for (const dependency of item.needs) visit(dependency, [...path, name]);
    sorted.push(item);
  };
  for (const name of definitions.keys()) visit(name, []);
  return sorted;
}

export async function mount(
  services: Service[],
  report: (message: string) => void = console.error,
) {
  const sorted = validate(services);
  const root = new Context();
  const failed = new Set<string>();
  const stop = () => root.fiber.dispose();
  try {
    for (const item of sorted) {
      try {
        const missing = item.needs.find((name) => failed.has(name));
        if (missing) throw Error("Dependency unavailable: " + missing);
        await root.plugin({
          name: item.name,
          inject: item.needs,
          async apply(ctx: Context) {
            const { value, stop } = await item.start((key) => ctx.get(key));
            if (stop) ctx.effect(() => stop);
            ctx.provide(item.name, value);
          },
        });
      } catch (error) {
        if (!item.optional) throw error;
        failed.add(item.name);
        report("Disabled " + item.name + ": " + String(error));
      }
    }
    return { stop };
  } catch (error) {
    await stop();
    throw error;
  }
}
