import 'dotenv/config';
import mongoose from 'mongoose';
import { ENV } from './config';
import { ensureInitialInvites } from './seed-helper';
import { Invite } from './models';

async function main() {
  await mongoose.connect(ENV.mongoUri);
  const created = await ensureInitialInvites();
  const available = await Invite.find({ usedBy: null }).sort({ createdAt: 1 }).lean();
  console.log(`Seed complete. Created ${created.length} new invite(s).`);
  console.log('Available invite codes:', available.map((i) => i.code).join(', '));
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
