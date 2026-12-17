import fs from 'fs';
import path from 'path';

/**
 * Lightweight atomic JSON file store with in-memory fallback during tests.
 */
export class JsonStore<T> {
    private readonly filePath: string | null;

    constructor(filename: string, persist: boolean = process.env.NODE_ENV !== 'test') {
        if (!persist) {
            this.filePath = null;
            return;
        }
        const dataDir = process.env.DATA_DIR || path.join(process.cwd(), 'data');
        this.filePath = path.join(dataDir, filename);
    }

    /**
     * Loads stored data or returns the provided default data when no file exists.
     */
    load(defaultData: T): T {
        if (!this.filePath || !fs.existsSync(this.filePath)) {
            return defaultData;
        }
        try {
            const raw = fs.readFileSync(this.filePath, 'utf-8');
            return JSON.parse(raw) as T;
        } catch (err) {
            console.error(`Failed to read ${this.filePath}, using defaults:`, err);
            return defaultData;
        }
    }

    /**
     * Persists data atomically via a temporary file rename when persistence is enabled.
     */
    save(data: T): void {
        if (!this.filePath) {
            return;
        }
        const dir = path.dirname(this.filePath);
        fs.mkdirSync(dir, {recursive: true});
        const tmpPath = `${this.filePath}.tmp`;
        fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
        fs.renameSync(tmpPath, this.filePath);
    }
}
