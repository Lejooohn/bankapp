import { z } from 'zod';
import { applyZod3Messages } from './zod-config.js';

applyZod3Messages(z);

export const ipAddressSchema = z.union([z.ipv4(), z.ipv6()], { error: 'Adresse IP invalide' });
