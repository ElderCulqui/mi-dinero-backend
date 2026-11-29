const db = require("@/config/db");
const prisma = db.getClient();
const { convertToBase } = require("@/helpers/currencyHelper");
const { parseMinor } = require("@/helpers/money");
const { recalculateStatus } = require("@/helpers/scheduleCalculator");
const { resolveCardAndAccount, fail } = require("@/helpers/cardAccount");

const includePayment = {
    creditCard: { select: { id: true, name: true, bankCurrency: true } },
    account: { select: { id: true, name: true, currency: true } },
    transfer: {
        select: {
            id: true,
            date: true,
            fromAmount: true,
            toAmount: true,
            fromAccountId: true,
            toAccountId: true,
        },
    },
    billingCycle: {
        select: {
            id: true,
            dueDate: true,
            bankAmount: true,
            bankAmountUsd: true,
            status: true,
        },
    },
    allocations: {
        include: {
            installment: {
                include: {
                    installmentPlan: {
                        select: {
                            id: true,
                            description: true,
                            currency: true,
                            installments: true,
                        },
                    },
                },
            },
        },
    },
};

const getCard = async (userId, cardId) => {
    const card = await prisma.creditCard.findFirst({
        where: { id: Number(cardId), userId: Number(userId) },
    });
    if (!card) throw fail("La tarjeta no existe o no te pertenece");
    return card;
};

const validateAllocations = (allocations, currency, installments, card) => {
    for (const allocation of allocations) {
        const installment = installments.find(
            (item) => item.id === allocation.installmentId,
        );
        if (!installment) {
            throw fail("Alguna de las cuotas no existe");
        }

        const plan = installment.installmentPlan;
        if (!plan || plan.creditCardId !== card.id) {
            throw fail("La cuota pertenece a otra tarjeta");
        }
        if (plan.currency !== currency) {
            throw fail(`La cuota está en ${plan.currency} y el pago en ${currency}`);
        }

        const remaining = installment.amount - installment.paidAmount;
        if (remaining <= 0n) {
            throw fail(`La cuota ${installment.number} ya está pagada`);
        }
        if (allocation.amountMinor <= 0n) {
            throw fail("Cada cuota seleccionada debe tener un monto mayor a 0");
        }
        if (allocation.amountMinor > remaining) {
            throw fail(
                `El monto excede lo pendiente de la cuota ${installment.number}`,
            );
        }
    }
};

const create = async (userId, cardId, data) => {
    const uid = Number(userId);
    const currency = data.currency;
    const { card, account: cardAccount } = await resolveCardAndAccount(
        uid,
        cardId,
        currency,
    );

    const sourceAccount = await prisma.account.findUnique({
        where: { id: Number(data.accountId) },
    });
    if (!sourceAccount) {
        throw fail("La cuenta de pago no existe o fue eliminada");
    }
    if (sourceAccount.userId !== uid) {
        throw fail("No autorizado", 403);
    }
    if (sourceAccount.type === "tarjeta_credito") {
        throw fail("Selecciona una cuenta de banco o efectivo para pagar");
    }
    if (sourceAccount.currency !== currency) {
        throw fail(`La cuenta de pago debe estar en ${currency}`);
    }

    const date = data.date ? new Date(data.date) : new Date();

    const rawAllocations = Array.isArray(data.allocations)
        ? data.allocations
        : [];
    const allocations = rawAllocations.map((allocation) => ({
        installmentId: Number(allocation.installmentId),
        amountMinor: parseMinor(allocation.amountMinor),
    }));

    const ids = allocations.map((allocation) => allocation.installmentId);
    if (new Set(ids).size !== ids.length) {
        throw fail("No puedes asignar dos veces la misma cuota");
    }

    const extraMinor = parseMinor(data.extraMinor ?? "0");
    if (extraMinor < 0n) {
        throw fail("El monto a cuenta no puede ser negativo");
    }

    const allocatedMinor = allocations.reduce(
        (sum, allocation) => sum + allocation.amountMinor,
        0n,
    );
    const amountMinor = allocatedMinor + extraMinor;
    if (amountMinor <= 0n) {
        throw fail("El pago debe ser mayor a 0");
    }

    const installments = ids.length
        ? await prisma.installment.findMany({
              where: { id: { in: ids } },
              include: { installmentPlan: true },
          })
        : [];

    if (installments.length !== ids.length) {
        throw fail("Alguna de las cuotas no existe");
    }

    validateAllocations(allocations, currency, installments, card);

    let cycle = null;
    if (data.billingCycleId) {
        cycle = await prisma.billingCycle.findUnique({
            where: { id: Number(data.billingCycleId) },
        });
        if (!cycle || cycle.userId !== uid) {
            throw fail("El estado de cuenta no existe");
        }
        if (cycle.creditCardId !== card.id) {
            throw fail("El estado de cuenta no pertenece a esta tarjeta");
        }
    }

    if (data.markStatementPaid) {
        if (!cycle) {
            throw fail("Selecciona el estado de cuenta a marcar como pagado");
        }
        const statementMinor =
            currency === "USD" ? cycle.bankAmountUsd : cycle.bankAmount;
        if (statementMinor === null || statementMinor === undefined) {
            throw fail(`El estado de cuenta no tiene monto en ${currency}`);
        }
        if (amountMinor < statementMinor) {
            const missing = statementMinor - amountMinor;
            throw fail(
                `El pago no cubre el estado de cuenta: faltan ${missing} centavos de ${currency}`,
            );
        }
    }

    const description =
        data.description || `Pago tarjeta ${card.name} (${currency})`;
    const amountBase = await convertToBase(amountMinor, currency, date);

    return prisma.$transaction(async (tx) => {
        const fromTransaction = await tx.transaction.create({
            data: {
                userId: uid,
                accountId: sourceAccount.id,
                categoryId: null,
                type: "egreso",
                amount: amountMinor,
                amountBase,
                date,
                description,
                source: "transfer",
                billingCycleId: null,
            },
        });

        const toTransaction = await tx.transaction.create({
            data: {
                userId: uid,
                accountId: cardAccount.id,
                categoryId: null,
                type: "ingreso",
                amount: amountMinor,
                amountBase,
                date,
                description,
                source: "transfer",
                billingCycleId: null,
            },
        });

        const transfer = await tx.transfer.create({
            data: {
                userId: uid,
                fromAccountId: sourceAccount.id,
                toAccountId: cardAccount.id,
                fromAmount: amountMinor,
                toAmount: amountMinor,
                fromCurrency: sourceAccount.currency,
                toCurrency: cardAccount.currency,
                rate: 1,
                date,
                description,
                fromTxnId: fromTransaction.id,
                toTxnId: toTransaction.id,
            },
        });

        const payment = await tx.cardPayment.create({
            data: {
                userId: uid,
                creditCardId: card.id,
                accountId: sourceAccount.id,
                transferId: transfer.id,
                billingCycleId: cycle ? cycle.id : null,
                amountMinor,
                currency,
                date,
                description,
                statementPaid: Boolean(data.markStatementPaid),
            },
        });

        for (const allocation of allocations) {
            const installment = installments.find(
                (item) => item.id === allocation.installmentId,
            );
            const paidAmount = installment.paidAmount + allocation.amountMinor;
            const status = recalculateStatus(installment.amount, paidAmount);

            await tx.installment.update({
                where: { id: installment.id },
                data: {
                    paidAmount,
                    status,
                    paidDate: status === "pagado" ? date : null,
                },
            });

            await tx.cardPaymentAllocation.create({
                data: {
                    cardPaymentId: payment.id,
                    installmentId: installment.id,
                    amountMinor: allocation.amountMinor,
                },
            });
        }

        const planIds = [
            ...new Set(installments.map((item) => item.installmentPlanId)),
        ];
        for (const planId of planIds) {
            const rows = await tx.installment.findMany({
                where: { installmentPlanId: planId },
                select: { amount: true, paidAmount: true },
            });
            const allPaid =
                rows.length > 0 &&
                rows.every((row) => row.paidAmount >= row.amount);

            await tx.installmentPlan.update({
                where: { id: planId },
                data: { status: allPaid ? "pagado" : "activo" },
            });
        }

        if (data.markStatementPaid) {
            const paidField =
                currency === "USD" ? "paidAmountUsdMinor" : "paidAmountMinor";
            const currentPaid =
                (currency === "USD"
                    ? cycle.paidAmountUsdMinor
                    : cycle.paidAmountMinor) ?? 0n;

            await tx.billingCycle.update({
                where: { id: cycle.id },
                data: {
                    [paidField]: currentPaid + amountMinor,
                    paidDate: date,
                    status: "pagado",
                },
            });
        }

        return tx.cardPayment.findUnique({
            where: { id: payment.id },
            include: includePayment,
        });
    });
};

const getByCard = async (userId, cardId) => {
    const card = await getCard(userId, cardId);
    return prisma.cardPayment.findMany({
        where: { userId: Number(userId), creditCardId: card.id },
        orderBy: [{ date: "desc" }, { id: "desc" }],
        include: includePayment,
    });
};

const getPendingInstallments = async (userId, cardId) => {
    const card = await getCard(userId, cardId);
    const installments = await prisma.installment.findMany({
        where: {
            status: { not: "pagado" },
            installmentPlan: {
                userId: Number(userId),
                creditCardId: card.id,
                deletedAt: null,
            },
        },
        include: {
            installmentPlan: {
                select: {
                    id: true,
                    description: true,
                    currency: true,
                    installments: true,
                },
            },
        },
        orderBy: [{ dueDate: "asc" }, { number: "asc" }],
    });

    return installments.map((installment) => ({
        id: installment.id,
        number: installment.number,
        dueDate: installment.dueDate,
        amount: installment.amount,
        paidAmount: installment.paidAmount,
        remaining: installment.amount - installment.paidAmount,
        status: installment.status,
        planId: installment.installmentPlan.id,
        planDescription: installment.installmentPlan.description,
        planInstallments: installment.installmentPlan.installments,
        currency: installment.installmentPlan.currency,
    }));
};

module.exports = { create, getByCard, getPendingInstallments };
