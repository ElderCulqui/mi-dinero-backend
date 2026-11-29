-- AlterTable
ALTER TABLE "installment_plans" ADD COLUMN     "contactId" INTEGER;

-- AlterTable
ALTER TABLE "installments" ADD COLUMN     "contactPaidAmount" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "contactPaidDate" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "installment_collections" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "contactId" INTEGER NOT NULL,
    "installmentId" INTEGER NOT NULL,
    "accountId" INTEGER NOT NULL,
    "transactionId" INTEGER NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "installment_collections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "installment_collections_transactionId_key" ON "installment_collections"("transactionId");

-- CreateIndex
CREATE INDEX "installment_collections_installmentId_idx" ON "installment_collections"("installmentId");

-- CreateIndex
CREATE INDEX "installment_plans_contactId_idx" ON "installment_plans"("contactId");

-- AddForeignKey
ALTER TABLE "installment_plans" ADD CONSTRAINT "installment_plans_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installment_collections" ADD CONSTRAINT "installment_collections_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installment_collections" ADD CONSTRAINT "installment_collections_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "contacts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installment_collections" ADD CONSTRAINT "installment_collections_installmentId_fkey" FOREIGN KEY ("installmentId") REFERENCES "installments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installment_collections" ADD CONSTRAINT "installment_collections_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installment_collections" ADD CONSTRAINT "installment_collections_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
