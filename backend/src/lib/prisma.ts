import { PrismaClient } from '@prisma/client';

export const prisma = new PrismaClient({
  log: ['error', 'warn'],
})

// Handle graceful shutdown
process.on('beforeExit', async () => {
  await prisma.$disconnect();
});