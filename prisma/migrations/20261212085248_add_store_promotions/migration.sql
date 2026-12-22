-- CreateTable
CREATE TABLE "StorePromotion" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "subtitle" TEXT,
    "imageUrl" TEXT,
    "ctaLabel" TEXT,
    "linkType" TEXT NOT NULL DEFAULT 'none',
    "linkProductId" TEXT,
    "linkCategoryId" TEXT,
    "linkDiscountId" TEXT,
    "externalUrl" TEXT,
    "placement" TEXT NOT NULL DEFAULT 'home_strip',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3),
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StorePromotion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StorePromotion_businessId_idx" ON "StorePromotion"("businessId");

-- CreateIndex
CREATE INDEX "StorePromotion_businessId_enabled_placement_idx" ON "StorePromotion"("businessId", "enabled", "placement");

-- CreateIndex
CREATE INDEX "StorePromotion_businessId_startsAt_endsAt_idx" ON "StorePromotion"("businessId", "startsAt", "endsAt");

-- AddForeignKey
ALTER TABLE "StorePromotion" ADD CONSTRAINT "StorePromotion_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorePromotion" ADD CONSTRAINT "StorePromotion_linkProductId_fkey" FOREIGN KEY ("linkProductId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorePromotion" ADD CONSTRAINT "StorePromotion_linkCategoryId_fkey" FOREIGN KEY ("linkCategoryId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorePromotion" ADD CONSTRAINT "StorePromotion_linkDiscountId_fkey" FOREIGN KEY ("linkDiscountId") REFERENCES "StoreDiscount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

