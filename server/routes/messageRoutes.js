import express from 'express';
import multer from 'multer';
import { getChatMessages, sendMessage } from '../controllers/messageController.js';
import { subscribe } from '../utils/connections.js';
import { protect } from '../middlewares/auth.js';

const router = express.Router();
const image = multer({
    storage: multer.memoryStorage(),
    limits: { files: 1, fileSize: 5 * 1024 * 1024, fields: 2, fieldSize: 16384 },
}).single('image');

const windows = new Map();
function limitSend(req, res, next) {
    const now = Date.now();
    for (const [key, value] of windows) if (value.until <= now) windows.delete(key);
    const id = req.identity.userId;
    const window = windows.get(id) ?? { until: now + 60_000, count: 0 };
    if (++window.count > 30 || (!windows.has(id) && windows.size >= 5000)) return res.sendStatus(429);
    windows.set(id, window);
    next();
}

router.get('/:userId', protect, subscribe);
router.post('/send', protect, limitSend, image, sendMessage);
router.post('/get', protect, getChatMessages);
router.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) {
        return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400)
            .json({ success: false, message: 'Invalid upload' });
    }
    next(err);
});

export default router;
