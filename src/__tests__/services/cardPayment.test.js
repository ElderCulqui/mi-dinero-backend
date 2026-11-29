const mockTx = {
    transaction: { create: jest.fn() },
    transfer: { create: jest.fn() },
    cardPayment: { create: jest.fn(), findUnique: jest.fn() },
    cardPaymentAllocation: { create: jest.fn() },
    installment: { update: jest.fn(), findMany: jest.fn() },
    installmentPlan: { update: jest.fn() },
    billingCycle: { update: jest.fn() },
};

const mockPrisma = {
    creditCard: { findFirst: jest.fn() },
    account: { findUnique: jest.fn(), findFirst: jest.fn() },
    installment: { findMany: jest.fn() },
    billingCycle: { findUnique: jest.fn() },
    $transaction: jest.fn(async (fn) => fn(mockTx)),
};

jest.mock("../../config/db", () => ({
    getClient: () => mockPrisma,
}));

const service = require("../../services/cardPaymentService");

const card = {
    id: 4,
    userId: 1,
    name: "VISA BCP",
    bankCurrency: "PEN",
};

const cardAccount = {
    id: 22,
    userId: 1,
    creditCardId: 4,
    type: "tarjeta_credito",
    currency: "PEN",
};

const bankAccount = {
    id: 24,
    userId: 1,
    type: "cuenta_bancaria",
    currency: "PEN",
};

const installment = {
    id: 53,
    installmentPlanId: 9,
    number: 1,
    amount: 13498n,
    paidAmount: 0n,
    installmentPlan: {
        id: 9,
        userId: 1,
        creditCardId: 4,
        description: "Pago pasaportes",
        currency: "PEN",
        installments: 2,
    },
};

const cycle = {
    id: 12,
    userId: 1,
    creditCardId: 4,
    bankAmount: 400897n,
    bankAmountUsd: 7946n,
    paidAmountMinor: null,
    paidAmountUsdMinor: null,
    status: "cerrado",
};

const pendingPlanRows = [
    { amount: 13498n, paidAmount: 13498n },
    { amount: 12695n, paidAmount: 0n },
];

const basePayment = {
    accountId: 24,
    currency: "PEN",
    date: "2026-12-05",
    allocations: [{ installmentId: 53, amountMinor: "13498" }],
};

describe("cardPaymentService.create", () => {
    beforeEach(() => {
        jest.clearAllMocks();

        mockPrisma.creditCard.findFirst.mockResolvedValue(card);
        mockPrisma.account.findFirst.mockResolvedValue(cardAccount);
        mockPrisma.account.findUnique.mockResolvedValue(bankAccount);
        mockPrisma.installment.findMany.mockResolvedValue([installment]);
        mockPrisma.billingCycle.findUnique.mockResolvedValue(cycle);

        mockTx.transaction.create
            .mockResolvedValueOnce({ id: 901 })
            .mockResolvedValueOnce({ id: 902 });
        mockTx.transfer.create.mockResolvedValue({ id: 301 });
        mockTx.cardPayment.create.mockResolvedValue({ id: 51 });
        mockTx.cardPaymentAllocation.create.mockResolvedValue({ id: 71 });
        mockTx.installment.update.mockResolvedValue({});
        mockTx.installment.findMany.mockResolvedValue(pendingPlanRows);
        mockTx.installmentPlan.update.mockResolvedValue({});
        mockTx.billingCycle.update.mockResolvedValue({});
        mockTx.cardPayment.findUnique.mockResolvedValue({ id: 51 });
    });

    it("paga una cuota completa y crea una sola transferencia", async () => {
        const result = await service.create(1, 4, basePayment);

        expect(result).toEqual({ id: 51 });
        expect(mockTx.transfer.create).toHaveBeenCalledTimes(1);
        expect(mockTx.transfer.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    fromAccountId: 24,
                    toAccountId: 22,
                    fromAmount: 13498n,
                    toAmount: 13498n,
                }),
            }),
        );
        expect(mockTx.installment.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: 53 },
                data: expect.objectContaining({
                    paidAmount: 13498n,
                    status: "pagado",
                }),
            }),
        );
        expect(mockTx.cardPaymentAllocation.create).toHaveBeenCalledWith({
            data: {
                cardPaymentId: 51,
                installmentId: 53,
                amountMinor: 13498n,
            },
        });
    });

    it("marca el plan como pagado cuando todas las cuotas lo están", async () => {
        mockTx.installment.findMany.mockResolvedValue([
            { amount: 13498n, paidAmount: 13498n },
            { amount: 12695n, paidAmount: 12695n },
        ]);

        await service.create(1, 4, basePayment);

        expect(mockTx.installmentPlan.update).toHaveBeenCalledWith({
            where: { id: 9 },
            data: { status: "pagado" },
        });
    });

    it("deja la cuota parcial si el pago no la cubre completa", async () => {
        await service.create(1, 4, {
            ...basePayment,
            allocations: [{ installmentId: 53, amountMinor: "5000" }],
        });

        expect(mockTx.installment.update).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    paidAmount: 5000n,
                    status: "parcial",
                    paidDate: null,
                }),
            }),
        );
        expect(mockTx.installmentPlan.update).toHaveBeenCalledWith({
            where: { id: 9 },
            data: { status: "activo" },
        });
    });

    it("permite un pago a cuenta sin cuotas", async () => {
        await service.create(1, 4, {
            accountId: 24,
            currency: "PEN",
            date: "2026-12-05",
            extraMinor: "25000",
        });

        expect(mockTx.transfer.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ fromAmount: 25000n }),
            }),
        );
        expect(mockTx.installment.update).not.toHaveBeenCalled();
        expect(mockTx.cardPaymentAllocation.create).not.toHaveBeenCalled();
    });

    it("rechaza pagar con una cuenta de tarjeta", async () => {
        mockPrisma.account.findUnique.mockResolvedValue({
            ...bankAccount,
            type: "tarjeta_credito",
        });

        await expect(service.create(1, 4, basePayment)).rejects.toMatchObject({
            status: 400,
        });
    });

    it("rechaza una cuenta de otra divisa", async () => {
        mockPrisma.account.findUnique.mockResolvedValue({
            ...bankAccount,
            currency: "USD",
        });

        await expect(service.create(1, 4, basePayment)).rejects.toMatchObject({
            status: 400,
        });
    });

    it("rechaza una cuota de otra tarjeta", async () => {
        mockPrisma.installment.findMany.mockResolvedValue([
            {
                ...installment,
                installmentPlan: { ...installment.installmentPlan, creditCardId: 9 },
            },
        ]);

        await expect(service.create(1, 4, basePayment)).rejects.toMatchObject({
            status: 400,
        });
    });

    it("rechaza una cuota ya pagada", async () => {
        mockPrisma.installment.findMany.mockResolvedValue([
            {
                ...installment,
                paidAmount: 13498n,
            },
        ]);

        await expect(service.create(1, 4, basePayment)).rejects.toMatchObject({
            status: 400,
        });
    });

    it("rechaza un monto mayor a lo pendiente de la cuota", async () => {
        await expect(
            service.create(1, 4, {
                ...basePayment,
                allocations: [{ installmentId: 53, amountMinor: "20000" }],
            }),
        ).rejects.toMatchObject({ status: 400 });
    });

    it("rechaza cuotas repetidas", async () => {
        await expect(
            service.create(1, 4, {
                ...basePayment,
                allocations: [
                    { installmentId: 53, amountMinor: "1000" },
                    { installmentId: 53, amountMinor: "1000" },
                ],
            }),
        ).rejects.toMatchObject({ status: 400 });
    });

    it("rechaza marcar el estado si el pago no lo cubre", async () => {
        await expect(
            service.create(1, 4, {
                ...basePayment,
                billingCycleId: 12,
                markStatementPaid: true,
            }),
        ).rejects.toMatchObject({ status: 400 });
        expect(mockTx.billingCycle.update).not.toHaveBeenCalled();
    });

    it("marca el estado como pagado cuando el pago lo cubre", async () => {
        await service.create(1, 4, {
            accountId: 24,
            currency: "PEN",
            date: "2026-12-05",
            extraMinor: "400897",
            billingCycleId: 12,
            markStatementPaid: true,
        });

        expect(mockTx.billingCycle.update).toHaveBeenCalledWith({
            where: { id: 12 },
            data: expect.objectContaining({
                paidAmountMinor: 400897n,
                status: "pagado",
            }),
        });
    });

    it("rechaza un estado de otra tarjeta", async () => {
        mockPrisma.billingCycle.findUnique.mockResolvedValue({
            ...cycle,
            creditCardId: 9,
        });

        await expect(
            service.create(1, 4, {
                ...basePayment,
                billingCycleId: 12,
                markStatementPaid: true,
            }),
        ).rejects.toMatchObject({ status: 400 });
    });
});

describe("cardPaymentService.getPendingInstallments", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockPrisma.creditCard.findFirst.mockResolvedValue(card);
    });

    it("devuelve el pendiente de cada cuota de la tarjeta", async () => {
        mockPrisma.installment.findMany.mockResolvedValue([
            {
                id: 53,
                number: 1,
                dueDate: new Date("2026-12-05"),
                amount: 13498n,
                paidAmount: 5000n,
                status: "parcial",
                installmentPlan: {
                    id: 9,
                    description: "Pago pasaportes",
                    currency: "PEN",
                    installments: 2,
                },
            },
        ]);

        const result = await service.getPendingInstallments(1, 4);

        expect(result).toEqual([
            {
                id: 53,
                number: 1,
                dueDate: new Date("2026-12-05"),
                amount: 13498n,
                paidAmount: 5000n,
                remaining: 8498n,
                status: "parcial",
                planId: 9,
                planDescription: "Pago pasaportes",
                planInstallments: 2,
                currency: "PEN",
            },
        ]);
    });

    it("devuelve 400 si la tarjeta no existe", async () => {
        mockPrisma.creditCard.findFirst.mockResolvedValue(null);

        await expect(service.getPendingInstallments(1, 4)).rejects.toMatchObject(
            { status: 400 },
        );
    });
});
