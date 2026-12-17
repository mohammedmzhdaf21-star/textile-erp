import { PrismaClient } from '@prisma/client';
import { isClosedDatabaseConnection } from './databaseConnection';

declare global {
  var prismaGlobal: PrismaClient | undefined;
}

const base =
  global.prismaGlobal ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  global.prismaGlobal = base;
}

let reconnecting: Promise<void> | null = null;

async function reconnect() {
  if (!reconnecting) {
    reconnecting = base
      .$disconnect()
      .then(() => base.$connect())
      .finally(() => {
        reconnecting = null;
      });
  }
  await reconnecting;
}

function callWithRetry<T extends (...args: never[]) => Promise<unknown>>(fn: T, thisArg: unknown): T {
  const wrapped = async (...args: Parameters<T>) => {
    try {
      return await fn.apply(thisArg, args);
    } catch (error) {
      if (!isClosedDatabaseConnection(error)) throw error;
      console.error('Database connection closed. Reconnecting.');
      await reconnect();
      try {
        return await fn.apply(thisArg, args);
      } catch (retryError) {
        if (isClosedDatabaseConnection(retryError)) {
          throw new Error('The shop database is reconnecting. Try again.');
        }
        throw retryError;
      }
    }
  };
  return wrapped as T;
}

function wrapDelegate(delegate: object) {
  return new Proxy(delegate, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== 'function') return value;
      return callWithRetry(value as (...args: never[]) => Promise<unknown>, target);
    },
  });
}

function isModelDelegate(value: unknown): value is object {
  return Boolean(value && typeof value === 'object' && 'findMany' in value);
}

export const prisma: PrismaClient = new Proxy(base, {
  get(target, prop, receiver) {
    const value = Reflect.get(target, prop, receiver);
    if (prop === '$disconnect' || prop === '$connect' || prop === '$on' || prop === '$extends' || prop === '$use') {
      return typeof value === 'function' ? value.bind(target) : value;
    }
    if (typeof value === 'function') {
      return callWithRetry(value as (...args: never[]) => Promise<unknown>, target);
    }
    if (isModelDelegate(value)) return wrapDelegate(value);
    return value;
  },
});

export default prisma;
