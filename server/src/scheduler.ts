import type { Server as SocketIOServer } from 'socket.io';
import { Message, User } from './models';
import { publicUser } from './auth';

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
        // Atomically claim notification so two ticks/instances never double-emit.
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

        // Never send `body` in the arrival notification.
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
      }
    } catch (err) {
      console.error('[scheduler] delivery check failed:', err);
    } finally {
      busy = false;
    }
  };

  // Run immediately on boot to announce any mail that became due while offline.
  void tick();
  return setInterval(tick, 1000);
}
