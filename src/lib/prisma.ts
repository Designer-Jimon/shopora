import { PrismaClient } from '@prisma/client';

declare global {
  // eslint-disable-next-line no-var
  var prisma: PrismaClient | undefined;
}

let prisma: PrismaClient;

if (process.env.NODE_ENV === 'production') {
  prisma = new PrismaClient({ transactionOptions: { maxWait: 15000, timeout: 30000 } });
} else {
  if (!global.prisma) {
    global.prisma = new PrismaClient({ transactionOptions: { maxWait: 15000, timeout: 30000 } });
  }
  prisma = global.prisma;
}

export default prisma;