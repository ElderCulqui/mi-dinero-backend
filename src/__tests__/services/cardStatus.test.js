const mockPrisma = {
    creditCard: { findMany: jest.fn() },
    billingCycle: { findFirst: jest.fn() },
};

jest.mock("../../config/db", () => ({
    getClient: () => mockPrisma,
}));

jest.mock("../../services/accountService", () => ({
    getAll: jest.fn(),
}));

jest.mock("../../services/billingCycleService", () => ({
    getSummary: jest.fn(),
}));

const accountService = require("../../services/accountService");
const billingCycleService = require("../../services/billingCycleService");
const service = require("../../services/reportService");

describe("reportService.getCardStatus", () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it("devuelve saldos por divisa y la proyección del ciclo abierto", async () => {
        mockPrisma.creditCard.findMany.mockResolvedValue([
            {
                id: 4,
                name: "VISA BCP",
                bankCurrency: "PEN",
                accounts: [
                    { id: 22, currency: "PEN", creditLimit: 1718100n },
                    { id: 23, currency: "USD", creditLimit: null },
                ],
            },
        ]);
        accountService.getAll.mockResolvedValue([
            { id: 22, debtMinor: 244253n, currentBalanceMinor: 244253n },
            { id: 23, debtMinor: 2197n, currentBalanceMinor: 2197n },
        ]);
        mockPrisma.billingCycle.findFirst.mockResolvedValue({
            id: 13,
            periodStart: new Date("2026-11-11T00:00:00.000Z"),
            periodEnd: new Date("2026-12-10T00:00:00.000Z"),
            dueDate: new Date("2027-01-05T00:00:00.000Z"),
            statementRegisteredAt: null,
            bankAmount: 0n,
            bankAmountUsd: null,
            paidAmountMinor: null,
            paidAmountUsdMinor: null,
        });
        billingCycleService.getSummary.mockResolvedValue({
            totalPenMinor: 238822n,
            totalUsdMinor: 2197n,
            installmentsDuePenMinor: 92336n,
            installmentsDueUsdMinor: 0n,
            computedPenMinor: 331158n,
            computedUsdMinor: 2197n,
            transactionCount: 37,
        });

        const result = await service.getCardStatus(1);

        expect(result.cards).toHaveLength(1);
        expect(result.cards[0].balances[0]).toMatchObject({
            currency: "PEN",
            debtMinor: 244253n,
            availableCreditMinor: 1473847n,
        });
        expect(result.cards[0].balances[1].availableCreditMinor).toBeNull();
        expect(result.cards[0].nextCycle).toMatchObject({
            computedPenMinor: 331158n,
            purchasesPenMinor: 238822n,
            installmentsPenMinor: 92336n,
            transactionCount: 37,
        });
    });

    it("sin ciclo abierto devuelve nextCycle null", async () => {
        mockPrisma.creditCard.findMany.mockResolvedValue([
            { id: 4, name: "VISA BCP", bankCurrency: "PEN", accounts: [] },
        ]);
        accountService.getAll.mockResolvedValue([]);
        mockPrisma.billingCycle.findFirst.mockResolvedValue(null);

        const result = await service.getCardStatus(1);

        expect(result.cards[0].balances).toEqual([]);
        expect(result.cards[0].nextCycle).toBeNull();
        expect(billingCycleService.getSummary).not.toHaveBeenCalled();
    });
});
