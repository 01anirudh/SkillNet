import test from 'node:test';
import assert from 'node:assert/strict';
import { once, EventEmitter } from 'node:events';
import express from 'express';
import { subscribe, deliver } from '../utils/connections.js';
import { escapeHtml, syncProfile } from '../inngest/profiles.js';
import { readEvents, subscribe as connect } from '../../client/src/api/stream.js';

Object.assign(process.env, {
    IMAGEKIT_PRIVATE_KEY: 'fixture', IMAGEKIT_PUBLIC_KEY: 'fixture',
    IMAGEKIT_URL_ENDPOINT: 'https://example.invalid', INNGEST_DEV: '1',
});
const { default: router } = await import('../routes/messageRoutes.js');
const { default: Message } = await import('../models/message.js');
const { default: User } = await import('../models/user.js');
const { default: Post } = await import('../models/post.js');
const { inngest } = await import('../inngest/index.js');
const { sendMessage } = await import('../controllers/messageController.js');
const { likePost } = await import('../controllers/postController.js');

const auth = { tokenType: 'session_token', userId: 'user_a', sessionId: 'fixture',
    sessionClaims: { exp: Math.floor(Date.now() / 1000) + 120 } };

async function api(t) {
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
        // Emulate the Clerk middleware boundary, not a real JWT.
        req.auth = () => req.headers.authorization === 'Bearer fixture' ? auth : { tokenType: 'session_token' };
        next();
    });
    app.use('/api/message', router);
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => { server.closeAllConnections(); server.close(); });
    return 'http://127.0.0.1:' + server.address().port + '/api/message/';
}
const headers = { Authorization: 'Bearer fixture' };

test('HTTP stream rejects unauthenticated, query-token and cross-user access', async t => {
    const base = await api(t);
    assert.equal((await fetch(base + 'user_a?token=fixture')).status, 401);
    assert.equal((await fetch(base + 'user_b', { headers })).status, 403);
    const abort = new AbortController();
    const stream = await fetch(base + 'user_a', { headers, signal: abort.signal });
    assert.equal(stream.status, 200);
    assert.match(stream.headers.get('content-type'), /text\/event-stream/);
    assert.equal(stream.headers.has('access-control-allow-origin'), false);
    const reader = stream.body.getReader();
    await reader.read();
    deliver('user_a', { text: 'ok' });
    assert.match(new TextDecoder().decode((await reader.read()).value), /"text":"ok"/);
    abort.abort();
});

class Socket extends EventEmitter {
    data = [];
    set() {}
    write(data) { this.data.push(data); return true; }
    destroy() { this.emit('close'); }
    sendStatus(code) { this.status = code; }
}
function tab(t, userId) {
    const socket = new Socket();
    t.after(() => socket.destroy());
    subscribe({ identity: { userId, expiresAt: Date.now() + 10000 }, params: { userId } }, socket);
    return socket;
}
test('second tab survives first close, cleanup is idempotent and scoped', t => {
    const first = tab(t, 'user_x'), second = tab(t, 'user_x'), other = tab(t, 'user_y');
    deliver('user_x', { text: 'one' });
    first.destroy(); first.destroy();
    deliver('user_x', { text: 'two' });
    assert.equal(first.data.length, 2);
    assert.equal(second.data.length, 3);
    assert.equal(other.data.length, 1);
    second.write = () => false;
    deliver('user_x', {});
    second.write = () => assert.fail('closed socket');
    deliver('user_x', {});
    assert.equal(tab(t, 'user_x').data.length, 1);
});
test('concurrent stream cap can be released', t => {
    const tabs = Array.from({ length: 5 }, () => tab(t, 'user_limit'));
    assert.equal(tab(t, 'user_limit').status, 429);
    tabs[2].destroy();
    assert.equal(tab(t, 'user_limit').data.length, 1);
});
test('invalid body, disconnected recipient and mislabeled upload fail before persistence', async t => {
    const base = await api(t);
    t.mock.method(User, 'exists', async () => null);
    const send = body => fetch(base + 'send', { method: 'POST', headers: { ...headers, 'content-type':'application/json' }, body: JSON.stringify(body) });
    assert.equal((await send({ text:'', to_user_id:'user_b' })).status, 400);
    assert.equal((await send({ text:'ok', to_user_id:{ $ne: null } })).status, 400);
    assert.equal((await send({ text:'ok', to_user_id:'user_b' })).status, 403);
    const data = new FormData();
    data.set('to_user_id','user_b');
    data.set('image',new Blob(['invalid'], { type:'image/png' }), 'x.png');
    assert.equal((await fetch(base+'send', { method:'POST', headers, body:data })).status, 400);
});
test('a persisted message succeeds once even if both notifications fail', async t => {
    t.mock.method(User,'exists', async () => true);
    t.mock.method(Message,'create',async body => ({ ...body, _id:'saved' }));
    t.mock.method(Message,'findById',() => { throw Error('private'); });
    const sent = t.mock.method(inngest,'send',async () => { throw Error('private'); });
    const log = t.mock.method(console,'warn', () => {});
    const responses = [];
    const res = { json(data) { responses.push(data); }, status() { return this; } };
    await sendMessage({ identity:auth, body:{ text:'hello', to_user_id:'user_b' } },res);
    assert.equal(responses.length,1);
    assert.equal(responses[0].message.from_user_id, 'user_a');
    assert.equal(sent.mock.calls[0].arguments[0].id,'message-saved');
    assert.equal(log.mock.calls.length,2);
    assert.doesNotMatch(JSON.stringify(log.mock.calls.map(c => c.arguments)),/private|hello/);
});
test('likes reach author and actor, never unrelated streams', async t => {
    const owner = tab(t,'user_owner'), actor = tab(t,'user_a'), other = tab(t,'user_other');
    t.mock.method(Post,'findByIdAndUpdate', async () => ({ user:'user_owner', likes_count:['user_a'] }));
    await likePost({ identity:auth, body:{postId:'a'.repeat(24)} }, {json(data) { assert.ok(data.success); }});
    assert.match(owner.data[1],/like_update/);
    assert.equal(owner.data[1],actor.data[1]);
    assert.equal(other.data.length,1);
});
test('browser parser handles comments, split UTF-8, CRLF and multiple frames', async () => {
    const data = new TextEncoder().encode(': hi\r\n\r\ndata: {"value":"✨"}\r\n\r\ndata: 2\n\n');
    const frames = [];
    await readEvents(new ReadableStream({ start(c) { for (const b of data) c.enqueue(Uint8Array.of(b)); c.close(); } }), e => frames.push(e));
    assert.deepEqual(frames,[{ value:'✨' },2]);
});
test('browser reconnect gets a fresh header and stops on cancellation', async t => {
    let n = 0;
    const calls = [];
;
    let resolve;
    const second = new Promise(r => { resolve = r; });
    t.mock.method(globalThis,'fetch', async (url,opts) => {
        calls.push([url,opts.headers.Authorization]);
        if (calls.length === 2) resolve();
        return new Response(': heartbeat\n\n',{ headers:{'Content-Type':'text/event-stream'} });
    });
    const cancel = connect('/api/message/user_a',async () => 'token'+(++n),()=>{});
    t.after(cancel);
    await second;
    cancel();
    assert.deepEqual(calls, [['/api/message/user_a','Bearer token1'],['/api/message/user_a','Bearer token2']]);
});
test('duplicate Clerk event cannot overwrite a newer profile or deletion', async () => {
    const data={ id:'user_a', updated_at:3, primary_email_address_id:'e', email_addresses:[{id:'e', email_address:'test@example.com'}] };
    for (const stored of [{clerkUpdatedAt:3},{clerkUpdatedAt:4},{deleted:true}]) {
        let writes=0;
        await syncProfile({data}, { updateOne:async (filter, update, opts) => {
            writes++;
            assert.ok(opts.upsert && filter.$or[1].clerkUpdatedAt.$lt===3);
            throw Object.assign(Error('duplicate'),{code:11000});
        }, findOne:async () => stored });
        assert.equal(writes,1);
    }
    assert.equal(escapeHtml('<a>&"'), '&lt;a&gt;&amp;&quot;');
});
