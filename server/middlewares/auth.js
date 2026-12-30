import { getAuth } from '@clerk/express';

export function protect(req, res, next) {
    try {
        const { userId, sessionId, sessionClaims } = getAuth(req);
        if (userId && sessionId) {
            req.identity = { userId, expiresAt: sessionClaims?.exp * 1000 };
            return next();
        }
    } catch {
        // Missing Clerk middleware must also fail closed.
    }
    return res.status(401).json({ success: false, message: 'Authentication required' });
}
