import 'dotenv/config';
import http from 'node:http';
import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import mongoose, { Types } from 'mongoose';
import { Server as SocketIOServer } from 'socket.io';

import { CARRIER_MAP, ENV, GAME_CONFIG, VALID_AVATARS, VALID_STAMPS, VALID_THEME_MODES } from './config';
import { Friendship, Invite, Message, PushSubscription, User } from './models';
import { PUSH_ENABLED, sendPushToUser } from './push';
import {
  clearAuthCookie,
  extractTokenFromCookieHeader,
  generateFriendCode,
  generateInviteCode,
  hashPassword,
  meUser,
  publicUser,
  requireAuth,
  setAuthCookie,
  signToken,
  verifyPassword,
  verifyToken,
  type AuthedRequest,
} from './auth';
import { ensureInitialInvites } from './seed-helper';
import { startDeliveryScheduler } from './scheduler';

const app = express();
const server = http.createServer(app);

const allowedOrigins = ENV.webOrigin.split(',').map((s) => s.trim()).filter(Boolean);

app.use(
  cors({
    origin(origin, cb) {
      if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
      cb(null, false);
    },
    credentials: true,
  })
);
app.use(express.json({ limit: '64kb' }));
app.use(cookieParser());

const io = new SocketIOServer(server, {
  cors: {
    origin: allowedOrigins,
    credentials: true,
  },
});

// Authenticate Socket.IO connections with session cookie (or token fallback)
io.use(async (socket, next) => {
  try {
    const cookieToken = extractTokenFromCookieHeader(socket.handshake.headers.cookie);
    const authToken = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : null;
    const token = cookieToken || authToken;
    if (!token) return next(new Error('Unauthorized'));
    const payload = verifyToken(token);
    if (!payload) return next(new Error('Unauthorized'));
    const user = await User.findById(payload.sub);
    if (!user) return next(new Error('Unauthorized'));
    socket.data.userId = user._id.toString();
    socket.data.username = user.username;
    next();
  } catch {
    next(new Error('Unauthorized'));
  }
});

io.on('connection', async (socket) => {
  const userId = socket.data.userId as string;
  socket.join(`user:${userId}`);

  // Send immediate mailbox sync on connect so missed/offline arrivals appear right away.
  try {
    const now = new Date();
    const unopenedCount = await Message.countDocuments({
      to: new Types.ObjectId(userId),
      deliverAt: { $lte: now },
      openedAt: null,
    });
    const inTransitInCount = await Message.countDocuments({
      to: new Types.ObjectId(userId),
      deliverAt: { $gt: now },
    });
    socket.emit('mailbox:sync', { unopenedCount, inTransitInCount, serverNow: now.toISOString() });
  } catch (err) {
    console.error('[socket] sync failed:', err);
  }
});

// Helpers
function asyncHandler(fn: (req: AuthedRequest, res: Response) => Promise<void>) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };
}

function isValidObjectId(id: string): boolean {
  return Types.ObjectId.isValid(id);
}

async function getAcceptedFriends(userId: Types.ObjectId) {
  const links = await Friendship.find({
    status: 'accepted',
    $or: [{ requester: userId }, { recipient: userId }],
  })
    .sort({ updatedAt: -1 })
    .lean();

  const friendIds = links.map((l) =>
    l.requester.equals(userId) ? l.recipient : l.requester
  );
  const users = await User.find({ _id: { $in: friendIds } });
  const userMap = new Map(users.map((u) => [u._id.toString(), u]));

  return links
    .map((l) => {
      const fid = (l.requester.equals(userId) ? l.recipient : l.requester).toString();
      const u = userMap.get(fid);
      if (!u) return null;
      return { friendshipId: l._id.toString(), user: publicUser(u) };
    })
    .filter((x): x is { friendshipId: string; user: ReturnType<typeof publicUser> } => Boolean(x));
}

// ---- Public Routes ----
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, appName: GAME_CONFIG.appName, serverNow: new Date().toISOString() });
});

app.get('/api/config', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({
    appName: GAME_CONFIG.appName,
    tagline: GAME_CONFIG.tagline,
    privacyNotice: GAME_CONFIG.privacyNotice,
    carriers: GAME_CONFIG.carriers,
    stamps: GAME_CONFIG.stamps,
    avatars: GAME_CONFIG.avatars,
  });
});

// ---- Auth Routes ----
app.post(
  '/api/auth/signup',
  asyncHandler(async (req, res) => {
    const rawInvite = String(req.body?.inviteCode || '').trim().toUpperCase();
    const rawUsername = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    const avatar = String(req.body?.avatar || 'pigeon');
    const publicKey = typeof req.body?.publicKey === 'string' ? req.body.publicKey : null;
    const encryptedPrivateKey = typeof req.body?.encryptedPrivateKey === 'string' ? req.body.encryptedPrivateKey : null;
    const keySalt = typeof req.body?.keySalt === 'string' ? req.body.keySalt : null;
    const keyIv = typeof req.body?.keyIv === 'string' ? req.body.keyIv : null;

    if (!rawInvite) {
      res.status(400).json({ error: 'An invite code is needed to pass the village gate.' });
      return;
    }
    if (!/^[a-zA-Z0-9_.-]{2,20}$/.test(rawUsername)) {
      res.status(400).json({ error: 'Username must be 2–20 letters, numbers, or _ . -' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }
    if (!VALID_AVATARS.has(avatar)) {
      res.status(400).json({ error: 'Please pick one of the village avatars.' });
      return;
    }

    const existingUser = await User.findOne({ usernameLower: rawUsername.toLowerCase() });
    if (existingUser) {
      res.status(409).json({ error: 'Someone in the village already has that name.' });
      return;
    }

    // Reserve invite atomically
    const invite = await Invite.findOne({ code: rawInvite, usedBy: null });
    if (!invite) {
      res.status(403).json({ error: 'That invite code is invalid or has already been used.' });
      return;
    }

    const passwordHash = await hashPassword(password);
    let friendCode = generateFriendCode(rawUsername);
    while (await User.findOne({ friendCode })) {
      friendCode = generateFriendCode(rawUsername);
    }

    const user = await User.create({
      username: rawUsername,
      usernameLower: rawUsername.toLowerCase(),
      passwordHash,
      avatar,
      friendCode,
      publicKey,
      encryptedPrivateKey,
      keySalt,
      keyIv,
    });

    const claimed = await Invite.findOneAndUpdate(
      { _id: invite._id, usedBy: null },
      { $set: { usedBy: user._id, usedAt: new Date() } },
      { new: true }
    );
    if (!claimed) {
      await User.deleteOne({ _id: user._id });
      res.status(403).json({ error: 'That invite code was just claimed by someone else.' });
      return;
    }

    const token = signToken(user);
    setAuthCookie(res, token);
    res.status(201).json({ user: meUser(user), token });
  })
);

app.post(
  '/api/auth/login',
  asyncHandler(async (req, res) => {
    const rawUsername = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');

    if (!rawUsername || !password) {
      res.status(400).json({ error: 'Enter your username and password.' });
      return;
    }

    const user = await User.findOne({ usernameLower: rawUsername.toLowerCase() });
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      res.status(401).json({ error: 'Wrong username or password.' });
      return;
    }

    const token = signToken(user);
    setAuthCookie(res, token);
    res.json({ user: meUser(user), token });
  })
);

app.post('/api/auth/logout', (_req: Request, res: Response) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

app.get(
  '/api/auth/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const now = new Date();
    const [unopenedCount, inTransitInCount, inTransitOutCount, pendingFriendsCount] = await Promise.all([
      Message.countDocuments({ to: user._id, deliverAt: { $lte: now }, openedAt: null }),
      Message.countDocuments({ to: user._id, deliverAt: { $gt: now } }),
      Message.countDocuments({ from: user._id, deliverAt: { $gt: now } }),
      Friendship.countDocuments({ recipient: user._id, status: 'pending' }),
    ]);
    res.json({
      user: meUser(user),
      counts: { unopenedCount, inTransitInCount, inTransitOutCount, pendingFriendsCount },
      serverNow: now.toISOString(),
    });
  })
);

app.patch(
  '/api/auth/settings',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = req.user!;
    if (typeof req.body?.avatar === 'string') {
      if (!VALID_AVATARS.has(req.body.avatar)) {
        res.status(400).json({ error: 'Unknown avatar.' });
        return;
      }
      user.avatar = req.body.avatar;
    }
    if (typeof req.body?.soundEnabled === 'boolean') {
      user.soundEnabled = req.body.soundEnabled;
    }
    if (typeof req.body?.readableFont === 'boolean') {
      user.readableFont = req.body.readableFont;
    }
    if (typeof req.body?.themeMode === 'string') {
      if (!VALID_THEME_MODES.has(req.body.themeMode)) {
        res.status(400).json({ error: 'Theme must be auto, day, or night.' });
        return;
      }
      user.themeMode = req.body.themeMode as 'auto' | 'day' | 'night';
    }
    await user.save();
    res.json({ user: meUser(user) });
  })
);

// Upload E2EE key bundle for accounts created before encryption was enabled (requires password proof).
app.post(
  '/api/auth/keys',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const password = String(req.body?.password || '');
    const publicKey = typeof req.body?.publicKey === 'string' ? req.body.publicKey : '';
    const encryptedPrivateKey = typeof req.body?.encryptedPrivateKey === 'string' ? req.body.encryptedPrivateKey : '';
    const keySalt = typeof req.body?.keySalt === 'string' ? req.body.keySalt : '';
    const keyIv = typeof req.body?.keyIv === 'string' ? req.body.keyIv : '';

    if (!password || !(await verifyPassword(password, user.passwordHash))) {
      res.status(401).json({ error: 'Wrong password.' });
      return;
    }
    if (!publicKey || !encryptedPrivateKey || !keySalt || !keyIv) {
      res.status(400).json({ error: 'Incomplete encryption key bundle.' });
      return;
    }

    user.publicKey = publicKey;
    user.encryptedPrivateKey = encryptedPrivateKey;
    user.keySalt = keySalt;
    user.keyIv = keyIv;
    await user.save();
    res.json({ user: meUser(user) });
  })
);

// Verify password to unlock an existing key bundle on a logged-in session.
app.post(
  '/api/auth/keys/unlock',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const password = String(req.body?.password || '');
    if (!password || !(await verifyPassword(password, user.passwordHash))) {
      res.status(401).json({ error: 'Wrong password.' });
      return;
    }
    res.json({ user: meUser(user) });
  })
);

// ---- Web Push Notification Routes ----
app.get('/api/push/public-key', (_req: Request, res: Response) => {
  res.json({
    enabled: PUSH_ENABLED,
    publicKey: PUSH_ENABLED ? ENV.vapidPublicKey : null,
  });
});

app.post(
  '/api/push/subscribe',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!PUSH_ENABLED) {
      res.status(503).json({ error: 'Push notifications are not configured on the server yet.' });
      return;
    }
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
    const p256dh = typeof req.body?.keys?.p256dh === 'string' ? req.body.keys.p256dh : '';
    const auth = typeof req.body?.keys?.auth === 'string' ? req.body.keys.auth : '';
    if (!endpoint || !p256dh || !auth) {
      res.status(400).json({ error: 'Invalid push subscription.' });
      return;
    }

    await PushSubscription.findOneAndUpdate(
      { endpoint },
      {
        $set: {
          user: req.user!._id,
          endpoint,
          keys: { p256dh, auth },
          userAgent: String(req.headers['user-agent'] || '').slice(0, 200),
        },
      },
      { upsert: true, new: true }
    );
    res.status(201).json({ ok: true });
  })
);

app.delete(
  '/api/push/unsubscribe',
  requireAuth,
  asyncHandler(async (req, res) => {
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
    if (endpoint) {
      await PushSubscription.deleteOne({ user: req.user!._id, endpoint });
    } else {
      await PushSubscription.deleteMany({ user: req.user!._id });
    }
    res.json({ ok: true });
  })
);

app.post(
  '/api/push/test',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!PUSH_ENABLED) {
      res.status(503).json({ error: 'Push notifications are not configured on the server yet.' });
      return;
    }
    const count = await sendPushToUser(req.user!._id, {
      title: 'Pigeon Post test',
      body: 'Your mailbox bell is working loud and clear!',
      url: '/village',
      tag: 'pp-test',
    });
    res.json({ ok: true, sent: count });
  })
);

// ---- Invite Routes (Invite-only growth within the circle) ----
app.get(
  '/api/invites',
  requireAuth,
  asyncHandler(async (req, res) => {
    const invites = await Invite.find({ createdBy: req.user!._id })
      .sort({ createdAt: -1 })
      .populate('usedBy', 'username avatar')
      .lean();

    res.json({
      invites: invites.map((i) => ({
        id: i._id.toString(),
        code: i.code,
        usedAt: i.usedAt,
        usedBy:
          i.usedBy && typeof i.usedBy === 'object' && 'username' in i.usedBy
            ? { username: (i.usedBy as { username: string }).username }
            : null,
        createdAt: i.createdAt,
      })),
    });
  })
);

app.post(
  '/api/invites',
  requireAuth,
  asyncHandler(async (req, res) => {
    const unusedCount = await Invite.countDocuments({ createdBy: req.user!._id, usedBy: null });
    if (unusedCount >= 5) {
      res.status(400).json({ error: 'You already have 5 unused invites. Share one first!' });
      return;
    }
    let code = generateInviteCode();
    while (await Invite.findOne({ code })) {
      code = generateInviteCode();
    }
    const invite = await Invite.create({ code, createdBy: req.user!._id, usedBy: null });
    res.status(201).json({
      invite: { id: invite._id.toString(), code: invite.code, usedBy: null, usedAt: null, createdAt: invite.createdAt },
    });
  })
);

// ---- Friends Routes ----
app.get(
  '/api/friends',
  requireAuth,
  asyncHandler(async (req, res) => {
    const userId = req.user!._id;
    const links = await Friendship.find({
      $or: [{ requester: userId }, { recipient: userId }],
    })
      .sort({ updatedAt: -1 })
      .lean();

    const otherIds = links.map((l) => (l.requester.equals(userId) ? l.recipient : l.requester));
    const others = await User.find({ _id: { $in: otherIds } });
    const otherMap = new Map(others.map((u) => [u._id.toString(), u]));

    const accepted: Array<{ friendshipId: string; user: ReturnType<typeof publicUser> }> = [];
    const incomingRequests: Array<{ friendshipId: string; user: ReturnType<typeof publicUser>; createdAt: Date }> = [];
    const outgoingRequests: Array<{ friendshipId: string; user: ReturnType<typeof publicUser>; createdAt: Date }> = [];

    for (const link of links) {
      const isRequester = link.requester.equals(userId);
      const otherId = (isRequester ? link.recipient : link.requester).toString();
      const otherUser = otherMap.get(otherId);
      if (!otherUser) continue;

      if (link.status === 'accepted') {
        accepted.push({ friendshipId: link._id.toString(), user: publicUser(otherUser) });
      } else if (isRequester) {
        outgoingRequests.push({
          friendshipId: link._id.toString(),
          user: publicUser(otherUser),
          createdAt: link.createdAt,
        });
      } else {
        incomingRequests.push({
          friendshipId: link._id.toString(),
          user: publicUser(otherUser),
          createdAt: link.createdAt,
        });
      }
    }

    res.json({ accepted, incomingRequests, outgoingRequests });
  })
);

app.post(
  '/api/friends/request',
  requireAuth,
  asyncHandler(async (req, res) => {
    const me = req.user!;
    const query = String(req.body?.query || '').trim();
    if (!query) {
      res.status(400).json({ error: 'Type a friend’s username or friend code.' });
      return;
    }

    const target = await User.findOne({
      $or: [
        { usernameLower: query.toLowerCase() },
        { friendCode: query.toUpperCase() },
      ],
    });
    if (!target) {
      res.status(404).json({ error: 'No villager found with that name or code.' });
      return;
    }
    if (target._id.equals(me._id)) {
      res.status(400).json({ error: 'You cannot add yourself as a friend.' });
      return;
    }

    const existing = await Friendship.findOne({
      $or: [
        { requester: me._id, recipient: target._id },
        { requester: target._id, recipient: me._id },
      ],
    });

    if (existing) {
      if (existing.status === 'accepted') {
        res.status(409).json({ error: `You are already neighbours with ${target.username}.` });
        return;
      }
      if (existing.recipient.equals(me._id)) {
        // Mutual request: auto-accept!
        existing.status = 'accepted';
        await existing.save();
        io.to(`user:${target._id.toString()}`).emit('friend:updated', {});
        io.to(`user:${me._id.toString()}`).emit('friend:updated', {});
        res.json({ status: 'accepted', friend: publicUser(target), friendshipId: existing._id.toString() });
        return;
      }
      res.status(409).json({ error: 'You already sent a request to them.' });
      return;
    }

    const link = await Friendship.create({
      requester: me._id,
      recipient: target._id,
      status: 'pending',
    });

    io.to(`user:${target._id.toString()}`).emit('friend:updated', {});
    res.status(201).json({ status: 'pending', friend: publicUser(target), friendshipId: link._id.toString() });
  })
);

app.post(
  '/api/friends/:id/accept',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!isValidObjectId(id)) {
      res.status(400).json({ error: 'Invalid friend request.' });
      return;
    }
    const link = await Friendship.findOne({ _id: id, recipient: req.user!._id, status: 'pending' });
    if (!link) {
      res.status(404).json({ error: 'Friend request not found.' });
      return;
    }
    link.status = 'accepted';
    await link.save();
    io.to(`user:${link.requester.toString()}`).emit('friend:updated', {});
    io.to(`user:${link.recipient.toString()}`).emit('friend:updated', {});
    res.json({ ok: true });
  })
);

app.delete(
  '/api/friends/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!isValidObjectId(id)) {
      res.status(400).json({ error: 'Invalid friendship ID.' });
      return;
    }
    const userId = req.user!._id;
    const link = await Friendship.findOneAndDelete({
      _id: id,
      $or: [{ requester: userId }, { recipient: userId }],
    });
    if (!link) {
      res.status(404).json({ error: 'Friend link not found.' });
      return;
    }
    io.to(`user:${link.requester.toString()}`).emit('friend:updated', {});
    io.to(`user:${link.recipient.toString()}`).emit('friend:updated', {});
    res.json({ ok: true });
  })
);

// ---- Village Snapshot ----
app.get(
  '/api/village',
  requireAuth,
  asyncHandler(async (req, res) => {
    const userId = req.user!._id;
    const now = new Date();

    const [friends, unopenedDocs, incomingInTransitCount, outgoingInTransitCount, pendingFriendsCount] =
      await Promise.all([
        getAcceptedFriends(userId),
        // Never project `body` for unopened mailbox items.
        Message.find({ to: userId, deliverAt: { $lte: now }, openedAt: null })
          .select('-body')
          .sort({ deliverAt: -1 })
          .lean(),
        Message.countDocuments({ to: userId, deliverAt: { $gt: now } }),
        Message.countDocuments({ from: userId, deliverAt: { $gt: now } }),
        Friendship.countDocuments({ recipient: userId, status: 'pending' }),
      ]);

    const senderIds = [...new Set(unopenedDocs.map((m) => m.from.toString()))];
    const senders = await User.find({ _id: { $in: senderIds } });
    const senderMap = new Map(senders.map((u) => [u._id.toString(), publicUser(u)]));

    const unreadByFriend: Record<string, number> = {};
    const unopenedMail = unopenedDocs.map((m) => {
      const fid = m.from.toString();
      unreadByFriend[fid] = (unreadByFriend[fid] || 0) + 1;
      return {
        id: m._id.toString(),
        from: senderMap.get(fid) || null,
        carrier: m.carrier,
        sentAt: m.sentAt,
        deliverAt: m.deliverAt,
      };
    });

    res.json({
      serverNow: now.toISOString(),
      friends,
      unopenedMail,
      unreadByFriend,
      counts: {
        unopenedCount: unopenedMail.length,
        incomingInTransitCount,
        outgoingInTransitCount,
        pendingFriendsCount,
      },
    });
  })
);

// ---- Messages Routes ----
app.post(
  '/api/messages',
  requireAuth,
  asyncHandler(async (req, res) => {
    const sender = req.user!;
    const toId = String(req.body?.to || '');
    const carrierId = String(req.body?.carrier || '');
    const rawBody = typeof req.body?.body === 'string' ? req.body.body : '';
    const encrypted = req.body?.encrypted === true;
    const iv = typeof req.body?.iv === 'string' && req.body.iv.trim() ? req.body.iv.trim() : null;
    const body = encrypted ? rawBody.trim() : rawBody.trim();

    if (!isValidObjectId(toId)) {
      res.status(400).json({ error: 'Choose a friend to write to.' });
      return;
    }
    const carrier = CARRIER_MAP.get(carrierId);
    if (!carrier) {
      res.status(400).json({ error: 'Choose a valid carrier.' });
      return;
    }
    if (!body) {
      res.status(400).json({ error: 'Write a few words before sealing your message.' });
      return;
    }
    if (encrypted) {
      if (!iv) {
        res.status(400).json({ error: 'Encrypted messages must include an IV.' });
        return;
      }
      // Safe upper bound for base64 AES-GCM ciphertext of UTF-8 text up to carrier.maxChars
      const maxCipherLen = carrier.maxChars * 6 + 256;
      if (body.length > maxCipherLen) {
        res.status(400).json({ error: `Encrypted message exceeds ${carrier.name} limit.` });
        return;
      }
    } else if (body.length > carrier.maxChars) {
      res.status(400).json({
        error: `${carrier.name} carries up to ${carrier.maxChars} characters (you wrote ${body.length}).`,
      });
      return;
    }

    const recipientId = new Types.ObjectId(toId);
    if (recipientId.equals(sender._id)) {
      res.status(400).json({ error: 'You cannot mail a letter to yourself.' });
      return;
    }

    const friendship = await Friendship.findOne({
      status: 'accepted',
      $or: [
        { requester: sender._id, recipient: recipientId },
        { requester: recipientId, recipient: sender._id },
      ],
    });
    if (!friendship) {
      res.status(403).json({ error: 'You can only send mail to accepted friends.' });
      return;
    }

    const recipient = await User.findById(recipientId);
    if (!recipient) {
      res.status(404).json({ error: 'Recipient not found.' });
      return;
    }

    // Optional custom travel duration validated strictly against carrier min/max in config.
    let travelSeconds = carrier.travelSeconds;
    if (req.body?.travelSeconds !== undefined && req.body?.travelSeconds !== null && req.body?.travelSeconds !== '') {
      const requested = Number(req.body.travelSeconds);
      if (!Number.isFinite(requested) || !Number.isInteger(requested)) {
        res.status(400).json({ error: 'Travel time must be a whole number of seconds.' });
        return;
      }
      if (requested < carrier.minTravelSeconds || requested > carrier.maxTravelSeconds) {
        res.status(400).json({
          error: `${carrier.name} travel time must be between ${carrier.minTravelSeconds}s and ${carrier.maxTravelSeconds}s.`,
        });
        return;
      }
      travelSeconds = requested;
    }

    // Server ALWAYS sets sentAt and deliverAt — never trust the client clock.
    const sentAt = new Date();
    const deliverAt = new Date(sentAt.getTime() + travelSeconds * 1000);

    const message = await Message.create({
      from: sender._id,
      to: recipient._id,
      body,
      encrypted,
      iv: encrypted ? iv : null,
      carrier: carrier.id,
      travelSeconds,
      sentAt,
      deliverAt,
      notifiedAt: null,
      openedAt: null,
      stamp: null,
      stampedAt: null,
    });

    // Notify recipient that mail is on the road — NEVER include `body`.
    io.to(`user:${recipient._id.toString()}`).emit('message:incoming_transit', {
      id: message._id.toString(),
      from: publicUser(sender),
      carrier: message.carrier,
      travelSeconds,
      sentAt: message.sentAt,
      deliverAt: message.deliverAt,
    });

    res.status(201).json({
      message: {
        id: message._id.toString(),
        from: publicUser(sender),
        to: publicUser(recipient),
        encrypted: message.encrypted,
        iv: message.iv,
        carrier: message.carrier,
        travelSeconds,
        sentAt: message.sentAt,
        deliverAt: message.deliverAt,
        openedAt: message.openedAt,
      },
      sendPhrase: carrier.sendPhrase,
      serverNow: sentAt.toISOString(),
    });
  })
);

app.get(
  '/api/messages/journey',
  requireAuth,
  asyncHandler(async (req, res) => {
    const userId = req.user!._id;
    const now = new Date();

    // Incoming: in-transit OR arrived-but-unopened. NEVER select `body`!
    const incomingDocs = await Message.find({
      to: userId,
      $or: [{ deliverAt: { $gt: now } }, { openedAt: null }],
    })
      .select('-body')
      .sort({ deliverAt: 1 })
      .lean();

    // Outgoing: still travelling
    const outgoingDocs = await Message.find({
      from: userId,
      deliverAt: { $gt: now },
    })
      .select('-body')
      .sort({ deliverAt: 1 })
      .lean();

    const userIds = [
      ...new Set([
        ...incomingDocs.map((m) => m.from.toString()),
        ...outgoingDocs.map((m) => m.to.toString()),
      ]),
    ];
    const users = await User.find({ _id: { $in: userIds } });
    const userMap = new Map(users.map((u) => [u._id.toString(), publicUser(u)]));

    const incoming = incomingDocs.map((m) => {
      const arrived = m.deliverAt.getTime() <= now.getTime();
      return {
        id: m._id.toString(),
        from: userMap.get(m.from.toString()) || null,
        carrier: m.carrier,
        sentAt: m.sentAt,
        deliverAt: m.deliverAt,
        arrived,
      };
    });

    const outgoing = outgoingDocs.map((m) => ({
      id: m._id.toString(),
      to: userMap.get(m.to.toString()) || null,
      carrier: m.carrier,
      sentAt: m.sentAt,
      deliverAt: m.deliverAt,
    }));

    res.json({ serverNow: now.toISOString(), incoming, outgoing });
  })
);

app.get(
  '/api/messages/mailbox',
  requireAuth,
  asyncHandler(async (req, res) => {
    const now = new Date();
    const docs = await Message.find({
      to: req.user!._id,
      deliverAt: { $lte: now },
      openedAt: null,
    })
      .select('-body')
      .sort({ deliverAt: -1 })
      .lean();

    const senderIds = [...new Set(docs.map((d) => d.from.toString()))];
    const senders = await User.find({ _id: { $in: senderIds } });
    const senderMap = new Map(senders.map((u) => [u._id.toString(), publicUser(u)]));

    res.json({
      serverNow: now.toISOString(),
      messages: docs.map((m) => ({
        id: m._id.toString(),
        from: senderMap.get(m.from.toString()) || null,
        carrier: m.carrier,
        sentAt: m.sentAt,
        deliverAt: m.deliverAt,
      })),
    });
  })
);

// Opens an arrived message (or fetches it for replay).
// Strictly enforces deliverAt and recipient/sender ownership.
app.post(
  '/api/messages/:id/open',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!isValidObjectId(id)) {
      res.status(400).json({ error: 'Invalid message ID.' });
      return;
    }

    const userId = req.user!._id;
    const now = new Date();
    const msg = await Message.findById(id);
    if (!msg) {
      res.status(404).json({ error: 'That letter could not be found.' });
      return;
    }

    const isRecipient = msg.to.equals(userId);
    const isSender = msg.from.equals(userId);

    if (!isRecipient && !isSender) {
      res.status(403).json({ error: 'That letter belongs to someone else.' });
      return;
    }

    // Recipient can NEVER read before deliverAt.
    if (isRecipient && msg.deliverAt.getTime() > now.getTime()) {
      res.status(403).json({
        error: 'This message is still on its way.',
        deliverAt: msg.deliverAt,
        serverNow: now.toISOString(),
      });
      return;
    }

    let firstOpen = false;
    if (isRecipient && !msg.openedAt) {
      msg.openedAt = now;
      if (!msg.notifiedAt) msg.notifiedAt = now;
      await msg.save();
      firstOpen = true;
      io.to(`user:${userId.toString()}`).emit('message:opened', { id: msg._id.toString(), openedAt: msg.openedAt });
      io.to(`user:${msg.from.toString()}`).emit('message:seen', {
        id: msg._id.toString(),
        to: userId.toString(),
        openedAt: msg.openedAt,
      });
    }

    const [sender, recipient] = await Promise.all([
      User.findById(msg.from),
      User.findById(msg.to),
    ]);

    res.json({
      firstOpen,
      canReplay: true,
      message: {
        id: msg._id.toString(),
        from: sender ? publicUser(sender) : null,
        to: recipient ? publicUser(recipient) : null,
        body: msg.body,
        encrypted: Boolean(msg.encrypted),
        iv: msg.iv || null,
        carrier: msg.carrier,
        travelSeconds: msg.travelSeconds,
        sentAt: msg.sentAt,
        deliverAt: msg.deliverAt,
        openedAt: msg.openedAt,
        stamp: msg.stamp || null,
        stampedAt: msg.stampedAt || null,
      },
    });
  })
);

// Explicit "Mark as seen" endpoint for arrived messages inside the chat thread.
app.post(
  '/api/messages/:id/seen',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!isValidObjectId(id)) {
      res.status(400).json({ error: 'Invalid message ID.' });
      return;
    }
    const userId = req.user!._id;
    const now = new Date();
    const msg = await Message.findById(id);
    if (!msg) {
      res.status(404).json({ error: 'Letter not found.' });
      return;
    }
    if (!msg.to.equals(userId)) {
      res.status(403).json({ error: 'Only the recipient can mark a message as seen.' });
      return;
    }
    if (msg.deliverAt.getTime() > now.getTime()) {
      res.status(403).json({ error: 'This message has not arrived yet.' });
      return;
    }
    if (!msg.openedAt) {
      msg.openedAt = now;
      if (!msg.notifiedAt) msg.notifiedAt = now;
      await msg.save();
      io.to(`user:${userId.toString()}`).emit('message:opened', { id: msg._id.toString(), openedAt: msg.openedAt });
      io.to(`user:${msg.from.toString()}`).emit('message:seen', {
        id: msg._id.toString(),
        to: userId.toString(),
        openedAt: msg.openedAt,
      });
    }
    res.json({ ok: true, id: msg._id.toString(), openedAt: msg.openedAt });
  })
);

// Chronological chat-style thread between current user and one accepted friend.
// Strictly omits `body` and `iv` on incoming messages that are still travelling OR unopened!
app.get(
  '/api/messages/thread/:friendId',
  requireAuth,
  asyncHandler(async (req, res) => {
    const friendIdRaw = String(req.params.friendId);
    if (!isValidObjectId(friendIdRaw)) {
      res.status(400).json({ error: 'Invalid friend ID.' });
      return;
    }

    const userId = req.user!._id;
    const friendId = new Types.ObjectId(friendIdRaw);

    const friendship = await Friendship.findOne({
      status: 'accepted',
      $or: [
        { requester: userId, recipient: friendId },
        { requester: friendId, recipient: userId },
      ],
    });
    if (!friendship) {
      res.status(403).json({ error: 'You can only view chats with accepted friends.' });
      return;
    }

    const friend = await User.findById(friendId);
    if (!friend) {
      res.status(404).json({ error: 'Friend not found.' });
      return;
    }

    const nowMs = Date.now();
    const docs = await Message.find({
      $or: [
        { from: userId, to: friendId },
        { from: friendId, to: userId },
      ],
    })
      .sort({ sentAt: 1 })
      .limit(300)
      .lean();

    const messages = docs.map((m) => {
      const isSent = m.from.equals(userId);
      const arrived = m.deliverAt.getTime() <= nowMs;
      const canRead = isSent || (arrived && Boolean(m.openedAt));
      return {
        id: m._id.toString(),
        direction: isSent ? 'sent' : 'received',
        body: canRead ? m.body : null,
        encrypted: Boolean(m.encrypted),
        iv: canRead ? m.iv || null : null,
        carrier: m.carrier,
        travelSeconds: m.travelSeconds,
        sentAt: m.sentAt,
        deliverAt: m.deliverAt,
        openedAt: m.openedAt,
        arrived,
        sealed: !canRead,
        stamp: m.stamp || null,
        stampedAt: m.stampedAt || null,
      };
    });

    res.json({
      serverNow: new Date(nowMs).toISOString(),
      friend: publicUser(friend),
      messages,
    });
  })
);

// Recipient adds, changes, or clears a reaction stamp on an opened message.
app.post(
  '/api/messages/:id/stamp',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!isValidObjectId(id)) {
      res.status(400).json({ error: 'Invalid message ID.' });
      return;
    }

    const userId = req.user!._id;
    const rawStamp = req.body?.stamp;
    const stamp = rawStamp === null || rawStamp === '' ? null : String(rawStamp);

    if (stamp !== null && !VALID_STAMPS.has(stamp)) {
      res.status(400).json({ error: 'Unknown stamp reaction.' });
      return;
    }

    const msg = await Message.findById(id);
    if (!msg) {
      res.status(404).json({ error: 'Letter not found.' });
      return;
    }
    if (!msg.to.equals(userId)) {
      res.status(403).json({ error: 'Only the recipient can stamp a received letter.' });
      return;
    }
    if (!msg.openedAt) {
      res.status(403).json({ error: 'Open the letter before adding a stamp.' });
      return;
    }

    msg.stamp = stamp;
    msg.stampedAt = stamp ? new Date() : null;
    await msg.save();

    const payload = {
      id: msg._id.toString(),
      stamp: msg.stamp,
      stampedAt: msg.stampedAt,
      by: publicUser(req.user!),
    };
    io.to(`user:${msg.from.toString()}`).emit('message:stamped', payload);
    io.to(`user:${msg.to.toString()}`).emit('message:stamped', payload);

    res.json({ id: payload.id, stamp: payload.stamp, stampedAt: payload.stampedAt });
  })
);

app.get(
  '/api/messages/keepsake',
  requireAuth,
  asyncHandler(async (req, res) => {
    const userId = req.user!._id;
    const friendIdRaw = typeof req.query.friendId === 'string' ? req.query.friendId.trim() : '';
    const direction = typeof req.query.direction === 'string' ? req.query.direction : 'all';

    let friendObjId: Types.ObjectId | null = null;
    if (friendIdRaw && isValidObjectId(friendIdRaw)) {
      friendObjId = new Types.ObjectId(friendIdRaw);
    }

    const orClauses: Array<Record<string, unknown>> = [];
    if (direction === 'all' || direction === 'received') {
      const receivedClause: Record<string, unknown> = {
        to: userId,
        openedAt: { $ne: null },
      };
      if (friendObjId) receivedClause.from = friendObjId;
      orClauses.push(receivedClause);
    }
    if (direction === 'all' || direction === 'sent') {
      const sentClause: Record<string, unknown> = { from: userId };
      if (friendObjId) sentClause.to = friendObjId;
      orClauses.push(sentClause);
    }

    const docs = orClauses.length
      ? await Message.find({ $or: orClauses }).sort({ sentAt: -1 }).limit(200).lean()
      : [];

    const userIds = [
      ...new Set(docs.flatMap((d) => [d.from.toString(), d.to.toString()])),
    ];
    const users = await User.find({ _id: { $in: userIds } });
    const userMap = new Map(users.map((u) => [u._id.toString(), publicUser(u)]));
    const nowMs = Date.now();

    res.json({
      serverNow: new Date(nowMs).toISOString(),
      messages: docs.map((m) => {
        const isIncoming = m.to.equals(userId);
        return {
          id: m._id.toString(),
          direction: isIncoming ? 'received' : 'sent',
          from: userMap.get(m.from.toString()) || null,
          to: userMap.get(m.to.toString()) || null,
          body: m.body,
          encrypted: Boolean(m.encrypted),
          iv: m.iv || null,
          carrier: m.carrier,
          travelSeconds: m.travelSeconds,
          sentAt: m.sentAt,
          deliverAt: m.deliverAt,
          openedAt: m.openedAt,
          stamp: m.stamp || null,
          stampedAt: m.stampedAt || null,
          delivered: m.deliverAt.getTime() <= nowMs,
        };
      }),
    });
  })
);

// Error handler
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[server error]', err);
  res.status(500).json({ error: 'Something went wrong at the post office.' });
});

async function start() {
  await mongoose.connect(ENV.mongoUri);
  console.log('[db] Connected to MongoDB');

  const created = await ensureInitialInvites();
  const openInvites = await Invite.find({ usedBy: null }).sort({ createdAt: 1 }).limit(10).lean();
  if (created.length > 0) {
    console.log(`[seed] Created ${created.length} starter invite code(s).`);
  }
  console.log(`[invites] Open codes: ${openInvites.map((i) => i.code).join(', ') || '(none)'}`);

  const timer = startDeliveryScheduler(io);

  server.listen(ENV.port, () => {
    console.log(`[server] ${GAME_CONFIG.appName} listening on http://localhost:${ENV.port}`);
  });

  const shutdown = async () => {
    clearInterval(timer);
    io.close();
    server.close();
    await mongoose.disconnect();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('[fatal]', err);
  process.exit(1);
});
