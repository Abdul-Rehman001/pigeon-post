async function main() {
  const esmImport = new Function('specifier', 'return import(specifier)') as (
    specifier: string
  ) => Promise<{
    default?: { generateVAPIDKeys: () => { publicKey: string; privateKey: string } };
    generateVAPIDKeys?: () => { publicKey: string; privateKey: string };
  }>;
  const mod = await esmImport('web-push');
  const generate = mod.default?.generateVAPIDKeys || mod.generateVAPIDKeys;
  if (!generate) throw new Error('Could not load web-push generateVAPIDKeys');

  const keys = generate();
  console.log('Add these to your server .env and Render Environment Variables:\n');
  console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`);
  console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`);
  console.log(`VAPID_SUBJECT=mailto:your-email@example.com`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
