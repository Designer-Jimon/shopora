-- CreateTable
CREATE TABLE "StoreDiscount" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "value" DECIMAL(12,2) NOT NULL,
    "scope" TEXT NOT NULL DEFAULT 'all',
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3),
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoreDiscount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoreDiscountProduct" (
    "id" TEXT NOT NULL,
    "discountId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,

    CONSTRAINT "StoreDiscountProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoreDiscountCategory" (
    "id" TEXT NOT NULL,
    "discountId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,

    CONSTRAINT "StoreDiscountCategory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StoreDiscount_businessId_idx" ON "StoreDiscount"("businessId");

-- CreateIndex
CREATE INDEX "StoreDiscount_businessId_enabled_idx" ON "StoreDiscount"("businessId", "enabled");

-- CreateIndex
CREATE INDEX "StoreDiscount_businessId_startsAt_endsAt_idx" ON "StoreDiscount"("businessId", "startsAt", "endsAt");

-- CreateIndex
CREATE INDEX "StoreDiscountProduct_productId_idx" ON "StoreDiscountProduct"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "StoreDiscountProduct_discountId_productId_key" ON "StoreDiscountProduct"("discountId", "productId");

-- CreateIndex
CREATE INDEX "StoreDiscountCategory_categoryId_idx" ON "StoreDiscountCategory"("categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "StoreDiscountCategory_discountId_categoryId_key" ON "StoreDiscountCategory"("discountId", "categoryId");

-- AddForeignKey
ALTER TABLE "StoreDiscount" ADD CONSTRAINT "StoreDiscount_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreDiscountProduct" ADD CONSTRAINT "StoreDiscountProduct_discountId_fkey" FOREIGN KEY ("discountId") REFERENCES "StoreDiscount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreDiscountProduct" ADD CONSTRAINT "StoreDiscountProduct_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreDiscountCategory" ADD CONSTRAINT "StoreDiscountCategory_discountId_fkey" FOREIGN KEY ("discountId") REFERENCES "StoreDiscount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreDiscountCategory" ADD CONSTRAINT "StoreDiscountCategory_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE;
