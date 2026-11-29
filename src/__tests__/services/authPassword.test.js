const mockPrisma = {
  user: { findUnique: jest.fn(), update: jest.fn() },
};

jest.mock("../../config/db", () => ({
  getClient: () => mockPrisma,
}));

const bcrypt = require("bcryptjs");
const service = require("../../services/authService");

describe("authService.changePassword", () => {
  const currentPassword = "contrasena-vieja";
  const newPassword = "contrasena-nueva-larga";
  let currentHash;

  beforeAll(async () => {
    currentHash = await bcrypt.hash(currentPassword, 4);
  });

  beforeEach(() => jest.clearAllMocks());

  it("guarda el hash nuevo y la fecha del cambio", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 1,
      password: currentHash,
    });
    mockPrisma.user.update.mockResolvedValue({});

    const result = await service.changePassword(1, currentPassword, newPassword);

    expect(mockPrisma.user.update).toHaveBeenCalledTimes(1);
    const { where, data } = mockPrisma.user.update.mock.calls[0][0];
    expect(where).toEqual({ id: 1 });
    expect(await bcrypt.compare(newPassword, data.password)).toBe(true);
    expect(data.passwordChangedAt).toBeInstanceOf(Date);
    expect(result.passwordChangedAt).toEqual(data.passwordChangedAt);
  });

  it("rechaza la contraseña actual incorrecta sin escribir en la base", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 1,
      password: currentHash,
    });

    await expect(
      service.changePassword(1, "otra-cosa", newPassword),
    ).rejects.toMatchObject({ statusCode: 400 });

    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });

  it("rechaza repetir la contraseña actual", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 1,
      password: currentHash,
    });

    await expect(
      service.changePassword(1, currentPassword, currentPassword),
    ).rejects.toMatchObject({ statusCode: 400 });

    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });

  it("devuelve 404 si el usuario no existe", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null);

    await expect(
      service.changePassword(1, currentPassword, newPassword),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});
