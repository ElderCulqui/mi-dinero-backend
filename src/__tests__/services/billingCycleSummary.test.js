const mockPrisma = {
    billingCycle: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
    },
    transaction: {
        findMany: jest.fn(),
    },
    installment: {
        findMany: jest.fn(),
    },
    exchangeRate: {
        findFirst: jest.fn(),
    },
};

jest.mock("../../config/db", () => ({
    getClient: () => mockPrisma,
}));

const billingCycleService = require("../../services/billingCycleService");

const cycle = {
    id: 12,
    creditCardId: 4,
    periodStart: new Date("2026-10-09T00:00:00.000Z"),
    periodEnd: new Date("2026-11-09T00:00:00.000Z"),
    dueDate: new Date("2026-12-07T00:00:00.000Z"),
    bankAmount: null,
    creditCard: { id: 4, bankCurrency: "PEN" },
};

const previousCycle = {
    id: 11,
    dueDate: new Date("2026-11-05T00:00:00.000Z"),
};

describe("billingCycleService.getSummary", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockPrisma.billingCycle.findUnique.mockResolvedValue(cycle);
        mockPrisma.transaction.findMany.mockResolvedValue([]);
        mockPrisma.installment.findMany.mockResolvedValue([]);
    });

    it("atribuye las cuotas desde el vencimiento del ciclo anterior", async () => {
        mockPrisma.billingCycle.findFirst.mockResolvedValue(previousCycle);

        await billingCycleService.getSummary(12);

        expect(mockPrisma.billingCycle.findFirst).toHaveBeenCalledWith({
            where: { creditCardId: 4, dueDate: { lt: cycle.dueDate } },
            orderBy: { dueDate: "desc" },
        });
        expect(mockPrisma.installment.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    dueDate: {
                        gt: previousCycle.dueDate,
                        lte: cycle.dueDate,
                    },
                }),
            }),
        );
    });

    it("sin ciclo anterior no pone limite inferior", async () => {
        mockPrisma.billingCycle.findFirst.mockResolvedValue(null);

        await billingCycleService.getSummary(12);

        expect(mockPrisma.installment.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    dueDate: { lte: cycle.dueDate },
                }),
            }),
        );
    });

    describe("conciliación por divisa", () => {
        beforeEach(() => {
            mockPrisma.billingCycle.findFirst.mockResolvedValue(previousCycle);
            mockPrisma.billingCycle.findUnique.mockResolvedValue({
                ...cycle,
                bankAmount: 400897n,
                bankAmountUsd: 7946n,
            });
            mockPrisma.transaction.findMany.mockResolvedValue([
                {
                    amount: 300000n,
                    amountBase: 300000n,
                    account: { currency: "PEN" },
                    date: new Date("2026-10-20T12:00:00.000Z"),
                },
                {
                    amount: 7758n,
                    amountBase: 7758n,
                    account: { currency: "PEN" },
                    date: new Date("2026-10-25T12:00:00.000Z"),
                },
                {
                    amount: 7946n,
                    amountBase: 27495n,
                    account: { currency: "USD" },
                    date: new Date("2026-10-28T12:00:00.000Z"),
                },
            ]);
            mockPrisma.installment.findMany.mockResolvedValue([
                {
                    amount: 93139n,
                    paidAmount: 0n,
                    installmentPlan: {
                        id: 5,
                        description: "Laptop",
                        currency: "PEN",
                    },
                },
            ]);
        });

        it("compara cada divisa con su lado del estado", async () => {
            const summary = await billingCycleService.getSummary(12);

            expect(summary.totalPenMinor).toBe(307758n);
            expect(summary.totalUsdMinor).toBe(7946n);
            expect(summary.installmentsDuePenMinor).toBe(93139n);
            expect(summary.installmentsDueUsdMinor).toBe(0n);
            expect(summary.computedPenMinor).toBe(400897n);
            expect(summary.computedUsdMinor).toBe(7946n);
            expect(summary.differenceMinor).toBe(0n);
            expect(summary.differenceUsdMinor).toBe(0n);
        });

        it("mantiene el consolidado en la divisa del banco", async () => {
            const summary = await billingCycleService.getSummary(12);

            expect(summary.computedTotalBankAmount).toBe(428392n);
        });

        it("sin bankAmountUsd no calcula diferencia en dólares", async () => {
            mockPrisma.billingCycle.findUnique.mockResolvedValue({
                ...cycle,
                bankAmount: 400897n,
                bankAmountUsd: null,
            });

            const summary = await billingCycleService.getSummary(12);

            expect(summary.differenceMinor).toBe(0n);
            expect(summary.differenceUsdMinor).toBeNull();
        });
    });
});
