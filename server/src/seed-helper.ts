import { GAME_CONFIG } from './config';
import { Invite } from './models';

export async function ensureInitialInvites(): Promise<string[]> {
  const created: string[] = [];
  for (const raw of GAME_CONFIG.initialInvites) {
    const code = raw.toUpperCase().trim();
    const existing = await Invite.findOne({ code });
    if (!existing) {
      await Invite.create({ code, createdBy: null, usedBy: null });
      created.push(code);
    }
  }
  return created;
}
