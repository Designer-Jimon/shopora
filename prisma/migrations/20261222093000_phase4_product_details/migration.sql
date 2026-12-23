-- AlterTable
ALTER TABLE "Product"
ADD COLUMN "descriptionRich" TEXT,
ADD COLUMN "keyFeatures" JSONB,
ADD COLUMN "specificationsJson" JSONB,
ADD COLUMN "model" TEXT,
ADD COLUMN "warranty" TEXT,
ADD COLUMN "whatsInBox" TEXT,
ADD COLUMN "weight" DECIMAL(10,2);
