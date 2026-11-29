const db = require("@/config/db");
const prisma = db.getClient();
const { generateInstallmentSchedule, round2 } = require("@/helpers/scheduleCalculator");
const { convertToBase } = require("@/helpers/currencyHelper");
const { parseMinor } = require("@/helpers/money");
const { localNoonUtc, toDateOnly } = require("@/helpers/timezone");
const { resolveCardAndAccount } = require("@/helpers/cardAccount");
const cardPaymentService = require("@/services/cardPaymentService");

const includeInstallments = {
    installments_: { orderBy: { number: "asc" } },
    creditCard: { select: { id: true, name: true, bankCurrency: true } },
    category: { select: { id: true, name: true } },
};

const validateCategory = async (userId, categoryId) => {
    if (!categoryId) return;
    const c = await prisma.category.findFirst({
        where: { id: Number(categoryId), userId },
    });
    if (!c) {
        const err = new Error("La categoría no existe o no te pertenece");
        err.status = 400;
        throw err;
    }
};

const create = async (userId, data) => {
    const planCurrency = data.currency || null;
    const { card, account } = await resolveCardAndAccount(
        userId,
        data.creditCardId,
        planCurrency,
    );
    await validateCategory(userId, data.categoryId);

    const totalAmount = parseMinor(data.totalAmount);
    const count = Number(data.installments);
    const schedule = generateInstallmentSchedule({
        firstDueDate: new Date(data.firstDueDate),
        installments: data.installments,
        totalAmount,
    });
    const amountPerInstallment = totalAmount / BigInt(count);
    const startDateOnly = toDateOnly(data.startDate);
    const firstDueDateOnly = toDateOnly(data.firstDueDate);
    const purchaseDate = localNoonUtc(startDateOnly, card.timezone);
    const amountBase = await convertToBase(
        totalAmount,
        account.currency,
        purchaseDate,
    );

    return prisma.$transaction(async (tx) => {
        const purchaseTransaction = await tx.transaction.create({
            data: {
                userId,
                accountId: account.id,
                categoryId: data.categoryId ? Number(data.categoryId) : null,
                type: "egreso",
                amount: totalAmount,
                amountBase,
                date: purchaseDate,
                description: `Compra en cuotas: ${data.description}`,
                source: "manual",
                billingCycleId: null,
            },
        });

        const plan = await tx.installmentPlan.create({
            data: {
                userId,
                creditCardId: card.id,
                categoryId: data.categoryId ? Number(data.categoryId) : null,
                description: data.description,
                currency: account.currency,
                totalAmount,
                installments: count,
                amountPerInstallment,
                startDate: new Date(`${startDateOnly}T00:00:00.000Z`),
                firstDueDate: new Date(`${firstDueDateOnly}T00:00:00.000Z`),
                installments_: { create: schedule },
            },
            include: includeInstallments,
        });

        return { ...plan, purchaseTransaction };
    });
};

const getAll = async (userId) =>
  prisma.installmentPlan.findMany({
    where: { userId },
    orderBy: { startDate: "desc" },
    include: includeInstallments,
  });

const getById = async (userId, id) => {
  const plan = await prisma.installmentPlan.findFirst({
    where: { id: Number(id), userId},
    include: { ...includeInstallments, creditCard: { include: { accounts: true } } },
  });
  if (!plan) {
    const err = new Error("Plan no encontrado");
    err.status = 404;
    throw err;
  }
  return plan;
};

const update = async (userId, id, data) => {
  const plan = await getById(userId, id);
  const hasPaid = plan.installments_.some((i) => i.paidAmount > 0n);
  if (hasPaid) {
    const err = new Error("Con cuotas pagadas no se puede modificar el plan");
    err.status = 400;
    throw err;
  }
  return prisma.installmentPlan.update({
    where: { id: plan.id },
    data: {
      description: data.description ?? plan.description,
      categoryId: data.categoryId ? Number(data.categoryId) : plan.categoryId,
    },
    include: includeInstallments,
  });
};

const remove = async (userId, id) => {
  const plan = await getById(userId, id);
  const now = new Date();
  await prisma.$transaction([
    prisma.installmentPlan.update({ where: { id: plan.id }, data: { deletedAt: now } }),
    prisma.installment.updateMany({
      where: { installmentPlanId: plan.id, deletedAt: null },
      data: { deletedAt: now },
    }),
  ]);
};

const getSummary = async (userId, id) => {
  const plan = await getById(userId, id);
  const total = plan.totalAmount;
  const paid = plan.installments_.reduce((s, i) => s + i.paidAmount, 0n);
  return {
    planId: plan.id,
    totalAmount: total,
    paidAmount: paid,
    pendingAmount: total - paid,
    progress: total > 0n ? round2((Number(paid) / Number(total)) * 100) : 0,
    status: plan.status,
    installmentsCount: plan.installments_.length,
    paidInstallments: plan.installments_.filter((i) => i.status === "pagado").length,
  };
};

const payInstallment = async (userId, planId, installmentId, data) => {
    const plan = await getById(userId, planId);
    const installment = plan.installments_.find(
        (item) => item.id === Number(installmentId),
    );
    if (!installment) {
        const err = new Error("Cuota no encontrada");
        err.status = 404;
        throw err;
    }

    const amount = parseMinor(data.amount);
    if (amount <= 0n) {
        const err = new Error("Monto debe ser > 0");
        err.status = 400;
        throw err;
    }

    const remaining = installment.amount - installment.paidAmount;
    if (amount > remaining) {
        const err = new Error(`Monto excede lo pendiente (${remaining} centavos)`);
        err.status = 400;
        throw err;
    }

    return cardPaymentService.create(userId, plan.creditCardId, {
        accountId: data.accountId,
        currency: plan.currency,
        date: data.date,
        description:
            data.description ??
            `Pago cuota ${plan.description} - ${installment.number}/${plan.installments}`,
        allocations: [
            { installmentId: installment.id, amountMinor: amount },
        ],
    });
};

module.exports = { 
    create, 
    getAll, 
    getById, 
    update, 
    remove, 
    getSummary, 
    payInstallment 
};




