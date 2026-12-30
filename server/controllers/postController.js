//Add Post
import fs from 'fs'
import imageKit from '../configs/imageKit.js';
import Post from '../models/post.js';
import User from '../models/user.js';
import { toFile } from '@imagekit/nodejs';
import { deliver } from '../utils/connections.js';

export const addPost = async (req, res) => {
    try {
        const { userId } = req.identity;
        const { content, post_type } = req.body;
        const images = req.files;

        let image_urls = []

        if (images.length) {
            image_urls = await Promise.all(
                images.map(async (image) => {
                    const fileBuffer = await fs.promises.readFile(image.path)
                    const response = await imageKit.files.upload({
                        file: await toFile(fileBuffer, 'file'),
                        fileName: image.originalname,
                        folder: "posts",
                    });


                    const url = imageKit.helper.buildSrc({
                        urlEndpoint: process.env.IMAGEKIT_URL_ENDPOINT,
                        src: response.filePath,
                        transformation: [
                            {
                                width: 1280,
                                quality: 'auto',
                                format: 'webp',
                            },
                        ],
                    });


                    return (response.url);
                })
            )
        }
        await Post.create({
            user: userId,
            content,
            image_urls,
            post_type
        })
        res.json({ success: true, message: "Post created successfully" });
    } catch (error) {
        console.warn(JSON.stringify({event:"request_failed",requestId:req.id}));
        res.json({ success: false, message: "Request failed" });
    }
}

export const getFeedPosts = async (req, res) => {
    try {
        const { userId } = req.identity;
        const user = await User.findById(userId);

        //Usr connections and followings
        const userIds = [userId, ...user.connections, ...user.following];
        const posts = await Post.find({ user: { $in: userIds } }).populate('user', '-email').sort({ createdAt: -1 });

        res.json({ success: true, posts });
    } catch (error) {
        console.warn(JSON.stringify({event:"request_failed",requestId:req.id}));
        res.json({ success: false, message: "Request failed" });
    }
}

export const likePost = async (req, res) => {
    try {
        const { userId } = req.identity;
        const { postId } = req.body;
        if (typeof postId !== "string" || !/^[a-f0-9]{24}$/i.test(postId)) return res.sendStatus(400);
        // Toggle against the current database value in one update.
        const post = await Post.findByIdAndUpdate(postId, [{ $set: {
            likes_count: { $cond: [
                { $in: [userId, "$likes_count"] },
                { $setDifference: ["$likes_count", [userId]] },
                { $setUnion: ["$likes_count", [userId]] },
            ] },
        } }], { new: true });
        if (!post) return res.sendStatus(404);
        const data = { type: 'like_update', postId, likes_count: post.likes_count };
        for (const recipient of new Set([userId, String(post.user)])) deliver(recipient, data);
        return res.json({ success: true, message: post.likes_count.includes(userId) ? 'Post liked' : 'Post unliked' });
    } catch {
        return res.status(500).json({ success: false, message: 'Like failed' });
    }
}

export const deletePost = async (req, res) => {
    try {
        const { userId } = req.identity;
        const { postId } = req.params;

        const post = await Post.findById(postId);
        if (!post) {
            return res.json({ success: false, message: 'Post not found' });
        }

        if (post.user.toString() !== userId) {
            return res.json({ success: false, message: 'Not authorized to delete this post' });
        }

        await Post.findByIdAndDelete(postId);
        res.json({ success: true, message: 'Post deleted successfully' });

    } catch (error) {
        console.warn(JSON.stringify({event:"request_failed",requestId:req.id}));
        res.json({ success: false, message: "Request failed" });
    }
}
