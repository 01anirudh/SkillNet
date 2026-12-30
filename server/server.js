import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import express from 'express';
import cors from 'cors';
import 'dotenv/config';
import connectDB from './configs/db.js';
import { serve } from "inngest/express";
import { inngest, functions } from './inngest/index.js'
import { clerkMiddleware } from '@clerk/express'
import userRouter from './routes/userRoutes.js';
import postRouter from './routes/postRoutes.js';
import storyRouter from './routes/storyRoutes.js';
import messageRouter from './routes/messageRoutes.js';

const app = express();

await connectDB();

app.use(express.json({ limit: "256kb" }));
app.use(cors({
    origin: ["http://localhost:5173", "https://skillnet-pi.vercel.app", process.env.FRONTEND_URL].filter(Boolean),
    credentials: true
}));
app.use((req, res, next) => {
    req.id = randomUUID();
    res.set("X-Request-Id", req.id);
    next();
});
app.get("/health", (req, res) => {
    const ready = mongoose.connection.readyState === 1;
    res.status(ready ? 200 : 503).json({ ready });
});
app.use(clerkMiddleware({
    authorizedParties: ["http://localhost:5173", "https://skillnet-pi.vercel.app", process.env.FRONTEND_URL].filter(Boolean),
}));


app.get('/', (req, res) => res.send('server is running'))
app.use("/api/inngest", (req, res, next) => {
    if (process.env.NODE_ENV === 'production' && (!process.env.INNGEST_SIGNING_KEY || process.env.INNGEST_DEV)) {
        return res.sendStatus(503);
    }
    next();
}, serve({ client: inngest, functions }));
app.use('/api/user', userRouter);
app.use('/api/post', postRouter);
app.use('/api/story', storyRouter);
app.use('/api/message', messageRouter);



app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = [400, 401, 403, 413].includes(err.status) ? err.status : 500;
    console.warn(JSON.stringify({ requestId: req.id, event: 'request_failed', status }));
    res.status(status).json({ success: false, message: 'Request failed' });
});

const PORT = process.env.PORT || 4000;

app.listen(PORT, () => console.log(`Server is running on port ${PORT}`))
