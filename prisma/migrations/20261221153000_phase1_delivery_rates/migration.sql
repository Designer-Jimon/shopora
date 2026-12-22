-- AlterTable
ALTER TABLE "Order" ADD COLUMN "deliveryStateCode" TEXT,
ADD COLUMN "deliveryQuoteJson" JSONB;

-- CreateTable
CREATE TABLE "DeliveryZone" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "stateCode" TEXT NOT NULL,
    "countryCode" TEXT NOT NULL DEFAULT 'NG',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeliveryZone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeliveryRate" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "zoneId" TEXT NOT NULL,
    "methodId" TEXT NOT NULL,
    "methodName" TEXT NOT NULL,
    "fee" DECIMAL(12,2) NOT NULL,
    "minDays" INTEGER,
    "maxDays" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeliveryRate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Order_businessId_deliveryStateCode_idx" ON "Order"("businessId", "deliveryStateCode");

-- CreateIndex
CREATE INDEX "DeliveryZone_businessId_isActive_idx" ON "DeliveryZone"("businessId", "isActive");

-- CreateIndex
CREATE INDEX "DeliveryZone_stateCode_idx" ON "DeliveryZone"("stateCode");

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryZone_businessId_stateCode_key" ON "DeliveryZone"("businessId", "stateCode");

-- CreateIndex
CREATE INDEX "DeliveryRate_businessId_methodId_idx" ON "DeliveryRate"("businessId", "methodId");

-- CreateIndex
CREATE INDEX "DeliveryRate_businessId_isActive_idx" ON "DeliveryRate"("businessId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryRate_zoneId_methodId_key" ON "DeliveryRate"("zoneId", "methodId");

-- AddForeignKey
ALTER TABLE "DeliveryZone" ADD CONSTRAINT "DeliveryZone_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryRate" ADD CONSTRAINT "DeliveryRate_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryRate" ADD CONSTRAINT "DeliveryRate_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "DeliveryZone"("id") ON DELETE CASCADE ON UPDATE CASCADE;
