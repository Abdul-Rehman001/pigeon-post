import type { Server as SocketIOServer } from 'socket.io';
import { Message, User } from './models';
import { publicUser } from './auth';
import { CARRIER_MAP } from './config';
import { sendPushToUser } from './push';

export function startDeliveryScheduler(io: SocketIOServer): NodeJS.Timeout {
  let busy = false;

  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const now = new Date();
      // Find due messages that haven't been announced yet.
      // Explicitly omit `body` so message contents never enter notification payloads.
      const due = await Message.find({
        deliverAt: { $lte: now },
        notifiedAt: null,
      })
        .select('-body')
        .limit(50)
        .lean();

      for (const msg of due) {
        const claimed = await Message.findOneAndUpdate(
          { _id: msg._id, notifiedAt: null },
          { $set: { notifiedAt: now } },
          { new: true, projection: { body: 0 } }
        ).lean();

        if (!claimed) continue;

        const [sender, recipient] = await Promise.all([
          User.findById(claimed.from),
          User.findById(claimed.to),
        ]);

        // Never send `body` or `iv` in arrival notifications.
        io.to(`user:${claimed.to.toString()}`).emit('message:arrived', {
          id: claimed._id.toString(),
          from: sender ? publicUser(sender) : null,
          carrier: claimed.carrier,
          sentAt: claimed.sentAt,
          deliverAt: claimed.deliverAt,
        });

        io.to(`user:${claimed.from.toString()}`).emit('message:delivered', {
          id: claimed._id.toString(),
          to: recipient ? publicUser(recipient) : null,
          carrier: claimed.carrier,
          sentAt: claimed.sentAt,
          deliverAt: claimed.deliverAt,
        });

        // Fire Web Push to closed tabs / phones (metadata only, never message text!)
        const carrier = CARRIER_MAP.get(claimed.carrier);
        void sendPushToUser(claimed.to, {
          title: 'The red flag is up!',
          body: sender
            ? `${carrier?.arrivedPhrase || 'New mail arrived!'} From ${sender.username}.`
            : carrier?.arrivedPhrase || 'New mail arrived!',
          url: `/open/${claimed._id.toString()}`,
          tag: `pp-arrive-${claimed._id.toString()}`,
        });
      }
    } catch (err) {
      console.error('[scheduler] delivery check failed:', err);
    } finally {
      busy = false;
    }
  };

  void tick();
  return setInterval(tick, 1000);
}
