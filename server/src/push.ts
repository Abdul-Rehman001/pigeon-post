import type { Types } from 'mongoose';
import type * as WebPushTypes from 'web-push';
import { ENV } from './config';
import { PushSubscription } from './models';

export const PUSH_ENABLED = Boolean(ENV.vapidPublicKey && ENV.vapidPrivateKey);

// Keep native ESM import intact even though TypeScript targets CommonJS.
const esmImport = new Function('specifier', 'return import(specifier)') as (
  specifier: string
) => Promise<{ default?: typeof WebPushTypes } & typeof WebPushTypes>;

let webPushPromise: Promise<typeof WebPushTypes> | null = null;

async function getWebPush(): Promise<typeof WebPushTypes> {
  if (!webPushPromise) {
    webPushPromise = esmImport('web-push').then((mod) => {
      const wp = (mod.default ?? mod) as typeof WebPushTypes;
      wp.setVapidDetails(ENV.vapidSubject, ENV.vapidPublicKey, ENV.vapidPrivateKey);
      return wp;
    });
  }
  return webPushPromise;
}

if (PUSH_ENABLED) {
  console.log('[push] Web Push enabled');
} else {
  console.log('[push] Web Push disabled (set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY to enable)');
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag?: string;
}

export async function sendPushToUser(userId: Types.ObjectId | string, payload: PushPayload): Promise<number> {
  if (!PUSH_ENABLED) return 0;

  const subs = await PushSubscription.find({ user: userId }).lean();
  if (!subs.length) return 0;

  const webpush = await getWebPush();
  const json = JSON.stringify(payload);
  let sent = 0;

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.keys.p256dh,
              auth: sub.keys.auth,
            },
          },
          json
        );
        sent += 1;
      } catch (err: unknown) {
        const statusCode =
          typeof err === 'object' && err && 'statusCode' in err
            ? Number((err as { statusCode?: number }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          await PushSubscription.deleteOne({ _id: sub._id });
        } else {
          console.error('[push] delivery error:', statusCode || err);
        }
      }
    })
  );

  return sent;
}
