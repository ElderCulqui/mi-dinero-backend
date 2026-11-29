-- AlterTable
ALTER TABLE "accounts" ADD COLUMN     "includeInLiquidity" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "monthly_incomes" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "month" DATE NOT NULL,
    "currency" "Currency" NOT NULL DEFAULT 'PEN',
    "amountMinor" BIGINT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "monthly_incomes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "monthly_incomes_userId_month_idx" ON "monthly_incomes"("userId", "month");

-- AddForeignKey
ALTER TABLE "monthly_incomes" ADD CONSTRAINT "monthly_incomes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
