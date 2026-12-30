import multer from "multer";
import { unlink } from "node:fs/promises";

const storage = multer.diskStorage({});
export const upload = multer({storage, limits: { fileSize: 10 * 1024 * 1024, files: 4, fields: 12 }});

export function cleanup(req, res, next) {
    const files = req.file ? [req.file] : Object.values(req.files ?? {}).flat();
    res.once('close', () => {
        for (const file of files) {
            if (file.path) unlink(file.path).catch(() => console.warn("Upload cleanup failed"));
        }
    });
    next();
}
