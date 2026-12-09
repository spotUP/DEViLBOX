/**
 * Amiga narrator voice unlock: the server keeps ONE copy of the narrator.device 33.2
 * voice tables and serves it only to users who proved they own the device.
 *
 * POST /api/narrator/unlock — body: the raw devs/narrator.device bytes the client pulled
 *                             from the user's Workbench ADF (auth required). Only a device
 *                             whose SHA-256 is a known 33.2 build unlocks the account.
 * GET  /api/narrator/voice  — the voice tables, 403 unless this account is unlocked.
 *
 * Licence: the Commodore/SoftVoice tables are not redistributable. The copy lives in
 * DB_DIR (server/data, outside public/ and outside git) and never leaves the server
 * except to an unlocked account.
 */

import { Router, Response, raw } from 'express';
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import db, { DB_DIR } from '../db/database';
import { authenticateToken, type AuthRequest } from '../middleware/auth';
import { voiceFromNarratorDevice } from '../../../src/engine/narrator/narratorVoiceFromAdf';

/** narrator.device 33.2 as shipped on Workbench 1.3 (34.20), 23280 bytes. NARRATOR_DEVICE_SHA256 adds more (comma list). */
const KNOWN_DEVICE_SHA256 = new Set([
  '1e9f46e052e7eb90549fde8a634c462fa0a547c4eb896cf5fe10ff8b61464880',
  ...(process.env.NARRATOR_DEVICE_SHA256 ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean),
]);
const MAX_DEVICE_BYTES = 64 * 1024; // the 33.2 load file is 23 KB
const VOICE_PATH = path.join(DB_DIR, 'narrator-voice-33.2.json');

const getUnlock = db.prepare('SELECT 1 FROM narrator_unlocks WHERE user_id = ?');
const putUnlock = db.prepare(`
  INSERT INTO narrator_unlocks (user_id, device_sha256, created_at) VALUES (?, ?, ?)
  ON CONFLICT(user_id) DO NOTHING
`);

const router = Router();

router.post('/unlock', authenticateToken as any, raw({ type: 'application/octet-stream', limit: MAX_DEVICE_BYTES }),
  (req: AuthRequest, res: Response) => {
    const body: unknown = req.body;
    if (!Buffer.isBuffer(body) || body.length === 0) {
      return res.status(400).json({ error: 'Send the narrator.device bytes as application/octet-stream' });
    }
    const sha = createHash('sha256').update(body).digest('hex');
    if (!KNOWN_DEVICE_SHA256.has(sha)) {
      return res.status(400).json({ error: 'This narrator.device is not the Workbench 1.2 or 1.3 build (33.2); the Amiga voice was not unlocked' });
    }
    if (!fs.existsSync(VOICE_PATH)) {
      fs.writeFileSync(VOICE_PATH, JSON.stringify(voiceFromNarratorDevice(new Uint8Array(body))));
    }
    putUnlock.run(req.userId, sha, Date.now());
    res.type('application/json').send(fs.readFileSync(VOICE_PATH));
  });

router.get('/voice', authenticateToken as any, (req: AuthRequest, res: Response) => {
  if (!getUnlock.get(req.userId)) {
    return res.status(403).json({ error: 'Amiga narrator voice not unlocked for this account' });
  }
  if (!fs.existsSync(VOICE_PATH)) return res.status(404).json({ error: 'Amiga narrator voice missing on the server' });
  res.type('application/json').send(fs.readFileSync(VOICE_PATH));
});

export default router;
