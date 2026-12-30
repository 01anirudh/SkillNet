import mongoose from "mongoose";

const userSchema = new mongoose.Schema({
    _id: { type: String, required: true },
    clerkUpdatedAt: Number,
    deleted: Boolean,
    email: { type: String, required: true },
    full_name: { type: String, required: true },
    username: { type: String, unique: true },
    bio: { type: String, default: 'Hey there! I am using SkillNet' },
    profile_picture: { type: String, default: '' },
    cover_photo: { type: String, default: '' },
    location: { type: String, default: '' },
    followers: [{ type: String, ref: 'User' }],
    following: [{ type: String, ref: 'User' }],
    connections: [{ type: String, ref: 'User' }],
}, { timestamps: true, minimize: false })

// Keep a minimal deletion marker so stale events cannot re-create a profile.
userSchema.pre(/^find|^countDocuments/, function () {
    this.where({ deleted: { $ne: true } });
});

const User = mongoose.model('User', userSchema);

export default User
