import { z } from 'zod';

const schema = z.object({
  SITE_URL: z.url(),
  SUPABASE_URL: z.url(),
  SUPABASE_PUBLISHABLE_KEY: z.string().startsWith('sb_publishable_'), // refuses the secret key
});

// Read on first use, so that building needs no configuration.
let cached: z.infer<typeof schema> | undefined;
export const env = () => (cached ??= schema.parse(process.env));
