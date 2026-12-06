import { Role, prisma, type Prisma } from "@pondok-hijau/database";
import { isAdmin } from "../../lib/access.ts";
import { forbidden, notFound } from "../../lib/errors.ts";
import { buildMeta, toPagination } from "../../lib/pagination.ts";
import type { AuthUser } from "../../types/express.ts";
import type { InvoicesListQuery } from "./invoices.schemas.ts";

const invoiceInclude = {
  booking: {
    select: {
      id: true,
      code: true,
      customerId: true,
      status: true,
      kost: { select: { id: true, name: true, ownerId: true } },
      room: { select: { number: true } },
    },
  },
} satisfies Prisma.InvoiceInclude;

/** Batasi invoice sesuai role: customer miliknya, pemilik di kostnya, admin semua. */
const scopeFor = (user: AuthUser): Prisma.InvoiceWhereInput => {
  if (isAdmin(user)) return {};
  if (user.role === Role.OWNER) return { booking: { kost: { ownerId: user.id } } };
  return { booking: { customerId: user.id } };
};

export async function listInvoices(user: AuthUser, query: InvoicesListQuery) {
  const pagination = toPagination(query);
  const where: Prisma.InvoiceWhereInput = {
    ...scopeFor(user),
    status: query.status,
    type: query.type,
    bookingId: query.bookingId,
  };
  const [items, total] = await prisma.$transaction([
    prisma.invoice.findMany({
      where,
      include: invoiceInclude,
      orderBy: { createdAt: "desc" },
      skip: pagination.skip,
      take: pagination.take,
    }),
    prisma.invoice.count({ where }),
  ]);
  return { items, meta: buildMeta(pagination, total) };
}

export async function getInvoice(user: AuthUser, id: string) {
  const invoice = await prisma.invoice.findUnique({
    where: { id },
    include: {
      ...invoiceInclude,
      payments: { orderBy: { createdAt: "desc" }, omit: { rawResponse: true } },
    },
  });
  if (!invoice) throw notFound("Invoice tidak ditemukan");

  const { booking } = invoice;
  const allowed = isAdmin(user) || booking.customerId === user.id || booking.kost.ownerId === user.id;
  if (!allowed) throw forbidden();
  return invoice;
}
