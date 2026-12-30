import express from 'express';
import { protect } from '../middlewares/auth.js';
import { upload, cleanup } from '../configs/multer.js';
import { addUserStory, getStories, deleteStory } from '../controllers/storyController.js';

const storyRouter = express.Router();

storyRouter.post('/create', protect, upload.single('media'), cleanup, addUserStory);
storyRouter.get('/get', protect, getStories);
storyRouter.delete('/delete/:storyId', protect, deleteStory);

export default storyRouter;
