import { toFile } from '@imagekit/nodejs';
import imageKit from '../configs/imageKit.js';
import { inngest } from '../inngest/index.js';
import Message from '../models/message.js';
import User from '../models/user.js';
import { deliver } from '../utils/connections.js';

const profile = 'full_name username profile_picture';
const invalid = (res, status = 400) => res.status(status).json({ success: false, message:
    status === 403 ? 'Connection required' : status === 500 ? 'Message service unavailable' : 'Invalid message' });

function validImage({ mimetype, buffer }) {
    if (mimetype === 'image/png') return buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
    if (mimetype === 'image/jpeg') return buffer.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'));
    return mimetype === 'image/webp' && buffer.toString('ascii', 0, 4) === 'RIFF' &&
        buffer.toString('ascii', 8, 12) === 'WEBP';
}

async function allowed(req, res) {
    const recipient = req.body?.to_user_id;
    const sender = req.identity.userId;
    if (typeof recipient !== 'string' || !/^user_[a-zA-Z0-9_-]{1,128}$/.test(recipient) || recipient === sender) {
        invalid(res);
        return false;
    }
    if (!await User.exists({ _id: recipient, connections: sender })) {
        invalid(res, 403);
        return false;
    }
    return true;
}

async function notify(message, requestId) {
    try {
        const full = await Message.findById(message._id).populate('from_user_id', profile);
        if (full?.from_user_id) deliver(message.to_user_id, full);
    } catch {
        console.warn(JSON.stringify({ event: 'stream_failed', requestId }));
    }
    try {
        await inngest.send({ id: 'message-' + message._id, name: 'app/message.sent',
            data: { messageId: String(message._id) } });
    } catch {
        console.warn(JSON.stringify({ event: 'notification_failed', requestId }));
    }
}

export async function sendMessage(req, res) {
    try {
        const text = req.body?.text ?? '';
        if (typeof text !== 'string' || text.length > 4000 || (!text.trim() && !req.file)) return invalid(res);
        if (req.file && !validImage(req.file)) return invalid(res);
        if (!await allowed(req, res)) return;
        let media_url = '';
        if (req.file) {
            const name = 'image.' + req.file.mimetype.split('/')[1];
            const upload = await imageKit.files.upload({
                file: await toFile(req.file.buffer, name), fileName: name,
            });
            media_url = imageKit.helper.buildSrc({
                urlEndpoint: process.env.IMAGEKIT_URL_ENDPOINT, src: upload.filePath,
                transformation: [{ width: 1280, quality: 'auto', format: 'webp' }],
            });
        }
        const message = await Message.create({ from_user_id: req.identity.userId,
            to_user_id: req.body.to_user_id, text: text.trim(),
            message_type: req.file ? 'image' : 'text', media_url });
        res.json({ success: true, message });
        return notify(message, req.id);
    } catch {
        if (!res.headersSent) return invalid(res, 500);
    }
}

export async function getChatMessages(req, res) {
    try {
        if (!await allowed(req, res)) return;
        const user = req.identity.userId;
        const peer = req.body.to_user_id;
        const query = { $or: [
            { from_user_id: user, to_user_id: peer }, { from_user_id: peer, to_user_id: user },
        ] };
        if (req.body.before !== undefined) {
            if (typeof req.body.before !== 'string' || !/^[a-f0-9]{24}$/i.test(req.body.before)) return invalid(res);
            query._id = { $lt: req.body.before };
        }
        const messages = await Message.find(query).sort({ _id: -1 }).limit(100);
        await Message.updateMany({ _id: { $in: messages.map(m => m._id) }, to_user_id: user }, { seen: true });
        res.json({ success: true, messages, next: messages.length === 100 ? messages.at(-1)._id : null });
    } catch {
        return invalid(res, 500);
    }
}

export async function getUserRecentMessages(req, res) {
    try {
        const messages = await Message.find({ to_user_id: req.identity.userId })
            .sort({ _id: -1 }).limit(100).populate('from_user_id to_user_id', profile);
        res.json({ success: true, messages: messages.filter(m => m.from_user_id && m.to_user_id) });
    } catch {
        return invalid(res, 500);
    }
}
