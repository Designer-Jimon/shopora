// Report-only: lists existing businesses whose slugs collide with reserved marketplace/app slugs.
// Never renames or mutates data.

import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { PrismaClient } = require('@prisma/client');

const RESERVED = new Set([
  'api','admin','dashboard','login','register','setup','forgot-password','reset-password',
  'sell','shop','shops','cart','checkout','account','orders','search','categories','category',
  'deals','products','product','p','help','about','policies','terms','privacy','contact',
  'notifications','marketplace','_next','static','favicon.ico',
]);

const prisma = new PrismaClient();

async function main() {
  const businesses = await prisma.business.findMany({
    select: { id: true, name: true, slug: true, isActive: true },
    orderBy: { createdAt: 'asc' },
  });
  const collisions = businesses.filter((b) => RESERVED.has(String(b.slug).trim().toLowerCase()));
  console.log(`Scanned ${businesses.length} businesses.`);
  if (collisions.length === 0) {
    console.log('No reserved-slug collisions found.');
    return;
  }
  console.log(`Found ${collisions.length} reserved-slug collision(s):`);
  for (const b of collisions) {
    console.log(`- ${b.slug} | ${b.name} | ${b.id} | active=${b.isActive}`);
  }
  process.exitCode = 2;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
}).finally(async () => {
  await prisma.$disconnect();
});
