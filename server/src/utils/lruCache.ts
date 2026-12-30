import { LRUCache as LRU } from "lru-cache";

export class LRUCache<K extends NonNullable<unknown>, V extends NonNullable<unknown>> {
    private cache: LRU<K, V>;
    private readonly maxSize: number;

    constructor(maxSize: number) {
        this.maxSize = maxSize;
        this.cache = new LRU<K, V>({ max: maxSize });
    }

    get(key: K): V | undefined {
        return this.cache.get(key);
    }

    set(key: K, value: V): void {
        this.cache.set(key, value);
    }

    has(key: K): boolean {
        return this.cache.has(key);
    }

    clear(): void {
        this.cache.clear();
    }

    get size(): number {
        return this.cache.size;
    }

    get capacity(): number {
        return this.maxSize;
    }
}
