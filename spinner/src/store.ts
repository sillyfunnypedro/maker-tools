/**
 * Named records in the browser's own database, by collection.
 *
 * 👤 *"make the storage generic so we can extend with the added facets we
 * will be adding next."* So this module knows nothing about ribbons, spines
 * or facets. It knows that a **record has a name and a timestamp**, that
 * records live in a named **collection**, and that there are four things you
 * can do with one.
 *
 *     const store = await openStore(SHELVES);
 *     const designs = store.collection<DesignRecord>("designs");
 *     await designs.save({ name: "leafy", saved: Date.now(), ... });
 *
 * **A collection is created the first time it is used.** IndexedDB only lets
 * you add an object store during a version upgrade, which usually means a
 * `VERSION` constant that has to be bumped by hand whenever a collection is
 * added -- a number written in two places, which is the thing this repo keeps
 * finding drifts. Instead {@link IndexedDBStore} reopens the database at the
 * next version when it meets a collection it has not got. Adding facets is
 * then `store.collection<FacetRecord>("facets")` and nothing in this file
 * changes.
 *
 * **The interface matters more than the implementation.** {@link Store} has
 * no IndexedDB in its types, so the same app runs on {@link MemoryStore} --
 * which the tests use, and which a browser with its storage blocked falls
 * back to. A server store would be a third implementation and nothing above
 * it changes.
 */

import type { SpineJSON } from "./spine.js";

/** What every stored record has. The name is the key. */
export interface Stored {
  readonly name: string;
  /** Millis since the epoch, for listing newest first. */
  readonly saved: number;
}

/** The ribbon half of a design: the surface, with no layout on it.
 *
 * Not saved on its own -- there was a shelf for that and the owner had it
 * removed, because a design carries its ribbon and two save buttons is two
 * questions. */
export interface RibbonRecord extends Stored {
  readonly height: string;
  readonly width: string;
  readonly rotation: string;
  readonly offset: string;
}

/** A whole design: a ribbon, the spine on it, and the quads connecting them.
 *
 * `links` holds the **pairs that are joined**, by the lower rhomboid's index,
 * not the quads themselves. A quad is derived from the two rhomboids it
 * spans, so storing its corners would be storing the same thing twice and
 * letting the copies disagree -- which is the failure this log keeps
 * recording. Absent in designs saved before quads existed. */
export interface DesignRecord extends RibbonRecord {
  readonly spine: SpineJSON;
  readonly links?: readonly (number | string)[];
  /** Vertices moved off their default, keyed by `vertexKey`.
   *
   * Only the ones that were touched: a design where nothing was dragged
   * carries nothing, so the default can change later without rewriting
   * everything that was saved before it. */
  readonly moved?: Readonly<Record<string, { x: number; y: number }>>;
}

/**
 * What you are working on right now, as against what you have saved.
 *
 * 👤 *"load and save should only happen at user selection. edits in browser
 * should be saved to current working design."* So there are two different
 * things and they were being conflated: the **library** of named ribbons and
 * designs, which moves only when a button is pressed, and the **working**
 * state, which follows every edit so that closing the tab is not the same as
 * throwing the afternoon away.
 *
 * It carries the view settings too, because coming back to a design rotated
 * differently and at a different mesh density is coming back to something
 * else.
 */
export interface WorkingRecord extends DesignRecord {
  readonly alpha: string;
  readonly picked: number;
  /** Whether the vertex handles were showing. */
  readonly editing?: boolean;
  /** Whether moving a vertex moved its mirror. Defaults on. */
  readonly symmetric?: boolean;
  /** 🔁 Written by versions that had `rows`/`cols` boxes. The owner had them
   *  removed -- they were a rendering setting dressed as a design control --
   *  so they are read by nothing now and kept only so an older record still
   *  parses. */
  readonly rows?: string;
  readonly cols?: string;
}

/** The one key the working record lives under. */
export const CURRENT = "current";

export interface Collection<T extends Stored> {
  list(): Promise<T[]>;
  save(row: T): Promise<void>;
  load(name: string): Promise<T | null>;
  remove(name: string): Promise<void>;
}

export interface Store {
  /** Which implementation this is, for telling the user where work went. */
  readonly kind: "indexeddb" | "memory";
  collection<T extends Stored>(name: string): Collection<T>;
}

const DB = "spinner";

/** The collections the app starts with. Facets will add a third. */
export const SHELVES = ["designs", "working"] as const;

const newestFirst = <T extends Stored>(rows: T[]): T[] =>
  [...rows].sort((a, b) => b.saved - a.saved);

class MemoryCollection<T extends Stored> implements Collection<T> {
  private readonly rows = new Map<string, T>();

  async list(): Promise<T[]> {
    return newestFirst([...this.rows.values()]);
  }

  async save(row: T): Promise<void> {
    this.rows.set(row.name, row);
  }

  async load(name: string): Promise<T | null> {
    return this.rows.get(name) ?? null;
  }

  async remove(name: string): Promise<void> {
    this.rows.delete(name);
  }
}

export class MemoryStore implements Store {
  readonly kind = "memory" as const;
  private readonly shelves = new Map<string, MemoryCollection<Stored>>();

  collection<T extends Stored>(name: string): Collection<T> {
    let shelf = this.shelves.get(name);
    if (!shelf) {
      shelf = new MemoryCollection<Stored>();
      this.shelves.set(name, shelf);
    }
    return shelf as unknown as Collection<T>;
  }
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

class IndexedDBStore implements Store {
  readonly kind = "indexeddb" as const;

  constructor(private db: IDBDatabase) {}

  /**
   * One operation at a time, start to finish.
   *
   * ❌ Serialising only the *upgrades* was not enough, and the test written
   * for the race is what found it: opening a new collection closes the
   * database handle and reopens it a version higher, so an operation that had
   * already taken a handle found it dead -- `InvalidStateError` from
   * `transaction()`, on a store that definitely existed. Three collections
   * used in one tick was all it took.
   *
   * So the queue covers the whole job: make sure the store exists, then use
   * it, with nothing allowed to interleave. A failure is swallowed into the
   * chain rather than poisoning it, or one error would wedge the database for
   * the rest of the session.
   */
  private queue: Promise<unknown> = Promise.resolve();

  private serial<R>(job: () => Promise<R>): Promise<R> {
    const next = this.queue.then(job, job);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Add *name* as an object store, by reopening a version higher. */
  private async create(name: string): Promise<void> {
    const next = this.db.version + 1;
    this.db.close();
    this.db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB, next);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(name)) {
          req.result.createObjectStore(name, { keyPath: "name" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error("another tab holds the db"));
    });
  }

  collection<T extends Stored>(name: string): Collection<T> {
    const run = <R>(mode: IDBTransactionMode,
                    go: (s: IDBObjectStore) => IDBRequest<R>): Promise<R> =>
      this.serial(async () => {
        if (!this.db.objectStoreNames.contains(name)) await this.create(name);
        const tx = this.db.transaction(name, mode);
        return request(go(tx.objectStore(name)));
      });
    return {
      list: async () => newestFirst(await run<T[]>("readonly", (s) => s.getAll())),
      save: async (row) => { await run("readwrite", (s) => s.put(row)); },
      load: async (key) =>
        (await run<T | undefined>("readonly", (s) => s.get(key))) ?? null,
      remove: async (key) => { await run("readwrite", (s) => s.delete(key)); },
    };
  }
}

/**
 * The store this browser can give us.
 *
 * Falls back to memory rather than throwing: a private window or blocked site
 * data is an ordinary thing, and losing the 3D view over it would be absurd.
 * The caller is told which it got, so the page can say "this will not be here
 * next time" instead of quietly forgetting.
 */
export async function openStore(want: readonly string[] = []): Promise<Store> {
  if (typeof indexedDB === "undefined") return new MemoryStore();
  try {
    let db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error("blocked"));
    });
    // ❌ **One upgrade, not one per collection.** Lazy creation is what makes
    // the store generic, and on a fresh database it meant an upgrade per
    // collection: open at v1 with nothing in it, close and reopen at v2 for
    // `ribbons`, again at v3 for `designs`. The first shelf filled in and the
    // second never did. Naming the collections the app starts with gets them
    // all in a single upgrade; `collection()` can still make one nobody has
    // heard of, which is how facets will arrive.
    const missing = want.filter((n) => !db.objectStoreNames.contains(n));
    if (missing.length) {
      const next = db.version + 1;
      db.close();
      db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(DB, next);
        req.onupgradeneeded = () => {
          for (const n of want) {
            if (!req.result.objectStoreNames.contains(n)) {
              req.result.createObjectStore(n, { keyPath: "name" });
            }
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        req.onblocked = () => reject(new Error("blocked"));
      });
    }
    return new IndexedDBStore(db);
  } catch {
    return new MemoryStore();
  }
}
