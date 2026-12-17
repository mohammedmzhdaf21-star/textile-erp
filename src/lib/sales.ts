import { prisma } from './prisma';
import { Prisma } from '@prisma/client';
import {
  deductInventoryForSaleItem,
  restoreInventoryForSaleItem,
} from './inventoryDeduction';
import {
  recordCommissionsForSale,
  removePendingCommissionsForSale,
} from './commissions';
import { computeSaleBalance, enrichSaleWithBalance, parseInitialPaidFromNotes } from './saleBalance';
import { closeRollCutIfShelfHasPieces, ensureRollToPieceWork } from './rollCutTask';

// ============================================================
// SALES BUSINESS LOGIC
// ============================================================

// ---- Types ----
export interface SaleItemInput {
  inventoryItemId?: string;
  isPlainCloth?: boolean;
  plainClothName?: string;
  colorId: string;
  soldAsUnit: 'METER' | 'PIECE';
  quantitySold: number;
  soldPrice: number;
  lineDiscount?: number;
  isPiecePackage?: boolean;
  packageSaleMode?: 'FULL' | 'PARTIAL';
  packagesSold?: number;
  packageComponentsSold?: Array<{ name: string; quantity: number }>;
  qrCodeValue?: string;
  qrCodeDataUrl?: string;
}

const resolveSaleItemQr = (
  item: SaleItemInput,
  invItem?: { id: string; qrCodeValue: string | null; qrCodeDataUrl: string | null } | null
) => {
  if (item.qrCodeDataUrl) {
    return {
      qrCodeValue: item.qrCodeValue ?? item.inventoryItemId ?? null,
      qrCodeDataUrl: item.qrCodeDataUrl,
    };
  }
  if (invItem?.qrCodeDataUrl) {
    return {
      qrCodeValue: invItem.qrCodeValue ?? invItem.id,
      qrCodeDataUrl: invItem.qrCodeDataUrl,
    };
  }
  return { qrCodeValue: null, qrCodeDataUrl: null };
};

export interface CreateSaleInput {
  branchId: string;
  employeeId: string;
  customerId?: string;
  customerName: string;
  customerPhone: string;
  items: SaleItemInput[];
  discount?: number;
  paymentMethod?: 'CASH' | 'FIB' | 'CARD' | 'TRANSFER' | 'CREDIT';
  notes?: string;
  amountPaid?: number;
  idempotencyKey?: string;
}

export interface ListSalesParams {
  branchId?: string;
  employeeId?: string;
  customerPhone?: string;
  search?: string;
  fromDate?: Date;
  toDate?: Date;
  includeVoided?: boolean;
  page?: number;
  pageSize?: number;
}

export interface RefundInput {
  amount: number;
  method: 'CASH' | 'CARD' | 'STORE_CREDIT';
  reason: string;
}

export interface RecordSalePaymentInput {
  amount: number;
  notes?: string;
  paidAt?: Date;
}

const saleIncludeWithPayments = {
  items: { include: { color: true, inventoryItem: true } },
  branch: true,
  employee: { select: { id: true, name: true, email: true } },
  customer: true,
  payments: {
    include: { recordedBy: { select: { id: true, name: true, email: true } } },
    orderBy: { paidAt: 'asc' as const },
  },
  refunds: true,
};

async function ensureLegacyPaymentsBackfilled(
  tx: Prisma.TransactionClient,
  sale: {
    id: string;
    employeeId: string;
    notes: string | null;
    createdAt: Date;
  }
) {
  const existingCount = await tx.salePayment.count({ where: { saleId: sale.id } });
  if (existingCount > 0) return;

  const initialPaid = parseInitialPaidFromNotes(sale.notes);
  if (!initialPaid || initialPaid <= 0) return;

  await tx.salePayment.create({
    data: {
      saleId: sale.id,
      amount: new Prisma.Decimal(initialPaid.toFixed(2)),
      recordedById: sale.employeeId,
      notes: 'Backfilled from sale notes',
      paidAt: sale.createdAt,
    },
  });
}

async function createInitialSalePaymentIfNeeded(
  tx: Prisma.TransactionClient,
  saleId: string,
  recordedById: string,
  totalPrice: number,
  paymentMethod: string,
  amountPaid?: number,
  notes?: string | null,
  paidAt?: Date
) {
  let initialPaid = amountPaid;
  if (initialPaid === undefined) {
    const fromNotes = parseInitialPaidFromNotes(notes);
    if (fromNotes !== null && fromNotes > 0) {
      initialPaid = fromNotes;
    }
  }

  if (initialPaid === undefined || initialPaid <= 0) return;
  if (paymentMethod !== 'CREDIT' && initialPaid >= totalPrice) return;

  await tx.salePayment.create({
    data: {
      saleId,
      amount: new Prisma.Decimal(initialPaid.toFixed(2)),
      recordedById,
      notes: 'Initial payment at sale',
      paidAt: paidAt ?? new Date(),
    },
  });
}

export interface ExchangeReturnedInventoryInput {
  inventoryItemId: string;
  soldAsUnit: 'METER' | 'PIECE';
  quantityReturned: number;
  returnPrice: number;
}

export interface ExchangeReturnedPlainInput {
  clothName: string;
  meters: number;
  returnPricePerMeter: number;
  note?: string;
}

export interface ProcessExchangeInput {
  branchId: string;
  employeeId: string;
  customerName: string;
  customerPhone: string;
  returnedInventory?: ExchangeReturnedInventoryInput[];
  returnedPlain?: ExchangeReturnedPlainInput[];
  replacementItems?: SaleItemInput[];
  paymentStatus?: 'FULL' | 'PARTIAL';
  amountPaid?: number;
  notes?: string;
}

async function applyPackageSaleToInventory(
  tx: Prisma.TransactionClient,
  invItem: {
    id: string;
    quantity: number;
    packageComponents: unknown;
    packageComponentStock: unknown;
    isPiecePackage: boolean;
    version?: number;
  },
  item: SaleItemInput,
  direction: 'deduct' | 'restore',
  saleBranchId?: string
) {
  const payload = {
    inventoryItemId: invItem.id,
    soldAsUnit: 'PIECE' as const,
    quantitySold: item.packageSaleMode === 'FULL'
      ? Math.floor(item.packagesSold ?? item.quantitySold)
      : parseFloat(String(item.quantitySold)),
    isPiecePackage: true,
    packageSaleMode: item.packageSaleMode,
    packagesSold: item.packagesSold,
    packageComponentsSold: item.packageComponentsSold,
  };

  if (direction === 'deduct') {
    if (!saleBranchId) throw new Error('Sale branch is required for inventory deduction');
    await deductInventoryForSaleItem(tx, payload, saleBranchId);
    return;
  }

  await restoreInventoryForSaleItem(tx, payload);
}

async function openRollCutAfterDeduction(
  tx: Prisma.TransactionClient,
  item: { inventoryItemId?: string | null; isPiecePackage?: boolean; isPlainCloth?: boolean }
) {
  if (!item.inventoryItemId || item.isPiecePackage || item.isPlainCloth) return false;
  const result = await ensureRollToPieceWork(tx, item.inventoryItemId);
  return Boolean(result?.created);
}

// ============================================================
// CREATE SALE (the big one!)
// ============================================================
export async function createSale(
  input: CreateSaleInput,
  performedById?: string,
  performedByEmail?: string
) {
  if (!input.items || input.items.length === 0) {
    throw new Error('Sale must have at least one item');
  }

  // Calculate total from items
  let totalPrice = 0;
  for (const item of input.items) {
    if (item.quantitySold <= 0) throw new Error('Quantity must be positive');
    if (item.soldPrice < 0) throw new Error('Price cannot be negative');
    const lineDiscount = item.lineDiscount || 0;
    totalPrice += item.soldPrice * item.quantitySold - lineDiscount;
  }

  const totalDiscount = input.discount || 0;
  totalPrice -= totalDiscount;

  if (totalPrice < 0) {
    throw new Error('Total price cannot be negative after discounts');
  }

  const idempotencyKey = input.idempotencyKey?.trim() || undefined;
  let rollCutWorks = 0;

  try {
    const sale = await prisma.$transaction(async (tx) => {
      rollCutWorks = 0;
      if (idempotencyKey) {
        const existingSale = await tx.sale.findUnique({
          where: { idempotencyKey },
          include: saleIncludeWithPayments,
        });
        if (existingSale) {
          return existingSale;
        }
      }

      // Verify branch exists
    const branch = await tx.branch.findUnique({ where: { id: input.branchId } });
    if (!branch) throw new Error('Branch not found');

    // Verify employee exists
    const employee = await tx.employee.findUnique({
      where: { id: input.employeeId },
    });
    if (!employee) throw new Error('Employee not found');

    // Verify or link customer
    let customerId = input.customerId;
    if (!customerId && input.customerPhone) {
      const existingCustomer = await tx.customer.findUnique({
        where: { phone: input.customerPhone },
      });
      if (existingCustomer) {
        customerId = existingCustomer.id;
      }
    }

    // Create the sale
    const createdSale = await tx.sale.create({
      data: {
        branchId: input.branchId,
        employeeId: input.employeeId,
        customerId: customerId || null,
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        totalPrice: new Prisma.Decimal(totalPrice.toFixed(2)),
        discount: new Prisma.Decimal(totalDiscount.toFixed(2)),
        paymentMethod: input.paymentMethod || 'CASH',
        notes: input.notes || null,
        idempotencyKey: idempotencyKey || null,
      },
    });

    // Process each item
    const createdCommissionLines: Array<{
      id: string;
      inventoryItemId?: string | null;
      isPlainCloth?: boolean;
      plainClothName?: string | null;
      soldPrice: number;
      quantitySold: number;
      lineDiscount?: number;
      soldAsUnit: 'METER' | 'PIECE';
    }> = [];
    for (const item of input.items) {
      let invItem: {
        id: string;
        type: string;
        meters: Prisma.Decimal | null;
        quantity: number;
        isArchived: boolean;
        isPiecePackage: boolean;
        packageComponents: unknown;
        packageComponentStock: unknown;
        qrCodeValue: string | null;
        qrCodeDataUrl: string | null;
      } | null = null;

      // If it has an inventoryItemId, deduct from inventory
      if (item.inventoryItemId) {
        invItem = await deductInventoryForSaleItem(
          tx,
          {
            inventoryItemId: item.inventoryItemId,
            soldAsUnit: item.soldAsUnit,
            quantitySold: item.quantitySold,
            isPiecePackage: item.isPiecePackage,
            packageSaleMode: item.packageSaleMode,
            packagesSold: item.packagesSold,
            packageComponentsSold: item.packageComponentsSold,
          },
          input.branchId
        );
        if (await openRollCutAfterDeduction(tx, item)) rollCutWorks += 1;
      }

      // Verify or create a plain cloth color placeholder when needed
      let colorId = item.colorId;
      if (item.isPlainCloth) {
        const plainClothColor = await tx.color.upsert({
          where: { name: 'Plain Cloth' },
          update: {},
          create: {
            id: colorId || 'PLAIN',
            name: 'Plain Cloth',
            hexCode: '#CCCCCC',
          },
        });
        colorId = plainClothColor.id;
      } else {
        const color = await tx.color.findUnique({ where: { id: item.colorId } });
        if (!color) throw new Error(`Color ${item.colorId} not found`);
      }

      const qrSnapshot = resolveSaleItemQr(item, invItem);

      // Create the sale item
      const createdSaleItem = await tx.saleItem.create({
        data: {
          saleId: createdSale.id,
          inventoryItemId: item.inventoryItemId || null,
          isPlainCloth: item.isPlainCloth || false,
          plainClothName: item.plainClothName || null,
          colorId,
          soldAsUnit: item.soldAsUnit,
          quantitySold: new Prisma.Decimal(item.quantitySold.toFixed(2)),
          soldPrice: new Prisma.Decimal(item.soldPrice.toFixed(2)),
          lineDiscount: new Prisma.Decimal((item.lineDiscount || 0).toFixed(2)),
          isPiecePackage: item.isPiecePackage || false,
          packageSaleMode: item.packageSaleMode || null,
          packagesSold: item.packagesSold ?? null,
          packageComponentsSold: item.packageComponentsSold
            ? (item.packageComponentsSold as Prisma.InputJsonValue)
            : undefined,
          qrCodeValue: qrSnapshot.qrCodeValue,
          qrCodeDataUrl: qrSnapshot.qrCodeDataUrl,
        },
      });

      createdCommissionLines.push({
        id: createdSaleItem.id,
        inventoryItemId: item.inventoryItemId,
        isPlainCloth: item.isPlainCloth,
        plainClothName: item.plainClothName,
        soldPrice: item.soldPrice,
        quantitySold: item.quantitySold,
        lineDiscount: item.lineDiscount,
        soldAsUnit: item.soldAsUnit,
      });
    }

    await recordCommissionsForSale(tx, {
      employeeId: input.employeeId,
      saleId: createdSale.id,
      lines: createdCommissionLines,
    });

    await createInitialSalePaymentIfNeeded(
      tx,
      createdSale.id,
      input.employeeId,
      totalPrice,
      input.paymentMethod || 'CASH',
      input.amountPaid,
      input.notes || null,
      createdSale.createdAt
    );

    // Audit log
    await tx.auditLog.create({
      data: {
        entityType: 'Sale',
        entityId: createdSale.id,
        action: 'CREATE',
        performedById: performedById || null,
        performedByEmail: performedByEmail || null,
        branchId: input.branchId,
        changes: {
          totalPrice,
          itemCount: input.items.length,
          customer: input.customerName,
        } as Prisma.InputJsonValue,
      },
    });

    // Fetch the complete sale with items
    return await tx.sale.findUnique({
      where: { id: createdSale.id },
      include: saleIncludeWithPayments,
    });
    });

    return sale ? { ...enrichSaleWithBalance(sale), rollCutWorks } : sale;
  } catch (error) {
    if (
      idempotencyKey &&
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      const existingSale = await prisma.sale.findUnique({
        where: { idempotencyKey },
        include: saleIncludeWithPayments,
      });
      if (existingSale) {
        return enrichSaleWithBalance(existingSale);
      }
    }
    throw error;
  }
}

// ============================================================
// PROCESS EXCHANGE
// ============================================================
export async function processExchange(
  input: ProcessExchangeInput,
  performedById?: string,
  performedByEmail?: string
) {
  const returnedInventory = input.returnedInventory || [];
  const returnedPlain = input.returnedPlain || [];
  const replacementItems = input.replacementItems || [];

  if (
    returnedInventory.length === 0 &&
    returnedPlain.length === 0 &&
    replacementItems.length === 0
  ) {
    throw new Error('Exchange must include returned items or replacement items');
  }

  const returnedInventoryTotal = returnedInventory.reduce((sum, item) => {
    if (item.quantityReturned <= 0) throw new Error('Returned quantity must be positive');
    if (item.returnPrice < 0) throw new Error('Returned price cannot be negative');
    return sum + item.quantityReturned * item.returnPrice;
  }, 0);

  const returnedPlainTotal = returnedPlain.reduce((sum, item) => {
    if (item.meters <= 0) throw new Error('Returned plain cloth meters must be positive');
    if (item.returnPricePerMeter < 0) {
      throw new Error('Returned plain cloth price cannot be negative');
    }
    return sum + item.meters * item.returnPricePerMeter;
  }, 0);

  let replacementTotal = 0;
  for (const item of replacementItems) {
    if (item.quantitySold <= 0) throw new Error('Quantity must be positive');
    if (item.soldPrice < 0) throw new Error('Price cannot be negative');
    replacementTotal += item.soldPrice * item.quantitySold - (item.lineDiscount || 0);
  }

  const returnedTotal = returnedInventoryTotal + returnedPlainTotal;
  const netDue = Number((replacementTotal - returnedTotal).toFixed(2));
  const refundAmount = Math.max(0, Number((-netDue).toFixed(2)));
  const saleTotal = Math.max(0, netDue);
  const amountPaid =
    saleTotal > 0
      ? input.paymentStatus === 'PARTIAL'
        ? Number((input.amountPaid || 0).toFixed(2))
        : saleTotal
      : refundAmount > 0
      ? -refundAmount
      : 0;

  if (saleTotal > 0 && input.paymentStatus === 'PARTIAL') {
    if (amountPaid <= 0 || amountPaid >= saleTotal) {
      throw new Error('Partial exchange payments must be greater than 0 and less than the net amount due');
    }
  }

  const sale = await prisma.$transaction(async (tx) => {
    const branch = await tx.branch.findUnique({ where: { id: input.branchId } });
    if (!branch) throw new Error('Branch not found');

    const employee = await tx.employee.findUnique({ where: { id: input.employeeId } });
    if (!employee) throw new Error('Employee not found');

    let customerId: string | undefined;
    if (input.customerPhone) {
      const existingCustomer = await tx.customer.findUnique({
        where: { phone: input.customerPhone },
      });
      customerId = existingCustomer?.id;
    }

    for (const returned of returnedInventory) {
      const invItem = await tx.inventoryItem.findUnique({
        where: { id: returned.inventoryItemId },
      });

      if (!invItem) throw new Error(`Inventory item ${returned.inventoryItemId} not found`);
      if (invItem.isArchived) {
        throw new Error(`Inventory item ${returned.inventoryItemId} is archived`);
      }

      if (returned.soldAsUnit === 'PIECE') {
        await tx.inventoryItem.update({
          where: { id: returned.inventoryItemId },
          data: {
            quantity: { increment: Math.floor(returned.quantityReturned) },
            version: { increment: 1 },
          },
        });
        await closeRollCutIfShelfHasPieces(tx, returned.inventoryItemId);
      } else {
        const currentMeters = invItem.meters ? parseFloat(invItem.meters.toString()) : 0;
        await tx.inventoryItem.update({
          where: { id: returned.inventoryItemId },
          data: {
            meters: new Prisma.Decimal(
              (currentMeters + returned.quantityReturned).toFixed(2)
            ),
            version: { increment: 1 },
          },
        });
      }
    }

    const paymentNote =
      saleTotal > 0
        ? `Paid ${amountPaid.toFixed(2)} now, due ${(saleTotal - amountPaid).toFixed(2)}.`
        : refundAmount > 0
        ? `Refunded ${refundAmount.toFixed(2)} to customer.`
        : 'Even exchange. Paid 0.00 now, due 0.00.';

    const exchangeNotes = [
      'EXCHANGE',
      `Replacement ${replacementTotal.toFixed(2)}`,
      `Returned ${returnedTotal.toFixed(2)}`,
      `Net ${netDue.toFixed(2)}`,
      paymentNote,
      input.notes,
    ]
      .filter(Boolean)
      .join(' | ');

    const createdSale = await tx.sale.create({
      data: {
        branchId: input.branchId,
        employeeId: input.employeeId,
        customerId: customerId || null,
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        totalPrice: new Prisma.Decimal(saleTotal.toFixed(2)),
        discount: new Prisma.Decimal(Math.min(returnedTotal, replacementTotal).toFixed(2)),
        paymentMethod:
          saleTotal > 0 && input.paymentStatus === 'PARTIAL' ? 'CREDIT' : 'CASH',
        notes: exchangeNotes,
      },
    });

    const createdCommissionLines: Array<{
      id: string;
      inventoryItemId?: string | null;
      isPlainCloth?: boolean;
      plainClothName?: string | null;
      soldPrice: number;
      quantitySold: number;
      lineDiscount?: number;
      soldAsUnit: 'METER' | 'PIECE';
    }> = [];
    for (const item of replacementItems) {
      let invItem: {
        id: string;
        type: string;
        meters: Prisma.Decimal | null;
        quantity: number;
        isArchived: boolean;
        isPiecePackage: boolean;
        packageComponents: unknown;
        packageComponentStock: unknown;
        qrCodeValue: string | null;
        qrCodeDataUrl: string | null;
      } | null = null;

      if (item.inventoryItemId) {
        invItem = await deductInventoryForSaleItem(
          tx,
          {
            inventoryItemId: item.inventoryItemId,
            soldAsUnit: item.soldAsUnit,
            quantitySold: item.quantitySold,
            isPiecePackage: item.isPiecePackage,
            packageSaleMode: item.packageSaleMode,
            packagesSold: item.packagesSold,
            packageComponentsSold: item.packageComponentsSold,
          },
          input.branchId
        );
        await openRollCutAfterDeduction(tx, item);
      }

      let colorId = item.colorId;
      if (item.isPlainCloth) {
        const plainClothColor = await tx.color.upsert({
          where: { name: 'Plain Cloth' },
          update: {},
          create: {
            id: colorId || 'PLAIN',
            name: 'Plain Cloth',
            hexCode: '#CCCCCC',
          },
        });
        colorId = plainClothColor.id;
      } else {
        const color = await tx.color.findUnique({ where: { id: item.colorId } });
        if (!color) throw new Error(`Color ${item.colorId} not found`);
      }

      const qrSnapshot = resolveSaleItemQr(item, invItem);

      const createdSaleItem = await tx.saleItem.create({
        data: {
          saleId: createdSale.id,
          inventoryItemId: item.inventoryItemId || null,
          isPlainCloth: item.isPlainCloth || false,
          plainClothName: item.plainClothName || null,
          colorId,
          soldAsUnit: item.soldAsUnit,
          quantitySold: new Prisma.Decimal(item.quantitySold.toFixed(2)),
          soldPrice: new Prisma.Decimal(item.soldPrice.toFixed(2)),
          lineDiscount: new Prisma.Decimal((item.lineDiscount || 0).toFixed(2)),
          isPiecePackage: item.isPiecePackage || false,
          packageSaleMode: item.packageSaleMode || null,
          packagesSold: item.packagesSold ?? null,
          packageComponentsSold: item.packageComponentsSold
            ? (item.packageComponentsSold as Prisma.InputJsonValue)
            : undefined,
          qrCodeValue: qrSnapshot.qrCodeValue,
          qrCodeDataUrl: qrSnapshot.qrCodeDataUrl,
        },
      });

      createdCommissionLines.push({
        id: createdSaleItem.id,
        inventoryItemId: item.inventoryItemId,
        isPlainCloth: item.isPlainCloth,
        plainClothName: item.plainClothName,
        soldPrice: item.soldPrice,
        quantitySold: item.quantitySold,
        lineDiscount: item.lineDiscount,
        soldAsUnit: item.soldAsUnit,
      });
    }

    await recordCommissionsForSale(tx, {
      employeeId: input.employeeId,
      saleId: createdSale.id,
      lines: createdCommissionLines,
    });

    if (saleTotal > 0) {
      await createInitialSalePaymentIfNeeded(
        tx,
        createdSale.id,
        input.employeeId,
        saleTotal,
        saleTotal > 0 && input.paymentStatus === 'PARTIAL' ? 'CREDIT' : 'CASH',
        amountPaid,
        exchangeNotes,
        createdSale.createdAt
      );
    }

    await tx.auditLog.create({
      data: {
        entityType: 'Exchange',
        entityId: createdSale.id,
        action: 'CREATE',
        performedById: performedById || null,
        performedByEmail: performedByEmail || null,
        branchId: input.branchId,
        changes: {
          replacementTotal,
          returnedTotal,
          netDue,
          amountPaid,
          refundAmount,
          returnedInventoryCount: returnedInventory.length,
          returnedPlainCount: returnedPlain.length,
          replacementCount: replacementItems.length,
        } as Prisma.InputJsonValue,
      },
    });

    return await tx.sale.findUnique({
      where: { id: createdSale.id },
      include: saleIncludeWithPayments,
    });
  });

  return {
    sale: sale ? enrichSaleWithBalance(sale) : sale,
    summary: {
      replacementTotal,
      returnedTotal,
      netDue,
      amountPaid,
      refundAmount,
    },
  };
}

// ============================================================
// LIST SALES
// ============================================================
export async function listSales(params: ListSalesParams) {
  const {
    branchId,
    employeeId,
    customerPhone,
    search,
    fromDate,
    toDate,
    includeVoided = false,
    page = 1,
    pageSize = 50,
  } = params;

  const where: Prisma.SaleWhereInput = {};

  if (branchId) where.branchId = branchId;
  if (employeeId) where.employeeId = employeeId;
  if (customerPhone) where.customerPhone = customerPhone;
  if (!includeVoided) where.isVoided = false;

  if (search?.trim()) {
    const trimmed = search.trim();
    const phoneDigits = trimmed.replace(/\D/g, '');
    const searchConditions: Prisma.SaleWhereInput[] = [
      {
        items: {
          some: {
            inventoryItemId: {
              equals: trimmed,
              mode: 'insensitive',
            },
          },
        },
      },
      {
        items: {
          some: {
            inventoryItemId: {
              contains: trimmed,
              mode: 'insensitive',
            },
          },
        },
      },
      {
        customerPhone: {
          contains: trimmed,
          mode: 'insensitive',
        },
      },
      {
        customerName: {
          contains: trimmed,
          mode: 'insensitive',
        },
      },
    ];

    if (phoneDigits.length >= 3) {
      searchConditions.push({
        customerPhone: {
          contains: phoneDigits,
        },
      });
    }

    if (trimmed.length >= 8) {
      searchConditions.push({ id: trimmed });
    }

    where.OR = searchConditions;
  }

  if (fromDate || toDate) {
    where.createdAt = {};
    if (fromDate) where.createdAt.gte = fromDate;
    if (toDate) where.createdAt.lte = toDate;
  }

  const skip = (page - 1) * pageSize;
  const take = Math.min(pageSize, 200);

  const [sales, total] = await Promise.all([
    prisma.sale.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: 'desc' },
      include: {
        items: {
          include: {
            color: true,
            inventoryItem: { select: { type: true, sourceItemId: true, pieceLength: true, meters: true } },
          },
        },
        branch: { select: { id: true, name: true } },
        employee: { select: { id: true, name: true } },
        customer: { select: { id: true, name: true, phone: true } },
        payments: { select: { amount: true } },
        refunds: { select: { amount: true } },
      },
    }),
    prisma.sale.count({ where }),
  ]);

  return {
    sales: sales.map((sale) => enrichSaleWithBalance(sale)),
    pagination: {
      page,
      pageSize: take,
      total,
      totalPages: Math.ceil(total / take),
    },
  };
}

// ============================================================
// GET ONE SALE
// ============================================================
export async function getSale(id: string) {
  const sale = await prisma.sale.findUnique({
    where: { id },
    include: {
      items: { include: { color: true, inventoryItem: true } },
      branch: true,
      employee: { select: { id: true, name: true, email: true } },
      customer: true,
      payments: {
        include: { recordedBy: { select: { id: true, name: true, email: true } } },
        orderBy: { paidAt: 'asc' },
      },
      refunds: { include: { processedBy: { select: { name: true, email: true } } } },
      voidedBy: { select: { id: true, name: true, email: true } },
    },
  });

  if (!sale) throw new Error('Sale not found');
  return enrichSaleWithBalance(sale);
}

// ============================================================
// VOID A SALE (restocks inventory)
// ============================================================
const SALE_PAYMENT_METHODS = ['CASH', 'FIB', 'CARD', 'TRANSFER', 'CREDIT'] as const;
export type SalePaymentMethod = (typeof SALE_PAYMENT_METHODS)[number];

export interface UpdateSaleItemInput {
  id: string;
  quantitySold: number;
  lineTotal: number;
}

export interface UpdateSaleInput {
  customerName: string;
  customerPhone: string;
  paymentMethod: SalePaymentMethod;
  notes?: string | null;
  items: UpdateSaleItemInput[];
}

/** Split a line total into a unit price and a remainder discount so quantity × price − discount matches. */
export function splitLineTotal(lineTotal: number, quantity: number) {
  const total = Math.round((Number.isFinite(lineTotal) ? lineTotal : 0) * 100) / 100;
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new Error('Quantity must be positive');
  }
  if (total < 0) throw new Error('Price cannot be negative');
  if (total === 0) return { soldPrice: 0, lineDiscount: 0 };

  let soldPrice = Math.round((total / quantity) * 100) / 100;
  let gross = Math.round(soldPrice * quantity * 100) / 100;
  if (gross + 0.001 < total) {
    soldPrice = Math.round((soldPrice + 0.01) * 100) / 100;
    gross = Math.round(soldPrice * quantity * 100) / 100;
  }
  return {
    soldPrice,
    lineDiscount: Math.max(0, Math.round((gross - total) * 100) / 100),
  };
}

export async function updateSale(
  saleId: string,
  input: UpdateSaleInput,
  performedById?: string,
  performedByEmail?: string
) {
  const customerName = input.customerName?.trim() ?? '';
  const customerPhone = input.customerPhone?.trim() ?? '';
  if (!customerName) throw new Error('Customer name is required');
  if (!customerPhone) throw new Error('Customer phone is required');
  if (!SALE_PAYMENT_METHODS.includes(input.paymentMethod)) {
    throw new Error('Payment method is not valid');
  }
  if (!input.items?.length) throw new Error('Sale must have at least one item');

  const sale = await prisma.$transaction(async (tx) => {
    const existingSale = await tx.sale.findUnique({
      where: { id: saleId },
      include: {
        items: true,
        payments: true,
        refunds: true,
        commissionEntries: { select: { status: true } },
      },
    });

    if (!existingSale) throw new Error('Sale not found');
    if (existingSale.isVoided) throw new Error('Cannot edit a voided sale');

    const isExchange = (existingSale.notes ?? '').includes('EXCHANGE');
    const hasPaidCommission = existingSale.commissionEntries.some((entry) => entry.status === 'PAID');
    const itemById = new Map(existingSale.items.map((item) => [item.id, item]));

    if (
      input.items.length !== existingSale.items.length ||
      input.items.some((item) => !itemById.has(item.id))
    ) {
      throw new Error('Sale lines cannot be added or removed. Delete the sale and enter it again.');
    }

    const nextLines = input.items.map((item) => {
      const existing = itemById.get(item.id)!;
      const oldQty = parseFloat(existing.quantitySold.toString());
      const oldPrice = parseFloat(existing.soldPrice.toString());
      const oldDiscount = parseFloat(existing.lineDiscount.toString());
      const oldTotal = Math.round((oldPrice * oldQty - oldDiscount) * 100) / 100;
      const quantitySold = Math.round(item.quantitySold * 100) / 100;
      const lineTotal = Math.round(item.lineTotal * 100) / 100;
      const qtyChanged = Math.abs(quantitySold - oldQty) > 0.001;
      const totalChanged = Math.abs(lineTotal - oldTotal) > 0.02;
      const parts =
        !qtyChanged && !totalChanged
          ? { soldPrice: oldPrice, lineDiscount: oldDiscount }
          : splitLineTotal(lineTotal, quantitySold);
      return { existing, parts, qtyChanged, totalChanged, quantitySold, lineTotal };
    });

    if (isExchange && nextLines.some((line) => line.qtyChanged || line.totalChanged)) {
      throw new Error('An exchange can only change the customer, phone, payment method, and notes.');
    }
    if (hasPaidCommission && nextLines.some((line) => line.qtyChanged || line.totalChanged)) {
      throw new Error('This sale has a paid commission, so its prices and quantities stay as they are.');
    }
    if (nextLines.some((line) => line.qtyChanged && line.existing.isPiecePackage)) {
      throw new Error('Package quantities cannot be changed. Delete the sale and enter it again.');
    }

    for (const line of nextLines) {
      if (!line.qtyChanged || !line.existing.inventoryItemId || line.existing.isPlainCloth) continue;
      const oldQty = parseFloat(line.existing.quantitySold.toString());
      const delta = Math.round((line.quantitySold - oldQty) * 100) / 100;
      if (Math.abs(delta) < 0.001) continue;
      const movement = {
        inventoryItemId: line.existing.inventoryItemId,
        soldAsUnit: line.existing.soldAsUnit,
        quantitySold: Math.abs(delta),
      };
      if (delta > 0) {
        await deductInventoryForSaleItem(tx, movement, existingSale.branchId);
        await openRollCutAfterDeduction(tx, {
          inventoryItemId: line.existing.inventoryItemId,
          isPiecePackage: line.existing.isPiecePackage,
          isPlainCloth: line.existing.isPlainCloth,
        });
      } else {
        await restoreInventoryForSaleItem(tx, movement);
        if (line.existing.inventoryItemId && !line.existing.isPiecePackage && !line.existing.isPlainCloth) {
          await closeRollCutIfShelfHasPieces(tx, line.existing.inventoryItemId);
        }
      }
    }

    for (const line of nextLines) {
      if (!line.qtyChanged && !line.totalChanged) continue;
      await tx.saleItem.update({
        where: { id: line.existing.id },
        data: {
          quantitySold: new Prisma.Decimal(line.quantitySold.toFixed(2)),
          soldPrice: new Prisma.Decimal(line.parts.soldPrice.toFixed(2)),
          lineDiscount: new Prisma.Decimal(line.parts.lineDiscount.toFixed(2)),
        },
      });
    }

    const discount = parseFloat(existingSale.discount.toString());
    const lineSum = nextLines.reduce(
      (sum, line) => sum + line.parts.soldPrice * line.quantitySold - line.parts.lineDiscount,
      0
    );
    const totalPrice = Math.round(((isExchange ? parseFloat(existingSale.totalPrice.toString()) : lineSum - discount) * 100)) / 100;
    if (totalPrice < 0) throw new Error('Total price cannot be negative after discounts');

    const matchedCustomer = await tx.customer.findUnique({ where: { phone: customerPhone } });

    await tx.sale.update({
      where: { id: saleId },
      data: {
        customerName,
        customerPhone,
        customerId: matchedCustomer?.id ?? null,
        paymentMethod: input.paymentMethod,
        notes: input.notes?.trim() ? input.notes.trim() : null,
        totalPrice: new Prisma.Decimal(totalPrice.toFixed(2)),
      },
    });

    if (!isExchange && existingSale.refunds.length === 0 && existingSale.payments.length === 1) {
      const paid = parseFloat(existingSale.payments[0].amount.toString());
      const oldTotal = parseFloat(existingSale.totalPrice.toString());
      if (Math.abs(paid - oldTotal) < 0.02) {
        await tx.salePayment.update({
          where: { id: existingSale.payments[0].id },
          data: { amount: new Prisma.Decimal(totalPrice.toFixed(2)) },
        });
      }
    }

    const linesChanged = nextLines.some((line) => line.qtyChanged || line.totalChanged);
    if (!isExchange && !hasPaidCommission && linesChanged) {
      await removePendingCommissionsForSale(tx, saleId);
      await recordCommissionsForSale(tx, {
        employeeId: existingSale.employeeId,
        saleId,
        lines: nextLines.map((line) => ({
          id: line.existing.id,
          inventoryItemId: line.existing.inventoryItemId,
          isPlainCloth: line.existing.isPlainCloth,
          plainClothName: line.existing.plainClothName,
          soldPrice: line.parts.soldPrice,
          quantitySold: line.quantitySold,
          lineDiscount: line.parts.lineDiscount,
          soldAsUnit: line.existing.soldAsUnit,
        })),
      });
    }

    await tx.auditLog.create({
      data: {
        entityType: 'Sale',
        entityId: saleId,
        action: 'UPDATE',
        performedById: performedById || null,
        performedByEmail: performedByEmail || null,
        branchId: existingSale.branchId,
        changes: {
          customerName,
          customerPhone,
          paymentMethod: input.paymentMethod,
          totalPrice,
        } as Prisma.InputJsonValue,
      },
    });

    return tx.sale.findUnique({
      where: { id: saleId },
      include: saleIncludeWithPayments,
    });
  });

  return sale ? enrichSaleWithBalance(sale) : sale;
}

export async function voidSale(
  saleId: string,
  reason: string,
  voidedById: string,
  performedByEmail?: string
) {
  if (!reason || reason.trim().length === 0) {
    throw new Error('Void reason is required');
  }

  return await prisma.$transaction(async (tx) => {
    const sale = await tx.sale.findUnique({
      where: { id: saleId },
      include: { items: true },
    });

    if (!sale) throw new Error('Sale not found');
    if (sale.isVoided) throw new Error('Sale is already voided');

    // Restock each item back to inventory
    for (const item of sale.items) {
      if (!item.inventoryItemId) continue;

      if (item.isPiecePackage && item.packageSaleMode) {
        await applyPackageSaleToInventory(
          tx,
          {
            id: item.inventoryItemId,
            quantity: 0,
            packageComponents: null,
            packageComponentStock: null,
            isPiecePackage: true,
          },
          {
            inventoryItemId: item.inventoryItemId,
            colorId: item.colorId,
            soldAsUnit: 'PIECE',
            quantitySold: parseFloat(item.quantitySold.toString()),
            soldPrice: parseFloat(item.soldPrice.toString()),
            isPiecePackage: true,
            packageSaleMode: item.packageSaleMode as 'FULL' | 'PARTIAL',
            packagesSold: item.packagesSold ?? undefined,
            packageComponentsSold: Array.isArray(item.packageComponentsSold)
              ? (item.packageComponentsSold as Array<{ name: string; quantity: number }>)
              : undefined,
          },
          'restore'
        );
        continue;
      }

      await restoreInventoryForSaleItem(tx, {
        inventoryItemId: item.inventoryItemId,
        soldAsUnit: item.soldAsUnit,
        quantitySold: parseFloat(item.quantitySold.toString()),
      });
      if (!item.isPiecePackage && !item.isPlainCloth) {
        await closeRollCutIfShelfHasPieces(tx, item.inventoryItemId);
      }
    }

    // Remove pending commission entries for voided sale
    await removePendingCommissionsForSale(tx, saleId);

    // Mark sale as voided
    const voidedSale = await tx.sale.update({
      where: { id: saleId },
      data: {
        isVoided: true,
        voidedById,
        voidedAt: new Date(),
        voidedReason: reason,
      },
      include: { items: true },
    });

    // Audit log
    await tx.auditLog.create({
      data: {
        entityType: 'Sale',
        entityId: saleId,
        action: 'VOID',
        performedById: voidedById,
        performedByEmail: performedByEmail || null,
        branchId: sale.branchId,
        changes: { reason } as Prisma.InputJsonValue,
      },
    });

    return voidedSale;
  });
}

// ============================================================
// PROCESS REFUND
// ============================================================
export async function processRefund(
  saleId: string,
  input: RefundInput,
  processedById: string,
  performedByEmail?: string
) {
  if (input.amount <= 0) throw new Error('Refund amount must be positive');
  if (!input.reason || input.reason.trim().length === 0) {
    throw new Error('Refund reason is required');
  }

  return await prisma.$transaction(async (tx) => {
    const sale = await tx.sale.findUnique({
      where: { id: saleId },
      include: { refunds: true },
    });

    if (!sale) throw new Error('Sale not found');
    if (sale.isVoided) throw new Error('Cannot refund a voided sale');

    // Calculate already refunded amount
    const alreadyRefunded = sale.refunds.reduce(
      (sum, r) => sum + parseFloat(r.amount.toString()),
      0
    );
    const totalPrice = parseFloat(sale.totalPrice.toString());

    if (alreadyRefunded + input.amount > totalPrice) {
      throw new Error(
        `Refund exceeds remaining amount. Already refunded: ${alreadyRefunded}, Sale total: ${totalPrice}`
      );
    }

    const refund = await tx.refund.create({
      data: {
        saleId,
        amount: new Prisma.Decimal(input.amount.toFixed(2)),
        method: input.method,
        reason: input.reason,
        processedById,
      },
      include: { processedBy: { select: { name: true, email: true } } },
    });

    await tx.auditLog.create({
      data: {
        entityType: 'Sale',
        entityId: saleId,
        action: 'REFUND',
        performedById: processedById,
        performedByEmail: performedByEmail || null,
        branchId: sale.branchId,
        changes: {
          amount: input.amount,
          method: input.method,
          reason: input.reason,
        } as Prisma.InputJsonValue,
      },
    });

    return refund;
  });
}

// ============================================================
// RECORD SALE PAYMENT (owed / partial balance)
// ============================================================
export async function recordSalePayment(
  saleId: string,
  input: RecordSalePaymentInput,
  recordedById: string,
  performedByEmail?: string
) {
  if (input.amount <= 0) throw new Error('Payment amount must be positive');

  return await prisma.$transaction(async (tx) => {
    const sale = await tx.sale.findUnique({
      where: { id: saleId },
      include: {
        payments: { select: { amount: true } },
        refunds: { select: { amount: true } },
      },
    });

    if (!sale) throw new Error('Sale not found');
    if (sale.isVoided) throw new Error('Cannot record payment on a voided sale');

    await ensureLegacyPaymentsBackfilled(tx, sale);

    const balance = computeSaleBalance({
      ...sale,
      payments: await tx.salePayment.findMany({
        where: { saleId },
        select: { amount: true },
      }),
    });

    if (input.amount > balance.outstandingAmount + 0.001) {
      throw new Error(
        `Payment exceeds outstanding balance. Outstanding: ${balance.outstandingAmount.toFixed(2)}`
      );
    }

    const payment = await tx.salePayment.create({
      data: {
        saleId,
        amount: new Prisma.Decimal(input.amount.toFixed(2)),
        recordedById,
        notes: input.notes?.trim() || null,
        paidAt: input.paidAt ?? new Date(),
      },
      include: {
        recordedBy: { select: { id: true, name: true, email: true } },
      },
    });

    await tx.auditLog.create({
      data: {
        entityType: 'Sale',
        entityId: saleId,
        action: 'UPDATE',
        performedById: recordedById,
        performedByEmail: performedByEmail || null,
        branchId: sale.branchId,
        changes: {
          paymentAmount: input.amount,
          paymentId: payment.id,
        } as Prisma.InputJsonValue,
      },
    });

    const updatedSale = await tx.sale.findUnique({
      where: { id: saleId },
      include: {
        items: { include: { color: true } },
        branch: { select: { id: true, name: true } },
        employee: { select: { id: true, name: true } },
        customer: { select: { id: true, name: true, phone: true } },
        payments: {
          include: { recordedBy: { select: { id: true, name: true, email: true } } },
          orderBy: { paidAt: 'asc' },
        },
        refunds: { select: { amount: true } },
      },
    });

    if (!updatedSale) throw new Error('Sale not found');

    return {
      payment,
      sale: enrichSaleWithBalance(updatedSale),
    };
  });
}

// ============================================================
// LIST SALE PAYMENTS (for daily cash totals)
// ============================================================
export async function listSalePayments(params: {
  branchId: string;
  fromDate?: Date;
  toDate?: Date;
}) {
  const { branchId, fromDate, toDate } = params;

  const paidAtFilter: Prisma.DateTimeFilter | undefined =
    fromDate || toDate
      ? {
          ...(fromDate ? { gte: fromDate } : {}),
          ...(toDate ? { lte: toDate } : {}),
        }
      : undefined;

  const payments = await prisma.salePayment.findMany({
    where: {
      sale: { branchId, isVoided: false },
      ...(paidAtFilter ? { paidAt: paidAtFilter } : {}),
    },
    include: {
      sale: {
        select: {
          id: true,
          customerName: true,
          createdAt: true,
          employee: { select: { id: true, name: true } },
        },
      },
      recordedBy: { select: { id: true, name: true } },
    },
    orderBy: { paidAt: 'desc' },
  });

  return payments;
}

// ============================================================
// SALES STATISTICS
// ============================================================
export async function getSalesStats(params: {
  branchId?: string;
  fromDate?: Date;
  toDate?: Date;
}) {
  const where: Prisma.SaleWhereInput = { isVoided: false };
  if (params.branchId) where.branchId = params.branchId;
  if (params.fromDate || params.toDate) {
    where.createdAt = {};
    if (params.fromDate) where.createdAt.gte = params.fromDate;
    if (params.toDate) where.createdAt.lte = params.toDate;
  }

  const [totalSales, aggregates, byPaymentMethod] = await Promise.all([
    prisma.sale.count({ where }),
    prisma.sale.aggregate({
      where,
      _sum: { totalPrice: true, discount: true },
      _avg: { totalPrice: true },
    }),
    prisma.sale.groupBy({
      by: ['paymentMethod'],
      where,
      _count: { _all: true },
      _sum: { totalPrice: true },
    }),
  ]);

  return {
    totalSales,
    totalRevenue: aggregates._sum.totalPrice?.toString() || '0',
    totalDiscount: aggregates._sum.discount?.toString() || '0',
    averageSale: aggregates._avg.totalPrice?.toString() || '0',
    byPaymentMethod: byPaymentMethod.map((p) => ({
      method: p.paymentMethod,
      count: p._count._all,
      revenue: p._sum.totalPrice?.toString() || '0',
    })),
  };
}
