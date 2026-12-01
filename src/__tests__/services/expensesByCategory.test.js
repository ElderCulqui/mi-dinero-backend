const mockPrisma = {
    user: { findUnique: jest.fn() },
    account: { findMany: jest.fn() },
    transaction: { groupBy: jest.fn() },
    category: { findMany: jest.fn() },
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

const service = require("../../services/reportService");

const setup = () => {
    mockPrisma.user.findUnique.mockResolvedValue({ timezone: "America/Lima" });
    mockPrisma.account.findMany.mockResolvedValue([{ id: 22 }, { id: 24 }]);
    mockPrisma.category.findMany.mockResolvedValue([
        { id: 1, name: "Supermercado", color: "#22c55e" },
        { id: 2, name: "Vivienda y servicios", color: "#0ea5e9" },
    ]);
};

describe("reportService.getExpensesByCategory", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        setup();
    });

    it("agrupa por categoría y ordena de mayor a menor", async () => {
        mockPrisma.transaction.groupBy.mockResolvedValue([
            { categoryId: 2, _sum: { amount: 41310n }, _count: { _all: 5 } },
            { categoryId: 1, _sum: { amount: 123436n }, _count: { _all: 11 } },
            { categoryId: null, _sum: { amount: 1000n }, _count: { _all: 1 } },
        ]);

        const result = await service.getExpensesByCategory(1, {
            from: "2026-11-01",
            to: "2026-11-30",
            currency: "PEN",
        });

        expect(result.totalMinor).toBe(165746n);
        expect(result.count).toBe(17);
        expect(result.categories.map((item) => item.name)).toEqual([
            "Supermercado",
            "Vivienda y servicios",
            "Sin categoría",
        ]);
        expect(result.categories[2].color).toBe("#94a3b8");
        expect(mockPrisma.transaction.groupBy).toHaveBeenCalledWith(
            expect.objectContaining({
                by: ["categoryId"],
                where: expect.objectContaining({
                    accountId: { in: [22, 24] },
                    type: "egreso",
                    deletedAt: null,
                    source: { not: "transfer" },
                }),
            }),
        );
    });

    it("rechaza un rango invertido", async () => {
        await expect(
            service.getExpensesByCategory(1, {
                from: "2026-12-01",
                to: "2026-11-01",
            }),
        ).rejects.toMatchObject({ status: 400 });
    });

    it("devuelve vacío si no hay cuentas en la divisa", async () => {
        mockPrisma.account.findMany.mockResolvedValue([]);

        const result = await service.getExpensesByCategory(1, {
            from: "2026-11-01",
            to: "2026-11-30",
            currency: "USD",
        });

        expect(result.categories).toEqual([]);
        expect(result.totalMinor).toBe(0n);
        expect(mockPrisma.transaction.groupBy).not.toHaveBeenCalled();
    });
});
