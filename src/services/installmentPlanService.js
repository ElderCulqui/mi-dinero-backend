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
    contact: { select: { id: true, name: true } },
};

const fail = (message, status = 400) =>
    Object.assign(new Error(message), { status });

const validateContact = async (userId, contactId) => {
    if (contactId === undefined || contactId === null || contactId === "") {
        return null;
    }

    const contact = await prisma.contact.findFirst({
        where: { id: Number(contactId), userId: Number(userId) },
    });
    if (!contact) {
        throw fail("El contacto no existe o no te pertenece");
    }

    return contact.id;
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
    const contactId = await validateContact(userId, data.contactId);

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
                contactId,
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

  const hasCollections = plan.installments_.some(
    (installment) => installment.contactPaidAmount > 0n,
  );

  let contactId = plan.contactId;
  if (data.contactId !== undefined) {
    const nextContactId = data.contactId ? Number(data.contactId) : null;
    if (
      hasCollections &&
      nextContactId !== (plan.contactId ? Number(plan.contactId) : null)
    ) {
      throw fail("Con cobros al contacto no se puede cambiar el contacto del plan");
    }
    contactId = await validateContact(userId, data.contactId);
  }

  return prisma.installmentPlan.update({
    where: { id: plan.id },
    data: {
      description: data.description ?? plan.description,
      categoryId: data.categoryId ? Number(data.categoryId) : plan.categoryId,
      contactId,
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

const getByContact = async (userId, contactId) => {
    const uid = Number(userId);
    const contact = await prisma.contact.findFirst({
        where: { id: Number(contactId), userId: uid },
    });
    if (!contact) {
        throw fail("Contacto no encontrado", 404);
    }

    const plans = await prisma.installmentPlan.findMany({
        where: { userId: uid, contactId: contact.id },
        orderBy: { startDate: "desc" },
        include: includeInstallments,
    });

    const summary = new Map();

    const mapped = plans.map((plan) => {
        const installments = plan.installments_.map((installment) => {
            const pending = installment.amount - installment.contactPaidAmount;
            return {
                id: installment.id,
                number: installment.number,
                dueDate: installment.dueDate,
                amountMinor: installment.amount,
                cardPaidAmountMinor: installment.paidAmount,
                contactPaidAmountMinor: installment.contactPaidAmount,
                contactPendingMinor: pending > 0n ? pending : 0n,
                status: installment.status,
            };
        });

        const contactPaid = installments.reduce(
            (sum, installment) => sum + installment.contactPaidAmountMinor,
            0n,
        );
        const cardPaid = installments.reduce(
            (sum, installment) => sum + installment.cardPaidAmountMinor,
            0n,
        );
        const contactPending = installments.reduce(
            (sum, installment) => sum + installment.contactPendingMinor,
            0n,
        );

        if (contactPending > 0n) {
            const current = summary.get(plan.currency) ?? {
                currency: plan.currency,
                amountMinor: 0n,
                count: 0,
            };
            current.amountMinor += contactPending;
            current.count += 1;
            summary.set(plan.currency, current);
        }

        return {
            id: plan.id,
            description: plan.description,
            currency: plan.currency,
            contactId: plan.contactId,
            totalMinor: plan.totalAmount,
            cardPaidMinor: cardPaid,
            contactPaidMinor: contactPaid,
            contactPendingMinor: contactPending,
            status: plan.status,
            installments,
        };
    });

    return {
        plans: mapped,
        summary: [...summary.values()].sort((a, b) =>
            a.currency.localeCompare(b.currency),
        ),
    };
};

const collect = async (userId, planId, installmentId, data) => {
    const uid = Number(userId);
    const plan = await getById(uid, planId);

    if (!plan.contactId) {
        throw fail("El plan no tiene un contacto asociado");
    }

    const installment = plan.installments_.find(
        (item) => item.id === Number(installmentId),
    );
    if (!installment) {
        throw fail("Cuota no encontrada", 404);
    }

    const amount = parseMinor(data.amountMinor);
    if (amount <= 0n) {
        throw fail("El monto debe ser mayor a 0");
    }

    const pending = installment.amount - installment.contactPaidAmount;
    if (pending <= 0n) {
        throw fail("La cuota ya fue cobrada al contacto");
    }
    if (amount > pending) {
        throw fail(`El monto excede lo pendiente (${pending} centavos)`);
    }

    const account = await prisma.account.findUnique({
        where: { id: Number(data.accountId) },
    });
    if (!account) {
        throw fail("La cuenta no existe o fue eliminada");
    }
    if (account.userId !== uid) {
        throw fail("No autorizado", 403);
    }
    if (account.type === "tarjeta_credito") {
        throw fail("Selecciona una cuenta de banco o efectivo para cobrar");
    }
    if (account.currency !== plan.currency) {
        throw fail(`La cuenta debe estar en ${plan.currency}`);
    }

    const date = data.date ? new Date(data.date) : new Date();
    const amountBase = await convertToBase(amount, plan.currency, date);
    const description =
        data.description ||
        `Cobro cuota ${installment.number}/${plan.installments} ${plan.description} - ${plan.contact.name}`;

    return prisma.$transaction(async (tx) => {
        const transaction = await tx.transaction.create({
            data: {
                userId: uid,
                accountId: account.id,
                categoryId: null,
                type: "ingreso",
                amount,
                amountBase,
                date,
                description,
                source: "reimbursement",
                billingCycleId: null,
            },
        });

        const collection = await tx.installmentCollection.create({
            data: {
                userId: uid,
                contactId: plan.contactId,
                installmentId: installment.id,
                accountId: account.id,
                transactionId: transaction.id,
                amountMinor: amount,
                date,
            },
        });

        const contactPaidAmount =
            installment.contactPaidAmount + amount;

        await tx.installment.update({
            where: { id: installment.id },
            data: {
                contactPaidAmount,
                contactPaidDate:
                    contactPaidAmount >= installment.amount ? date : null,
            },
        });

        return collection;
    });
};

module.exports = { 
    create, 
    getAll, 
    getById, 
    update, 
    remove, 
    getSummary, 
    payInstallment,
    getByContact,
    collect
};




