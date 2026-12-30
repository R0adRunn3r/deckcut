import { Router } from 'express';
import { randomBytes, createHash } from 'crypto';
import { getDatabase } from '../db/db.js';
import { gzipSync, gunzipSync } from 'zlib';

const router = Router();

const SHARE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function generateShareId(): string {
    return randomBytes(6).toString('base64url'); // 8 characters
}

/** Deterministic, so sharing a project again keeps its link. */
function projectIdToShareId(projectId: string): string {
    return createHash('sha256')
        .update(projectId)
        .digest('base64url')
        .substring(0, 8);
}

/** Returns the number of deleted shares. */
export function cleanupExpiredShares(): number {
    const db = getDatabase();
    const now = Date.now();
    const result = db.prepare('DELETE FROM shares WHERE expires_at < ?').run(now);
    if (result.changes > 0) {
        console.log(`[Share] Cleaned up ${result.changes} expired shares`);
    }
    return result.changes;
}

/**
 * Body: { data: object, projectId?: string }. Response: { id: string, expiresAt: number }.
 * With a projectId the share is created or updated under a stable id, otherwise under a random one.
 */
router.post('/', (req, res) => {
    try {
        const { data, projectId } = req.body;

        if (!data || typeof data !== 'object') {
            res.status(400).json({ error: 'Missing or invalid data' });
            return;
        }

        const db = getDatabase();
        const now = Date.now();
        const expiresAt = now + SHARE_TTL_MS;

        const jsonStr = JSON.stringify(data);
        const compressed = gzipSync(Buffer.from(jsonStr, 'utf-8'));

        let id: string;

        if (projectId && typeof projectId === 'string') {
            id = projectIdToShareId(projectId);

            const existing = db.prepare('SELECT id FROM shares WHERE id = ?').get(id);
            if (existing) {
                db.prepare(
                    'UPDATE shares SET data = ?, expires_at = ? WHERE id = ?'
                ).run(compressed, expiresAt, id);
                console.log(`[Share] Updated share ${id} (${compressed.length} bytes)`);
            } else {
                db.prepare(
                    'INSERT INTO shares (id, data, created_at, expires_at) VALUES (?, ?, ?, ?)'
                ).run(id, compressed, now, expiresAt);
                console.log(`[Share] Created share ${id} (${compressed.length} bytes)`);
            }
        } else {
            id = generateShareId();
            let attempts = 0;
            const checkStmt = db.prepare('SELECT id FROM shares WHERE id = ?');

            while (checkStmt.get(id) && attempts < 10) {
                id = generateShareId();
                attempts++;
            }

            if (attempts >= 10) {
                res.status(500).json({ error: 'Failed to generate unique ID' });
                return;
            }

            db.prepare(
                'INSERT INTO shares (id, data, created_at, expires_at) VALUES (?, ?, ?, ?)'
            ).run(id, compressed, now, expiresAt);
            console.log(`[Share] Created share ${id} (${compressed.length} bytes)`);
        }

        res.json({
            id,
            expiresAt,
        });
    } catch (error) {
        console.error('[Share] Error creating share:', error);
        res.status(500).json({ error: 'Failed to create share' });
    }
});

/** Response: { data: object, expiresAt: number }. Each access extends the expiry. */
router.get('/:id', (req, res) => {
    try {
        const { id } = req.params;

        if (!id || id.length !== 8) {
            res.status(400).json({ error: 'Invalid share ID' });
            return;
        }

        const db = getDatabase();
        const row = db.prepare('SELECT data, expires_at FROM shares WHERE id = ?').get(id) as
            | { data: Buffer; expires_at: number }
            | undefined;

        if (!row) {
            res.status(404).json({ error: 'Share not found or expired' });
            return;
        }

        const now = Date.now();
        if (row.expires_at < now) {
            db.prepare('DELETE FROM shares WHERE id = ?').run(id);
            res.status(404).json({ error: 'Share not found or expired' });
            return;
        }

        const newExpiresAt = now + SHARE_TTL_MS;
        db.prepare('UPDATE shares SET expires_at = ? WHERE id = ?').run(newExpiresAt, id);

        const decompressed = gunzipSync(row.data).toString('utf-8');
        const data = JSON.parse(decompressed);

        res.json({
            data,
            expiresAt: newExpiresAt,
        });
    } catch (error) {
        console.error('[Share] Error retrieving share:', error);
        res.status(500).json({ error: 'Failed to retrieve share' });
    }
});

export { router as shareRouter };
