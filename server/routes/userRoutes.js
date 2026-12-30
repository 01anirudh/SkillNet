import express from 'express';
import { protect } from '../middlewares/auth.js';
import { upload, cleanup } from '../configs/multer.js';
import { acceptConnectionRequest, discoverUsers, followUser, getSuggestedUsers, getUserConnections, getUserData, getUserProfiles, sendConnectionRequest, unfollowUser, updateUserData } from '../controllers/userController.js';
import { getUserRecentMessages } from '../controllers/messageController.js';

const userRouter = express.Router();

userRouter.get('/data', protect, getUserData)
userRouter.post('/update', protect, upload.fields([{ name: 'profile', maxCount: 1 }, { name: 'cover', maxCount: 1 }]), cleanup, updateUserData)
userRouter.post('/discover', protect, discoverUsers);
userRouter.post('/follow', protect, followUser);
userRouter.post('/unfollow', protect, unfollowUser);
userRouter.post('/connect', protect, sendConnectionRequest);
userRouter.post('/accept', protect, acceptConnectionRequest);
userRouter.get('/connections', protect, getUserConnections);
userRouter.post('/profiles', protect, getUserProfiles);
userRouter.get('/recent-messages', protect, getUserRecentMessages);
userRouter.get('/suggested', protect, getSuggestedUsers);

export default userRouter;
