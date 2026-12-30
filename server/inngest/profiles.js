export function escapeHtml(value) {
    const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return String(value ?? '').replace(/[&<>"']/g, char => entities[char]);
}

export async function syncProfile(event, collection) {
    const data = event.data;
    if (!/^user_[a-zA-Z0-9_-]{1,128}$/.test(data?.id) || typeof data.id !== 'string') {
        throw new Error('Invalid profile ID');
    }
    const id = data.id;
    // Clerk IDs are never reused. Delete wins even over a delayed creation.
    if (event.name === 'clerk/user.deleted') {
        await collection.replaceOne({ _id: id }, { _id: id, deleted: true, username: 'deleted-' + id }, { upsert: true });
        return;
    }
    const version = data.updated_at ?? data.created_at;
    const email = data.email_addresses?.find(e => e.id === data.primary_email_address_id)?.email_address;
    if (!Number.isSafeInteger(version) || !email) throw new Error('Incomplete Clerk profile');
    const name = [data.first_name, data.last_name].filter(Boolean).join(' ') || id;
    const update = {
        $setOnInsert: { username: id, connections: [], followers: [], following: [], createdAt: new Date() },
        $set: { email, full_name: name, profile_picture: data.image_url ?? '',
            clerkUpdatedAt: version, updatedAt: new Date() },
    };
    const filter = { _id: id, deleted: { $ne: true },
        $or: [{ clerkUpdatedAt: { $exists: false } }, { clerkUpdatedAt: { $lt: version } }] };
    try {
        await collection.updateOne(filter, update, { upsert: true });
    } catch (error) {
        if (error.code !== 11000) throw error;
        // A stale event cannot match the filter. A concurrent newer write may still need applying.
        const stored = await collection.findOne({ _id: id });
        if (stored?.deleted || stored?.clerkUpdatedAt >= version) return;
        if (!stored) throw error;
        await collection.updateOne(filter, update);
    }
}
