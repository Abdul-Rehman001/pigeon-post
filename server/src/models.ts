import mongoose, { Schema, Types } from 'mongoose';

export interface IUser {
  _id: Types.ObjectId;
  username: string;
  usernameLower: string;
  passwordHash: string;
  avatar: string;
  friendCode: string;
  soundEnabled: boolean;
  readableFont: boolean;
  themeMode: 'auto' | 'day' | 'night';
  // End-to-End Encryption (ECDH P-256) key bundle
  publicKey: string | null;
  encryptedPrivateKey: string | null;
  keySalt: string | null;
  keyIv: string | null;
  createdAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    username: { type: String, required: true, trim: true, minlength: 2, maxlength: 24 },
    usernameLower: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    avatar: { type: String, required: true, default: 'pigeon' },
    friendCode: { type: String, required: true, unique: true, uppercase: true },
    soundEnabled: { type: Boolean, default: true },
    readableFont: { type: Boolean, default: false },
    themeMode: { type: String, enum: ['auto', 'day', 'night'], default: 'auto' },
    publicKey: { type: String, default: null },
    encryptedPrivateKey: { type: String, default: null },
    keySalt: { type: String, default: null },
    keyIv: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'users' }
);

export interface IInvite {
  _id: Types.ObjectId;
  code: string;
  createdBy: Types.ObjectId | null;
  usedBy: Types.ObjectId | null;
  usedAt: Date | null;
  createdAt: Date;
}

const inviteSchema = new Schema<IInvite>(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    usedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    usedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'invites' }
);

export interface IFriendship {
  _id: Types.ObjectId;
  requester: Types.ObjectId;
  recipient: Types.ObjectId;
  status: 'pending' | 'accepted';
  createdAt: Date;
  updatedAt: Date;
}

const friendshipSchema = new Schema<IFriendship>(
  {
    requester: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    recipient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: ['pending', 'accepted'], default: 'pending', required: true },
  },
  { timestamps: true, collection: 'friendships' }
);
friendshipSchema.index({ requester: 1, recipient: 1 }, { unique: true });

export interface IMessage {
  _id: Types.ObjectId;
  from: Types.ObjectId;
  to: Types.ObjectId;
  body: string;
  encrypted: boolean;
  iv: string | null;
  carrier: 'superfast' | 'letter' | 'pigeon';
  travelSeconds: number;
  sentAt: Date;
  deliverAt: Date;
  notifiedAt: Date | null;
  openedAt: Date | null;
  stamp: string | null;
  stampedAt: Date | null;
}

const messageSchema = new Schema<IMessage>(
  {
    from: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    to: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    body: { type: String, required: true },
    encrypted: { type: Boolean, default: false },
    iv: { type: String, default: null },
    carrier: { type: String, enum: ['superfast', 'letter', 'pigeon'], required: true },
    travelSeconds: { type: Number, required: true, default: 300 },
    sentAt: { type: Date, required: true, default: () => new Date() },
    deliverAt: { type: Date, required: true, index: true },
    notifiedAt: { type: Date, default: null, index: true },
    openedAt: { type: Date, default: null, index: true },
    stamp: { type: String, default: null },
    stampedAt: { type: Date, default: null },
  },
  { collection: 'messages' }
);
messageSchema.index({ to: 1, deliverAt: 1, openedAt: 1 });
messageSchema.index({ from: 1, deliverAt: 1 });
messageSchema.index({ deliverAt: 1, notifiedAt: 1 });
messageSchema.index({ from: 1, to: 1, sentAt: 1 });

export interface IPushSubscription {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent: string;
  createdAt: Date;
}

const pushSubscriptionSchema = new Schema<IPushSubscription>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    endpoint: { type: String, required: true, unique: true },
    keys: {
      p256dh: { type: String, required: true },
      auth: { type: String, required: true },
    },
    userAgent: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'push_subscriptions' }
);

export const User = mongoose.model<IUser>('User', userSchema);
export const Invite = mongoose.model<IInvite>('Invite', inviteSchema);
export const Friendship = mongoose.model<IFriendship>('Friendship', friendshipSchema);
export const Message = mongoose.model<IMessage>('Message', messageSchema);
export const PushSubscription = mongoose.model<IPushSubscription>('PushSubscription', pushSubscriptionSchema);
