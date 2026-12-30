import express from 'express';
import { upload, cleanup } from '../configs/multer.js';
import { protect } from '../middlewares/auth.js';
import { addPost, getFeedPosts, likePost, deletePost } from '../controllers/postController.js';

const postRouter = express.Router();

postRouter.post('/add', protect, upload.array('images', 4), cleanup, addPost);
postRouter.get('/feed', protect, getFeedPosts);
postRouter.post('/like', protect, likePost);
postRouter.delete('/delete/:postId', protect, deletePost);

export default postRouter;
