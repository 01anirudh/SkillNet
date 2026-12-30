import { Inngest } from "inngest";
import User from "../models/user.js";
import Story from "../models/story.js";
import Connection from "../models/connections.js";
import sendEmail from "../configs/nodemailer.js";
import Message from "../models/message.js";

// Create a client to send and receive events
export const inngest = new Inngest({ id: "skillNet-app" });

import { syncProfile, escapeHtml } from './profiles.js';

const syncUserCreation = inngest.createFunction(
    { id: 'sync-user-from-clerk' }, { event: 'clerk/user.created' },
    ({ event }) => syncProfile(event, User.collection)
);
const syncUserUpdation = inngest.createFunction(
    { id: 'update-user-from-clerk' }, { event: 'clerk/user.updated' },
    ({ event }) => syncProfile(event, User.collection)
);
const syncUserDeletion = inngest.createFunction(
    { id: 'delete-user-from-clerk' }, { event: 'clerk/user.deleted' },
    ({ event }) => syncProfile(event, User.collection)
);

// Inngest Function to send Reminder when a new connection request is added
const sendNewConnectionRequestReminder = inngest.createFunction(
    { id: "send-new-connection-request-reminder" },
    { event: "app/connection-request" },
    async ({ event, step }) => {
        const { connectionId } = event.data;

        await step.run('send-connection-request-mail', async () => {
            const connection = await Connection.findById(connectionId).populate('from_user_id to_user_id');
            if (!connection?.from_user_id || !connection.to_user_id) return;
            const subject = `👋 New Connection Request`;
            const body = `
            <div style="font-family: Arial, sans-serif; padding:20px;">
                <h2>Hi ${escapeHtml(connection.to_user_id.full_name)},</h2>
                <p>You have a new connection request from ${escapeHtml(connection.from_user_id.full_name)} - @${escapeHtml(connection.from_user_id.username)}</p>
                <p>Click <a href="${process.env.FRONTEND_URL}/connections" style="color:#10b981;">here</a> to accept or reject the request</p>
                <br/>
                <p>Thanks,<br/>SkillNet - Stay Connected</p>
                </div>
            `
            await sendEmail({
                to: connection.to_user_id.email,
                subject,
                body
            })
        })
        const in24Hours = new Date(Date.now() + 24 * 60 * 60 * 1000);
        await step.sleepUntil("wait-for-24-hours", in24Hours);
        await step.run("send-connection-request-reminder", async () => {
            const connection = await Connection.findById(connectionId).populate('from_user_id to_user_id');
            if (!connection?.from_user_id || !connection.to_user_id) return;

            if (connection.status === "accepted") {
                return { message: "Already Accepted" }
            }

            const subject = `👋 New Connection Request`;
            const body = `
            <div style="font-family: Arial, sans-serif; padding:20px;">
                <h2>Hi ${escapeHtml(connection.to_user_id.full_name)},</h2>
                <p>You have a new connection request from ${escapeHtml(connection.from_user_id.full_name)} - @${escapeHtml(connection.from_user_id.username)}</p>
                <p>Click <a href="${process.env.FRONTEND_URL}/connections" style="color:#10b981;">here</a> to accept or reject the request</p>
                <br/>
                <p>Thanks,<br/>SkillNet - Stay Connected</p>
                </div>
            `
            await sendEmail({
                to: connection.to_user_id.email,
                subject,
                body
            })

            return { message: 'Reminder Sent' }

        })
    }
)

// Inngest Function to delete story after 24 hours

const deleteStory = inngest.createFunction(
    { id: 'story-delete' },
    { event: 'app/story.delete' },
    async ({ event, step }) => {
        const { storyId } = event.data;
        const in24Hours = new Date(Date.now() + 24 * 60 * 60 * 1000);
        await step.sleepUntil('wait-for-24-hours', in24Hours);
        await step.run('delete-story', async () => {
            await Story.findByIdAndDelete(storyId);
            return { message: "Story deleted" }
        })
    }
)


const sendNotificationOfUnseenMessages = inngest.createFunction(
    { id: "send-unseen-messages-notification" },
    { cron: "TZ=America/New_York 0 9 * * *" }, // Everyday 9 AM
    async ({ step }) => {
        const messages = await Message.find({ seen: false }).populate('to_user_id');
        const unseenCount = {};

        messages.forEach(message => {
            if (!message.to_user_id) return;
            unseenCount[message.to_user_id._id] = (unseenCount[message.to_user_id._id] || 0) + 1
        })

        for (const userId in unseenCount) {
            const user = await User.findById(userId);
            if (!user) continue;

            const subject = ` You have ${unseenCount[userId]} unseen messages`;

            const body = `
            <div style = "font-family:Arial,sans-serif;padding:20px;">
                <h2>Hi ${escapeHtml(user.full_name)},</h2>
                <p>You have ${unseenCount[userId]} unseen messages</p>
                <p>Click <a href="${process.env.FRONTEND_URL}/messages" style="color:#10b981;">here</a> to view them</p>
                <br/>
                <p>Thanks,<br/>SkillNet - Stay Connected</p>
            </div>
            `;

            await sendEmail({
                to: user.email,
                subject,
                body
            })
        }
        return { message: 'Notification Sent' }
    }
)


const sendMessageNotification = inngest.createFunction(
    { id: 'send-message-notification' },
    { event: 'app/message.sent' },
    async ({ event }) => {
        const { messageId } = event.data;

        const message = await Message.findById(messageId).populate('from_user_id to_user_id');

        if (!message?.from_user_id || !message.to_user_id || message.seen) {
            return;
        }

        const subject = "New message on SkillNet";

        const body = `
        <div style="font-family: Arial, sans-serif; padding:20px;">
            <h2>Hi ${escapeHtml(message.to_user_id.full_name)},</h2>
            <p>You have a new message from ${escapeHtml(message.from_user_id.full_name)} - @${escapeHtml(message.from_user_id.username)}</p>
            <p>${escapeHtml(message.text || 'Sent an image')}</p>
            <p>Click <a href="${process.env.FRONTEND_URL}/messages" style="color:#10b981;">here</a> to reply</p>
            <br/>
            <p>Thanks,<br/>SkillNet - Stay Connected</p>
        </div>
        `

        await sendEmail({
            to: message.to_user_id.email,
            subject,
            body
        })
    }
)

// Create an empty array where we'll export future Inngest functions
export const functions = [
    syncUserCreation,
    syncUserUpdation,
    syncUserDeletion,
    sendNewConnectionRequestReminder,
    deleteStory,
    sendNotificationOfUnseenMessages,
    sendMessageNotification
];
