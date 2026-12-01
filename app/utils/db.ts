import { PrismaClient as AppPrismaClient } from "@/app/generated/app-client";

const globalForPrisma = global as unknown as {
  appPrisma: AppPrismaClient;
};

export const appPrisma = globalForPrisma.appPrisma || new AppPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.appPrisma = appPrisma;
}

export type { AppPrismaClient };
