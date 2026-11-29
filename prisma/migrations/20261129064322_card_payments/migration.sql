-- CreateTable
CREATE TABLE "card_payments" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "creditCardId" INTEGER NOT NULL,
    "accountId" INTEGER NOT NULL,
    "transferId" INTEGER NOT NULL,
    "billingCycleId" INTEGER,
    "amountMinor" BIGINT NOT NULL,
    "currency" "Currency" NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL,
    "description" TEXT,
    "statementPaid" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "card_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "card_payment_allocations" (
    "id" SERIAL NOT NULL,
    "cardPaymentId" INTEGER NOT NULL,
    "installmentId" INTEGER NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "card_payment_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "card_payments_transferId_key" ON "card_payments"("transferId");

-- CreateIndex
CREATE UNIQUE INDEX "card_payment_allocations_cardPaymentId_installmentId_key" ON "card_payment_allocations"("cardPaymentId", "installmentId");

-- AddForeignKey
ALTER TABLE "card_payments" ADD CONSTRAINT "card_payments_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "card_payments" ADD CONSTRAINT "card_payments_creditCardId_fkey" FOREIGN KEY ("creditCardId") REFERENCES "credit_cards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "card_payments" ADD CONSTRAINT "card_payments_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "card_payments" ADD CONSTRAINT "card_payments_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "transfers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "card_payments" ADD CONSTRAINT "card_payments_billingCycleId_fkey" FOREIGN KEY ("billingCycleId") REFERENCES "billing_cycles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "card_payment_allocations" ADD CONSTRAINT "card_payment_allocations_cardPaymentId_fkey" FOREIGN KEY ("cardPaymentId") REFERENCES "card_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "card_payment_allocations" ADD CONSTRAINT "card_payment_allocations_installmentId_fkey" FOREIGN KEY ("installmentId") REFERENCES "installments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
